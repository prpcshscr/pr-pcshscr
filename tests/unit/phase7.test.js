/* Phase 7 — diagnostics and index correctness. */

test('P7 diagnostics: all checks pass on a healthy install; temp files trashed; no secrets in the report', function () {
  freshSystem();
  MOCK.props.GEMINI_API_KEY = 'secret-key-should-not-appear';
  Backup_manual_(as(OWNER));
  MOCK.fetchHandler = function () { return { code: 200, body: new Array(300).join('x') }; };
  var r = Diag_web_(as(OWNER), false);
  var failed = r.checks.filter(function (c) { return !c.ok; }).map(function (c) { return c.name + ': ' + c.detail; });
  assert.deepEqual(failed, []);
  assert.ok(r.total >= 13);
  var diagFiles = Object.keys(MOCK.files).map(function (k) { return MOCK.files[k]; }).filter(function (f) { return /^diag/.test(f.name); });
  assert.ok(diagFiles.length >= 2 && diagFiles.every(function (f) { return f.trashed; }), 'temporary files trashed');
  assert.ok(JSON.stringify(r).indexOf('secret-key') < 0, 'no API key in output');
  assert.ok(JSON.stringify(r).indexOf('owner@school.ac.th') < 0, 'emails masked');
});

test('P7 diagnostics: reports problems (missing backup, failed jobs, empty identity) and is admin-only', function () {
  freshSystem();
  createUser('coord@school.ac.th', 'ประสาน', ['PR_COORDINATOR']);
  assert.throwsCode(function () { Diag_web_(as('coord@school.ac.th'), false); }, 'FORBIDDEN');
  Repo_insert_('JOB_QUEUE', { job_type: 'EMAIL', status: 'FAILED', attempts: 5 });
  MOCK.fetchHandler = function () { return { code: 200, body: new Array(300).join('x') }; };
  var u = as(OWNER);
  MOCK.activeEmail = '';
  var r = Diag_run_({ source: 'editor' });
  var byName = {}; r.checks.forEach(function (c) { byName[c.name] = c; });
  assert.equal(byName['Identity (Session.getActiveUser)'].ok, false);
  assert.equal(byName['Backups'].ok, false);
  assert.equal(byName['Job queue'].ok, false);
  assert.equal(r.ok, false);
  assert.ok(u);
});

test('P7 indexes stay correct after writes (no stale lookups)', function () {
  freshSystem();
  var u = createUser('a@school.ac.th', 'A', []);
  assert.equal(Repo_findById_('USERS', u.user_id).full_name, 'A');
  Repo_update_('USERS', u.user_id, { full_name: 'B' });
  assert.equal(Repo_findById_('USERS', u.user_id).full_name, 'B');
  assert.equal(Repo_where_('USERS', { full_name: 'B' }).length, 1);
  assert.equal(Repo_where_('USERS', { full_name: 'A' }).length, 0, 'old value not served from a stale index');
  var d = News_saveDraft_(as('a@school.ac.th'), validDraft());
  Repo_softDelete_('NEWS_REQUESTS', d.news_id);
  assert.equal(Repo_where_('NEWS_REQUESTS', { owner_id: u.user_id }).length, 0, 'soft-deleted rows excluded via index path');
  assert.equal(Repo_where_('NEWS_REQUESTS', { owner_id: u.user_id }, true).length, 1);
});
