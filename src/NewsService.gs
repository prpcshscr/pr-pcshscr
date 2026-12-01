/**
 * NewsService.gs — news requests: drafts, submission, attachments, listing, detail, comments, survey.
 */

/** Fields the client may write on NEWS_REQUESTS (whitelist). Status/owner/codes are server-only. */
var NEWS_EDITABLE = ['department_id', 'category_id', 'title', 'short_title', 'news_type', 'coordinator_name', 'contact',
  'event_start_at', 'event_end_at', 'requested_publish_at', 'priority_requested', 'certified_accuracy', 'certified_rights'];

var DETAIL_EDITABLE = SCHEMA.NEWS_DETAILS.filter(function (c) {
  return ['detail_id', 'news_id', 'updated_at', 'row_version'].indexOf(c) < 0;
});

var OWNER_EDITABLE_STATUSES = [STATUS.DRAFT, STATUS.NEED_INFO];

function News_cleanPatch_(src, allowed) {
  var out = {};
  allowed.forEach(function (k) {
    if (!src || !Object.prototype.hasOwnProperty.call(src, k)) return;
    var v = src[k];
    if (/_json$/.test(k)) {
      var arr = Array.isArray(v) ? v : parseJson_(v, []);
      out[k] = JSON.stringify((Array.isArray(arr) ? arr : []).slice(0, 50).map(function (x) {
        return typeof x === 'object' && x ? { name: cleanText_(x.name, 200), position: cleanText_(x.position, 200) } : cleanText_(x, 200);
      }));
    } else if (k === 'certified_accuracy' || k === 'certified_rights') {
      out[k] = toBool_(v);
    } else {
      out[k] = cleanText_(v, 5000);
    }
  });
  if (out.priority_requested && !PRIORITY[out.priority_requested]) out.priority_requested = PRIORITY.NORMAL;
  if (out.news_type && !NEWS_TYPE[out.news_type]) out.news_type = NEWS_TYPE.POST_EVENT;
  if (out.event_mode && ['ONSITE', 'ONLINE', 'HYBRID'].indexOf(out.event_mode) < 0) out.event_mode = 'ONSITE';
  ['event_start_at', 'event_end_at', 'requested_publish_at'].forEach(function (d) {
    if (out[d] && !isIsoDate_(out[d])) fail_(ERR.VALIDATION, 'รูปแบบวันที่ไม่ถูกต้อง: ' + d);
  });
  return out;
}

function News_detailOf_(newsId) {
  return Repo_first_('NEWS_DETAILS', { news_id: newsId });
}

function News_categoryKind_(categoryId) {
  var c = Repo_findById_('NEWS_CATEGORIES', categoryId);
  return c ? (parseJson_(c.required_fields_json, {}).kind || 'EVENT') : 'EVENT';
}

function News_completeness_(news, detail) {
  var merged = Validation_merge_(news, detail);
  return Validation_completeness_(merged, News_categoryKind_(news.category_id), news.news_type);
}

/** Used by the workflow `submission` guard. */
function News_submissionErrors_(news) {
  return Validation_submissionErrors_(news, News_detailOf_(news.news_id) || {});
}

/**
 * Create or update a draft (also used for NEED_INFO edits).
 * payload: { news_id?, row_version?, idempotency_key?, request:{}, detail:{}, media:[{media_type_id, required_ratio, instructions}], platforms:[platform_id] }
 */
function News_saveDraft_(user, payload) {
  Authz_require_(user, PERM.NEWS_CREATE);
  var p = payload || {};
  var reqPatch = News_cleanPatch_(p.request, NEWS_EDITABLE);
  var detPatch = News_cleanPatch_(p.detail, DETAIL_EDITABLE);

  return withLock_(function () {
    var news;
    if (p.news_id) {
      news = Repo_findById_('NEWS_REQUESTS', p.news_id);
      if (!news || toBool_(news.is_deleted) || news.owner_id !== user.user_id) fail_(ERR.NOT_FOUND);
      if (OWNER_EDITABLE_STATUSES.indexOf(news.status) < 0) fail_(ERR.FORBIDDEN, 'ไม่สามารถแก้ไขข่าวในสถานะ "' + STATUS_TH[news.status] + '"');
      news = Repo_update_('NEWS_REQUESTS', news.news_id, reqPatch, p.row_version);
    } else {
      var key = cleanText_(p.idempotency_key, 100);
      if (key) {
        var existing = Repo_first_('NEWS_REQUESTS', { owner_id: user.user_id, idempotency_key: key });
        if (existing) {
          news = Repo_update_('NEWS_REQUESTS', existing.news_id, reqPatch);
        }
      }
      if (!news) {
        var rec = {};
        Object.keys(reqPatch).forEach(function (k) { rec[k] = reqPatch[k]; });
        rec.owner_id = user.user_id;
        rec.department_id = rec.department_id || user.department_id;
        rec.status = STATUS.DRAFT;
        rec.priority_requested = rec.priority_requested || PRIORITY.NORMAL;
        rec.news_type = rec.news_type || NEWS_TYPE.POST_EVENT;
        rec.idempotency_key = key;
        rec.is_deleted = false;
        news = Repo_insert_('NEWS_REQUESTS', rec);
        Audit_log_(user.user_id, 'NEWS_CREATE_DRAFT', 'NEWS_REQUESTS', news.news_id, '', 1, {});
      }
    }

    var detail = News_detailOf_(news.news_id);
    if (detail) {
      if (Object.keys(detPatch).length) detail = Repo_update_('NEWS_DETAILS', detail.detail_id, detPatch);
    } else {
      detPatch.news_id = news.news_id;
      detail = Repo_insert_('NEWS_DETAILS', detPatch);
    }

    if (Array.isArray(p.media)) News_replaceMediaRequests_(news.news_id, p.media);
    if (Array.isArray(p.platforms)) News_replacePlatformRequests_(news.news_id, p.platforms, news.requested_publish_at);

    var comp = News_completeness_(news, detail);
    if (String(news.completeness_score) !== String(comp.score)) {
      news = Repo_update_('NEWS_REQUESTS', news.news_id, { completeness_score: comp.score });
    }
    return { news_id: news.news_id, row_version: toNum_(news.row_version), status: news.status, completeness: comp };
  });
}

function News_replaceMediaRequests_(newsId, media) {
  var validTypes = {};
  Repo_all_('MEDIA_TYPES').forEach(function (m) { if (toBool_(m.is_active)) validTypes[m.media_type_id] = m; });
  var existing = Repo_where_('NEWS_MEDIA_REQUESTS', { news_id: newsId });
  var byType = {};
  existing.forEach(function (e) { byType[e.media_type_id] = e; });
  var wanted = {};
  media.slice(0, 20).forEach(function (m) {
    var id = typeof m === 'string' ? m : m && m.media_type_id;
    if (!validTypes[id]) return;
    wanted[id] = true;
    var fields = { required_ratio: cleanText_(m.required_ratio || validTypes[id].default_ratio, 50), instructions: cleanText_(m.instructions, 1000) };
    if (byType[id]) {
      var row = byType[id];
      row.required_ratio = fields.required_ratio; row.instructions = fields.instructions;
      Db_writeRows_('NEWS_MEDIA_REQUESTS', [row]);
    } else {
      Repo_insert_('NEWS_MEDIA_REQUESTS', { news_id: newsId, media_type_id: id, required_ratio: fields.required_ratio, instructions: fields.instructions });
    }
  });
  // Removing a request = clear its row (media requests are only editable before receipt; no history needed).
  var toRemove = existing.filter(function (e) { return !wanted[e.media_type_id]; });
  toRemove.forEach(function (r) { Object.keys(r).forEach(function (k) { r[k] = ''; }); });
  if (toRemove.length) Db_writeRows_('NEWS_MEDIA_REQUESTS', toRemove);
}

function News_replacePlatformRequests_(newsId, platforms, publishAt) {
  var valid = {};
  Repo_all_('PLATFORMS').forEach(function (p) { if (toBool_(p.is_active)) valid[p.platform_id] = true; });
  var existing = Repo_where_('NEWS_PLATFORM_REQUESTS', { news_id: newsId });
  var have = {};
  existing.forEach(function (e) { have[e.platform_id] = e; });
  var wanted = {};
  platforms.slice(0, 20).forEach(function (pid) {
    if (!valid[pid]) return;
    wanted[pid] = true;
    if (!have[pid]) Repo_insert_('NEWS_PLATFORM_REQUESTS', { news_id: newsId, platform_id: pid, requested_publish_at: publishAt || '', status: 'REQUESTED' });
  });
  var toRemove = existing.filter(function (e) { return !wanted[e.platform_id]; });
  toRemove.forEach(function (r) { Object.keys(r).forEach(function (k) { r[k] = ''; }); });
  if (toRemove.length) Db_writeRows_('NEWS_PLATFORM_REQUESTS', toRemove);
}

/** Allocate the next news number for a fiscal year. MUST be called inside withLock_(). Numbers are never reused. */
function News_nextNumber_(fiscalYear) {
  var key = 'NEWS:' + fiscalYear;
  var row = Repo_findById_('RUNNING_NUMBERS', key);
  var next;
  if (row) {
    next = toNum_(row.current_number) + 1;
    row.current_number = next; row.updated_at = nowIso_();
    Db_writeRows_('RUNNING_NUMBERS', [row]);
  } else {
    next = 1;
    Repo_insert_('RUNNING_NUMBERS', { counter_key: key, fiscal_year: fiscalYear, current_number: 1, updated_at: nowIso_() });
  }
  return next;
}

/** Submit (or resubmit after NEED_INFO). Idempotent per idempotency_key. */
function News_submit_(user, newsId, rowVersion, idempotencyKey) {
  var key = cleanText_(idempotencyKey, 100);
  if (!key) fail_(ERR.VALIDATION, 'ไม่พบรหัสป้องกันการส่งซ้ำ');
  var result = withLock_(function () {
    var prior = Repo_first_('REQUEST_LOGS', { idempotency_key: key, actor_id: user.user_id, operation: 'NEWS_SUBMIT' });
    if (prior && prior.status === 'DONE') return parseJson_(prior.result_reference, {});

    var news = Repo_findById_('NEWS_REQUESTS', newsId);
    if (!news || toBool_(news.is_deleted) || news.owner_id !== user.user_id) fail_(ERR.NOT_FOUND);
    if (rowVersion !== undefined && rowVersion !== null && toNum_(rowVersion) !== toNum_(news.row_version)) fail_(ERR.CONFLICT);

    var firstSubmit = news.status === STATUS.DRAFT;
    if (firstSubmit && !news.news_code) {
      var now = new Date();
      var fy = fiscalYearBE_(now);
      var seq = News_nextNumber_(fy);
      news = Repo_update_('NEWS_REQUESTS', newsId, {
        news_code: newsCode_(fy, seq), fiscal_year: fy,
        academic_year: academicYearBE_(now, Settings_get_('academic_year_start_month'))
      });
    }
    var comp = News_completeness_(news, News_detailOf_(newsId));
    news = Workflow_apply_(user, newsId, STATUS.SUBMITTED, { extraPatch: { completeness_score: comp.score } });

    var res = { news_id: newsId, news_code: news.news_code, status: news.status, completeness: comp.score };
    Repo_insert_('REQUEST_LOGS', {
      request_id: currentRequestId_(), idempotency_key: key, actor_id: user.user_id, operation: 'NEWS_SUBMIT',
      entity_id: newsId, status: 'DONE', result_reference: JSON.stringify(res)
    });
    return res;
  });

  // Drive work after the state is committed. Failures are queued for repair (reconciliation).
  try {
    withLock_(function () {
      var n = Repo_getById_('NEWS_REQUESTS', newsId);
      Drive_finalizeNewsFolder_(n);
      Drive_applyNamingConvention_(n);
    });
  } catch (e) {
    Queue_enqueue_('FINALIZE_FOLDER', newsId, { news_id: newsId }, 'FINALIZE_FOLDER:' + newsId);
  }
  return result;
}

/** Queue job: repair folder move/rename after a failed submission side effect. */
function News_finalizeFolderJob_(payload) {
  withLock_(function () {
    var n = Repo_getById_('NEWS_REQUESTS', payload.news_id);
    if (!n.news_code) return;
    Drive_finalizeNewsFolder_(n);
    Drive_applyNamingConvention_(n);
  });
};

/** Owner can edit attachments only while DRAFT/NEED_INFO. */
function News_loadOwnEditable_(user, newsId) {
  var news = Repo_findById_('NEWS_REQUESTS', newsId);
  if (!news || toBool_(news.is_deleted) || news.owner_id !== user.user_id) fail_(ERR.NOT_FOUND);
  if (OWNER_EDITABLE_STATUSES.indexOf(news.status) < 0) fail_(ERR.FORBIDDEN, 'ไม่สามารถแก้ไขไฟล์แนบในสถานะนี้');
  return news;
}

/** Upload one file (base64). Large files must use a Drive link instead. */
function News_uploadAttachment_(user, p) {
  var name = safeFileName_(p.file_name);
  var ext = fileExtension_(name);
  var b64 = String(p.base64 || '');
  var approxSize = Math.floor(b64.length * 3 / 4);
  var err = Validation_file_(name, p.mime_type, approxSize);
  if (err) fail_(ERR.VALIDATION, err);
  var bytes = Utilities.base64Decode(b64);
  if (!Validation_magicMatches_(ext, bytes)) fail_(ERR.VALIDATION, 'เนื้อหาไฟล์ไม่ตรงกับประเภทไฟล์ ' + name);

  var folderId = withLock_(function () {
    var news = News_loadOwnEditable_(user, p.news_id);
    var sub = ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp' || ext === 'mp4' ? '01_ORIGINAL' : '02_DOCUMENTS';
    return Drive_subfolder_(news, sub).getId();
  });
  var file = DriveApp.getFolderById(folderId).createFile(Utilities.newBlob(bytes, ALLOWED_MIME[ext], name));

  return withLock_(function () {
    var news = News_loadOwnEditable_(user, p.news_id);
    var rec = Repo_insert_('ATTACHMENTS', {
      news_id: news.news_id, task_id: '', file_id: file.getId(), folder_id: folderId, file_name: name,
      mime_type: ALLOWED_MIME[ext], file_size: bytes.length, asset_type: 'ORIGINAL',
      description: cleanText_(p.description, 500), is_primary: false, uploaded_by: user.user_id,
      uploaded_at: nowIso_(), is_deleted: false, external_url: ''
    });
    Audit_log_(user.user_id, 'ATTACHMENT_UPLOAD', 'ATTACHMENTS', rec.attachment_id, '', 1, { news_id: news.news_id, size: bytes.length });
    return Repo_public_(rec);
  });
}

/** Attach a Google Drive link (for large files). The system account must be able to open it. */
function News_addDriveLink_(user, p) {
  var fileId = Validation_driveUrl_(p.url);
  if (!fileId) fail_(ERR.VALIDATION, 'ลิงก์ต้องเป็นลิงก์ Google Drive ที่ถูกต้อง');
  var meta;
  try {
    var f = DriveApp.getFileById(fileId);
    meta = { name: f.getName(), mime: f.getMimeType(), size: f.getSize() };
  } catch (e) {
    fail_(ERR.VALIDATION, 'ระบบไม่สามารถเปิดไฟล์จากลิงก์นี้ได้ กรุณาแชร์ไฟล์ให้บัญชีของระบบหรือภายในโรงเรียน');
  }
  return withLock_(function () {
    var news = News_loadOwnEditable_(user, p.news_id);
    var rec = Repo_insert_('ATTACHMENTS', {
      news_id: news.news_id, task_id: '', file_id: fileId, folder_id: '', file_name: safeFileName_(meta.name),
      mime_type: meta.mime, file_size: meta.size, asset_type: 'ORIGINAL_LINK', description: cleanText_(p.description, 500),
      is_primary: false, uploaded_by: user.user_id, uploaded_at: nowIso_(), is_deleted: false,
      external_url: 'https://drive.google.com/file/d/' + fileId + '/view'
    });
    return Repo_public_(rec);
  });
}

function News_updateAttachment_(user, p) {
  return withLock_(function () {
    var att = Repo_getById_('ATTACHMENTS', p.attachment_id);
    var news = News_loadOwnEditable_(user, att.news_id);
    if (p.is_primary) {
      var others = Repo_where_('ATTACHMENTS', function (a) { return a.news_id === news.news_id && toBool_(a.is_primary); });
      others.forEach(function (o) { o.is_primary = false; });
      if (others.length) Db_writeRows_('ATTACHMENTS', others);
    }
    var patch = {};
    if (p.description !== undefined) patch.description = cleanText_(p.description, 500);
    if (p.is_primary !== undefined) patch.is_primary = toBool_(p.is_primary);
    return Repo_public_(Repo_update_('ATTACHMENTS', att.attachment_id, patch));
  });
}

function News_deleteAttachment_(user, attachmentId) {
  var fileId = withLock_(function () {
    var att = Repo_getById_('ATTACHMENTS', attachmentId);
    News_loadOwnEditable_(user, att.news_id);
    if (att.uploaded_by !== user.user_id) fail_(ERR.FORBIDDEN);
    Repo_update_('ATTACHMENTS', attachmentId, { is_deleted: true });
    Audit_log_(user.user_id, 'ATTACHMENT_DELETE', 'ATTACHMENTS', attachmentId, '', '', {});
    return att.asset_type === 'ORIGINAL' ? att.file_id : '';
  });
  if (fileId) { try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e) { /* recoverable from trash */ } }
  return { deleted: true };
}

/** Authorized small-file download (base64). */
function News_downloadAttachment_(user, attachmentId) {
  var att = Repo_getById_('ATTACHMENTS', attachmentId);
  Authz_loadNewsForView_(user, att.news_id);
  if (att.external_url) return { url: att.external_url, name: att.file_name };
  var data = Drive_readSmallFile_(att.file_id, 8 * 1024 * 1024);
  if (!data) fail_(ERR.VALIDATION, 'ไฟล์มีขนาดใหญ่ กรุณาติดต่อเจ้าหน้าที่เพื่อขอสิทธิ์เข้าถึง');
  Audit_log_(user.user_id, 'ATTACHMENT_DOWNLOAD', 'ATTACHMENTS', attachmentId, '', '', {});
  return data;
}

/** List view row mapping. */
function News_listRow_(n, cats) {
  return {
    news_id: n.news_id, news_code: n.news_code, title: n.title, short_title: n.short_title,
    category: cats[n.category_id] || '', status: n.status, status_th: STATUS_TH[n.status],
    priority: n.priority_confirmed || n.priority_requested, submitted_at: n.submitted_at,
    requested_publish_at: n.requested_publish_at, updated_at: n.updated_at, due_at: n.due_at,
    completeness_score: toNum_(n.completeness_score), progress: STATUS_PROGRESS[n.status] || 0,
    sla_state: SLA_state_(n), owner_id: n.owner_id, department_id: n.department_id, row_version: toNum_(n.row_version)
  };
}

function News_categoryNames_() {
  var cats = {};
  Repo_all_('NEWS_CATEGORIES').forEach(function (c) { cats[c.category_id] = c.category_name; });
  return cats;
}

function News_applyQuery_(rows, q) {
  var search = cleanText_(q.search, 100).toLowerCase();
  return rows.filter(function (n) {
    if (q.status && (Array.isArray(q.status) ? q.status.indexOf(n.status) < 0 : n.status !== q.status)) return false;
    if (q.category_id && n.category_id !== q.category_id) return false;
    if (q.department_id && n.department_id !== q.department_id) return false;
    if (q.priority && (n.priority_confirmed || n.priority_requested) !== q.priority) return false;
    if (q.fiscal_year && String(n.fiscal_year) !== String(q.fiscal_year)) return false;
    if (search && (String(n.title) + ' ' + String(n.news_code) + ' ' + String(n.short_title)).toLowerCase().indexOf(search) < 0) return false;
    return true;
  });
}

var SORTABLE_ = ['submitted_at', 'requested_publish_at', 'updated_at', 'created_at', 'news_code', 'due_at', 'title'];

function News_listMine_(user, query) {
  var q = query || {};
  var rows = News_applyQuery_(Repo_where_('NEWS_REQUESTS', { owner_id: user.user_id }), q);
  var sortKey = SORTABLE_.indexOf(q.sortKey) >= 0 ? q.sortKey : 'updated_at';
  var page = Repo_paginate_(rows, q.page, q.pageSize, sortKey, q.sortDir);
  var cats = News_categoryNames_();
  page.items = page.items.map(function (n) { return News_listRow_(n, cats); });
  return page;
}

/** Non-draft news rows a staff member may see (all, or only assigned). */
function News_visibleForStaff_(user) {
  Authz_requireAny_(user, [PERM.NEWS_VIEW_ALL, PERM.NEWS_VIEW_ASSIGNED]);
  var all = Authz_can_(user, PERM.NEWS_VIEW_ALL);
  var assigned = {};
  if (!all) Repo_where_('ASSIGNMENTS', { assignee_id: user.user_id }).forEach(function (a) { if (a.status !== 'CANCELLED') assigned[a.news_id] = true; });
  return Repo_all_('NEWS_REQUESTS').filter(function (n) {
    return n.status !== STATUS.DRAFT && (all || assigned[n.news_id]);
  });
}

/** Admin list (inbox / all news) — only what the user may see. */
function News_listAdmin_(user, query) {
  var q = query || {};
  var rows = News_applyQuery_(News_visibleForStaff_(user), q);
  if (q.overdueOnly) rows = rows.filter(function (n) { return SLA_state_(n) === 'OVERDUE'; });
  var sortKey = SORTABLE_.indexOf(q.sortKey) >= 0 ? q.sortKey : 'submitted_at';
  var page = Repo_paginate_(rows, q.page, q.pageSize, sortKey, q.sortDir);
  var cats = News_categoryNames_();
  var users = Users_nameMap_();
  page.items = page.items.map(function (n) {
    var r = News_listRow_(n, cats);
    r.owner_name = users[n.owner_id] || '';
    return r;
  });
  return page;
}

function Users_nameMap_() {
  var m = {};
  Repo_all_('USERS').forEach(function (u) { m[u.user_id] = u.full_name; });
  return m;
}

/** Full detail for the tracking page. Visibility of internal data depends on the viewer. */
function News_getDetail_(user, newsId) {
  var news = Authz_loadNewsForView_(user, newsId);
  var detail = News_detailOf_(newsId) || {};
  var staff = Auth_isStaff_(user) && (Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, newsId));
  var users = Users_nameMap_();
  var history = Repo_where_('STATUS_HISTORY', { news_id: newsId })
    .sort(function (a, b) { return a.timestamp < b.timestamp ? -1 : 1; })
    .map(function (h) {
      return { previous_status: h.previous_status, new_status: h.new_status, status_th: STATUS_TH[h.new_status],
        actor_name: staff || h.actor_id === user.user_id ? (users[h.actor_id] || (h.actor_id === 'SYSTEM' ? 'ระบบ' : '')) : 'เจ้าหน้าที่',
        actor_role: staff ? h.actor_role : '', remark: h.remark, timestamp: h.timestamp };
    });
  var comments = Repo_where_('COMMENTS', { news_id: newsId })
    .filter(function (c) { return staff || c.visibility === 'PUBLIC'; })
    .sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; })
    .map(function (c) { return { comment_id: c.comment_id, author_name: users[c.author_id] || '', is_mine: c.author_id === user.user_id, text: c.comment_text, visibility: c.visibility, created_at: c.created_at }; });
  var attachments = Repo_where_('ATTACHMENTS', { news_id: newsId }).map(function (a) { return Repo_public_(a, ['folder_id', 'file_id']); });
  var mediaTypes = {}; Repo_all_('MEDIA_TYPES').forEach(function (m) { mediaTypes[m.media_type_id] = m.media_type_name; });
  var platforms = {}; Repo_all_('PLATFORMS').forEach(function (p) { platforms[p.platform_id] = p.platform_name; });
  var assignments = Repo_where_('ASSIGNMENTS', function (a) { return a.news_id === newsId && a.status !== 'CANCELLED'; })
    .map(function (a) { return { assignment_id: a.assignment_id, role: a.assigned_role, role_th: ROLE_NAMES_TH[a.assigned_role], assignee_id: staff ? a.assignee_id : '', assignee_name: users[a.assignee_id] || '', due_at: a.due_at, status: a.status, task_id: a.task_id }; });
  var tasks = Repo_where_('MEDIA_TASKS', { news_id: newsId }).map(function (t) {
    return { task_id: t.task_id, task_code: t.task_code, media_type: mediaTypes[t.media_type_id] || '', status: t.status, due_at: t.due_at, assignee_name: users[t.assignee_id] || '' };
  });
  var publications = Repo_where_('PUBLICATIONS', function (p) { return p.news_id === newsId && p.status === 'PUBLISHED'; })
    .map(function (p) { return { platform: platforms[p.platform_id] || '', url: p.publication_url, published_at: p.published_at }; });
  var survey = Repo_first_('SATISFACTION_SURVEYS', { news_id: newsId, user_id: user.user_id });

  return {
    news: Repo_public_(news, ['idempotency_key']),
    detail: Repo_public_(detail),
    status_th: STATUS_TH[news.status],
    progress: STATUS_PROGRESS[news.status] || 0,
    sla_state: SLA_state_(news),
    owner_name: users[news.owner_id] || '',
    is_owner: news.owner_id === user.user_id,
    can_edit: news.owner_id === user.user_id && OWNER_EDITABLE_STATUSES.indexOf(news.status) >= 0,
    completeness: News_completeness_(news, detail),
    media_requests: Repo_where_('NEWS_MEDIA_REQUESTS', { news_id: newsId }).map(function (m) { return { media_type_id: m.media_type_id, media_type: mediaTypes[m.media_type_id] || '', required_ratio: m.required_ratio, instructions: m.instructions }; }),
    platform_requests: Repo_where_('NEWS_PLATFORM_REQUESTS', { news_id: newsId }).map(function (p) { return { platform_id: p.platform_id, platform: platforms[p.platform_id] || '', status: p.status }; }),
    attachments: attachments,
    history: history,
    comments: comments,
    assignments: assignments,
    media_tasks: tasks,
    publications: publications,
    allowed_next: Workflow_allowedNext_(user, news).filter(function (t) { return t.status !== STATUS.SUBMITTED; }),
    can_submit: news.owner_id === user.user_id && OWNER_EDITABLE_STATUSES.indexOf(news.status) >= 0,
    final_media: Repo_where_('MEDIA_VERSIONS', function (v) { return v.news_id === newsId && toBool_(v.is_final); })
      .map(function (v) { return Media_versionPublic_(v, false); }),
    survey_done: !!survey,
    can_survey: news.owner_id === user.user_id && news.status === STATUS.COMPLETED && !survey
  };
}

/** Generic status change (kanban, inbox buttons). The state machine enforces every rule. */
function News_transition_(user, newsId, toStatus, remark, rowVersion) {
  if (!STATUS[toStatus]) fail_(ERR.VALIDATION);
  if (toStatus === STATUS.SUBMITTED) fail_(ERR.INVALID_TRANSITION, 'กรุณาใช้ปุ่มส่งข่าว');
  return withLock_(function () {
    var updated = Workflow_apply_(user, newsId, toStatus, { remark: remark, expectedVersion: rowVersion });
    if (toStatus === STATUS.RECEIVED) Assignment_ensureMediaTasks_(updated);
    return { news_id: newsId, status: updated.status, row_version: toNum_(updated.row_version) };
  });
}

function News_addComment_(user, newsId, text, visibility) {
  var body = cleanText_(text, 2000);
  if (!body) fail_(ERR.VALIDATION, 'กรุณาพิมพ์ข้อความ');
  return withLock_(function () {
    var news = Authz_loadNewsForView_(user, newsId);
    var isStaffOnNews = Auth_isStaff_(user) && (Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, newsId));
    var vis = visibility === 'INTERNAL' && isStaffOnNews ? 'INTERNAL' : 'PUBLIC';
    var c = Repo_insert_('COMMENTS', { news_id: newsId, task_id: '', author_id: user.user_id, comment_text: body, visibility: vis, is_deleted: false });
    var recipients = news.owner_id === user.user_id
      ? Notify_assignees_(newsId, ROLE.PR_COORDINATOR).concat(Notify_usersWithRole_(ROLE.PR_COORDINATOR))
      : (vis === 'PUBLIC' ? [news.owner_id] : []);
    Notify_send_(recipients, newsId, 'COMMENT', 'มีข้อความใหม่', (news.news_code || '') + ' ' + news.title);
    return { comment_id: c.comment_id };
  });
}

function News_userDashboard_(user) {
  var mine = Repo_where_('NEWS_REQUESTS', { owner_id: user.user_id });
  var count = function (pred) { return mine.filter(pred).length; };
  var inProgress = ['RECEIVED', 'ASSIGNED', 'CONTENT_PROCESSING', 'CONTENT_REVIEW', 'CONTENT_REVISION', 'CONTENT_APPROVED',
    'MEDIA_PRODUCTION', 'MEDIA_REVIEW', 'MEDIA_REVISION', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'PARTIALLY_PUBLISHED'];
  var cats = News_categoryNames_();
  var recent = mine.slice().sort(function (a, b) { return a.updated_at < b.updated_at ? 1 : -1; }).slice(0, 5)
    .map(function (n) { return News_listRow_(n, cats); });
  var notes = Notify_listMine_(user, { page: 1, pageSize: 5 });
  return {
    counts: {
      total: mine.length,
      draft: count(function (n) { return n.status === 'DRAFT'; }),
      submitted: count(function (n) { return n.status === 'SUBMITTED'; }),
      in_progress: count(function (n) { return inProgress.indexOf(n.status) >= 0; }),
      need_info: count(function (n) { return n.status === 'NEED_INFO'; }),
      published: count(function (n) { return n.status === 'PUBLISHED'; }),
      completed: count(function (n) { return n.status === 'COMPLETED'; })
    },
    recent: recent,
    notifications: notes.items,
    unread: notes.unread
  };
}

function News_submitSurvey_(user, newsId, s) {
  var scores = ['speed_score', 'accuracy_score', 'media_quality_score', 'coordination_score', 'overall_score'];
  scores.forEach(function (k) {
    var v = toNum_(s[k], 0);
    if (v < 1 || v > 5 || Math.floor(v) !== v) fail_(ERR.VALIDATION, 'คะแนนต้องอยู่ระหว่าง 1–5');
  });
  return withLock_(function () {
    var news = Repo_findById_('NEWS_REQUESTS', newsId);
    if (!news || news.owner_id !== user.user_id) fail_(ERR.NOT_FOUND);
    if (news.status !== STATUS.COMPLETED) fail_(ERR.VALIDATION, 'ประเมินได้หลังปิดงานเท่านั้น');
    if (Repo_first_('SATISFACTION_SURVEYS', { news_id: newsId, user_id: user.user_id })) fail_(ERR.VALIDATION, 'คุณประเมินข่าวนี้แล้ว');
    var rec = { news_id: newsId, user_id: user.user_id, suggestion: cleanText_(s.suggestion, 2000) };
    scores.forEach(function (k) { rec[k] = toNum_(s[k]); });
    Repo_insert_('SATISFACTION_SURVEYS', rec);
    return { saved: true };
  });
}

/** Reference data for forms (small tables only). */
function News_lookups_() {
  var active = function (t, map) { return Repo_all_(t).filter(function (r) { return r.is_active === '' || toBool_(r.is_active); }).map(map); };
  return {
    categories: active('NEWS_CATEGORIES', function (c) { return { id: c.category_id, name: c.category_name, kind: parseJson_(c.required_fields_json, {}).kind || 'EVENT' }; }),
    departments: active('DEPARTMENTS', function (d) { return { id: d.department_id, name: d.department_name, type: d.department_type }; }),
    media_types: active('MEDIA_TYPES', function (m) { return { id: m.media_type_id, name: m.media_type_name, ratio: m.default_ratio }; }),
    platforms: active('PLATFORMS', function (p) { return { id: p.platform_id, name: p.platform_name }; }),
    priorities: Object.keys(PRIORITY).map(function (k) { return { id: k, name: PRIORITY_TH[k] }; }),
    statuses: Object.keys(STATUS).map(function (k) { return { id: k, name: STATUS_TH[k] }; }),
    max_upload_mb: toNum_(Settings_get_('max_upload_mb'), 10),
    allowed_extensions: String(Settings_get_('allowed_extensions') || '').split(',')
  };
}
