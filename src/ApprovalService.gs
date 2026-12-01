/**
 * ApprovalService.gs — Approval Center.
 * An approval is bound to exact versions: the latest FULL_CONTENT version and each media task's current version.
 * Any later change to those (new content version or new media version) makes the approval invalid
 * (see Approval_currentValid_ and Workflow_invalidateApproval_).
 */

function Approval_queue_(user) {
  Authz_require_(user, PERM.APPROVAL_DECIDE);
  return Repo_where_('NEWS_REQUESTS', { status: STATUS.PENDING_APPROVAL }).map(function (n) {
    return { news_id: n.news_id, news_code: n.news_code, title: n.title, requested_publish_at: n.requested_publish_at,
      priority: n.priority_confirmed || n.priority_requested, due_at: n.due_at, media_count: Repo_where_('MEDIA_TASKS', { news_id: n.news_id }).length };
  }).sort(function (a, b) { return (a.requested_publish_at || '9') < (b.requested_publish_at || '9') ? -1 : 1; });
}

function Approval_detail_(user, newsId) {
  var news = Authz_loadNewsForView_(user, newsId);
  if (!(Authz_can_(user, PERM.NEWS_VIEW_ALL) || Authz_isAssigned_(user, newsId))) fail_(ERR.FORBIDDEN);
  var review = Review_detail_(user, newsId);
  var users = Users_nameMap_();
  var plat = {}; Repo_all_('PLATFORMS').forEach(function (p) { plat[p.platform_id] = p.platform_name; });
  return {
    news: review.news,
    detail: Repo_public_(News_detailOf_(newsId) || {}),
    request: { event_start_at: news.event_start_at, event_end_at: news.event_end_at, requested_publish_at: news.requested_publish_at, owner_name: users[news.owner_id] || '' },
    content_types: review.content_types,
    ideologies: IDEOLOGIES,
    checklist: review.checklist,
    content: review.content,
    tasks: review.tasks,
    reviews: review.reviews,
    history: Repo_where_('STATUS_HISTORY', { news_id: newsId }).sort(function (a, b) { return a.timestamp < b.timestamp ? -1 : 1; })
      .map(function (h) { return { status_th: STATUS_TH[h.new_status], actor_name: users[h.actor_id] || (h.actor_id === 'SYSTEM' ? 'ระบบ' : ''), remark: h.remark, timestamp: h.timestamp }; }),
    approvals: Repo_where_('APPROVALS', { news_id: newsId }).map(function (a) {
      return { result: a.result, approver_name: users[a.approver_id] || '', remark: a.remark, approved_at: a.approved_at, is_valid: toBool_(a.is_valid) };
    }),
    platforms: Repo_where_('NEWS_PLATFORM_REQUESTS', { news_id: newsId }).map(function (p) { return plat[p.platform_id]; }).filter(Boolean),
    can_decide: Authz_can_(user, PERM.APPROVAL_DECIDE) && news.status === STATUS.PENDING_APPROVAL
  };
}

/**
 * decision: APPROVE | CHANGES_CONTENT | CHANGES_MEDIA | REJECT. Every decision is recorded in APPROVALS.
 */
function Approval_decide_(user, newsId, decision, remark, rowVersion) {
  Authz_require_(user, PERM.APPROVAL_DECIDE);
  var r = cleanText_(remark, 2000);
  var map = { APPROVE: STATUS.APPROVED, CHANGES_CONTENT: STATUS.CONTENT_REVISION, CHANGES_MEDIA: STATUS.MEDIA_REVISION, REJECT: STATUS.REJECTED };
  if (!map[decision]) fail_(ERR.VALIDATION);
  if (decision !== 'APPROVE' && !r) fail_(ERR.VALIDATION, 'กรุณาระบุเหตุผล');
  var out = withLock_(function () {
    var news = Authz_loadNewsForView_(user, newsId);
    if (news.status !== STATUS.PENDING_APPROVAL) fail_(ERR.INVALID_TRANSITION, 'ข่าวไม่อยู่ในสถานะรออนุมัติ');
    if (rowVersion !== undefined && rowVersion !== null && rowVersion !== '' && toNum_(rowVersion) !== toNum_(news.row_version)) fail_(ERR.CONFLICT);
    var full = Content_latest_(newsId, 'FULL_CONTENT');
    var tasks = Repo_where_('MEDIA_TASKS', { news_id: newsId });
    var bound = tasks.map(function (t) { return { task_id: t.task_id, task_code: t.task_code, version_id: t.current_version_id }; });
    if (decision === 'APPROVE') {
      if (!full) fail_(ERR.VALIDATION, 'ไม่พบเนื้อหาข่าวฉบับที่ผ่านการตรวจสอบ');
      tasks.forEach(function (t) {
        var v = Repo_findById_('MEDIA_VERSIONS', t.current_version_id);
        if (!v || v.review_status !== 'PASSED') fail_(ERR.VALIDATION, 'สื่อ ' + t.task_code + ' ยังไม่ผ่านการตรวจสอบ');
      });
    }
    var ap = Repo_insert_('APPROVALS', {
      news_id: newsId, content_version_id: full ? full.content_id : '', approved_media_versions_json: JSON.stringify(bound),
      approver_id: user.user_id, result: decision === 'APPROVE' ? 'APPROVED' : decision === 'REJECT' ? 'REJECTED' : 'CHANGES_REQUESTED',
      remark: r, approved_at: nowIso_(), is_valid: decision === 'APPROVE'
    });
    var updated;
    try {
      updated = Workflow_apply_(user, newsId, map[decision], { remark: r || 'อนุมัติ', expectedVersion: rowVersion });
    } catch (e) {
      // Sheets has no rollback: never leave a valid approval behind if the status change failed.
      Repo_update_('APPROVALS', ap.approval_id, { is_valid: false, remark: (r ? r + ' ' : '') + '[ไม่มีผล: เปลี่ยนสถานะไม่สำเร็จ]' });
      throw e;
    }
    if (decision === 'APPROVE') {
      bound.forEach(function (b) {
        Repo_update_('MEDIA_VERSIONS', b.version_id, { approval_status: 'APPROVED', is_final: true });
        Repo_update_('MEDIA_TASKS', b.task_id, { status: 'FINAL' });
      });
      var rows = [];
      Object.keys(CONTENT_TYPES).forEach(function (t) {
        var l = Content_latest_(newsId, t);
        if (l && l.status !== 'APPROVED') { l.status = 'APPROVED'; l.updated_at = nowIso_(); rows.push(l); }
      });
      if (rows.length) Db_writeRows_('AI_CONTENTS', rows);
    } else if (decision === 'CHANGES_MEDIA') {
      tasks.forEach(function (t) { Repo_update_('MEDIA_TASKS', t.task_id, { status: 'REVISION' }); });
    }
    Audit_log_(user.user_id, 'APPROVAL_' + decision, 'APPROVALS', ap.approval_id, '', '', { news_id: newsId, content: ap.content_version_id, media: bound.length });
    return { approval_id: ap.approval_id, status: updated.status };
  });
  if (decision === 'APPROVE') {
    try { Media_copyFinals_(newsId); }
    catch (e) { Queue_enqueue_('COPY_FINALS', newsId, { news_id: newsId }, 'COPY_FINALS:' + out.approval_id); }
  }
  return out;
}
