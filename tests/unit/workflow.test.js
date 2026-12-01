/* Service-level tests against the real .gs code with in-memory Sheets/Drive mocks. */

function world() {
  freshSystem();
  var ids = {
    teacher: createUser('teacher@school.ac.th', 'ครู ทดสอบ', []).user_id,
    other: createUser('other@school.ac.th', 'ครู อีกคน', []).user_id,
    coord: createUser('coord@school.ac.th', 'ผู้ประสาน', ['PR_COORDINATOR']).user_id,
    editor: createUser('editor@school.ac.th', 'ผู้เขียน', ['CONTENT_EDITOR', 'REVIEWER']).user_id,
    reviewer: createUser('reviewer@school.ac.th', 'ผู้ตรวจ', ['REVIEWER']).user_id,
    approver: createUser('approver@school.ac.th', 'ผู้อนุมัติ', ['APPROVER']).user_id,
    suspended: createUser('gone@school.ac.th', 'ระงับ', []).user_id
  };
  Repo_update_('USERS', ids.suspended, { is_active: false });
  return ids;
}

function submitted(email) {
  var u = as(email || 'teacher@school.ac.th');
  var d = News_saveDraft_(u, validDraft());
  var r = News_submit_(u, d.news_id, d.row_version, Utilities.getUuid());
  return r;
}

test('setup: is idempotent (no duplicate sheets, roles, admin, triggers)', function () {
  freshSystem();
  MOCK.activeEmail = OWNER;
  var rolesBefore = Repo_all_('ROLES').length, usersBefore = Repo_all_('USERS').length, trig = MOCK.triggers.length;
  setupSystem_();
  DB_STATE_.tables = {};
  assert.equal(Repo_all_('ROLES').length, rolesBefore, 'roles');
  assert.equal(Repo_all_('USERS').length, usersBefore, 'users');
  assert.equal(MOCK.triggers.length, trig, 'triggers');
  assert.equal(Repo_all_('NEWS_CATEGORIES').length, 14, 'categories');
  assert.ok(verifyInstallation_().ok, JSON.stringify(verifyInstallation_().problems));
});

test('setup: runSetup refuses non-owner and locks after first run', function () {
  freshSystem();
  MOCK.activeEmail = 'teacher@school.ac.th';
  var threw = false; try { runSetup(); } catch (e) { threw = true; }
  assert.ok(threw, 'non-owner rejected');
  MOCK.activeEmail = OWNER; MOCK.effectiveEmail = OWNER;
  runSetup();
  threw = false; try { runSetup(); } catch (e) { threw = /SETUP_LOCK/.test(e.message); }
  assert.ok(threw, 'locked after first run');
});

test('auth: rejects missing email, other domains, unregistered and suspended accounts', function () {
  world();
  assert.throwsCode(function () { as(''); }, 'AUTH_NO_EMAIL');
  assert.throwsCode(function () { as('x@gmail.com'); }, 'AUTH_DOMAIN');
  assert.throwsCode(function () { as('nobody@school.ac.th'); }, 'AUTH_NOT_REGISTERED');
  assert.throwsCode(function () { as('gone@school.ac.th'); }, 'AUTH_SUSPENDED');
  assert.equal(as('teacher@school.ac.th').roles.join(','), 'USER');
});

test('auth: handle_ returns a safe Thai error envelope without stack traces', function () {
  world();
  MOCK.activeEmail = 'x@gmail.com'; AUTH_MEMO_ = null;
  var r = apiUserDashboard();
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'AUTH_DOMAIN');
  assert.ok(!/at\s/.test(JSON.stringify(r)), 'no stack');
});

test('draft: auto-save with the same idempotency key never creates duplicates', function () {
  world();
  var u = as('teacher@school.ac.th');
  var p = validDraft();
  var a = News_saveDraft_(u, p);
  u = as('teacher@school.ac.th');
  var b = News_saveDraft_(u, p); // retried create (no news_id) with same key
  assert.equal(a.news_id, b.news_id);
  assert.equal(Repo_all_('NEWS_REQUESTS').length, 1);
});

test('draft: client cannot set status, owner or code', function () {
  world();
  var u = as('teacher@school.ac.th');
  var p = validDraft(); p.request.status = 'APPROVED'; p.request.owner_id = 'someone'; p.request.news_code = 'PR-0000-99999';
  var d = News_saveDraft_(u, p);
  var n = Repo_findById_('NEWS_REQUESTS', d.news_id);
  assert.equal(n.status, 'DRAFT'); assert.equal(n.owner_id, u.user_id); assert.equal(n.news_code, '');
});

test('submit: assigns sequential unique codes and is idempotent on retry', function () {
  world();
  var u = as('teacher@school.ac.th');
  var d = News_saveDraft_(u, validDraft());
  var key = Utilities.getUuid();
  var r1 = News_submit_(u, d.news_id, d.row_version, key);
  u = as('teacher@school.ac.th');
  var r2 = News_submit_(u, d.news_id, d.row_version, key); // double click / network retry
  assert.equal(r1.news_code, r2.news_code);
  var r3 = submitted('other@school.ac.th');
  var fy = fiscalYearBE_(new Date());
  assert.equal(r1.news_code, 'PR-' + fy + '-00001');
  assert.equal(r3.news_code, 'PR-' + fy + '-00002');
  assert.equal(Repo_where_('STATUS_HISTORY', { news_id: d.news_id, new_status: 'SUBMITTED' }).length, 1, 'one history row');
});

test('submit: creates Drive folder, notifies coordinators, records history fields', function () {
  var ids = world();
  var r = submitted();
  var n = Repo_findById_('NEWS_REQUESTS', r.news_id);
  assert.ok(n.drive_folder_id, 'folder id stored');
  assert.equal(MOCK.folders[n.drive_folder_id].name, r.news_code, 'folder renamed to code');
  assert.ok(Repo_where_('NOTIFICATIONS', { recipient_id: ids.coord, notification_type: 'NEWS_NEW' }).length === 1, 'coordinator notified');
  var h = Repo_first_('STATUS_HISTORY', { news_id: r.news_id });
  ['previous_status', 'new_status', 'actor_id', 'actor_role', 'timestamp', 'request_id', 'version'].forEach(function (f) { assert.ok(h[f] !== '', 'history.' + f); });
  assert.ok(n.due_at, 'SLA due date set');
});

test('submit: rejected without certifications', function () {
  world();
  var u = as('teacher@school.ac.th');
  var p = validDraft(); p.request.certified_rights = false;
  var d = News_saveDraft_(u, p);
  assert.throwsCode(function () { News_submit_(u, d.news_id, d.row_version, Utilities.getUuid()); }, 'INVALID_TRANSITION');
});

test('security: a USER cannot read or edit another user\'s news by ID', function () {
  world();
  var r = submitted();
  var other = as('other@school.ac.th');
  assert.throwsCode(function () { News_getDetail_(other, r.news_id); }, 'NOT_FOUND');
  assert.throwsCode(function () { News_saveDraft_(other, { news_id: r.news_id, request: { title: 'hack' } }); }, 'NOT_FOUND');
  assert.throwsCode(function () { News_listAdmin_(other, {}); }, 'FORBIDDEN');
});

test('security: a USER cannot call admin operations or change status', function () {
  var ids = world();
  var r = submitted();
  var u = as('teacher@school.ac.th');
  assert.throwsCode(function () { News_transition_(u, r.news_id, 'RECEIVED', ''); }, 'FORBIDDEN');
  assert.throwsCode(function () { Assignment_assign_(u, { news_id: r.news_id, role: 'CONTENT_EDITOR', assignee_id: ids.editor }); }, 'FORBIDDEN');
  assert.throwsCode(function () { Report_adminDashboard_(u, {}); }, 'FORBIDDEN');
  assert.throwsCode(function () { Users_save_(u, { email: 'x@school.ac.th', full_name: 'x' }); }, 'FORBIDDEN');
});

test('workflow: cannot skip steps (SUBMITTED -> APPROVED / PUBLISHED)', function () {
  world();
  var r = submitted();
  var c = as('coord@school.ac.th');
  assert.throwsCode(function () { News_transition_(c, r.news_id, 'APPROVED', ''); }, 'INVALID_TRANSITION');
  assert.throwsCode(function () { News_transition_(c, r.news_id, 'PUBLISHED', ''); }, 'INVALID_TRANSITION');
});

test('workflow: NEED_INFO requires a remark, owner resubmits, SLA resumes', function () {
  world();
  var r = submitted();
  var c = as('coord@school.ac.th');
  assert.throwsCode(function () { News_transition_(c, r.news_id, 'NEED_INFO', ''); }, 'VALIDATION');
  News_transition_(c, r.news_id, 'NEED_INFO', 'กรุณาแนบภาพกิจกรรม');
  var u = as('teacher@school.ac.th');
  var n = Repo_findById_('NEWS_REQUESTS', r.news_id);
  var saved = News_saveDraft_(u, { news_id: r.news_id, row_version: n.row_version, detail: { outcomes: 'นักเรียนได้ทดลองจริง' } });
  News_submit_(u, r.news_id, saved.row_version, Utilities.getUuid());
  assert.equal(Repo_findById_('NEWS_REQUESTS', r.news_id).status, 'SUBMITTED');
  assert.equal(Repo_findById_('NEWS_REQUESTS', r.news_id).news_code, r.news_code, 'code unchanged on resubmit');
});

test('workflow: owner cannot edit after submission (only in DRAFT/NEED_INFO)', function () {
  world();
  var r = submitted();
  var u = as('teacher@school.ac.th');
  assert.throwsCode(function () { News_saveDraft_(u, { news_id: r.news_id, request: { title: 'x' } }); }, 'FORBIDDEN');
});

test('workflow: ASSIGNED requires a content editor assignment; full content review path', function () {
  var ids = world();
  var r = submitted();
  var c = as('coord@school.ac.th');
  News_transition_(c, r.news_id, 'RECEIVED', '');
  c = as('coord@school.ac.th');
  assert.throwsCode(function () { News_transition_(c, r.news_id, 'ASSIGNED', ''); }, 'INVALID_TRANSITION');
  Assignment_assign_(c, { news_id: r.news_id, role: 'CONTENT_EDITOR', assignee_id: ids.editor });
  Assignment_assign_(c, { news_id: r.news_id, role: 'REVIEWER', assignee_id: ids.reviewer });
  News_transition_(c, r.news_id, 'ASSIGNED', '');
  var e = as('editor@school.ac.th');
  News_transition_(e, r.news_id, 'CONTENT_PROCESSING', '');
  e = as('editor@school.ac.th');
  assert.throwsCode(function () { News_transition_(e, r.news_id, 'CONTENT_REVIEW', ''); }, 'INVALID_TRANSITION', 'needs a draft');
  Repo_insert_('AI_CONTENTS', { news_id: r.news_id, content_version: 1, content_type: 'FULL_CONTENT', content_text: 'ร่าง', created_by: ids.editor, status: 'DRAFT' });
  News_transition_(e, r.news_id, 'CONTENT_REVIEW', '');
  // Editor also holds REVIEWER role but is not assigned as reviewer -> cannot approve own content
  e = as('editor@school.ac.th');
  assert.throwsCode(function () { News_transition_(e, r.news_id, 'CONTENT_APPROVED', ''); }, 'FORBIDDEN');
  var rv = as('reviewer@school.ac.th');
  News_transition_(rv, r.news_id, 'CONTENT_APPROVED', '');
  assert.equal(Repo_findById_('NEWS_REQUESTS', r.news_id).status, 'CONTENT_APPROVED');
});

test('separation of duties: content editor cannot also be assigned as reviewer', function () {
  var ids = world();
  var r = submitted();
  var c = as('coord@school.ac.th');
  News_transition_(c, r.news_id, 'RECEIVED', '');
  c = as('coord@school.ac.th');
  Assignment_assign_(c, { news_id: r.news_id, role: 'CONTENT_EDITOR', assignee_id: ids.editor });
  assert.throwsCode(function () { Assignment_assign_(c, { news_id: r.news_id, role: 'REVIEWER', assignee_id: ids.editor }); }, 'VALIDATION');
});

test('approval: approver cannot approve without an approval record; SUPER_ADMIN has no bypass', function () {
  var ids = world();
  var r = submitted();
  // Force the state directly to PENDING_APPROVAL to test guards in isolation.
  Repo_update_('NEWS_REQUESTS', r.news_id, { status: 'PENDING_APPROVAL' });
  var a = as('approver@school.ac.th');
  assert.throwsCode(function () { News_transition_(a, r.news_id, 'APPROVED', ''); }, 'INVALID_TRANSITION');
  var admin = as(OWNER);
  assert.throwsCode(function () { News_transition_(admin, r.news_id, 'APPROVED', ''); }, 'FORBIDDEN');
  a = as('approver@school.ac.th');
  News_transition_(a, r.news_id, 'REJECTED', 'ไม่สอดคล้องนโยบาย');
  assert.equal(Repo_findById_('NEWS_REQUESTS', r.news_id).status, 'REJECTED');
});

test('publishing: cannot mark PUBLISHED without recorded publications for all platforms', function () {
  var ids = world();
  var pub = createUser('pub@school.ac.th', 'ผู้เผยแพร่', ['PUBLISHER']).user_id;
  var u = as('teacher@school.ac.th');
  var plat = Repo_all_('PLATFORMS')[0].platform_id;
  var p = validDraft(); p.platforms = [plat];
  var d = News_saveDraft_(u, p);
  var r = News_submit_(u, d.news_id, d.row_version, Utilities.getUuid());
  Repo_update_('NEWS_REQUESTS', r.news_id, { status: 'APPROVED' });
  Repo_insert_('APPROVALS', { news_id: r.news_id, approver_id: ids.approver, result: 'APPROVED', approved_at: nowIso_(), is_valid: true });
  Repo_insert_('ASSIGNMENTS', { news_id: r.news_id, assignee_id: pub, assigned_role: 'PUBLISHER', status: 'ACTIVE' });
  var pu = as('pub@school.ac.th');
  assert.throwsCode(function () { News_transition_(pu, r.news_id, 'PUBLISHED', ''); }, 'INVALID_TRANSITION');
  Repo_insert_('PUBLICATIONS', { news_id: r.news_id, platform_id: plat, status: 'PUBLISHED', publication_url: 'https://www.facebook.com/x', published_at: nowIso_() });
  pu = as('pub@school.ac.th');
  News_transition_(pu, r.news_id, 'PUBLISHED', '');
  assert.equal(Repo_findById_('NEWS_REQUESTS', r.news_id).status, 'PUBLISHED');
});

test('post-approval edit invalidates the approval and returns to revision', function () {
  var ids = world();
  var r = submitted();
  Repo_update_('NEWS_REQUESTS', r.news_id, { status: 'APPROVED' });
  var ap = Repo_insert_('APPROVALS', { news_id: r.news_id, approver_id: ids.approver, result: 'APPROVED', is_valid: true });
  Workflow_invalidateApproval_(r.news_id, 'CONTENT_REVISION', 'แก้ไขชื่อบุคคล');
  assert.equal(Repo_findById_('APPROVALS', ap.approval_id).is_valid, 'false');
  assert.equal(Repo_findById_('NEWS_REQUESTS', r.news_id).status, 'CONTENT_REVISION');
  assert.equal(Repo_first_('STATUS_HISTORY', { news_id: r.news_id, new_status: 'CONTENT_REVISION' }).actor_role, 'SYSTEM');
});

test('concurrency: stale row_version is rejected (no lost update)', function () {
  world();
  var r = submitted();
  var c = as('coord@school.ac.th');
  var v = Number(Repo_findById_('NEWS_REQUESTS', r.news_id).row_version);
  Assignment_setPriority_(c, r.news_id, 'HIGH', v);
  c = as('coord@school.ac.th');
  assert.throwsCode(function () { Assignment_setPriority_(c, r.news_id, 'LOW', v); }, 'CONFLICT');
});

test('formula injection: user text is stored as literal text', function () {
  world();
  var u = as('teacher@school.ac.th');
  var p = validDraft(); p.request.title = '=IMPORTRANGE("x","y")';
  var d = News_saveDraft_(u, p);
  var sh = MOCK.sheetsById[MOCK.props.SPREADSHEET_ID].getSheetByName('NEWS_REQUESTS');
  var titleCol = SCHEMA.NEWS_REQUESTS.indexOf('title');
  var row = sh._data.filter(function (rw) { return rw[0] === d.news_id; })[0];
  assert.equal(row[titleCol], '=IMPORTRANGE("x","y")', 'stored literally (apostrophe consumed by Sheets)');
  // The value written through setValues was prefixed (verified via sanitizeCell_ unit test).
});

test('CSV export guards formulas and requires permission', function () {
  world();
  var u = as('teacher@school.ac.th');
  var p = validDraft(); p.request.title = '=HYPERLINK("http://evil")';
  var d = News_saveDraft_(u, p);
  News_submit_(u, d.news_id, d.row_version, Utilities.getUuid());
  assert.throwsCode(function () { Report_exportNewsCsv_(u, {}); }, 'FORBIDDEN');
  var c = as('coord@school.ac.th');
  var csv = Report_exportNewsCsv_(c, {}).content;
  assert.ok(csv.indexOf('"\'=HYPERLINK') >= 0, 'prefixed in CSV');
});

test('uploads: wrong type or spoofed content is rejected; valid PNG stored with metadata', function () {
  world();
  var u = as('teacher@school.ac.th');
  var d = News_saveDraft_(u, validDraft());
  var pdfBytes = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0, 0, 0, 0, 0, 0];
  var pngBytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0];
  assert.throwsCode(function () { News_uploadAttachment_(u, { news_id: d.news_id, file_name: 'x.exe', mime_type: 'application/x-msdownload', base64: Utilities.base64Encode(pngBytes) }); }, 'VALIDATION');
  assert.throwsCode(function () { News_uploadAttachment_(u, { news_id: d.news_id, file_name: 'x.png', mime_type: 'image/png', base64: Utilities.base64Encode(pdfBytes) }); }, 'VALIDATION');
  var a = News_uploadAttachment_(u, { news_id: d.news_id, file_name: 'photo.png', mime_type: 'image/png', base64: Utilities.base64Encode(pngBytes) });
  assert.ok(a.file_id && a.folder_id, 'file + folder ids');
  var other = as('other@school.ac.th');
  assert.throwsCode(function () { News_downloadAttachment_(other, a.attachment_id); }, 'NOT_FOUND');
});

test('notifications: owner sees only own; mark all read', function () {
  var ids = world();
  var r = submitted();
  var c = as('coord@school.ac.th');
  News_transition_(c, r.news_id, 'RECEIVED', '');
  var u = as('teacher@school.ac.th');
  var list = Notify_listMine_(u, {});
  assert.ok(list.items.length >= 1 && list.items.every(function (n) { return n.recipient_id === ids.teacher; }));
  Notify_markRead_(u, [], true);
  u = as('teacher@school.ac.th');
  assert.equal(Notify_unreadCount_(u), 0);
});

test('rate limit: too many requests per minute are refused', function () {
  world();
  Settings_update_(as(OWNER), 'rate_limit_per_minute', '3');
  as('teacher@school.ac.th');
  var codes = [];
  for (var i = 0; i < 5; i++) { AUTH_MEMO_ = null; var res = apiLookups(); codes.push(res.ok ? 'ok' : res.error.code); }
  assert.deepEqual(codes, ['ok', 'ok', 'ok', 'RATE_LIMIT', 'RATE_LIMIT']);
});

test('queue: failed jobs retry with backoff then FAIL after max attempts', function () {
  world();
  QUEUE_HANDLERS.TEST_FAIL = function () { throw new Error('boom'); };
  var job = Queue_enqueue_('TEST_FAIL', '', {}, 'dedupe-1');
  var dup = Queue_enqueue_('TEST_FAIL', '', {}, 'dedupe-1');
  assert.equal(job.job_id, dup.job_id, 'deduplicated');
  for (var i = 0; i < QUEUE_MAX_ATTEMPTS; i++) {
    Repo_update_('JOB_QUEUE', job.job_id, { next_run_at: '2000-01-01T00:00:00.000Z' });
    Queue_process_();
  }
  var j = Repo_findById_('JOB_QUEUE', job.job_id);
  assert.equal(j.status, 'FAILED'); assert.equal(Number(j.attempts), QUEUE_MAX_ATTEMPTS);
  delete QUEUE_HANDLERS.TEST_FAIL;
});

test('public API surface: only api*/doGet/run*/trigger_* are callable from the client', function () {
  var allowed = /^(api[A-Z]\w*|doGet|doPost|runSetup|runMigrations|runVerifyInstallation|runDiagnostics|trigger_\w+|AppError)$/;
  var src = G_.__GAS_SOURCE__ || '';
  var re = /^function\s+([A-Za-z_$][\w$]*)\s*\(/gm, m, bad = [];
  while ((m = re.exec(src))) if (!m[1].endsWith('_') && !allowed.test(m[1])) bad.push(m[1]);
  assert.ok(src.length > 1000, 'source available');
  assert.deepEqual(bad, []);
});
