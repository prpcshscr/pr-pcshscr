/**
 * DiagnosticsService.gs — self-test for a REAL deployment (Phase 7).
 * Checks the things the in-memory test suite cannot: real Sheets read times, Drive create/copy/thumbnail/trash,
 * PDF rendering, XLSX export endpoint, LockService/CacheService, mail quota, triggers and (optionally) one AI call.
 * Non-destructive: temporary files go to 05_ARCHIVE/_diagnostics and are trashed. No secrets are returned.
 */

/** Editor entry point (owner only). Logs and returns the report. */
function runDiagnostics() {
  Setup_ownerGuard_();
  var r = Diag_run_({ ai: false, source: 'editor' });
  console.log(JSON.stringify(r, null, 2));
  return r;
}

function Diag_check_(list, name, fn) {
  var started = Date.now();
  try {
    var detail = fn();
    list.push({ name: name, ok: true, ms: Date.now() - started, detail: detail === undefined ? '' : detail });
  } catch (e) {
    list.push({ name: name, ok: false, ms: Date.now() - started, detail: redact_(String(e && e.message)).substring(0, 300) });
  }
}

/** opts: { ai: boolean, source: 'editor'|'web', user } */
function Diag_run_(opts) {
  var o = opts || {};
  var checks = [];
  var started = Date.now();

  Diag_check_(checks, 'Script Properties', function () {
    var need = [PROP.SPREADSHEET_ID, PROP.ROOT_FOLDER_ID, PROP.ADMIN_EMAIL, PROP.ALLOWED_DOMAINS];
    var missing = need.filter(function (k) { return !getProp_(k); });
    if (missing.length) throw new Error('missing: ' + missing.join(', '));
    return 'APP_ENV=' + getProp_(PROP.APP_ENV, '?') + ', SCHEMA_VERSION=' + getProp_(PROP.SCHEMA_VERSION, '?');
  });

  Diag_check_(checks, 'Identity (Session.getActiveUser)', function () {
    var active = Auth_activeEmail_();
    if (!active) throw new Error('getActiveUser() returned an empty email — users cannot be identified with this deployment');
    var effective = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
    return 'active=' + maskEmail_(active) + ' effective=' + maskEmail_(effective) + (o.source === 'web' && o.user ? ' resolved user=' + maskEmail_(o.user.email) : '') +
      (o.source === 'web' ? ' — ask a second (non-owner) account to open the app and confirm its own name appears' : '');
  });

  Diag_check_(checks, 'Installation (sheets, columns, folders, triggers)', function () {
    var v = verifyInstallation_();
    if (!v.ok) throw new Error(v.problems.slice(0, 5).join('; '));
    return 'ok';
  });

  Diag_check_(checks, 'Sheets read times (full table reads)', function () {
    Db_invalidate_();
    var slow = [];
    var out = ['NEWS_REQUESTS', 'NEWS_DETAILS', 'STATUS_HISTORY', 'ASSIGNMENTS', 'MEDIA_VERSIONS', 'PUBLICATIONS', 'NOTIFICATIONS', 'AUDIT_LOGS'].map(function (t) {
      var s = Date.now(); var n = Db_read_(t).rows.length; var ms = Date.now() - s;
      if (ms > 3000) slow.push(t);
      return t + ': ' + n + ' rows / ' + ms + ' ms';
    });
    if (slow.length) throw new Error('slow tables (>3 s): ' + slow.join(', ') + ' — consider archiving old fiscal years. ' + out.join(' · '));
    return out.join(' · ');
  });

  Diag_check_(checks, 'LockService', function () {
    var s = Date.now(); withLock_(function () {}); return 'acquired + released in ' + (Date.now() - s) + ' ms';
  });

  Diag_check_(checks, 'CacheService', function () {
    var c = CacheService.getScriptCache(), k = 'diag:' + uuid_();
    c.put(k, 'ok', 60); var v = c.get(k); c.remove(k);
    if (v !== 'ok') throw new Error('cache read-back failed');
    return 'ok';
  });

  var tmpFolder = null;
  Diag_check_(checks, 'Drive: folder, upload, thumbnail, copy, trash', function () {
    tmpFolder = Drive_ensureChild_(Drive_systemFolder_('05_ARCHIVE'), '_diagnostics');
    var png = Utilities.base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
    var f = tmpFolder.createFile(Utilities.newBlob(png, 'image/png', 'diag_' + Date.now() + '.png'));
    var thumb = null; try { thumb = f.getThumbnail(); } catch (e) { thumb = null; }
    var copy = f.makeCopy(f.getName() + '_copy', tmpFolder);
    var sharing = '';
    try { sharing = String(f.getSharingAccess()); } catch (e) { sharing = 'n/a'; }
    f.setTrashed(true); copy.setTrashed(true);
    return 'create+copy ok, thumbnail=' + (thumb ? 'yes' : 'not available (normal for tiny/new files)') + ', default sharing=' + sharing;
  });

  Diag_check_(checks, 'PDF rendering (Thai)', function () {
    var blob = HtmlService.createHtmlOutput('<html><body style="font-family:Sarabun"><h1>ทดสอบภาษาไทย ๑๒๓ PR-PCSHSCR</h1></body></html>').getBlob().getAs('application/pdf');
    var n = blob.getBytes().length;
    if (!n) throw new Error('empty PDF');
    if (tmpFolder) { var f = tmpFolder.createFile(blob.setName('diag_thai.pdf')); f.setTrashed(true); }
    return n + ' bytes — open a real exported report to confirm Thai glyphs render';
  });

  Diag_check_(checks, 'XLSX export endpoint', function () {
    var blob = Report_xlsxBlob_([{ name: 'ทดสอบ', header: ['ก', 'ข'], rows: [['ภาษาไทย', 1]] }], 'diag');
    var n = blob.getBytes().length;
    if (n < 100) throw new Error('unexpectedly small file: ' + n + ' bytes');
    return n + ' bytes';
  });

  Diag_check_(checks, 'Mail quota', function () {
    var q = MailApp.getRemainingDailyQuota();
    return q + ' emails left today' + (toBool_(Settings_get_('email_notifications_enabled')) ? '' : ' (email notifications are off)');
  });

  Diag_check_(checks, 'Job queue', function () {
    var jobs = Repo_all_('JOB_QUEUE');
    var failed = jobs.filter(function (j) { return j.status === 'FAILED'; }).length;
    var pending = jobs.filter(function (j) { return j.status === 'PENDING'; }).length;
    if (failed) throw new Error(failed + ' FAILED jobs, ' + pending + ' pending — check JOB_QUEUE.last_error');
    return pending + ' pending, 0 failed';
  });

  Diag_check_(checks, 'Backups', function () {
    var last = Settings_get_('last_backup_at');
    if (!last) throw new Error('no backup yet — run a backup from the settings page');
    var ageH = Math.round((Date.now() - new Date(last).getTime()) / 3600000);
    if (ageH > 48) throw new Error('last backup is ' + ageH + ' h old — check trigger_dailyBackup');
    return 'last backup ' + ageH + ' h ago, ' + (Settings_get_('last_backup_result') || '?');
  });

  Diag_check_(checks, 'AI provider', function () {
    var cfg = AI_config_();
    if (!cfg.enabled) return 'disabled: ' + cfg.reason;
    if (!o.ai) return 'configured (' + cfg.provider + ' / ' + cfg.model + ') — live call skipped';
    var raw = AI_call_(cfg, 'ตอบเป็น JSON object เท่านั้น', 'ตอบ {"ok": true, "text": "ทดสอบ"}');
    var j = AI_parseJson_(raw);
    if (!j.ok) throw new Error('unexpected reply');
    return 'live call ok (' + cfg.provider + ' / ' + cfg.model + ')';
  });

  var failed = checks.filter(function (c) { return !c.ok; }).length;
  var report = { ok: failed === 0, failed: failed, total: checks.length, ms: Date.now() - started, ran_at: nowIso_(), checks: checks };
  Audit_log_(o.user ? o.user.user_id : 'SYSTEM', 'DIAGNOSTICS', 'SYSTEM', '', '', '', { failed: failed, ai: !!o.ai }, failed ? 'FAILED' : 'SUCCESS');
  return report;
}

/** SUPER_ADMIN from the web app. includeAi=true makes one small real AI call. */
function Diag_web_(user, includeAi) {
  Authz_require_(user, PERM.SETTINGS_MANAGE);
  return Diag_run_({ ai: !!includeAi, source: 'web', user: user });
}
