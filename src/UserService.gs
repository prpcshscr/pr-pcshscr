/**
 * UserService.gs — SUPER_ADMIN user/role management and system settings.
 */

function Users_list_(user, query) {
  Authz_require_(user, PERM.USER_MANAGE);
  var q = query || {};
  var search = cleanText_(q.search, 100).toLowerCase();
  var rows = Repo_all_('USERS').filter(function (u) {
    return !search || (String(u.full_name) + ' ' + String(u.email)).toLowerCase().indexOf(search) >= 0;
  });
  var page = Repo_paginate_(rows, q.page, q.pageSize || 25, 'full_name', 'asc');
  page.items = page.items.map(function (u) {
    var o = Repo_public_(u);
    o.roles = Auth_rolesOf_(u.user_id).filter(function (r) { return r !== ROLE.USER; });
    return o;
  });
  return page;
}

/** Create or update a user. p: { user_id?, row_version?, email, full_name, department_id, position, phone, is_active } */
function Users_save_(user, p) {
  Authz_require_(user, PERM.USER_MANAGE);
  var email = cleanText_(p.email, 200).toLowerCase();
  if (!isValidEmail_(email)) fail_(ERR.VALIDATION, 'อีเมลไม่ถูกต้อง');
  if (!Auth_isDomainAllowed_(email)) fail_(ERR.VALIDATION, 'อีเมลต้องอยู่ในโดเมนที่ได้รับอนุญาต');
  var fullName = cleanText_(p.full_name, 200);
  if (!fullName) fail_(ERR.VALIDATION, 'กรุณาระบุชื่อ–นามสกุล');
  var patch = {
    email: email, full_name: fullName, department_id: cleanText_(p.department_id, 64),
    position: cleanText_(p.position, 200), phone: cleanText_(p.phone, 50),
    is_active: p.is_active === undefined ? true : toBool_(p.is_active)
  };
  return withLock_(function () {
    var dup = Repo_all_('USERS').filter(function (u) { return String(u.email).toLowerCase() === email && u.user_id !== p.user_id; });
    if (dup.length) fail_(ERR.VALIDATION, 'อีเมลนี้มีอยู่ในระบบแล้ว');
    var rec;
    if (p.user_id) {
      if (p.user_id === user.user_id && !patch.is_active) fail_(ERR.VALIDATION, 'ไม่สามารถระงับบัญชีของตนเองได้');
      rec = Repo_update_('USERS', p.user_id, patch, p.row_version);
    } else {
      rec = Repo_insert_('USERS', patch);
    }
    Audit_log_(user.user_id, p.user_id ? 'USER_UPDATE' : 'USER_CREATE', 'USERS', rec.user_id, '', rec.row_version, { active: patch.is_active });
    return Repo_public_(rec);
  });
}

function Users_setRoles_(user, userId, roleCodes) {
  Authz_require_(user, PERM.USER_MANAGE);
  var wanted = (roleCodes || []).filter(function (c) { return ROLE[c] && c !== ROLE.USER; });
  if (userId === user.user_id && wanted.indexOf(ROLE.SUPER_ADMIN) < 0) fail_(ERR.VALIDATION, 'ไม่สามารถถอดสิทธิ์ผู้ดูแลระบบของตนเองได้');
  return withLock_(function () {
    Repo_getById_('USERS', userId);
    var roleByCode = {}, codeById = {};
    Repo_all_('ROLES').forEach(function (r) { roleByCode[r.role_code] = r.role_id; codeById[r.role_id] = r.role_code; });
    var current = Repo_where_('USER_ROLES', { user_id: userId });
    var have = current.map(function (ur) { return codeById[ur.role_id]; });
    var toAdd = wanted.filter(function (c) { return have.indexOf(c) < 0 && roleByCode[c]; });
    var toRemove = current.filter(function (ur) { return wanted.indexOf(codeById[ur.role_id]) < 0; });
    if (toAdd.length) Repo_insertMany_('USER_ROLES', toAdd.map(function (c) {
      return { user_id: userId, role_id: roleByCode[c], assigned_by: user.user_id, assigned_at: nowIso_() };
    }));
    // USER_ROLES has no soft-delete column: clear the row (the change is kept in AUDIT_LOGS).
    toRemove.forEach(function (r) { Object.keys(r).forEach(function (k) { r[k] = ''; }); });
    if (toRemove.length) Db_writeRows_('USER_ROLES', toRemove);
    Audit_log_(user.user_id, 'USER_ROLES_SET', 'USERS', userId, '', '', { roles: wanted });
    return { roles: wanted };
  });
}

function Settings_list_(user) {
  Authz_require_(user, PERM.SETTINGS_MANAGE);
  var defined = {};
  DEFAULT_SETTINGS.forEach(function (s) { defined[s[0]] = { key: s[0], value: s[1], type: s[2], description: s[3] }; });
  Repo_all_('SYSTEM_SETTINGS').forEach(function (r) {
    if (defined[r.setting_key]) defined[r.setting_key].value = r.setting_value;
  });
  return Object.keys(defined).map(function (k) { return defined[k]; });
}

function Settings_update_(user, key, value) {
  Authz_require_(user, PERM.SETTINGS_MANAGE);
  var def = DEFAULT_SETTINGS.filter(function (s) { return s[0] === key; })[0];
  if (!def) fail_(ERR.VALIDATION, 'ไม่รู้จักการตั้งค่านี้');
  var v = cleanText_(value, 5000);
  if (def[2] === 'number' && isNaN(Number(v))) fail_(ERR.VALIDATION, 'ค่าต้องเป็นตัวเลข');
  if (def[2] === 'boolean' && ['true', 'false'].indexOf(v) < 0) fail_(ERR.VALIDATION, 'ค่าต้องเป็น true หรือ false');
  if (def[2] === 'json' && parseJson_(v, undefined) === undefined) fail_(ERR.VALIDATION, 'รูปแบบ JSON ไม่ถูกต้อง');
  withLock_(function () {
    var row = Repo_findById_('SYSTEM_SETTINGS', key);
    var old = row ? row.setting_value : '';
    if (row) Repo_update_('SYSTEM_SETTINGS', key, { setting_value: v, updated_by: user.user_id, updated_at: nowIso_() });
    else Repo_insert_('SYSTEM_SETTINGS', { setting_key: key, setting_value: v, setting_type: def[2], description: def[3], updated_by: user.user_id, updated_at: nowIso_() });
    Audit_log_(user.user_id, 'SETTING_UPDATE', 'SYSTEM_SETTINGS', key, '', '', { from: old, to: v });
  });
  Settings_invalidate_();
  return { key: key, value: v };
}
