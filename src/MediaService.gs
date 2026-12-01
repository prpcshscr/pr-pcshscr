/**
 * MediaService.gs — Media Production Center: media tasks, versioned uploads (never overwrite),
 * submission for review, authorized downloads/thumbnails, and the Media Library.
 *
 * Task status: PENDING → ASSIGNED → IN_PROGRESS → SUBMITTED → PASSED | REVISION → … → FINAL (after approval).
 * The news status follows the tasks: when every task is SUBMITTED/PASSED the news moves to MEDIA_REVIEW.
 */

var MEDIA_UPLOAD_NEWS_STATUSES = [STATUS.MEDIA_PRODUCTION, STATUS.MEDIA_REVISION];

function Media_typeOf_(task) {
  return Repo_findById_('MEDIA_TYPES', task.media_type_id) || {};
}

/** The user is the task's assigned creator (MEDIA_CREATOR role + active assignment on the task). */
function Media_isCreator_(user, task) {
  if (!Auth_hasRole_(user, ROLE.MEDIA_CREATOR) || task.assignee_id !== user.user_id) return false;
  return Repo_where_('ASSIGNMENTS', { task_id: task.task_id, assignee_id: user.user_id, status: 'ACTIVE' }).length > 0;
}

function Media_loadTask_(user, taskId) {
  var task = Repo_findById_('MEDIA_TASKS', taskId);
  if (!task) fail_(ERR.NOT_FOUND);
  var news = Authz_loadNewsForView_(user, task.news_id);
  return { task: task, news: news };
}

/**
 * Can the creator add a version now? Returns 'OK', or 'INVALIDATE' when the news is already approved
 * (a new file cancels the approval). Throws otherwise.
 */
function Media_uploadGate_(user, task, news) {
  if (!Media_isCreator_(user, task)) fail_(ERR.FORBIDDEN, 'เฉพาะผู้ผลิตสื่อที่ได้รับมอบหมายงานนี้เท่านั้น');
  // In production/revision a new version may replace a submitted one (it must be submitted again).
  if (MEDIA_UPLOAD_NEWS_STATUSES.indexOf(news.status) >= 0) return 'OK';
  if (news.status === STATUS.APPROVED || news.status === STATUS.SCHEDULED) return 'INVALIDATE';
  if (news.status === STATUS.MEDIA_REVIEW) fail_(ERR.FORBIDDEN, 'อยู่ระหว่างตรวจสอบสื่อ — รอผลการตรวจสอบก่อนอัปโหลดเวอร์ชันใหม่');
  fail_(ERR.FORBIDDEN, 'ยังไม่ถึงขั้นตอนผลิตสื่อ (สถานะ "' + STATUS_TH[news.status] + '")');
}

function Media_versionName_(news, task, version, ext) {
  var code = (Media_typeOf_(task).media_type_code || 'MEDIA').toUpperCase();
  var m = /-(M\d+)$/.exec(task.task_code || '');
  return (news.news_code || news.news_id) + '_' + (m ? m[1] : 'M00') + '_' + code + '_V' + padNumber_(version, 2) + (ext ? '.' + ext : '');
}

/**
 * Upload a new version. p: { task_id, note, file_name, mime_type, base64 } or { task_id, note, url } (Google Drive link for large files).
 */
function Media_upload_(user, p) {
  Authz_require_(user, PERM.MEDIA_UPLOAD);
  var bytes = null, ext = '', linkMeta = null, driveId = '';
  if (p.url) {
    driveId = Validation_driveUrl_(p.url);
    if (!driveId) fail_(ERR.VALIDATION, 'ลิงก์ต้องเป็นลิงก์ Google Drive ที่ถูกต้อง');
    try { var lf = DriveApp.getFileById(driveId); linkMeta = { name: lf.getName(), mime: lf.getMimeType(), size: lf.getSize() }; }
    catch (e) { fail_(ERR.VALIDATION, 'ระบบเปิดไฟล์จากลิงก์นี้ไม่ได้ กรุณาแชร์ไฟล์ให้บัญชีของระบบหรือภายในโรงเรียน'); }
  } else {
    var name = safeFileName_(p.file_name);
    ext = fileExtension_(name);
    var b64 = String(p.base64 || '');
    var err = Validation_file_(name, p.mime_type, Math.floor(b64.length * 3 / 4));
    if (err) fail_(ERR.VALIDATION, err);
    bytes = Utilities.base64Decode(b64);
    if (!Validation_magicMatches_(ext, bytes)) fail_(ERR.VALIDATION, 'เนื้อหาไฟล์ไม่ตรงกับประเภทไฟล์');
  }

  // Phase 1 (lock): gate + folder.
  var prep = withLock_(function () {
    var ctx = Media_loadTask_(user, p.task_id);
    Media_uploadGate_(user, ctx.task, ctx.news);
    var prodFolder = Drive_subfolder_(ctx.news, '04_PRODUCTION');
    var m = /-(M\d+)$/.exec(ctx.task.task_code || '');
    return { folderId: Drive_ensureChild_(prodFolder, m ? m[1] : 'M00').getId() };
  });

  // Phase 2 (no lock): create the file with a temporary name.
  var fileId = driveId;
  if (bytes) {
    fileId = DriveApp.getFolderById(prep.folderId).createFile(Utilities.newBlob(bytes, ALLOWED_MIME[ext], 'upload_' + uuid_() + '.' + ext)).getId();
  }

  // Phase 3 (lock): re-check, invalidate approval if needed, record the version, rename the file.
  var rec = withLock_(function () {
    var ctx = Media_loadTask_(user, p.task_id);
    var gate = Media_uploadGate_(user, ctx.task, ctx.news);
    if (gate === 'INVALIDATE') {
      Workflow_invalidateApproval_(ctx.news.news_id, STATUS.MEDIA_REVISION, 'อัปโหลดไฟล์สื่อใหม่หลังอนุมัติ (' + ctx.task.task_code + ') — ต้องตรวจสอบและอนุมัติใหม่');
    }
    var news = Repo_getById_('NEWS_REQUESTS', ctx.task.news_id);
    var prev = Repo_where_('MEDIA_VERSIONS', { task_id: ctx.task.task_id });
    var number = prev.reduce(function (m, v) { return Math.max(m, toNum_(v.version_number)); }, 0) + 1;
    var fileName = bytes ? Media_versionName_(news, ctx.task, number, ext) : safeFileName_(linkMeta.name);
    if (bytes) { try { DriveApp.getFileById(fileId).setName(fileName); } catch (e) { /* name is cosmetic */ } }
    var v = Repo_insert_('MEDIA_VERSIONS', {
      news_id: news.news_id, task_id: ctx.task.task_id, version_number: number, file_id: fileId, file_name: fileName,
      created_by: user.user_id, created_at: nowIso_(), review_status: 'DRAFT', approval_status: '', is_final: false,
      mime_type: bytes ? ALLOWED_MIME[ext] : linkMeta.mime, file_size: bytes ? bytes.length : linkMeta.size,
      note: cleanText_(p.note, 1000), external_url: bytes ? '' : 'https://drive.google.com/file/d/' + driveId + '/view', final_file_id: ''
    });
    Repo_update_('MEDIA_TASKS', ctx.task.task_id, { current_version_id: v.version_id, status: 'IN_PROGRESS' });
    Audit_log_(user.user_id, 'MEDIA_UPLOAD', 'MEDIA_VERSIONS', v.version_id, '', number, { news_id: news.news_id, task: ctx.task.task_code });
    return v;
  });
  return Media_versionPublic_(rec, true);
}

/** Creator sends the current version to review. When every task is ready the news moves to MEDIA_REVIEW. */
function Media_submitTask_(user, taskId) {
  return withLock_(function () {
    var ctx = Media_loadTask_(user, taskId);
    var task = ctx.task, news = ctx.news;
    if (!Media_isCreator_(user, task)) fail_(ERR.FORBIDDEN);
    if (MEDIA_UPLOAD_NEWS_STATUSES.indexOf(news.status) < 0) fail_(ERR.VALIDATION, 'ส่งตรวจสอบได้ในขั้นตอนผลิตสื่อ/แก้ไขสื่อเท่านั้น');
    if (!task.current_version_id) fail_(ERR.VALIDATION, 'กรุณาอัปโหลดผลงานก่อนส่งตรวจสอบ');
    var v = Repo_getById_('MEDIA_VERSIONS', task.current_version_id);
    if (v.review_status === 'PASSED') fail_(ERR.VALIDATION, 'เวอร์ชันนี้ผ่านการตรวจสอบแล้ว');
    Repo_update_('MEDIA_VERSIONS', v.version_id, { review_status: 'PENDING' });
    Repo_update_('MEDIA_TASKS', task.task_id, { status: 'SUBMITTED' });
    var all = Repo_where_('MEDIA_TASKS', { news_id: news.news_id });
    var ready = all.every(function (t) { return t.current_version_id && (t.status === 'SUBMITTED' || t.status === 'PASSED'); });
    var moved = false;
    if (ready) { Workflow_apply_(user, news.news_id, STATUS.MEDIA_REVIEW, { taskId: task.task_id }); moved = true; }
    return { task_status: 'SUBMITTED', news_moved_to_review: moved };
  });
}

function Media_versionPublic_(v, withReviews) {
  var users = Users_nameMap_();
  var out = {
    version_id: v.version_id, task_id: v.task_id, version_number: toNum_(v.version_number), file_name: v.file_name,
    mime_type: v.mime_type, file_size: toNum_(v.file_size), note: v.note, is_link: !!v.external_url, external_url: v.external_url,
    created_by_name: users[v.created_by] || '', created_at: v.created_at, review_status: v.review_status,
    approval_status: v.approval_status, is_final: toBool_(v.is_final), is_image: /^image\//.test(v.mime_type || '')
  };
  if (withReviews) {
    out.reviews = Repo_where_('REVIEWS', { media_version_id: v.version_id }).map(function (r) {
      return { reviewer_name: users[r.reviewer_id] || '', result: r.result, remark: r.remark, reviewed_at: r.reviewed_at,
        checklist: parseJson_(r.checklist_json, []), has_feedback_file: !!r.feedback_file_id, review_id: r.review_id };
    });
  }
  return out;
}

/** Tasks list: own tasks for creators; all visible tasks for coordinators/view-all. */
function Media_tasks_(user, query) {
  Authz_requireAny_(user, [PERM.MEDIA_UPLOAD, PERM.NEWS_VIEW_ALL]);
  var q = query || {};
  var all = Authz_can_(user, PERM.NEWS_VIEW_ALL) && q.scope === 'all';
  var typeNames = {}; Repo_all_('MEDIA_TYPES').forEach(function (m) { typeNames[m.media_type_id] = m.media_type_name; });
  var users = Users_nameMap_();
  var rows = Repo_all_('MEDIA_TASKS').filter(function (t) {
    if (!all && t.assignee_id !== user.user_id) return false;
    if (q.status && t.status !== q.status) return false;
    var n = Repo_findById_('NEWS_REQUESTS', t.news_id);
    return n && !toBool_(n.is_deleted) && ['CANCELLED', 'REJECTED'].indexOf(n.status) < 0;
  });
  var page = Repo_paginate_(rows, q.page, q.pageSize || 25, 'due_at', 'asc');
  page.items = page.items.map(function (t) {
    var n = Repo_findById_('NEWS_REQUESTS', t.news_id);
    return { task_id: t.task_id, task_code: t.task_code, media_type: typeNames[t.media_type_id] || '', status: t.status,
      status_th: MEDIA_TASK_STATUS_TH[t.status] || t.status, due_at: t.due_at, assignee_name: users[t.assignee_id] || '',
      news_id: n.news_id, news_title: n.title, news_status: n.status, news_status_th: STATUS_TH[n.status],
      overdue: t.due_at && new Date(t.due_at).getTime() < Date.now() && ['PASSED', 'FINAL'].indexOf(t.status) < 0 };
  });
  return page;
}

/** Task page: brief, versions with reviewer feedback, permissions. */
function Media_taskDetail_(user, taskId) {
  var ctx = Media_loadTask_(user, taskId);
  var task = ctx.task, news = ctx.news;
  var staff = Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, news.news_id);
  if (!staff) fail_(ERR.FORBIDDEN);
  var isCreator = Media_isCreator_(user, task);
  var canUpload = false;
  try { canUpload = isCreator && !!Media_uploadGate_(user, task, news); } catch (e) { canUpload = false; }
  var versions = Repo_where_('MEDIA_VERSIONS', { task_id: task.task_id })
    .sort(function (a, b) { return toNum_(b.version_number) - toNum_(a.version_number); })
    .map(function (v) { return Media_versionPublic_(v, true); });
  var saved = parseJson_(task.production_brief, null);
  return {
    task: { task_id: task.task_id, task_code: task.task_code, status: task.status, status_th: MEDIA_TASK_STATUS_TH[task.status] || task.status,
      due_at: task.due_at, current_version_id: task.current_version_id, media_type: Media_typeOf_(task).media_type_name || '',
      assignee_name: Users_nameMap_()[task.assignee_id] || '' },
    news: { news_id: news.news_id, news_code: news.news_code, title: news.title, status: news.status, status_th: STATUS_TH[news.status] },
    brief: saved || Content_defaultBrief_(news, task), brief_fields: BRIEF_FIELDS, brief_saved: !!saved,
    versions: versions,
    can_upload: canUpload,
    upload_invalidates_approval: canUpload && (news.status === STATUS.APPROVED || news.status === STATUS.SCHEDULED),
    can_submit: isCreator && MEDIA_UPLOAD_NEWS_STATUSES.indexOf(news.status) >= 0 && !!task.current_version_id && ['IN_PROGRESS', 'REVISION', 'ASSIGNED'].indexOf(task.status) >= 0,
    max_upload_mb: toNum_(Settings_get_('max_upload_mb'), 10)
  };
}

/**
 * Authorized download. The news owner (USER) may download FINAL files only; staff on the news may download any version.
 */
function Media_download_(user, versionId) {
  var v = Repo_getById_('MEDIA_VERSIONS', versionId);
  var news = Authz_loadNewsForView_(user, v.news_id);
  var staff = Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, news.news_id);
  if (!staff && !toBool_(v.is_final)) fail_(ERR.FORBIDDEN, 'ดาวน์โหลดได้เฉพาะผลงานฉบับ Final');
  Audit_log_(user.user_id, 'MEDIA_DOWNLOAD', 'MEDIA_VERSIONS', versionId, '', '', { news_id: news.news_id });
  if (v.external_url) return { url: v.external_url, name: v.file_name };
  var fileId = toBool_(v.is_final) && v.final_file_id ? v.final_file_id : v.file_id;
  var data = Drive_readSmallFile_(fileId, 8 * 1024 * 1024);
  if (!data) fail_(ERR.VALIDATION, 'ไฟล์มีขนาดใหญ่ กรุณาติดต่อเจ้าหน้าที่เพื่อขอสิทธิ์เข้าถึง');
  return data;
}

function Media_thumbnail_(user, versionId) {
  var v = Repo_getById_('MEDIA_VERSIONS', versionId);
  var news = Authz_loadNewsForView_(user, v.news_id);
  var staff = Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, news.news_id);
  if (!staff && !toBool_(v.is_final)) fail_(ERR.FORBIDDEN);
  return { version_id: versionId, src: v.external_url ? null : Drive_thumbnail_(v.file_id) };
}

/** Copy approved versions to 06_APPROVED with _FINAL names (idempotent). Runs outside the approval lock. */
function Media_copyFinals_(newsId) {
  var news = Repo_getById_('NEWS_REQUESTS', newsId);
  var finals = Repo_where_('MEDIA_VERSIONS', function (v) { return v.news_id === newsId && toBool_(v.is_final) && !v.final_file_id && !v.external_url; });
  if (!finals.length) return 0;
  var folder = Drive_subfolder_(news, '06_APPROVED');
  var copied = [];
  finals.forEach(function (v) {
    var task = Repo_findById_('MEDIA_TASKS', v.task_id);
    var name = Media_versionName_(news, task, 0, fileExtension_(v.file_name)).replace('_V00', '_FINAL');
    copied.push({ id: v.version_id, fileId: DriveApp.getFileById(v.file_id).makeCopy(name, folder).getId() });
  });
  withLock_(function () { copied.forEach(function (c) { Repo_update_('MEDIA_VERSIONS', c.id, { final_file_id: c.fileId }); }); });
  return copied.length;
}

function Media_copyFinalsJob_(payload) { Media_copyFinals_(payload.news_id); }

/** Media Library: final files. Users see their own news; staff with view-all see everything. */
function Media_library_(user, query) {
  var q = query || {};
  var all = Authz_can_(user, PERM.NEWS_VIEW_ALL);
  var typeNames = {}; Repo_all_('MEDIA_TYPES').forEach(function (m) { typeNames[m.media_type_id] = m.media_type_name; });
  var plat = {}; Repo_all_('PLATFORMS').forEach(function (p) { plat[p.platform_id] = p.platform_name; });
  var mine = {};
  if (!all) Repo_where_('ASSIGNMENTS', { assignee_id: user.user_id }).forEach(function (a) { if (a.status !== 'CANCELLED') mine[a.news_id] = true; });
  var rows = Repo_where_('MEDIA_VERSIONS', function (v) { return toBool_(v.is_final); }).map(function (v) {
    var n = Repo_findById_('NEWS_REQUESTS', v.news_id);
    var t = Repo_findById_('MEDIA_TASKS', v.task_id) || {};
    return { v: v, n: n, t: t };
  }).filter(function (x) {
    if (!x.n || toBool_(x.n.is_deleted)) return false;
    if (!all && x.n.owner_id !== user.user_id && !mine[x.n.news_id]) return false;
    if (q.fiscal_year && String(x.n.fiscal_year) !== String(q.fiscal_year)) return false;
    if (q.media_type_id && x.t.media_type_id !== q.media_type_id) return false;
    if (q.mine && x.n.owner_id !== user.user_id) return false;
    var s = cleanText_(q.search, 100).toLowerCase();
    if (s && (x.n.title + ' ' + x.n.news_code + ' ' + x.v.file_name).toLowerCase().indexOf(s) < 0) return false;
    return true;
  }).map(function (x) {
    return { version_id: x.v.version_id, file_name: x.v.file_name, is_image: /^image\//.test(x.v.mime_type || ''), is_link: !!x.v.external_url,
      media_type: typeNames[x.t.media_type_id] || '', task_code: x.t.task_code, news_id: x.n.news_id, news_code: x.n.news_code,
      title: x.n.title, fiscal_year: x.n.fiscal_year, created_at: x.v.created_at };
  });
  var page = Repo_paginate_(rows, q.page, q.pageSize || 24, 'created_at', 'desc');
  // Publication links only for the items on this page (indexed lookup).
  page.items.forEach(function (it) {
    it.links = Repo_where_('PUBLICATIONS', { news_id: it.news_id, status: 'PUBLISHED' }).filter(function (p) { return p.publication_url; })
      .map(function (p) { return { platform: plat[p.platform_id] || '', url: p.publication_url }; });
  });
  page.fiscal_years = Object.keys(rows.reduce(function (m, r) { m[r.fiscal_year] = 1; return m; }, {})).sort().reverse();
  return page;
}
