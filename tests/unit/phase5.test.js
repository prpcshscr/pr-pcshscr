/* Phase 5 — media production, review, approval, publishing, media library. */

function pngB64() { return Utilities.base64Encode([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6]); }
function allPass() { return REVIEW_CHECKLIST.map(function (c) { return { code: c[0], result: 'PASS' }; }); }
function withFail(code, note) { return allPass().map(function (i) { return i.code === code ? { code: code, result: 'FAIL', note: note } : i; }); }
function mediaTypeByName(name) { return Repo_all_('MEDIA_TYPES').filter(function (m) { return m.media_type_name === name; })[0].media_type_id; }
function platformByName(name) { return Repo_all_('PLATFORMS').filter(function (p) { return p.platform_name === name; })[0].platform_id; }

/** Pipeline up to a chosen stage: 'MEDIA_PRODUCTION' | 'MEDIA_REVIEW' | 'PENDING_APPROVAL'. */
function pipeline(stage, opts) {
  freshSystem();
  var o = opts || {};
  var ids = {
    teacher: createUser('teacher@school.ac.th', 'ครู', []).user_id,
    coord: createUser('coord@school.ac.th', 'ประสาน', ['PR_COORDINATOR']).user_id,
    editor: createUser('editor@school.ac.th', 'เขียน', ['CONTENT_EDITOR']).user_id,
    creator: createUser('creator@school.ac.th', 'ผลิต', ['MEDIA_CREATOR', 'REVIEWER']).user_id,
    creator2: createUser('creator2@school.ac.th', 'ผลิต 2', ['MEDIA_CREATOR']).user_id,
    reviewer: createUser('reviewer@school.ac.th', 'ตรวจ', ['REVIEWER']).user_id,
    approver: createUser('approver@school.ac.th', 'อนุมัติ', ['APPROVER']).user_id,
    publisher: createUser('publisher@school.ac.th', 'เผยแพร่', ['PUBLISHER']).user_id
  };
  ids.fb = platformByName('Facebook'); ids.led = platformByName('จอ LED');
  var p = validDraft();
  p.media = o.noMedia ? [] : [{ media_type_id: mediaTypeByName('Banner') }];
  p.platforms = [ids.fb, ids.led];
  var d = News_saveDraft_(as('teacher@school.ac.th'), p);
  var r = News_submit_(as('teacher@school.ac.th'), d.news_id, d.row_version, Utilities.getUuid());
  ids.newsId = r.news_id; ids.code = r.news_code;
  News_transition_(as('coord@school.ac.th'), ids.newsId, 'RECEIVED', '');
  var c = function () { return as('coord@school.ac.th'); };
  Assignment_assign_(c(), { news_id: ids.newsId, role: 'CONTENT_EDITOR', assignee_id: ids.editor });
  Assignment_assign_(c(), { news_id: ids.newsId, role: 'REVIEWER', assignee_id: ids.reviewer });
  Assignment_assign_(c(), { news_id: ids.newsId, role: 'PUBLISHER', assignee_id: ids.publisher });
  var task = Repo_first_('MEDIA_TASKS', { news_id: ids.newsId });
  if (task) { ids.taskId = task.task_id; Assignment_assign_(c(), { news_id: ids.newsId, role: 'MEDIA_CREATOR', assignee_id: ids.creator, task_id: task.task_id }); }
  News_transition_(c(), ids.newsId, 'ASSIGNED', '');
  News_transition_(as('editor@school.ac.th'), ids.newsId, 'CONTENT_PROCESSING', '');
  Content_save_(as('editor@school.ac.th'), ids.newsId, 'FULL_CONTENT', { headline: 'พาดหัว', key_message: 'ข้อความหลัก', lead_paragraph: 'ย่อหน้าเปิด' });
  Content_save_(as('editor@school.ac.th'), ids.newsId, 'FACEBOOK', { opening: 'เปิด', caption: 'แคปชัน Facebook' });
  Content_submitForReview_(as('editor@school.ac.th'), ids.newsId);
  Review_submitContent_(as('reviewer@school.ac.th'), ids.newsId, { checklist: allPass() });
  if (o.noMedia || stage === 'CONTENT_APPROVED') return ids;
  News_transition_(c(), ids.newsId, 'MEDIA_PRODUCTION', '');
  if (stage === 'MEDIA_PRODUCTION') return ids;
  ids.v1 = Media_upload_(as('creator@school.ac.th'), { task_id: ids.taskId, file_name: 'banner.png', mime_type: 'image/png', base64: pngB64(), note: 'ร่างแรก' }).version_id;
  Media_submitTask_(as('creator@school.ac.th'), ids.taskId);
  if (stage === 'MEDIA_REVIEW') return ids;
  Review_submitMedia_(as('reviewer@school.ac.th'), ids.v1, { checklist: allPass() });
  News_transition_(as('reviewer@school.ac.th'), ids.newsId, 'PENDING_APPROVAL', '');
  return ids;
}

test('P5 happy path: approve → finals → publish 2 platforms → metrics → complete → library', function () {
  var ids = pipeline('PENDING_APPROVAL');
  assert.equal(Repo_findById_('NEWS_REQUESTS', ids.newsId).status, 'PENDING_APPROVAL');
  var res = Approval_decide_(as('approver@school.ac.th'), ids.newsId, 'APPROVE', '');
  assert.equal(res.status, 'APPROVED');
  var ap = Repo_findById_('APPROVALS', res.approval_id);
  assert.equal(ap.content_version_id, Content_latest_(ids.newsId, 'FULL_CONTENT').content_id, 'bound to content version');
  assert.equal(JSON.parse(ap.approved_media_versions_json)[0].version_id, ids.v1, 'bound to media version');
  var v = Repo_findById_('MEDIA_VERSIONS', ids.v1);
  assert.equal(v.is_final, 'true'); assert.ok(v.final_file_id, 'final copy');
  assert.equal(MOCK.files[v.final_file_id].name, ids.code + '_M01_BANNER_FINAL.png');
  assert.equal(Repo_findById_('MEDIA_TASKS', ids.taskId).status, 'FINAL');

  var pub = function () { return as('publisher@school.ac.th'); };
  var det = Publishing_detail_(pub(), ids.newsId);
  assert.ok(det.can_publish); assert.equal(det.finals.length, 1);
  assert.ok(/แคปชัน Facebook/.test(det.platforms.filter(function (p) { return p.platform_id === ids.fb; })[0].caption), 'caption from approved content');
  Publishing_schedule_(pub(), ids.newsId, ids.fb, new Date(Date.now() + 3600000).toISOString());
  assert.equal(Repo_findById_('NEWS_REQUESTS', ids.newsId).status, 'SCHEDULED');
  var r1 = Publishing_record_(pub(), ids.newsId, ids.fb, { url: 'https://www.facebook.com/pcshscr/posts/1' });
  assert.equal(r1.news_status, 'PARTIALLY_PUBLISHED');
  var r2 = Publishing_record_(pub(), ids.newsId, ids.led, { evidence: { file_name: 'led.png', mime_type: 'image/png', base64: pngB64() }, remark: 'ขึ้นจอหน้าอาคาร' });
  assert.equal(r2.news_status, 'PUBLISHED');
  var pubRow = Repo_findById_('PUBLICATIONS', r1.publication_id);
  assert.deepEqual(JSON.parse(pubRow.media_version_ids_json), [ids.v1], 'published version = approved version');
  Publishing_metrics_(pub(), r1.publication_id, { reach: 1200, reactions: 85, shares: 9 });
  assert.throwsCode(function () { Publishing_metrics_(pub(), r1.publication_id, { reach: -1 }); }, 'VALIDATION');
  News_transition_(as('coord@school.ac.th'), ids.newsId, 'COMPLETED', '');
  assert.equal(Repo_findById_('NEWS_REQUESTS', ids.newsId).status, 'COMPLETED');

  var lib = Media_library_(as('teacher@school.ac.th'), {});
  assert.equal(lib.items.length, 1); assert.equal(lib.items[0].links.length, 1);
  var dl = Media_download_(as('teacher@school.ac.th'), ids.v1);
  assert.ok(dl.base64, 'owner downloads the final');
  assert.equal(Media_library_(as('editor@school.ac.th'), {}).items.length, 1, 'assigned staff sees it');
  assert.equal(Media_library_(as('creator2@school.ac.th'), {}).items.length, 0, 'unrelated staff does not');
});

test('P5 media versions: V01, V02 kept side by side; names follow the convention', function () {
  var ids = pipeline('MEDIA_PRODUCTION');
  var a = Media_upload_(as('creator@school.ac.th'), { task_id: ids.taskId, file_name: 'x.png', mime_type: 'image/png', base64: pngB64() });
  var b = Media_upload_(as('creator@school.ac.th'), { task_id: ids.taskId, file_name: 'y.png', mime_type: 'image/png', base64: pngB64() });
  assert.equal(a.version_number, 1); assert.equal(b.version_number, 2);
  assert.equal(a.file_name, ids.code + '_M01_BANNER_V01.png');
  assert.equal(b.file_name, ids.code + '_M01_BANNER_V02.png');
  var rows = Repo_where_('MEDIA_VERSIONS', { task_id: ids.taskId });
  assert.equal(rows.length, 2); assert.ok(rows[0].file_id !== rows[1].file_id, 'no overwrite');
  assert.equal(Repo_findById_('MEDIA_TASKS', ids.taskId).current_version_id, b.version_id);
});

test('P5 upload permissions: only the assigned creator, only in production/revision', function () {
  var ids = pipeline('MEDIA_PRODUCTION');
  var up = function (email) { return Media_upload_(as(email), { task_id: ids.taskId, file_name: 'x.png', mime_type: 'image/png', base64: pngB64() }); };
  assert.throwsCode(function () { up('creator2@school.ac.th'); }, 'NOT_FOUND', 'unassigned creator cannot even see it');
  assert.throwsCode(function () { up('editor@school.ac.th'); }, 'FORBIDDEN', 'no media.upload permission');
  up('creator@school.ac.th');
  Media_submitTask_(as('creator@school.ac.th'), ids.taskId);
  assert.equal(Repo_findById_('NEWS_REQUESTS', ids.newsId).status, 'MEDIA_REVIEW', 'last task submitted moves the news to review');
  assert.throwsCode(function () { up('creator@school.ac.th'); }, 'FORBIDDEN', 'locked during review');
});

test('P5 checklist: every item required; FAIL/NA need a reason; unknown results rejected', function () {
  freshSystem();
  var bad = allPass().slice(1);
  assert.ok(Review_checkChecklist_(bad).errors.length === 1);
  var na = allPass().map(function (i) { return i.code === 'QR_LINKS' ? { code: 'QR_LINKS', result: 'NA' } : i; });
  assert.ok(/ต้องระบุเหตุผล/.test(Review_checkChecklist_(na).errors[0]));
  var fail = Review_checkChecklist_(withFail('VERSION', 'ไฟล์ไม่ใช่เวอร์ชันล่าสุด'));
  assert.equal(fail.errors.length, 0); assert.equal(fail.failed.length, 1);
  var forged = allPass().map(function (i) { return i.code === 'LANGUAGE' ? { code: 'LANGUAGE', result: 'MAYBE' } : i; });
  assert.equal(Review_checkChecklist_(forged).errors.length, 1, 'unknown result rejected');
});

test('P5 content review FAIL returns to the editor with the failed items', function () {
  freshSystem();
  createUser('teacher@school.ac.th', 'ครู', []);
  var coord = createUser('coord@school.ac.th', 'ประสาน', ['PR_COORDINATOR']).user_id;
  var ed = createUser('editor@school.ac.th', 'เขียน', ['CONTENT_EDITOR']).user_id;
  var rv = createUser('reviewer@school.ac.th', 'ตรวจ', ['REVIEWER']).user_id;
  var d = News_saveDraft_(as('teacher@school.ac.th'), validDraft());
  var r = News_submit_(as('teacher@school.ac.th'), d.news_id, d.row_version, 'k');
  News_transition_(as('coord@school.ac.th'), r.news_id, 'RECEIVED', '');
  Assignment_assign_(as('coord@school.ac.th'), { news_id: r.news_id, role: 'CONTENT_EDITOR', assignee_id: ed });
  Assignment_assign_(as('coord@school.ac.th'), { news_id: r.news_id, role: 'REVIEWER', assignee_id: rv });
  News_transition_(as('coord@school.ac.th'), r.news_id, 'ASSIGNED', '');
  News_transition_(as('editor@school.ac.th'), r.news_id, 'CONTENT_PROCESSING', '');
  Content_save_(as('editor@school.ac.th'), r.news_id, 'FULL_CONTENT', { headline: 'h', key_message: 'k', lead_paragraph: 'l' });
  Content_submitForReview_(as('editor@school.ac.th'), r.news_id);
  assert.throwsCode(function () { Review_submitContent_(as('reviewer@school.ac.th'), r.news_id, { checklist: allPass().slice(2) }); }, 'VALIDATION');
  assert.throwsCode(function () { Review_submitContent_(as('editor@school.ac.th'), r.news_id, { checklist: allPass() }); }, 'FORBIDDEN', 'editor cannot review');
  var res = Review_submitContent_(as('reviewer@school.ac.th'), r.news_id, { checklist: withFail('PERSON_NAMES', 'สะกดชื่อผู้อำนวยการผิด'), remark: 'แก้ไขแล้วส่งใหม่' });
  assert.equal(res.result, 'FAIL'); assert.equal(res.status, 'CONTENT_REVISION');
  var h = Repo_first_('STATUS_HISTORY', { news_id: r.news_id, new_status: 'CONTENT_REVISION' });
  assert.ok(/สะกดชื่อผู้อำนวยการผิด/.test(h.remark));
  assert.equal(Content_versions_(r.news_id, 'FULL_CONTENT').length, 1, 'old draft kept');
  // Content-only news: after a PASS the reviewer may propose approval directly (no media).
  Content_save_(as('editor@school.ac.th'), r.news_id, 'FULL_CONTENT', { headline: 'h2', key_message: 'k', lead_paragraph: 'l' });
  Content_submitForReview_(as('editor@school.ac.th'), r.news_id);
  Review_submitContent_(as('reviewer@school.ac.th'), r.news_id, { checklist: allPass() });
  News_transition_(as('reviewer@school.ac.th'), r.news_id, 'PENDING_APPROVAL', '');
  assert.equal(Repo_findById_('NEWS_REQUESTS', r.news_id).status, 'PENDING_APPROVAL');
  assert.equal(Repo_where_('REVIEWS', { news_id: r.news_id }).length, 2);
});

test('P5 media review FAIL → MEDIA_REVISION → new version → review again', function () {
  var ids = pipeline('MEDIA_REVIEW');
  var res = Review_submitMedia_(as('reviewer@school.ac.th'), ids.v1, { checklist: withFail('BRAND_CI', 'โลโก้ผิดสี') });
  assert.equal(res.task_status, 'REVISION'); assert.equal(res.news_status, 'MEDIA_REVISION');
  assert.equal(Repo_findById_('MEDIA_VERSIONS', ids.v1).review_status, 'FAILED');
  assert.ok(Repo_where_('NOTIFICATIONS', { recipient_id: ids.creator, notification_type: 'REVISION_REQUIRED' }).length >= 1);
  var v2 = Media_upload_(as('creator@school.ac.th'), { task_id: ids.taskId, file_name: 'b.png', mime_type: 'image/png', base64: pngB64() });
  assert.equal(v2.version_number, 2);
  var detail = Media_taskDetail_(as('creator@school.ac.th'), ids.taskId);
  assert.equal(detail.versions[1].reviews[0].result, 'FAIL', 'feedback shown on v1');
  Media_submitTask_(as('creator@school.ac.th'), ids.taskId);
  assert.equal(Repo_findById_('NEWS_REQUESTS', ids.newsId).status, 'MEDIA_REVIEW');
  assert.throwsCode(function () { Review_submitMedia_(as('reviewer@school.ac.th'), ids.v1, { checklist: allPass() }); }, 'CONFLICT', 'old version cannot be reviewed');
  Review_submitMedia_(as('reviewer@school.ac.th'), v2.version_id, { checklist: allPass() });
  News_transition_(as('reviewer@school.ac.th'), ids.newsId, 'PENDING_APPROVAL', '');
  assert.equal(Repo_findById_('NEWS_REQUESTS', ids.newsId).status, 'PENDING_APPROVAL');
});

test('P5 separation of duties: a creator cannot review their own version', function () {
  var ids = pipeline('MEDIA_REVIEW');
  assert.throwsCode(function () { Assignment_assign_(as('coord@school.ac.th'), { news_id: ids.newsId, role: 'REVIEWER', assignee_id: ids.creator }); }, 'VALIDATION');
  // Even if an assignment exists (e.g. edited in the sheet), the review is refused.
  Repo_insert_('ASSIGNMENTS', { news_id: ids.newsId, assignee_id: ids.creator, assigned_role: 'REVIEWER', status: 'ACTIVE' });
  assert.throwsCode(function () { Review_submitMedia_(as('creator@school.ac.th'), ids.v1, { checklist: allPass() }); }, 'FORBIDDEN');
});

test('P5 approval: cannot approve unreviewed media; changes / reject paths; SUPER_ADMIN cannot approve', function () {
  var ids = pipeline('PENDING_APPROVAL');
  assert.throwsCode(function () { Approval_decide_(as(OWNER), ids.newsId, 'APPROVE', ''); }, 'FORBIDDEN');
  assert.throwsCode(function () { Approval_decide_(as('approver@school.ac.th'), ids.newsId, 'REJECT', ''); }, 'VALIDATION', 'reason required');
  var r = Approval_decide_(as('approver@school.ac.th'), ids.newsId, 'CHANGES_MEDIA', 'ขยายโลโก้');
  assert.equal(r.status, 'MEDIA_REVISION');
  assert.equal(Repo_findById_('APPROVALS', r.approval_id).is_valid, 'false');
  assert.equal(Repo_findById_('MEDIA_TASKS', ids.taskId).status, 'REVISION');
  var ids2 = pipeline('PENDING_APPROVAL');
  Repo_update_('MEDIA_VERSIONS', ids2.v1, { review_status: 'PENDING' });
  assert.throwsCode(function () { Approval_decide_(as('approver@school.ac.th'), ids2.newsId, 'APPROVE', ''); }, 'VALIDATION');
  Repo_update_('MEDIA_VERSIONS', ids2.v1, { review_status: 'PASSED' });
  var rj = Approval_decide_(as('approver@school.ac.th'), ids2.newsId, 'REJECT', 'ไม่สอดคล้องนโยบาย');
  assert.equal(rj.status, 'REJECTED');
  assert.throwsCode(function () { Publishing_record_(as('publisher@school.ac.th'), ids2.newsId, ids2.fb, { url: 'https://x.y/1' }); }, 'INVALID_TRANSITION');
});

test('P5 new media file after approval invalidates the approval and blocks publishing', function () {
  var ids = pipeline('PENDING_APPROVAL');
  Approval_decide_(as('approver@school.ac.th'), ids.newsId, 'APPROVE', '');
  var v2 = Media_upload_(as('creator@school.ac.th'), { task_id: ids.taskId, file_name: 'late.png', mime_type: 'image/png', base64: pngB64() });
  assert.equal(v2.version_number, 2);
  assert.equal(Repo_findById_('NEWS_REQUESTS', ids.newsId).status, 'MEDIA_REVISION');
  assert.equal(Approval_currentValid_(ids.newsId), null);
  assert.throwsCode(function () { Publishing_record_(as('publisher@school.ac.th'), ids.newsId, ids.fb, { url: 'https://x.y/1' }); }, 'INVALID_TRANSITION');
});

test('P5 approval is bound to versions: swapping the current version voids it', function () {
  var ids = pipeline('PENDING_APPROVAL');
  Approval_decide_(as('approver@school.ac.th'), ids.newsId, 'APPROVE', '');
  assert.ok(Approval_currentValid_(ids.newsId));
  var fake = Repo_insert_('MEDIA_VERSIONS', { news_id: ids.newsId, task_id: ids.taskId, version_number: 9, file_id: 'x', review_status: 'PASSED' });
  Repo_update_('MEDIA_TASKS', ids.taskId, { current_version_id: fake.version_id }); // e.g. edited directly in the sheet
  assert.equal(Approval_currentValid_(ids.newsId), null, 'publishing a different file version is impossible');
});

test('P5 publishing validation: platform, URL, evidence, date, publisher', function () {
  var ids = pipeline('PENDING_APPROVAL');
  Approval_decide_(as('approver@school.ac.th'), ids.newsId, 'APPROVE', '');
  var pub = function () { return as('publisher@school.ac.th'); };
  var yt = platformByName('YouTube');
  assert.throwsCode(function () { Publishing_record_(pub(), ids.newsId, yt, { url: 'https://youtu.be/x' }); }, 'VALIDATION', 'not requested');
  assert.throwsCode(function () { Publishing_record_(pub(), ids.newsId, ids.fb, { url: 'http://insecure' }); }, 'VALIDATION');
  assert.throwsCode(function () { Publishing_record_(pub(), ids.newsId, ids.fb, {}); }, 'VALIDATION', 'url or evidence');
  assert.throwsCode(function () { Publishing_record_(pub(), ids.newsId, ids.fb, { url: 'https://x.y', published_at: new Date(Date.now() + 86400000).toISOString() }); }, 'VALIDATION', 'future');
  assert.throwsCode(function () { Publishing_record_(as('coord@school.ac.th'), ids.newsId, ids.fb, { url: 'https://x.y' }); }, 'FORBIDDEN');
  assert.equal(Repo_findById_('NEWS_REQUESTS', ids.newsId).status, 'APPROVED', 'nothing published');
});

test('P5 downloads: owner gets finals only; non-final versions are staff-only', function () {
  var ids = pipeline('MEDIA_REVIEW');
  assert.throwsCode(function () { Media_download_(as('teacher@school.ac.th'), ids.v1); }, 'FORBIDDEN');
  assert.ok(Media_download_(as('reviewer@school.ac.th'), ids.v1).base64);
  assert.equal(Media_library_(as('teacher@school.ac.th'), {}).items.length, 0);
});

test('P5 migration 003: media type codes filled; queue repairs final copies', function () {
  freshSystem();
  assert.ok(Repo_all_('MEDIA_TYPES').every(function (m) { return m.media_type_code; }));
  assert.equal(Repo_where_('SCHEMA_MIGRATIONS', { migration_id: '003_media_review_publish' }).length, 1);
  assert.ok(typeof QUEUE_HANDLERS.COPY_FINALS === 'function');
});
