/**
 * BackupService.gs — Spreadsheet backups into 04_BACKUPS/Database (restricted folder; no public sharing).
 * Restore is MANUAL (see docs/DEPLOYMENT.md → Backup & Recovery). Production data is never overwritten automatically.
 */

function Backup_run_(reason) {
  var ss = Db_spreadsheet_();
  var folder = Drive_systemFolder_('04_BACKUPS', 'Database');
  var stamp = Utilities.formatDate(new Date(), APP.TIMEZONE, 'yyyyMMdd-HHmmss');
  var name = APP.DB_NAME + '_BACKUP_' + stamp + '_' + (reason || 'MANUAL');
  var copy = DriveApp.getFileById(ss.getId()).makeCopy(name, folder);
  // Verify: the copy must open and contain all sheets.
  var ok = true;
  try {
    var c = SpreadsheetApp.openById(copy.getId());
    Object.keys(SCHEMA).forEach(function (n) { if (!c.getSheetByName(n)) ok = false; });
  } catch (e) { ok = false; }
  Backup_setSetting_('last_backup_at', nowIso_());
  Backup_setSetting_('last_backup_file_id', copy.getId());
  Backup_setSetting_('last_backup_result', ok ? 'VERIFIED' : 'VERIFY_FAILED');
  Audit_log_('SYSTEM', 'BACKUP', 'SPREADSHEET', copy.getId(), '', '', { reason: reason, verified: ok }, ok ? 'SUCCESS' : 'FAILED');
  Backup_applyRetention_(folder);
  return { file_id: copy.getId(), name: name, verified: ok };
}

function Backup_applyRetention_(folder) {
  var keep = toNum_(Settings_get_('backup_retention_count'), 30);
  var files = [];
  var it = folder.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getName().indexOf(APP.DB_NAME + '_BACKUP_') === 0) files.push(f);
  }
  files.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
  files.slice(keep).forEach(function (f) { f.setTrashed(true); }); // trash (recoverable for 30 days), not hard delete
}

function Backup_setSetting_(key, value) {
  withLock_(function () {
    var row = Repo_findById_('SYSTEM_SETTINGS', key);
    if (row) Repo_update_('SYSTEM_SETTINGS', key, { setting_value: value, updated_by: 'SYSTEM', updated_at: nowIso_() });
    else Repo_insert_('SYSTEM_SETTINGS', { setting_key: key, setting_value: value, setting_type: 'string', description: 'system', updated_by: 'SYSTEM', updated_at: nowIso_() });
  });
}

/** SUPER_ADMIN: run a backup now / see last backup. */
function Backup_manual_(user) {
  Authz_require_(user, PERM.BACKUP_RUN);
  return Backup_run_('MANUAL');
}
