/**
 * PublishingService.gs — Publishing Center (manual publishing, recorded in the system).
 * - Only approved news with a VALID approval; only the requested platforms; media versions come from the approval (server side).
 * - A platform counts as published only with a URL or an evidence file confirmed by the publisher.
 * - News status follows the platforms: APPROVED → SCHEDULED → PARTIALLY_PUBLISHED → PUBLISHED.
 * - Platform API integrations would be separate adapters (none enabled); nothing is reported as published automatically.
 */

var PUBLISH_STATUSES = [STATUS.APPROVED, STATUS.SCHEDULED, STATUS.PARTIALLY_PUBLISHED];

/** Caption source per platform name (uses the approved content). */
function Publishing_captionFor_(newsId, platformName) {
  var get = function (t) { return Content_readData_(Content_latest_(newsId, t)) || null; };
  var tags = function (d) { return d && d.hashtags ? '\n\n' + d.hashtags.join(' ') : ''; };
  var n = String(platformName || '');
  var d;
  if (/Facebook/i.test(n) && (d = get('FACEBOOK'))) return [d.opening, d.caption].filter(Boolean).join('\n\n') + tags(d);
  if (/LINE/i.test(n) && (d = get('LINE'))) return [d.title, d.message, (d.links_contacts || []).join('\n')].filter(Boolean).join('\n\n');
  if (/Website/i.test(n) && (d = get('WEBSITE'))) return [d.headline, d.article].filter(Boolean).join('\n\n');
  if (/TikTok|YouTube/i.test(n) && (d = get('TIKTOK'))) return d.caption + tags(d);
  if ((d = get('BANNER')) && /LED/i.test(n)) return d.full_text;
  if ((d = get('NEWSLETTER')) && /สื่อมวลชน|ภายนอก|เสียงตามสาย/.test(n)) return [d.headline, d.summary].filter(Boolean).join('\n\n');
  d = get('FULL_CONTENT');
  return d ? [d.headline, d.lead_paragraph, d.closing].filter(Boolean).join('\n\n') + tags(d) : '';
}

function Publishing_isPublisher_(user, newsId) {
  return Authz_can_(user, PERM.PUBLISH_RECORD) && Authz_isAssigned_(user, newsId, ROLE.PUBLISHER);
}

function Publishing_queue_(user) {
  Authz_require_(user, PERM.PUBLISH_RECORD);
  var mine = {};
  Repo_where_('ASSIGNMENTS', { assignee_id: user.user_id, assigned_role: ROLE.PUBLISHER, status: 'ACTIVE' }).forEach(function (a) { mine[a.news_id] = true; });
  return Repo_all_('NEWS_REQUESTS').filter(function (n) { return mine[n.news_id] && PUBLISH_STATUSES.indexOf(n.status) >= 0; }).map(function (n) {
    var s = Publishing_summary_(n.news_id);
    return { news_id: n.news_id, news_code: n.news_code, title: n.title, status: n.status, status_th: STATUS_TH[n.status],
      requested_publish_at: n.requested_publish_at, published: s.published, requested: s.requested };
  }).sort(function (a, b) { return (a.requested_publish_at || '9') < (b.requested_publish_at || '9') ? -1 : 1; });
}

function Publishing_detail_(user, newsId) {
  var news = Authz_loadNewsForView_(user, newsId);
  if (!(Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, newsId))) fail_(ERR.FORBIDDEN);
  var plat = {}; Repo_all_('PLATFORMS').forEach(function (p) { plat[p.platform_id] = p; });
  var users = Users_nameMap_();
  var ap = Approval_currentValid_(newsId);
  var finals = [];
  if (ap) parseJson_(ap.approved_media_versions_json, []).forEach(function (b) {
    var v = Repo_findById_('MEDIA_VERSIONS', b.version_id);
    if (v) { var pv = Media_versionPublic_(v, false); pv.task_code = b.task_code; finals.push(pv); }
  });
  var platforms = Repo_where_('NEWS_PLATFORM_REQUESTS', { news_id: newsId }).map(function (r) {
    var pubs = Repo_where_('PUBLICATIONS', { news_id: newsId, platform_id: r.platform_id });
    var p = pubs.length ? pubs[pubs.length - 1] : null;
    return {
      platform_id: r.platform_id, platform: (plat[r.platform_id] || {}).platform_name || '', status: p ? p.status : 'REQUESTED',
      requested_publish_at: r.requested_publish_at, caption: Publishing_captionFor_(newsId, (plat[r.platform_id] || {}).platform_name),
      publication: p ? { publication_id: p.publication_id, scheduled_at: p.scheduled_at, published_at: p.published_at, url: p.publication_url,
        has_evidence: !!p.evidence_file_id, published_by: users[p.published_by] || '', remark: p.remark } : null,
      metrics: p ? Repo_where_('PUBLICATION_METRICS', { publication_id: p.publication_id }).map(function (m) { return Repo_public_(m); }) : []
    };
  });
  return {
    news: { news_id: news.news_id, news_code: news.news_code, title: news.title, status: news.status, status_th: STATUS_TH[news.status], row_version: toNum_(news.row_version) },
    approval: ap ? { approval_id: ap.approval_id, approver_name: users[ap.approver_id] || '', approved_at: ap.approved_at } : null,
    finals: finals,
    platforms: platforms,
    can_publish: Publishing_isPublisher_(user, newsId) && !!ap && PUBLISH_STATUSES.indexOf(news.status) >= 0,
    can_record_metrics: Publishing_isPublisher_(user, newsId) || Authz_can_(user, PERM.NEWS_CLOSE)
  };
}

/** Publish gate. MUST run inside the lock. Returns {news, approval}. */
function Publishing_gate_(user, newsId, platformId) {
  var news = Authz_loadNewsForView_(user, newsId);
  if (!Publishing_isPublisher_(user, newsId)) fail_(ERR.FORBIDDEN, 'เฉพาะฝ่ายเผยแพร่ที่ได้รับมอบหมาย');
  if (PUBLISH_STATUSES.indexOf(news.status) < 0) fail_(ERR.INVALID_TRANSITION, 'ข่าวยังไม่ได้รับอนุมัติ หรือเผยแพร่ครบแล้ว');
  var ap = Approval_currentValid_(newsId);
  if (!ap) fail_(ERR.INVALID_TRANSITION, 'ผลการอนุมัติถูกยกเลิกหรือไม่พบ — ห้ามเผยแพร่');
  if (!Repo_first_('NEWS_PLATFORM_REQUESTS', { news_id: newsId, platform_id: platformId })) fail_(ERR.VALIDATION, 'ช่องทางนี้ไม่อยู่ในคำขอเผยแพร่');
  return { news: news, approval: ap };
}

function Publishing_upsert_(user, g, platformId, patch) {
  var pubs = Repo_where_('PUBLICATIONS', { news_id: g.news.news_id, platform_id: platformId });
  var mediaIds = JSON.stringify(parseJson_(g.approval.approved_media_versions_json, []).map(function (b) { return b.version_id; }));
  var base = { approval_id: g.approval.approval_id, media_version_ids_json: mediaIds };
  Object.keys(patch).forEach(function (k) { base[k] = patch[k]; });
  if (pubs.length) return Repo_update_('PUBLICATIONS', pubs[pubs.length - 1].publication_id, base);
  base.news_id = g.news.news_id; base.platform_id = platformId;
  var seq = Repo_where_('PUBLICATIONS', { news_id: g.news.news_id }).length + 1;
  base.remark = base.remark || '';
  var rec = Repo_insert_('PUBLICATIONS', base);
  Audit_log_(user.user_id, 'PUBLICATION_CREATE', 'PUBLICATIONS', rec.publication_id, '', '', { code: subCode_(g.news.news_code, 'P', seq) });
  return rec;
}

function Publishing_setPlatformStatus_(newsId, platformId, status) {
  var r = Repo_first_('NEWS_PLATFORM_REQUESTS', { news_id: newsId, platform_id: platformId });
  if (r) Repo_update_('NEWS_PLATFORM_REQUESTS', r.id, { status: status });
}

function Publishing_schedule_(user, newsId, platformId, scheduledAt) {
  if (!isIsoDate_(scheduledAt)) fail_(ERR.VALIDATION, 'รูปแบบวันเวลาไม่ถูกต้อง');
  return withLock_(function () {
    var g = Publishing_gate_(user, newsId, platformId);
    var existing = Repo_where_('PUBLICATIONS', { news_id: newsId, platform_id: platformId, status: 'PUBLISHED' });
    if (existing.length) fail_(ERR.VALIDATION, 'ช่องทางนี้เผยแพร่แล้ว');
    Publishing_upsert_(user, g, platformId, { scheduled_at: new Date(scheduledAt).toISOString(), status: 'SCHEDULED' });
    Publishing_setPlatformStatus_(newsId, platformId, 'SCHEDULED');
    if (g.news.status === STATUS.APPROVED) Workflow_apply_(user, newsId, STATUS.SCHEDULED, { remark: 'กำหนดเวลาเผยแพร่' });
    return { scheduled: true };
  });
}

/**
 * Record a publication. p: { url?, published_at?, remark?, evidence?: {file_name, mime_type, base64} }.
 * Needs a URL (https) or an evidence file. Moves the news to PARTIALLY_PUBLISHED / PUBLISHED.
 */
function Publishing_record_(user, newsId, platformId, p) {
  var url = cleanText_(p && p.url, 1000);
  if (url && !/^https:\/\/[^\s]+$/i.test(url)) fail_(ERR.VALIDATION, 'URL ต้องขึ้นต้นด้วย https://');
  var hasEvidence = p && p.evidence && p.evidence.base64;
  if (!url && !hasEvidence) fail_(ERR.VALIDATION, 'ต้องมี URL ที่เผยแพร่ หรือแนบหลักฐานการเผยแพร่');
  var at = p && p.published_at ? p.published_at : nowIso_();
  if (!isIsoDate_(at) || new Date(at).getTime() > Date.now() + 5 * 60000) fail_(ERR.VALIDATION, 'วันที่เผยแพร่ต้องไม่เป็นอนาคต');
  return withLock_(function () {
    var g = Publishing_gate_(user, newsId, platformId);
    var evidenceId = '';
    if (hasEvidence) {
      var name = safeFileName_(p.evidence.file_name), ext = fileExtension_(name);
      var err = Validation_file_(name, p.evidence.mime_type, Math.floor(String(p.evidence.base64).length * 3 / 4));
      if (err) fail_(ERR.VALIDATION, err);
      var bytes = Utilities.base64Decode(p.evidence.base64);
      if (!Validation_magicMatches_(ext, bytes)) fail_(ERR.VALIDATION, 'เนื้อหาไฟล์ไม่ตรงกับประเภทไฟล์');
      evidenceId = Drive_subfolder_(g.news, '07_PUBLICATION').createFile(Utilities.newBlob(bytes, ALLOWED_MIME[ext],
        g.news.news_code + '_EVIDENCE_' + Date.now() + '.' + ext)).getId();
    }
    var rec = Publishing_upsert_(user, g, platformId, { published_at: new Date(at).toISOString(), published_by: user.user_id,
      publication_url: url, evidence_file_id: evidenceId, status: 'PUBLISHED', remark: cleanText_(p && p.remark, 1000) });
    Publishing_setPlatformStatus_(newsId, platformId, 'PUBLISHED');
    Audit_log_(user.user_id, 'PUBLISH_RECORD', 'PUBLICATIONS', rec.publication_id, '', '', { news_id: newsId, platform: platformId, url: !!url, evidence: !!evidenceId });
    var s = Publishing_summary_(newsId);
    var target = s.published >= s.requested ? STATUS.PUBLISHED : STATUS.PARTIALLY_PUBLISHED;
    var status = g.news.status;
    if (status !== target) status = Workflow_apply_(user, newsId, target, { remark: 'บันทึกการเผยแพร่ ' + s.published + '/' + s.requested + ' ช่องทาง' }).status;
    return { publication_id: rec.publication_id, news_status: status, published: s.published, requested: s.requested };
  });
}

/** Record engagement metrics (publisher on the news or coordinator). */
function Publishing_metrics_(user, publicationId, m) {
  var keys = ['reach', 'impressions', 'views', 'reactions', 'comments', 'shares', 'engagements'];
  var rec = { publication_id: publicationId, recorded_at: nowIso_(), recorded_by: user.user_id };
  keys.forEach(function (k) {
    var v = (m || {})[k];
    if (v === '' || v === undefined || v === null) { rec[k] = ''; return; }
    var n = Number(v);
    if (isNaN(n) || n < 0 || Math.floor(n) !== n) fail_(ERR.VALIDATION, k + ' ต้องเป็นจำนวนเต็มไม่ติดลบ');
    rec[k] = n;
  });
  return withLock_(function () {
    var pub = Repo_getById_('PUBLICATIONS', publicationId);
    Authz_loadNewsForView_(user, pub.news_id);
    if (!(Publishing_isPublisher_(user, pub.news_id) || Authz_can_(user, PERM.NEWS_CLOSE))) fail_(ERR.FORBIDDEN);
    if (pub.status !== 'PUBLISHED') fail_(ERR.VALIDATION, 'บันทึกสถิติได้หลังเผยแพร่แล้วเท่านั้น');
    var r = Repo_insert_('PUBLICATION_METRICS', rec);
    return { metric_id: r.metric_id };
  });
}

function Publishing_evidence_(user, publicationId) {
  var pub = Repo_getById_('PUBLICATIONS', publicationId);
  Authz_loadNewsForView_(user, pub.news_id);
  if (!pub.evidence_file_id) fail_(ERR.NOT_FOUND);
  var data = Drive_readSmallFile_(pub.evidence_file_id, 8 * 1024 * 1024);
  if (!data) fail_(ERR.VALIDATION, 'ไฟล์มีขนาดใหญ่เกินกว่าจะดาวน์โหลดผ่านระบบ');
  return data;
}
