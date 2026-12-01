/**
 * Setup.gs — idempotent installation. Run `runSetup` from the Apps Script editor as the owner.
 * Re-running never deletes data, never duplicates sheets/users/roles/triggers.
 */

/**
 * Editor entry point. Public (so it appears in the editor's Run menu) but guarded:
 * - the active user must be the script owner (effective user) AND equal ADMIN_EMAIL;
 * - after the first successful run SETUP_LOCK=LOCKED; to re-run, set SETUP_LOCK=UNLOCKED manually
 *   in Script Properties (a deliberate admin action).
 */
function runSetup() {
  Setup_guard_();
  var summary = setupSystem_();
  setProp_(PROP.SETUP_LOCK, 'LOCKED');
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

/** Editor entry point to run pending migrations (same guard). */
function runMigrations() {
  Setup_guard_();
  return runMigrations_();
}

/** Editor entry point to check the installation (read-only, same owner guard, ignores SETUP_LOCK). */
function runVerifyInstallation() {
  Setup_ownerGuard_();
  var r = verifyInstallation_();
  console.log(JSON.stringify(r, null, 2));
  return r;
}

function Setup_ownerGuard_() {
  var active = Auth_activeEmail_();
  var effective = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  var admin = getProp_(PROP.ADMIN_EMAIL).toLowerCase();
  if (!admin) throw new Error('กรุณาตั้งค่า Script Property ADMIN_EMAIL ก่อน');
  if (!active || active !== effective || active !== admin) {
    throw new Error('อนุญาตเฉพาะเจ้าของสคริปต์ (ADMIN_EMAIL) เรียกใช้จาก Apps Script Editor');
  }
}

function Setup_guard_() {
  Setup_ownerGuard_();
  if (getProp_(PROP.SETUP_LOCK) === 'LOCKED') {
    throw new Error('Setup ถูกล็อกไว้แล้ว หากต้องการรันซ้ำ ให้ตั้งค่า SETUP_LOCK=UNLOCKED ใน Script Properties');
  }
}

function setupSystem_() {
  var summary = { steps: [], warnings: [] };
  var step = function (name, fn) {
    var r = fn();
    summary.steps.push({ step: name, result: r === undefined ? 'ok' : r });
  };
  step('checkProperties', function () { return Setup_checkProperties_(summary); });
  step('driveFolders', setupDriveFolders_);
  step('database', setupDatabase_);
  step('roles', setupDefaultRoles_);
  step('permissions', setupDefaultPermissions_);
  step('settings', setupDefaultSettings_);
  step('referenceData', Setup_referenceData_);
  step('superAdmin', Setup_superAdmin_);
  step('migrations', runMigrations_);
  step('triggers', setupTriggers_);
  step('verify', verifyInstallation_);
  Settings_invalidate_();
  return summary;
}

function Setup_checkProperties_(summary) {
  var required = [PROP.ADMIN_EMAIL, PROP.ALLOWED_DOMAINS];
  var missing = required.filter(function (k) { return !getProp_(k); });
  if (missing.length) throw new Error('ขาด Script Properties: ' + missing.join(', '));
  var defaults = {};
  defaults[PROP.APP_NAME] = APP.NAME;
  defaults[PROP.APP_ENV] = 'development';
  defaults[PROP.TIMEZONE] = APP.TIMEZONE;
  defaults[PROP.AI_PROVIDER] = 'none';
  Object.keys(defaults).forEach(function (k) { if (!getProp_(k)) setProp_(k, defaults[k]); });
  if (!getProp_(PROP.GEMINI_API_KEY) && !getProp_(PROP.OPENAI_API_KEY)) summary.warnings.push('ยังไม่ได้ตั้งค่า AI API Key — ระบบทำงานแบบไม่ใช้ AI ได้');
  return 'ok';
}

function setupDriveFolders_() {
  var rootId = getProp_(PROP.ROOT_FOLDER_ID);
  var root;
  if (rootId) root = DriveApp.getFolderById(rootId);
  else {
    root = DriveApp.createFolder(APP.ROOT_FOLDER_NAME);
    setProp_(PROP.ROOT_FOLDER_ID, root.getId());
  }
  var ids = Drive_folderIds_();
  Object.keys(DRIVE_STRUCTURE).forEach(function (top) {
    var t = Drive_ensureChild_(root, top);
    ids[top] = t.getId();
    DRIVE_STRUCTURE[top].forEach(function (sub) { ids[top + '/' + sub] = Drive_ensureChild_(t, sub).getId(); });
  });
  var fy = fiscalYearBE_(new Date());
  ids['02_MEDIA_LIBRARY/FY' + fy] = Drive_ensureChild_(DriveApp.getFolderById(ids['02_MEDIA_LIBRARY']), 'FY' + fy).getId();
  ids['01_NEWS/FY' + fy] = Drive_ensureChild_(DriveApp.getFolderById(ids['01_NEWS']), 'FY' + fy).getId();
  setProp_(PROP.FOLDER_IDS, JSON.stringify(ids));
  return Object.keys(ids).length + ' folders';
}

function setupDatabase_() {
  var id = getProp_(PROP.SPREADSHEET_ID);
  var ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else {
    ss = SpreadsheetApp.create(APP.DB_NAME);
    setProp_(PROP.SPREADSHEET_ID, ss.getId());
    try { DriveApp.getFileById(ss.getId()).moveTo(Drive_systemFolder_('00_SYSTEM')); } catch (e) { /* keep in My Drive */ }
  }
  ss.setSpreadsheetTimeZone(APP.TIMEZONE);
  DB_STATE_.ss = ss;
  var created = 0, extended = 0;
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) { sh = ss.insertSheet(name); created++; }
    var headers = SCHEMA[name];
    var lastCol = Math.max(sh.getLastColumn(), 1);
    var current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String).filter(function (h) { return h; });
    var missing = headers.filter(function (h) { return current.indexOf(h) < 0; });
    if (missing.length) {
      // Append missing columns at the end — never reorder or delete existing columns.
      sh.getRange(1, current.length + 1, 1, missing.length).setValues([missing]);
      extended++;
    }
    var total = current.length + missing.length;
    if (sh.getMaxColumns() > total) { /* leave extra columns; harmless */ }
    sh.getRange(1, 1, sh.getMaxRows(), total).setNumberFormat('@'); // store everything as text (ISO dates stay strings)
    sh.getRange(1, 1, 1, total).setFontWeight('bold').setBackground('#102350').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  });
  var def = ss.getSheetByName('Sheet1') || ss.getSheetByName('แผ่น1');
  if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  Db_invalidate_();
  return { created: created, extended: extended };
}

function Setup_upsertByKey_(table, keyField, rows) {
  var have = {};
  Repo_all_(table, true).forEach(function (r) { have[r[keyField]] = r; });
  var toInsert = rows.filter(function (r) { return !have[r[keyField]]; });
  if (toInsert.length) Repo_insertMany_(table, toInsert);
  return toInsert.length;
}

function setupDefaultRoles_() {
  return Setup_upsertByKey_('ROLES', 'role_code', Object.keys(ROLE).map(function (code) {
    return { role_code: code, role_name: ROLE_NAMES_TH[code], description: '', is_active: true };
  })) + ' inserted';
}

function setupDefaultPermissions_() {
  var codes = Object.keys(PERM).map(function (k) { return PERM[k]; });
  Setup_upsertByKey_('PERMISSIONS', 'permission_code', codes.map(function (c) { return { permission_code: c, description: c }; }));
  var roleId = {}; Repo_all_('ROLES').forEach(function (r) { roleId[r.role_code] = r.role_id; });
  var permId = {}; Repo_all_('PERMISSIONS').forEach(function (p) { permId[p.permission_code] = p.permission_id; });
  var existing = {};
  Repo_all_('ROLE_PERMISSIONS').forEach(function (rp) { existing[rp.role_id + '|' + rp.permission_id] = true; });
  // Only seed when a role has no mapping yet, so admin changes are not overwritten on re-run.
  var rolesWithMapping = {};
  Repo_all_('ROLE_PERMISSIONS').forEach(function (rp) { rolesWithMapping[rp.role_id] = true; });
  var add = [];
  Object.keys(ROLE_PERMISSION_MAP).forEach(function (role) {
    var rid = roleId[role];
    if (!rid || rolesWithMapping[rid]) return;
    ROLE_PERMISSION_MAP[role].forEach(function (pc) {
      if (permId[pc] && !existing[rid + '|' + permId[pc]]) add.push({ role_id: rid, permission_id: permId[pc] });
    });
  });
  if (add.length) Repo_insertMany_('ROLE_PERMISSIONS', add);
  return add.length + ' mappings inserted';
}

function setupDefaultSettings_() {
  return Setup_upsertByKey_('SYSTEM_SETTINGS', 'setting_key', DEFAULT_SETTINGS.map(function (s) {
    return { setting_key: s[0], setting_value: s[1], setting_type: s[2], description: s[3], updated_by: 'SETUP', updated_at: nowIso_() };
  })) + ' inserted';
}

/** Default reference data (editable by SUPER_ADMIN). Learning areas follow the national core curriculum. */
var DEFAULT_DEPARTMENTS = [
  ['LA_MATH', 'กลุ่มสาระการเรียนรู้คณิตศาสตร์'], ['LA_SCI', 'กลุ่มสาระการเรียนรู้วิทยาศาสตร์และเทคโนโลยี'],
  ['LA_THAI', 'กลุ่มสาระการเรียนรู้ภาษาไทย'], ['LA_FL', 'กลุ่มสาระการเรียนรู้ภาษาต่างประเทศ'],
  ['LA_SOC', 'กลุ่มสาระการเรียนรู้สังคมศึกษา ศาสนา และวัฒนธรรม'], ['LA_PE', 'กลุ่มสาระการเรียนรู้สุขศึกษาและพลศึกษา'],
  ['LA_ART', 'กลุ่มสาระการเรียนรู้ศิลปะ'], ['LA_CAREER', 'กลุ่มสาระการเรียนรู้การงานอาชีพ'],
  ['LA_ACTIVITY', 'กิจกรรมพัฒนาผู้เรียน']
];

function Setup_referenceData_() {
  var r = {};
  r.departments = Setup_upsertByKey_('DEPARTMENTS', 'department_code', DEFAULT_DEPARTMENTS.map(function (d) {
    return { department_code: d[0], department_name: d[1], department_type: 'LEARNING_AREA', is_active: true };
  }));
  r.categories = Setup_upsertByKey_('NEWS_CATEGORIES', 'category_name', DEFAULT_CATEGORIES.map(function (c) {
    return { category_name: c.name, description: c.code, required_fields_json: JSON.stringify({ code: c.code, kind: c.kind }), is_active: true };
  }));
  r.media = Setup_upsertByKey_('MEDIA_TYPES', 'media_type_name', DEFAULT_MEDIA_TYPES.map(function (m) {
    return { media_type_name: m[1], default_ratio: m[2], default_sla_hours: m[3], is_active: true, media_type_code: m[0] };
  }));
  r.platforms = Setup_upsertByKey_('PLATFORMS', 'platform_name', DEFAULT_PLATFORMS.map(function (p) {
    return { platform_name: p[1], platform_url: '', is_active: true };
  }));
  r.sla = Setup_upsertByKey_('SLA_SETTINGS', 'priority_code', DEFAULT_SLA.map(function (s) {
    return { priority_code: s.priority_code, media_type_id: '', response_minutes: s.response_minutes, completion_minutes: s.completion_minutes, working_hours_only: true, is_active: true };
  }));
  return r;
}

function Setup_superAdmin_() {
  var email = getProp_(PROP.ADMIN_EMAIL).toLowerCase();
  if (!isValidEmail_(email)) throw new Error('ADMIN_EMAIL ไม่ถูกต้อง');
  var user = Repo_all_('USERS').filter(function (u) { return String(u.email).toLowerCase() === email; })[0];
  if (!user) user = Repo_insert_('USERS', { email: email, full_name: 'ผู้ดูแลระบบ', is_active: true });
  var role = Repo_first_('ROLES', { role_code: ROLE.SUPER_ADMIN });
  if (!Repo_first_('USER_ROLES', { user_id: user.user_id, role_id: role.role_id })) {
    Repo_insert_('USER_ROLES', { user_id: user.user_id, role_id: role.role_id, assigned_by: 'SETUP', assigned_at: nowIso_() });
  }
  return maskEmail_(email);
}

/** Trigger handlers are public (required by ScriptApp) but refuse to run on behalf of a web user. */
function Trigger_guard_() {
  var active = Auth_activeEmail_();
  var effective = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (active && active !== effective) throw new Error('Not allowed');
}
function trigger_processQueue() { Trigger_guard_(); Queue_process_(); }
function trigger_slaScan() { Trigger_guard_(); SLA_scan_(); }
function trigger_dailyBackup() { Trigger_guard_(); Backup_run_('SCHEDULED'); }

function setupTriggers_() {
  var wanted = [
    { fn: 'trigger_processQueue', make: function (b) { return b.timeBased().everyMinutes(5); } },
    { fn: 'trigger_slaScan', make: function (b) { return b.timeBased().everyHours(1); } },
    { fn: 'trigger_dailyBackup', make: function (b) { return b.timeBased().atHour(2).everyDays(1).inTimezone(APP.TIMEZONE); } }
  ];
  var existing = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  var created = 0;
  wanted.forEach(function (w) {
    if (existing.indexOf(w.fn) >= 0) return;
    w.make(ScriptApp.newTrigger(w.fn)).create();
    created++;
  });
  return created + ' triggers created';
}

function verifyInstallation_() {
  var problems = [];
  ['SPREADSHEET_ID', 'ROOT_FOLDER_ID', 'ADMIN_EMAIL', 'ALLOWED_DOMAINS'].forEach(function (k) { if (!getProp_(k)) problems.push('missing property ' + k); });
  try {
    var ss = Db_spreadsheet_();
    Object.keys(SCHEMA).forEach(function (name) {
      var sh = ss.getSheetByName(name);
      if (!sh) { problems.push('missing sheet ' + name); return; }
      var hdr = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
      SCHEMA[name].forEach(function (h) { if (hdr.indexOf(h) < 0) problems.push(name + ' missing column ' + h); });
    });
  } catch (e) { problems.push('spreadsheet: ' + e.message); }
  try { Drive_root_(); } catch (e) { problems.push('root folder: ' + e.message); }
  var triggers = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  ['trigger_processQueue', 'trigger_slaScan', 'trigger_dailyBackup'].forEach(function (t) { if (triggers.indexOf(t) < 0) problems.push('missing trigger ' + t); });
  if (!Repo_first_('ROLES', { role_code: ROLE.SUPER_ADMIN })) problems.push('SUPER_ADMIN role missing');
  return { ok: problems.length === 0, problems: problems };
}

/**
 * Migrations: each runs once, recorded in SCHEMA_MIGRATIONS. A backup is taken before any
 * migration that runs on a database that already has data.
 */
var MIGRATIONS = [
  { id: '001_initial_schema', version: 1, description: 'Initial schema (created by setupDatabase_)', run: function () {} },
  { id: '002_ai_content', version: 2, description: 'AI_CONTENTS: source, warnings_json, prompt_id; seed default AI prompts; ai_max_calls_per_hour',
    run: function () { setupDatabase_(); setupDefaultSettings_(); Prompts_seedDefaults_(); } },
  { id: '003_media_review_publish', version: 3, description: 'MEDIA_VERSIONS file metadata, REVIEWS type/feedback file, MEDIA_TYPES.media_type_code',
    run: function () { setupDatabase_(); Setup_backfillMediaCodes_(); } }
];

/** Fill MEDIA_TYPES.media_type_code from the default list (used in file names like PR-2570-00001_M01_BANNER_V01.png). */
function Setup_backfillMediaCodes_() {
  var byName = {};
  DEFAULT_MEDIA_TYPES.forEach(function (m) { byName[m[1]] = m[0]; });
  var rows = Repo_all_('MEDIA_TYPES').filter(function (m) { return !m.media_type_code; });
  rows.forEach(function (m) { m.media_type_code = byName[m.media_type_name] || 'MEDIA'; });
  if (rows.length) Db_writeRows_('MEDIA_TYPES', rows);
  return rows.length;
}

function runMigrations_() {
  var done = {};
  Repo_all_('SCHEMA_MIGRATIONS').forEach(function (m) { if (m.result === 'SUCCESS') done[m.migration_id] = true; });
  var pending = MIGRATIONS.filter(function (m) { return !done[m.id]; });
  if (!pending.length) return 'up to date';
  var hasData = Repo_all_('NEWS_REQUESTS', true).length > 0;
  if (hasData) Backup_run_('PRE_MIGRATION');
  var actor = Auth_activeEmail_() ? maskEmail_(Auth_activeEmail_()) : 'SYSTEM';
  pending.forEach(function (m) {
    var result = 'SUCCESS';
    try { m.run(); } catch (e) { result = 'FAILED: ' + redact_(e.message); }
    Repo_insert_('SCHEMA_MIGRATIONS', { migration_id: m.id, schema_version: m.version, description: m.description, executed_at: nowIso_(), executed_by: actor, result: result });
    if (result !== 'SUCCESS') throw new Error('Migration ' + m.id + ' failed');
    setProp_(PROP.SCHEMA_VERSION, m.version);
  });
  return pending.length + ' applied';
}
