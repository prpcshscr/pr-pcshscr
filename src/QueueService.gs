/**
 * QueueService.gs — durable job queue in JOB_QUEUE, processed by a time-driven trigger.
 * Features: lease (no double processing), retry with exponential backoff, dedupe key, FAILED state.
 */

var QUEUE_MAX_ATTEMPTS = 5;
var QUEUE_BATCH = 20;
var QUEUE_LEASE_MS = 5 * 60 * 1000;

function Queue_enqueue_(jobType, entityId, payload, dedupeKey) {
  if (dedupeKey) {
    var dup = Repo_where_('JOB_QUEUE', function (j) { return j.dedupe_key === dedupeKey; });
    if (dup.length) return dup[0];
  }
  return Repo_insert_('JOB_QUEUE', {
    job_type: jobType, entity_id: entityId || '', payload_json: JSON.stringify(payload || {}),
    status: 'PENDING', attempts: 0, next_run_at: nowIso_(), lease_until: '', last_error: '', dedupe_key: dedupeKey || ''
  });
}

var QUEUE_HANDLERS = {
  EMAIL: function (payload) {
    var u = Repo_findById_('USERS', payload.recipient_id);
    if (!u || !toBool_(u.is_active)) return; // nothing to do
    var url = ScriptApp.getService().getUrl();
    MailApp.sendEmail({
      to: u.email,
      subject: '[' + APP.NAME + '] ' + payload.title,
      body: payload.message + '\n\nเปิดระบบ: ' + url + '\n\n(อีเมลอัตโนมัติจากระบบ ' + APP.NAME + ')'
    });
  },
  FINALIZE_FOLDER: function (payload) { News_finalizeFolderJob_(payload); },
  COPY_FINALS: function (payload) { Media_copyFinalsJob_(payload); }
};

/** Trigger entry (installed by setupTriggers_). Leases jobs under lock, runs them outside the lock. */
function Queue_process_() {
  var started = Date.now();
  var leased = withLock_(function () {
    var now = Date.now();
    var jobs = Repo_where_('JOB_QUEUE', function (j) {
      return (j.status === 'PENDING' || (j.status === 'RUNNING' && new Date(j.lease_until).getTime() < now)) &&
        new Date(j.next_run_at || 0).getTime() <= now;
    }).slice(0, QUEUE_BATCH);
    var until = new Date(now + QUEUE_LEASE_MS).toISOString();
    jobs.forEach(function (j) { j.status = 'RUNNING'; j.lease_until = until; j.updated_at = nowIso_(); });
    Db_writeRows_('JOB_QUEUE', jobs);
    return jobs.map(function (j) { return Repo_public_(j); });
  });

  var results = [];
  leased.forEach(function (job) {
    if (Date.now() - started > 4 * 60 * 1000) return; // stay under the 6-min limit; lease expires and job is retried
    var res = { job_id: job.job_id, ok: true, error: '' };
    try {
      var handler = QUEUE_HANDLERS[job.job_type];
      if (!handler) throw new Error('No handler for ' + job.job_type);
      handler(parseJson_(job.payload_json, {}));
    } catch (e) {
      res.ok = false; res.error = redact_(String(e && e.message)).substring(0, 500);
    }
    results.push(res);
  });

  if (!results.length) return;
  withLock_(function () {
    results.forEach(function (r) {
      var j = Repo_findById_('JOB_QUEUE', r.job_id);
      if (!j) return;
      var attempts = toNum_(j.attempts) + 1;
      var patch = { attempts: attempts, lease_until: '' };
      if (r.ok) patch.status = 'DONE';
      else if (attempts >= QUEUE_MAX_ATTEMPTS) { patch.status = 'FAILED'; patch.last_error = r.error; }
      else {
        patch.status = 'PENDING'; patch.last_error = r.error;
        patch.next_run_at = new Date(Date.now() + Math.pow(2, attempts) * 60000).toISOString(); // 2,4,8,16 min
      }
      Repo_update_('JOB_QUEUE', r.job_id, patch);
    });
  });
}
