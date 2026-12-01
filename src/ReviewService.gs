/**
 * ReviewService.gs — Review Center: 13-item checklist for content and media.
 * The result is derived on the server from the checklist (any FAIL → FAIL); the client cannot override it.
 * Reviewers must be assigned as REVIEWER, and may not review content they edited or media versions they created.
 */

/** Validate a checklist [{code, result, note}] → {items, failed[], errors[]}. FAIL and NA need a note. */
function Review_checkChecklist_(list) {
  var byCode = {};
  (Array.isArray(list) ? list : []).forEach(function (i) { if (i && i.code) byCode[i.code] = i; });
  var errors = [], failed = [], items = [];
  REVIEW_CHECKLIST.forEach(function (c) {
    var i = byCode[c[0]];
    var result = i && ['PASS', 'FAIL', 'NA'].indexOf(i.result) >= 0 ? i.result : '';
    var note = cleanText_(i && i.note, 1000);
    if (!result) errors.push('ยังไม่ได้ประเมิน: ' + c[1]);
    else if ((result === 'FAIL' || result === 'NA') && !note) errors.push('ต้องระบุเหตุผล: ' + c[1]);
    if (result === 'FAIL') failed.push(c[1] + (note ? ' — ' + note : ''));
    items.push({ code: c[0], label: c[1], result: result, note: note });
  });
  return { items: items, failed: failed, errors: errors };
}

function Review_isReviewer_(user, newsId) {
  return Authz_can_(user, PERM.REVIEW_PERFORM) && Authz_isAssigned_(user, newsId, ROLE.REVIEWER);
}

/** Optional feedback file (small) saved to 05_REVIEW. MUST be called inside the lock. */
function Review_saveFeedbackFile_(news, f) {
  if (!f || !f.base64) return '';
  var name = safeFileName_(f.file_name), ext = fileExtension_(name);
  var b64 = String(f.base64);
  var err = Validation_file_(name, f.mime_type, Math.floor(b64.length * 3 / 4));
  if (err) fail_(ERR.VALIDATION, err);
  var bytes = Utilities.base64Decode(b64);
  if (!Validation_magicMatches_(ext, bytes)) fail_(ERR.VALIDATION, 'เนื้อหาไฟล์ไม่ตรงกับประเภทไฟล์');
  var folder = Drive_subfolder_(news, '05_REVIEW');
  return folder.createFile(Utilities.newBlob(bytes, ALLOWED_MIME[ext], (news.news_code || 'news') + '_REVIEW_' + Date.now() + '.' + ext)).getId();
}

/** Queue: news where the user is the assigned reviewer and something waits for review/proposal. */
function Review_queue_(user) {
  Authz_require_(user, PERM.REVIEW_PERFORM);
  var mine = {};
  Repo_where_('ASSIGNMENTS', { assignee_id: user.user_id, assigned_role: ROLE.REVIEWER, status: 'ACTIVE' }).forEach(function (a) { mine[a.news_id] = true; });
  var statuses = [STATUS.CONTENT_REVIEW, STATUS.MEDIA_REVIEW, STATUS.CONTENT_APPROVED];
  return Repo_all_('NEWS_REQUESTS').filter(function (n) { return mine[n.news_id] && statuses.indexOf(n.status) >= 0; }).map(function (n) {
    var pending = Repo_where_('MEDIA_TASKS', { news_id: n.news_id, status: 'SUBMITTED' }).length;
    return { news_id: n.news_id, news_code: n.news_code, title: n.title, status: n.status, status_th: STATUS_TH[n.status],
      kind: n.status === STATUS.CONTENT_REVIEW ? 'CONTENT' : n.status === STATUS.MEDIA_REVIEW ? 'MEDIA' : 'PROPOSE',
      pending_media: pending, due_at: n.due_at, priority: n.priority_confirmed || n.priority_requested };
  }).sort(function (a, b) { return (a.due_at || '9') < (b.due_at || '9') ? -1 : 1; });
}

/** Review page data. */
function Review_detail_(user, newsId) {
  var news = Authz_loadNewsForView_(user, newsId);
  if (!(Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, newsId))) fail_(ERR.FORBIDDEN);
  var users = Users_nameMap_();
  var isReviewer = Review_isReviewer_(user, newsId);
  var content = {};
  Object.keys(CONTENT_TYPES).forEach(function (t) { var l = Content_latest_(newsId, t); if (l) content[t] = Content_public_(l); });
  var tasks = Repo_where_('MEDIA_TASKS', { news_id: newsId }).map(function (t) {
    var v = t.current_version_id ? Repo_findById_('MEDIA_VERSIONS', t.current_version_id) : null;
    return { task_id: t.task_id, task_code: t.task_code, media_type: Media_typeOf_(t).media_type_name || '', status: t.status,
      status_th: MEDIA_TASK_STATUS_TH[t.status] || t.status, brief: parseJson_(t.production_brief, null),
      version: v ? Media_versionPublic_(v, true) : null,
      can_review: isReviewer && news.status === STATUS.MEDIA_REVIEW && t.status === 'SUBMITTED' && !!v && v.created_by !== user.user_id,
      own_work: !!v && v.created_by === user.user_id };
  });
  var next = Workflow_allowedNext_(user, news);
  return {
    news: { news_id: news.news_id, news_code: news.news_code, title: news.title, status: news.status, status_th: STATUS_TH[news.status], row_version: toNum_(news.row_version) },
    checklist: REVIEW_CHECKLIST.map(function (c) { return { code: c[0], label: c[1] }; }),
    ideologies: IDEOLOGIES,
    content_types: Object.keys(CONTENT_TYPES).map(function (t) { return { type: t, label: CONTENT_TYPES[t].label, fields: CONTENT_TYPES[t].fields }; }),
    content: content,
    tasks: tasks,
    reviews: Repo_where_('REVIEWS', { news_id: newsId }).sort(function (a, b) { return a.reviewed_at < b.reviewed_at ? 1 : -1; }).map(function (r) {
      var task = r.task_id ? Repo_findById_('MEDIA_TASKS', r.task_id) : null;
      return { review_id: r.review_id, type: r.review_type, task_code: task ? task.task_code : '', reviewer_name: users[r.reviewer_id] || '',
        result: r.result, remark: r.remark, reviewed_at: r.reviewed_at, checklist: parseJson_(r.checklist_json, []), has_feedback_file: !!r.feedback_file_id };
    }),
    can_review_content: isReviewer && news.status === STATUS.CONTENT_REVIEW && !Authz_isAssigned_(user, newsId, ROLE.CONTENT_EDITOR),
    can_propose: next.some(function (t) { return t.status === STATUS.PENDING_APPROVAL; }),
    is_reviewer: isReviewer
  };
}

/** Review the submitted content. PASS → CONTENT_APPROVED, FAIL → CONTENT_REVISION (previous drafts kept as history). */
function Review_submitContent_(user, newsId, p) {
  var chk = Review_checkChecklist_(p && p.checklist);
  if (chk.errors.length) fail_(ERR.VALIDATION, chk.errors.slice(0, 5).join(', '));
  var result = chk.failed.length ? 'FAIL' : 'PASS';
  var remark = cleanText_(p && p.remark, 2000);
  return withLock_(function () {
    var news = Authz_loadNewsForView_(user, newsId);
    if (!Review_isReviewer_(user, newsId)) fail_(ERR.FORBIDDEN, 'เฉพาะผู้ตรวจสอบที่ได้รับมอบหมาย');
    if (news.status !== STATUS.CONTENT_REVIEW) fail_(ERR.INVALID_TRANSITION, 'ข่าวไม่อยู่ในขั้นตอนตรวจสอบเนื้อหา');
    var full = Content_latest_(newsId, 'FULL_CONTENT');
    var fileId = Review_saveFeedbackFile_(news, p && p.feedback_file);
    var fullRemark = result === 'FAIL' ? ('ไม่ผ่าน: ' + chk.failed.join('; ') + (remark ? '\n' + remark : '')) : remark;
    var updated = Workflow_apply_(user, newsId, result === 'PASS' ? STATUS.CONTENT_APPROVED : STATUS.CONTENT_REVISION, { remark: fullRemark });
    var r = Repo_insert_('REVIEWS', {
      news_id: newsId, task_id: '', content_version_id: full ? full.content_id : '', media_version_id: '', reviewer_id: user.user_id,
      checklist_json: JSON.stringify(chk.items), result: result, remark: fullRemark, reviewed_at: nowIso_(), review_type: 'CONTENT', feedback_file_id: fileId
    });
    Audit_log_(user.user_id, 'REVIEW_CONTENT', 'REVIEWS', r.review_id, '', '', { news_id: newsId, result: result });
    return { result: result, status: updated.status };
  });
}

/**
 * Review one media task's current version. When no task remains SUBMITTED and some failed,
 * the news goes to MEDIA_REVISION automatically; when all passed the reviewer proposes approval.
 */
function Review_submitMedia_(user, versionId, p) {
  var chk = Review_checkChecklist_(p && p.checklist);
  if (chk.errors.length) fail_(ERR.VALIDATION, chk.errors.slice(0, 5).join(', '));
  var result = chk.failed.length ? 'FAIL' : 'PASS';
  var remark = cleanText_(p && p.remark, 2000);
  return withLock_(function () {
    var v = Repo_getById_('MEDIA_VERSIONS', versionId);
    var news = Authz_loadNewsForView_(user, v.news_id);
    var task = Repo_getById_('MEDIA_TASKS', v.task_id);
    if (!Review_isReviewer_(user, news.news_id)) fail_(ERR.FORBIDDEN, 'เฉพาะผู้ตรวจสอบที่ได้รับมอบหมาย');
    if (v.created_by === user.user_id) fail_(ERR.FORBIDDEN, 'ผู้ตรวจสอบต้องไม่ใช่ผู้ผลิตผลงานเวอร์ชันนี้');
    if (news.status !== STATUS.MEDIA_REVIEW) fail_(ERR.INVALID_TRANSITION, 'ข่าวไม่อยู่ในขั้นตอนตรวจสอบสื่อ');
    if (task.current_version_id !== v.version_id || task.status !== 'SUBMITTED') fail_(ERR.CONFLICT, 'เวอร์ชันนี้ไม่ใช่เวอร์ชันที่รอตรวจสอบ');
    var fileId = Review_saveFeedbackFile_(news, p && p.feedback_file);
    var fullRemark = result === 'FAIL' ? ('ไม่ผ่าน: ' + chk.failed.join('; ') + (remark ? '\n' + remark : '')) : remark;
    Repo_update_('MEDIA_VERSIONS', v.version_id, { review_status: result === 'PASS' ? 'PASSED' : 'FAILED' });
    Repo_update_('MEDIA_TASKS', task.task_id, { status: result === 'PASS' ? 'PASSED' : 'REVISION' });
    var r = Repo_insert_('REVIEWS', {
      news_id: news.news_id, task_id: task.task_id, content_version_id: '', media_version_id: v.version_id, reviewer_id: user.user_id,
      checklist_json: JSON.stringify(chk.items), result: result, remark: fullRemark, reviewed_at: nowIso_(), review_type: 'MEDIA', feedback_file_id: fileId
    });
    Audit_log_(user.user_id, 'REVIEW_MEDIA', 'REVIEWS', r.review_id, '', '', { news_id: news.news_id, task: task.task_code, result: result });
    if (result === 'FAIL') {
      Notify_send_([task.assignee_id], news.news_id, 'REVISION_REQUIRED', 'สื่อต้องแก้ไข', task.task_code + ' ' + news.title + ' — ' + fullRemark);
    }
    var tasks = Repo_where_('MEDIA_TASKS', { news_id: news.news_id });
    var waiting = tasks.filter(function (t) { return t.status === 'SUBMITTED'; }).length;
    var failed = tasks.filter(function (t) { return t.status === 'REVISION'; });
    var newStatus = news.status;
    if (!waiting && failed.length) {
      newStatus = Workflow_apply_(user, news.news_id, STATUS.MEDIA_REVISION, {
        remark: 'สื่อที่ต้องแก้ไข: ' + failed.map(function (t) { return t.task_code; }).join(', '), taskId: task.task_id }).status;
    }
    return { result: result, task_status: result === 'PASS' ? 'PASSED' : 'REVISION', news_status: newStatus, all_passed: !waiting && !failed.length };
  });
}

/** Authorized download of a reviewer feedback file (staff on the news). */
function Review_feedbackFile_(user, reviewId) {
  var r = Repo_getById_('REVIEWS', reviewId);
  Authz_loadNewsForView_(user, r.news_id);
  if (!(Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, r.news_id))) fail_(ERR.FORBIDDEN);
  if (!r.feedback_file_id) fail_(ERR.NOT_FOUND);
  var data = Drive_readSmallFile_(r.feedback_file_id, 8 * 1024 * 1024);
  if (!data) fail_(ERR.VALIDATION, 'ไฟล์มีขนาดใหญ่เกินกว่าจะดาวน์โหลดผ่านระบบ');
  return data;
}
