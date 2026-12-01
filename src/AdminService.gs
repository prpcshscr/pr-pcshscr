/**
 * AdminService.gs — SUPER_ADMIN management of reference data, the role/permission matrix and backups.
 * Reference rows are never deleted (other records point to them); they are deactivated with is_active=false.
 */

/** Editable reference tables: which columns the admin may write, and their kinds. */
var REF_TABLES = {
  NEWS_CATEGORIES: { label: 'ประเภทข่าว', fields: [
    { key: 'category_name', label: 'ชื่อประเภทข่าว', kind: 'text', required: true, unique: true },
    { key: 'description', label: 'คำอธิบาย', kind: 'text' },
    { key: 'kind', label: 'รูปแบบข้อมูลที่บังคับ', kind: 'enum', options: [['EVENT', 'กิจกรรม'], ['AWARD', 'รางวัล/ผลงาน'], ['ANNOUNCEMENT', 'ประกาศ/รับสมัคร']], json: 'required_fields_json' },
    { key: 'is_active', label: 'ใช้งาน', kind: 'bool' }] },
  MEDIA_TYPES: { label: 'ประเภทสื่อ', fields: [
    { key: 'media_type_name', label: 'ชื่อประเภทสื่อ', kind: 'text', required: true, unique: true },
    { key: 'media_type_code', label: 'รหัส (ใช้ในชื่อไฟล์ A-Z, 0-9, _)', kind: 'code', required: true, unique: true },
    { key: 'default_ratio', label: 'อัตราส่วนเริ่มต้น', kind: 'text' },
    { key: 'default_sla_hours', label: 'ระยะเวลาผลิตเริ่มต้น (ชั่วโมง)', kind: 'number', min: 1, max: 2000 },
    { key: 'is_active', label: 'ใช้งาน', kind: 'bool' }] },
  PLATFORMS: { label: 'ช่องทางเผยแพร่', fields: [
    { key: 'platform_name', label: 'ชื่อช่องทาง', kind: 'text', required: true, unique: true },
    { key: 'platform_url', label: 'URL ของช่องทาง', kind: 'url' },
    { key: 'is_active', label: 'ใช้งาน', kind: 'bool' }] },
  DEPARTMENTS: { label: 'กลุ่มสาระ / กลุ่มงาน', fields: [
    { key: 'department_code', label: 'รหัส', kind: 'code', required: true, unique: true },
    { key: 'department_name', label: 'ชื่อ', kind: 'text', required: true },
    { key: 'department_type', label: 'ประเภท', kind: 'enum', options: [['LEARNING_AREA', 'กลุ่มสาระการเรียนรู้'], ['WORK_GROUP', 'กลุ่มงาน/ฝ่าย']] },
    { key: 'is_active', label: 'ใช้งาน', kind: 'bool' }] },
  SLA_SETTINGS: { label: 'SLA', fields: [
    { key: 'priority_code', label: 'ความเร่งด่วน', kind: 'enum', options: [['CRITICAL', 'เร่งด่วนพิเศษ'], ['HIGH', 'เร่งด่วน'], ['NORMAL', 'ปกติ'], ['LOW', 'ทั่วไป']], required: true },
    { key: 'media_type_id', label: 'เฉพาะประเภทสื่อ (ว่าง = ทั้งข่าว)', kind: 'ref', ref: 'MEDIA_TYPES' },
    { key: 'response_minutes', label: 'รับเรื่องภายใน (นาที)', kind: 'number', min: 1, max: 100000, required: true },
    { key: 'completion_minutes', label: 'ดำเนินงานเสร็จภายใน (นาที)', kind: 'number', min: 1, max: 1000000, required: true },
    { key: 'working_hours_only', label: 'นับเฉพาะเวลาทำการ', kind: 'bool' },
    { key: 'is_active', label: 'ใช้งาน', kind: 'bool' }] }
};

function RefData_list_(user, table) {
  Authz_require_(user, PERM.SETTINGS_MANAGE);
  var def = REF_TABLES[table];
  if (!def) fail_(ERR.VALIDATION, 'ไม่รู้จักตารางนี้');
  var refs = {};
  def.fields.filter(function (f) { return f.kind === 'ref'; }).forEach(function (f) {
    refs[f.key] = Repo_all_(f.ref).map(function (r) { return { id: r[PK[f.ref]], name: r.media_type_name || r.platform_name || r.category_name || '' }; });
  });
  var rows = Repo_all_(table).map(function (r) {
    var o = { id: r[PK[table]] };
    def.fields.forEach(function (f) {
      if (f.json) o[f.key] = parseJson_(r[f.json], {})[f.key] || '';
      else if (f.kind === 'bool') o[f.key] = r[f.key] === '' ? true : toBool_(r[f.key]);
      else o[f.key] = r[f.key];
    });
    return o;
  });
  return { table: table, label: def.label, fields: def.fields, refs: refs, rows: rows };
}

/** Create (no id) or update a reference row. */
function RefData_save_(user, table, row) {
  Authz_require_(user, PERM.SETTINGS_MANAGE);
  var def = REF_TABLES[table];
  if (!def) fail_(ERR.VALIDATION, 'ไม่รู้จักตารางนี้');
  var r = row || {};
  var patch = {}, errors = [];
  def.fields.forEach(function (f) {
    var v = r[f.key];
    if (f.kind === 'bool') { patch[f.key] = v === undefined ? true : toBool_(v); return; }
    if (f.kind === 'number') {
      if (v === '' || v === undefined || v === null) { if (f.required) errors.push(f.label); patch[f.key] = ''; return; }
      var n = Number(v);
      if (isNaN(n) || n < f.min || n > f.max || Math.floor(n) !== n) errors.push(f.label + ' ต้องเป็นจำนวนเต็ม ' + f.min + '–' + f.max);
      patch[f.key] = n; return;
    }
    var s = cleanText_(v, 500);
    if (f.kind === 'code') { s = s.toUpperCase(); if (s && !/^[A-Z0-9_]{2,30}$/.test(s)) errors.push(f.label + ' ใช้ได้เฉพาะ A-Z 0-9 _'); }
    if (f.kind === 'url' && s && !/^https:\/\//i.test(s)) errors.push(f.label + ' ต้องขึ้นต้นด้วย https://');
    if (f.kind === 'enum' && s && !f.options.some(function (o) { return o[0] === s; })) errors.push(f.label + ' ไม่ถูกต้อง');
    if (f.kind === 'ref' && s && !Repo_findById_(f.ref, s)) errors.push(f.label + ' ไม่ถูกต้อง');
    if (f.required && !s) errors.push('กรุณาระบุ ' + f.label);
    patch[f.key] = s;
  });
  if (errors.length) fail_(ERR.VALIDATION, errors.join(', '));
  return withLock_(function () {
    def.fields.filter(function (f) { return f.unique; }).forEach(function (f) {
      var dup = Repo_all_(table).filter(function (x) { return String(x[f.key]).toLowerCase() === String(patch[f.key]).toLowerCase() && x[PK[table]] !== r.id; });
      if (dup.length) fail_(ERR.VALIDATION, f.label + ' ซ้ำกับรายการที่มีอยู่');
    });
    var jsonField = def.fields.filter(function (f) { return f.json; })[0];
    var rec = {};
    Object.keys(patch).forEach(function (k) { if (!jsonField || k !== jsonField.key) rec[k] = patch[k]; });
    if (jsonField) {
      var current = r.id ? parseJson_((Repo_findById_(table, r.id) || {})[jsonField.json], {}) : {};
      current[jsonField.key] = patch[jsonField.key] || 'EVENT';
      rec[jsonField.json] = JSON.stringify(current);
    }
    var saved = r.id ? Repo_update_(table, r.id, rec) : Repo_insert_(table, rec);
    Audit_log_(user.user_id, r.id ? 'REFDATA_UPDATE' : 'REFDATA_CREATE', table, saved[PK[table]], '', '', rec);
    return { id: saved[PK[table]] };
  });
}

/* ---------------- Role / permission matrix ---------------- */

/** Permissions that SUPER_ADMIN must always keep (prevents locking everyone out of administration). */
var LOCKED_PERMS = { SUPER_ADMIN: [PERM.USER_MANAGE, PERM.SETTINGS_MANAGE] };

function Perms_matrix_(user) {
  Authz_require_(user, PERM.USER_MANAGE);
  var roles = Repo_all_('ROLES');
  var perms = Repo_all_('PERMISSIONS');
  var on = {};
  Repo_all_('ROLE_PERMISSIONS').forEach(function (rp) { on[rp.role_id + '|' + rp.permission_id] = true; });
  return {
    roles: roles.map(function (r) { return { role_id: r.role_id, role_code: r.role_code, role_name: r.role_name }; }),
    permissions: perms.map(function (p) { return { permission_id: p.permission_id, permission_code: p.permission_code }; }),
    granted: Object.keys(on),
    locked: Object.keys(LOCKED_PERMS).map(function (rc) {
      var role = roles.filter(function (r) { return r.role_code === rc; })[0];
      return LOCKED_PERMS[rc].map(function (pc) { var p = perms.filter(function (x) { return x.permission_code === pc; })[0]; return role && p ? role.role_id + '|' + p.permission_id : ''; });
    }).reduce(function (a, b) { return a.concat(b); }, []).filter(Boolean)
  };
}

/** Replace the permission set of one role. */
function Perms_setRole_(user, roleId, permissionIds) {
  Authz_require_(user, PERM.USER_MANAGE);
  return withLock_(function () {
    var role = Repo_getById_('ROLES', roleId);
    var valid = {}; Repo_all_('PERMISSIONS').forEach(function (p) { valid[p.permission_id] = p.permission_code; });
    var wanted = (permissionIds || []).filter(function (id) { return valid[id]; });
    var wantedCodes = wanted.map(function (id) { return valid[id]; });
    (LOCKED_PERMS[role.role_code] || []).forEach(function (pc) {
      if (wantedCodes.indexOf(pc) < 0) fail_(ERR.VALIDATION, 'ไม่สามารถถอดสิทธิ์ ' + pc + ' จาก ' + role.role_code + ' ได้ (ป้องกันการล็อกระบบ)');
    });
    var current = Repo_where_('ROLE_PERMISSIONS', { role_id: roleId });
    var have = current.map(function (c) { return c.permission_id; });
    var add = wanted.filter(function (id) { return have.indexOf(id) < 0; });
    var remove = current.filter(function (c) { return wanted.indexOf(c.permission_id) < 0; });
    if (add.length) Repo_insertMany_('ROLE_PERMISSIONS', add.map(function (id) { return { role_id: roleId, permission_id: id }; }));
    remove.forEach(function (r) { Object.keys(r).forEach(function (k) { r[k] = ''; }); });
    if (remove.length) Db_writeRows_('ROLE_PERMISSIONS', remove);
    PERM_MEMO_ = null;
    Audit_log_(user.user_id, 'ROLE_PERMISSIONS_SET', 'ROLES', roleId, '', '', { role: role.role_code, permissions: wantedCodes });
    return { role: role.role_code, permissions: wantedCodes };
  });
}

/** Staff list for report/dashboard filters (names only). */
function Report_staffOptions_(user) {
  Authz_requireAny_(user, [PERM.REPORT_EXPORT, PERM.DASHBOARD_ADMIN, PERM.DASHBOARD_EXECUTIVE]);
  var ids = {};
  Repo_all_('ASSIGNMENTS').forEach(function (a) { ids[a.assignee_id] = true; });
  var names = Users_nameMap_();
  return Object.keys(ids).filter(function (id) { return names[id]; }).map(function (id) { return { id: id, name: names[id] }; })
    .sort(function (a, b) { return a.name < b.name ? -1 : 1; });
}

/* ---------------- Backups ---------------- */

function Backup_list_(user) {
  Authz_require_(user, PERM.BACKUP_RUN);
  var folder = Drive_systemFolder_('04_BACKUPS', 'Database');
  var files = [];
  var it = folder.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getName().indexOf(APP.DB_NAME + '_BACKUP_') === 0) files.push({ name: f.getName(), created_at: f.getDateCreated().toISOString(), file_id: f.getId() });
  }
  files.sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
  return {
    last_backup_at: Settings_get_('last_backup_at') || '',
    last_backup_result: Settings_get_('last_backup_result') || '',
    retention: toNum_(Settings_get_('backup_retention_count'), 30),
    files: files.slice(0, 60)
  };
}
