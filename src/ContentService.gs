/**
 * ContentService.gs — AI Workspace backend: content versions (AI or manual), history, review submission,
 * and Production Briefs for media tasks.
 *
 * Every save creates a NEW row in AI_CONTENTS (never overwrites). Statuses:
 *   DRAFT (latest, editable) → SUPERSEDED (replaced by a newer version) / SUBMITTED (sent to review).
 * AI output is stored as a DRAFT that a human must review; AI never changes the news status.
 */

var CONTENT_EDIT_STATUSES = [STATUS.CONTENT_PROCESSING, STATUS.CONTENT_REVISION];
var CONTENT_INVALIDATE_STATUSES = [STATUS.APPROVED, STATUS.SCHEDULED];

/* ---------------- Schema validation / normalisation ---------------- */

function Content_normalizeField_(f, v, errors, path) {
  var label = path || f.label;
  var str = function (x, max) { return cleanText_(x === null || x === undefined ? '' : (typeof x === 'object' ? JSON.stringify(x) : x), max); };
  if (f.kind === 'text') return str(v, 2000);
  if (f.kind === 'textarea') return str(v, 20000);
  if (f.kind === 'number') {
    var n = Number(v);
    if (v === '' || v === null || v === undefined || isNaN(n)) { errors.push(label + ' ต้องเป็นตัวเลข'); return null; }
    if ((f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max)) { errors.push(label + ' อยู่นอกช่วงที่กำหนด'); return null; }
    return Math.round(n);
  }
  if (f.kind === 'list') {
    var arr = Array.isArray(v) ? v : (v === undefined || v === null || v === '' ? [] : String(v).split('\n'));
    arr = arr.map(function (x) { return str(x, 1000); }).filter(function (x) { return x; });
    if (f.hashtags) arr = Content_fixHashtags_(arr);
    if (f.max && arr.length > f.max) arr = arr.slice(0, f.max);
    if (f.min && arr.length < f.min && (f.required || arr.length)) errors.push(label + ' ต้องมีอย่างน้อย ' + f.min + ' รายการ');
    return arr;
  }
  if (f.kind === 'objlist') {
    var list = Array.isArray(v) ? v : [];
    list = list.filter(function (o) { return o && typeof o === 'object'; }).slice(0, f.max || 50).map(function (o, i) {
      var item = {};
      f.items.forEach(function (sub) { item[sub.key] = Content_normalizeField_(sub, o[sub.key], errors, f.label + ' #' + (i + 1) + ' ' + sub.label); });
      return item;
    });
    if (f.min && list.length < f.min) errors.push(f.label + ' ต้องมีอย่างน้อย ' + f.min + ' รายการ');
    return list;
  }
  return str(v, 2000);
}

function Content_fixHashtags_(arr) {
  var tags = arr.map(function (t) { var s = String(t).replace(/\s+/g, ''); return s.charAt(0) === '#' ? s : '#' + s; })
    .filter(function (t) { return t.length > 1; });
  REQUIRED_HASHTAGS.slice().reverse().forEach(function (h) { if (tags.indexOf(h) < 0) tags.unshift(h); });
  var seen = {};
  return tags.filter(function (t) { if (seen[t]) return false; seen[t] = true; return true; });
}

/** Returns {data, errors}. Unknown keys are dropped. */
function Content_normalize_(type, obj) {
  var def = CONTENT_TYPES[type];
  if (!def) fail_(ERR.VALIDATION, 'ไม่รู้จักประเภทเนื้อหา');
  var errors = [];
  var data = {};
  def.fields.forEach(function (f) {
    var v = Content_normalizeField_(f, (obj || {})[f.key], errors);
    var empty = v === '' || v === null || (Array.isArray(v) && !v.length);
    if (f.required && empty) errors.push('ขาด: ' + f.label);
    data[f.key] = v;
  });
  return { data: data, errors: errors };
}

/* ---------------- Storage ---------------- */

function Content_versions_(newsId, type) {
  return Repo_where_('AI_CONTENTS', function (c) { return c.news_id === newsId && c.content_type === type; })
    .sort(function (a, b) { return toNum_(b.content_version) - toNum_(a.content_version); });
}

function Content_latest_(newsId, type) {
  var v = Content_versions_(newsId, type);
  return v.length ? v[0] : null;
}

function Content_readData_(row) {
  if (!row) return null;
  if (row.content_file_id) {
    try { return parseJson_(DriveApp.getFileById(row.content_file_id).getBlob().getDataAsString(), {}); }
    catch (e) { return {}; }
  }
  return parseJson_(row.content_text, {});
}

function Content_public_(row) {
  if (!row) return null;
  return {
    content_id: row.content_id, content_type: row.content_type, content_version: toNum_(row.content_version),
    status: row.status, source: row.source, model: row.model, prompt_version: row.prompt_version,
    input_version: row.input_version, created_by_name: (Users_nameMap_()[row.created_by] || ''), created_at: row.created_at,
    warnings: parseJson_(row.warnings_json, []), data: Content_readData_(row)
  };
}

function Content_inputVersion_(news, detail) {
  return toNum_(news.row_version) + '.' + toNum_((detail || {}).row_version);
}

/** Store a new version. MUST be called inside withLock_(). */
function Content_store_(user, news, type, data, meta) {
  var prev = Content_versions_(news.news_id, type);
  var version = prev.length ? toNum_(prev[0].content_version) + 1 : 1;
  var drafts = prev.filter(function (p) { return p.status === 'DRAFT'; });
  drafts.forEach(function (p) { p.status = 'SUPERSEDED'; p.updated_at = nowIso_(); });
  if (drafts.length) Db_writeRows_('AI_CONTENTS', drafts);

  var json = JSON.stringify(data);
  var fileId = '';
  if (json.length > APP.CELL_CHAR_LIMIT) {
    var folder = Drive_subfolder_(news, '03_CONTENT');
    var name = (news.news_code || news.news_id) + '_' + type + '_V' + padNumber_(version, 2) + '.json';
    fileId = folder.createFile(Utilities.newBlob(json, 'application/json', name)).getId();
    json = '';
  }
  var rec = Repo_insert_('AI_CONTENTS', {
    news_id: news.news_id, content_version: version, content_type: type,
    key_message: type === 'KEY_MESSAGE' ? data.key_message_full : (type === 'FULL_CONTENT' ? data.key_message : ''),
    headline_options_json: type === 'HEADLINES' ? JSON.stringify(data) : '',
    content_text: json, content_file_id: fileId,
    model: meta.model || '', prompt_version: meta.promptVersion || '', prompt_id: meta.promptId || '',
    input_version: meta.inputVersion || '', created_by: user.user_id, status: 'DRAFT',
    source: meta.source, warnings_json: JSON.stringify(meta.warnings || [])
  });
  Audit_log_(user.user_id, meta.source === 'AI' ? 'AI_GENERATE' : 'CONTENT_SAVE', 'AI_CONTENTS', rec.content_id, version - 1, version,
    { news_id: news.news_id, type: type, model: meta.model || '' });
  return rec;
}

/* ---------------- Access gates ---------------- */

function Content_canEdit_(user, news) {
  return Authz_can_(user, PERM.CONTENT_EDIT) && Authz_isAssigned_(user, news.news_id, ROLE.CONTENT_EDITOR);
}

/**
 * Check the user may change content now. Inside the lock pass apply=true: if the news is already
 * APPROVED/SCHEDULED, the approval is invalidated and the news returns to CONTENT_REVISION.
 */
function Content_editGate_(user, news, apply) {
  if (!Content_canEdit_(user, news)) fail_(ERR.FORBIDDEN, 'เฉพาะฝ่ายคิดรายละเอียดข่าวที่ได้รับมอบหมายเท่านั้นที่แก้ไขเนื้อหาได้');
  if (CONTENT_EDIT_STATUSES.indexOf(news.status) >= 0) return;
  if (CONTENT_INVALIDATE_STATUSES.indexOf(news.status) >= 0) {
    if (apply) Workflow_invalidateApproval_(news.news_id, STATUS.CONTENT_REVISION, 'แก้ไขเนื้อหาหลังอนุมัติ — ต้องตรวจสอบและอนุมัติใหม่');
    return;
  }
  if (news.status === STATUS.ASSIGNED) fail_(ERR.VALIDATION, 'กรุณากด "เริ่มจัดทำรายละเอียดข่าว" ก่อน');
  fail_(ERR.FORBIDDEN, 'ไม่สามารถแก้ไขเนื้อหาในสถานะ "' + STATUS_TH[news.status] + '" — หากต้องแก้ไข ให้ผู้ตรวจสอบส่งกลับแก้ไข');
}

/* ---------------- Use cases ---------------- */

/** Generate one content type with AI. The AI call happens OUTSIDE the lock. */
function Content_generate_(user, newsId, type) {
  if (!CONTENT_TYPES[type]) fail_(ERR.VALIDATION, 'ไม่รู้จักประเภทเนื้อหา');
  Authz_require_(user, PERM.CONTENT_AI);
  var cfg = AI_config_();
  if (!cfg.enabled) fail_(ERR.NOT_CONFIGURED, 'AI ไม่พร้อมใช้งาน: ' + cfg.reason + ' — สามารถเขียนเนื้อหาด้วยตนเองได้');

  var news = Authz_loadNewsForView_(user, newsId);
  Content_editGate_(user, news, false);
  AI_rateLimit_(user.user_id);

  var detail = News_detailOf_(newsId) || {};
  var inputVersion = Content_inputVersion_(news, detail);
  var facts = AI_buildFacts_(news, detail);
  var context = {};
  if (type !== 'ANALYSIS' && type !== 'KEY_MESSAGE') {
    var km = Content_readData_(Content_latest_(newsId, 'KEY_MESSAGE'));
    if (km) { context.main_point = km.main_point; context.key_message = km.key_message_full; context.keywords = km.keywords; }
    var hl = Content_readData_(Content_latest_(newsId, 'HEADLINES'));
    if (hl) context.headline = hl.formal;
  }
  var msgs = AI_buildMessages_(type, facts, context);

  var raw = AI_call_(cfg, msgs.system, msgs.user); // no lock held here
  var parsed = AI_parseJson_(raw);
  var norm = Content_normalize_(type, parsed);
  if (norm.errors.length) fail_(ERR.VALIDATION, 'AI ตอบกลับไม่ครบตามรูปแบบ: ' + norm.errors.slice(0, 5).join(', ') + ' — กรุณากด "สร้างใหม่"');

  var warnings = [];
  var nums = AI_unsupportedNumbers_(norm.data, JSON.stringify(facts) + JSON.stringify(context));
  if (nums.length) warnings.push('พบตัวเลขที่ไม่มีในข้อมูลต้นทาง: ' + nums.slice(0, 10).join(', ') + ' — ต้องตรวจสอบ');
  var inj = AI_injectionSignals_(facts);
  if (inj.length) warnings.push('ข้อมูลต้นทางมีข้อความลักษณะคำสั่งถึง AI (' + inj.join(', ') + ') — ตรวจสอบเนื้อหาอย่างละเอียด');
  if (JSON.stringify(norm.data).indexOf(NEEDS_CHECK) >= 0) warnings.push('มีส่วนที่ AI ระบุว่า "' + NEEDS_CHECK + '"');
  warnings.push('เนื้อหาจาก AI ต้องผ่านการตรวจทานโดยเจ้าหน้าที่ก่อนใช้งาน');

  var rec = withLock_(function () {
    var fresh = Repo_getById_('NEWS_REQUESTS', newsId);
    Content_editGate_(user, fresh, true);
    var freshDetail = News_detailOf_(newsId) || {};
    if (Content_inputVersion_(fresh, freshDetail) !== inputVersion && CONTENT_INVALIDATE_STATUSES.indexOf(news.status) < 0) {
      warnings.unshift('ข้อมูลข่าวถูกแก้ไขระหว่างที่ AI กำลังสร้าง — ควรสร้างใหม่');
    }
    return Content_store_(user, Repo_getById_('NEWS_REQUESTS', newsId), type, norm.data, {
      source: 'AI', model: cfg.provider + ':' + cfg.model, promptVersion: msgs.promptVersion, promptId: msgs.promptId,
      inputVersion: inputVersion, warnings: warnings
    });
  });
  return Content_public_(rec);
}

/** Save a manual edit (or restore an old version) as a new version. baseContentId guards against overwriting a newer version. */
function Content_save_(user, newsId, type, data, baseContentId) {
  var norm = Content_normalize_(type, data);
  if (norm.errors.length) fail_(ERR.VALIDATION, norm.errors.slice(0, 5).join(', '));
  var rec = withLock_(function () {
    var news = Authz_loadNewsForView_(user, newsId);
    Content_editGate_(user, news, true);
    var latest = Content_latest_(newsId, type);
    if (baseContentId !== undefined && baseContentId !== null && (latest ? latest.content_id : '') !== (baseContentId || '')) fail_(ERR.CONFLICT);
    var detail = News_detailOf_(newsId) || {};
    return Content_store_(user, Repo_getById_('NEWS_REQUESTS', newsId), type, norm.data, {
      source: 'MANUAL', inputVersion: Content_inputVersion_(news, detail), warnings: []
    });
  });
  return Content_public_(rec);
}

function Content_history_(user, newsId, type) {
  Authz_loadNewsForView_(user, newsId);
  if (!(Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, newsId))) fail_(ERR.FORBIDDEN);
  return Content_versions_(newsId, type).map(Content_public_);
}

/** Everything the AI Workspace page needs. Staff with access to the news only. */
function Content_workspace_(user, newsId) {
  var news = Authz_loadNewsForView_(user, newsId);
  if (!(Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, newsId))) fail_(ERR.FORBIDDEN);
  var detail = News_detailOf_(newsId) || {};
  var canEdit = Content_canEdit_(user, news) && (CONTENT_EDIT_STATUSES.indexOf(news.status) >= 0 || CONTENT_INVALIDATE_STATUSES.indexOf(news.status) >= 0);
  var types = {};
  Object.keys(CONTENT_TYPES).forEach(function (t) {
    types[t] = { label: CONTENT_TYPES[t].label, fields: CONTENT_TYPES[t].fields, latest: Content_public_(Content_latest_(newsId, t)),
      versions: Content_versions_(newsId, t).length };
  });
  var next = Workflow_allowedNext_(user, news);
  return {
    news: { news_id: news.news_id, news_code: news.news_code, title: news.title, status: news.status, status_th: STATUS_TH[news.status], row_version: toNum_(news.row_version), news_type: news.news_type },
    completeness: News_completeness_(news, detail),
    tabs: WORKSPACE_TABS,
    types: types,
    ideologies: IDEOLOGIES,
    needs_check_text: NEEDS_CHECK,
    ai: Authz_can_(user, PERM.CONTENT_AI) ? AI_status_() : { enabled: false, reason: 'ไม่มีสิทธิ์ใช้ AI' },
    ai_input_preview: canEdit ? AI_buildFacts_(news, detail) : null,
    can_edit: canEdit,
    edit_will_invalidate: canEdit && CONTENT_INVALIDATE_STATUSES.indexOf(news.status) >= 0,
    can_start: next.some(function (t) { return t.status === STATUS.CONTENT_PROCESSING; }),
    can_submit_review: next.some(function (t) { return t.status === STATUS.CONTENT_REVIEW; }),
    media_tasks: Content_briefList_(user, news)
  };
}

/** Send the content to review: requires a FULL_CONTENT version; locks current drafts as SUBMITTED. */
function Content_submitForReview_(user, newsId, rowVersion) {
  return withLock_(function () {
    var updated = Workflow_apply_(user, newsId, STATUS.CONTENT_REVIEW, { expectedVersion: rowVersion });
    var rows = [];
    Object.keys(CONTENT_TYPES).forEach(function (t) {
      var l = Content_latest_(newsId, t);
      if (l && l.status === 'DRAFT') { l.status = 'SUBMITTED'; l.updated_at = nowIso_(); rows.push(l); }
    });
    if (rows.length) Db_writeRows_('AI_CONTENTS', rows);
    return { status: updated.status, row_version: toNum_(updated.row_version), submitted_versions: rows.length };
  });
}

/* ---------------- Production Brief ---------------- */

function Content_briefMediaText_(newsId, mediaName) {
  var n = String(mediaName || '');
  var pick = function (type, fn) { var d = Content_readData_(Content_latest_(newsId, type)); return d ? fn(d) : ''; };
  if (/จดหมายข่าว|ข่าวประกาศ/.test(n)) return pick('NEWSLETTER', function (d) { return [d.headline, d.summary].filter(Boolean).join('\n'); });
  if (/TikTok|Reels|VDO|VTR/i.test(n)) return pick('TIKTOK', function (d) { return [d.hooks && d.hooks[0], d.voice_over].filter(Boolean).join('\n'); });
  var banner = pick('BANNER', function (d) { return [d.news_type_label, d.title, d.details].filter(Boolean).join('\n'); });
  return banner || pick('FULL_CONTENT', function (d) { return d.lead_paragraph; });
}

function Content_defaultBrief_(news, task) {
  var mt = Repo_findById_('MEDIA_TYPES', task.media_type_id) || {};
  var req = Repo_first_('NEWS_MEDIA_REQUESTS', { news_id: news.news_id, media_type_id: task.media_type_id }) || {};
  var km = Content_readData_(Content_latest_(news.news_id, 'KEY_MESSAGE')) || {};
  var atts = Repo_where_('ATTACHMENTS', function (a) { return a.news_id === news.news_id && !toBool_(a.is_deleted) && /^image\//.test(a.mime_type); });
  var primary = atts.filter(function (a) { return toBool_(a.is_primary); })[0];
  var plat = {}; Repo_all_('PLATFORMS').forEach(function (p) { plat[p.platform_id] = p.platform_name; });
  var detail = News_detailOf_(news.news_id) || {};
  return {
    task_code: task.task_code, title: news.title, media_type: mt.media_type_name || '',
    key_message: km.key_message_short || km.key_message_full || ((Content_readData_(Content_latest_(news.news_id, 'FULL_CONTENT')) || {}).key_message) || '',
    media_text: Content_briefMediaText_(news.news_id, mt.media_type_name),
    ratio: req.required_ratio || mt.default_ratio || '',
    primary_image: primary ? primary.file_name : (atts[0] ? atts[0].file_name : ''),
    supporting_images: atts.length ? atts.length + ' ไฟล์ในโฟลเดอร์ 01_ORIGINAL' : '',
    ci_notes: 'ใช้โลโก้ สี และฟอนต์ตามคู่มือ CI ของโรงเรียน (00_SYSTEM/CI_Guidelines)',
    platforms: Repo_where_('NEWS_PLATFORM_REQUESTS', { news_id: news.news_id }).map(function (p) { return plat[p.platform_id]; }).filter(Boolean).join(', '),
    qr_link: detail.online_url || '',
    due_at: task.due_at,
    assignee: Users_nameMap_()[task.assignee_id] || ''
  };
}

var BRIEF_FIELDS = [
  ['task_code', 'รหัสงาน', 'readonly'], ['title', 'ชื่อกิจกรรม', 'text'], ['media_type', 'ประเภทสื่อ', 'readonly'],
  ['key_message', 'Key Message', 'textarea'], ['media_text', 'ข้อความสำหรับสื่อ', 'textarea'], ['ratio', 'ขนาดหรืออัตราส่วน', 'text'],
  ['primary_image', 'ภาพหลัก', 'text'], ['supporting_images', 'ภาพประกอบ', 'text'], ['ci_notes', 'CI ของโรงเรียน', 'textarea'],
  ['platforms', 'ช่องทางเผยแพร่', 'text'], ['qr_link', 'QR Code หรือลิงก์', 'text'], ['due_at', 'Deadline', 'readonly'], ['assignee', 'ผู้รับผิดชอบ', 'readonly']
];

function Content_briefList_(user, news) {
  return Repo_where_('MEDIA_TASKS', { news_id: news.news_id }).map(function (t) {
    var saved = parseJson_(t.production_brief, null);
    return { task_id: t.task_id, task_code: t.task_code, status: t.status, saved: !!saved, brief: saved || Content_defaultBrief_(news, t), fields: BRIEF_FIELDS };
  });
}

function Content_canEditBrief_(user, news) {
  return Content_canEdit_(user, news) || Authz_can_(user, PERM.NEWS_ASSIGN);
}

/** Save a Production Brief (assigned content editor or coordinator). Read-only fields are recomputed server-side. */
function Content_saveBrief_(user, taskId, brief) {
  return withLock_(function () {
    var task = Repo_getById_('MEDIA_TASKS', taskId);
    var news = Authz_loadNewsForView_(user, task.news_id);
    if (!Content_canEditBrief_(user, news)) fail_(ERR.FORBIDDEN);
    if ([STATUS.COMPLETED, STATUS.REJECTED, STATUS.CANCELLED].indexOf(news.status) >= 0) fail_(ERR.VALIDATION, 'งานนี้ปิดแล้ว');
    var def = Content_defaultBrief_(news, task);
    var out = {};
    BRIEF_FIELDS.forEach(function (f) { out[f[0]] = f[2] === 'readonly' ? def[f[0]] : cleanText_((brief || {})[f[0]], 5000); });
    out.updated_at = nowIso_(); out.updated_by = user.user_id;
    Repo_update_('MEDIA_TASKS', taskId, { production_brief: JSON.stringify(out) });
    Audit_log_(user.user_id, 'BRIEF_SAVE', 'MEDIA_TASKS', taskId, '', '', { news_id: news.news_id });
    return { saved: true, brief: out };
  });
}

/* ---------------- Prompt administration (SUPER_ADMIN) ---------------- */

function Prompts_list_(user) {
  Authz_require_(user, PERM.SETTINGS_MANAGE);
  return ['BASE'].concat(Object.keys(CONTENT_TYPES)).map(function (name) {
    var p = AI_prompt_(name);
    return { name: name, label: name === 'BASE' ? 'กฎพื้นฐาน (ใช้กับทุกงาน)' : CONTENT_TYPES[name].label, version: p.version, content: p.content,
      history: Repo_where_('AI_PROMPTS', { prompt_name: name }).length };
  });
}

/** Saving creates a new active version and deactivates the previous one (history kept). */
function Prompts_save_(user, name, content) {
  Authz_require_(user, PERM.SETTINGS_MANAGE);
  if (name !== 'BASE' && !CONTENT_TYPES[name]) fail_(ERR.VALIDATION);
  var text = cleanText_(content, 20000);
  if (text.length < 20) fail_(ERR.VALIDATION, 'Prompt สั้นเกินไป');
  return withLock_(function () {
    var rows = Repo_where_('AI_PROMPTS', { prompt_name: name });
    rows.forEach(function (r) { if (toBool_(r.is_active)) { r.is_active = false; } });
    if (rows.length) Db_writeRows_('AI_PROMPTS', rows);
    var version = 'v' + (rows.length + 1);
    var rec = Repo_insert_('AI_PROMPTS', { prompt_name: name, prompt_version: version, prompt_content: text, prompt_file_id: '', is_active: true, created_by: user.user_id });
    Audit_log_(user.user_id, 'PROMPT_UPDATE', 'AI_PROMPTS', rec.prompt_id, '', version, { name: name });
    return { name: name, version: version };
  });
}

/** Migration 002 helper: seed default prompts as v1 (only names that have no rows yet). */
function Prompts_seedDefaults_() {
  var have = {};
  Repo_all_('AI_PROMPTS').forEach(function (p) { have[p.prompt_name] = true; });
  var add = Object.keys(DEFAULT_PROMPTS).filter(function (n) { return !have[n]; }).map(function (n) {
    return { prompt_name: n, prompt_version: 'v1', prompt_content: DEFAULT_PROMPTS[n], prompt_file_id: '', is_active: true, created_by: 'SETUP' };
  });
  if (add.length) Repo_insertMany_('AI_PROMPTS', add);
  return add.length;
}
