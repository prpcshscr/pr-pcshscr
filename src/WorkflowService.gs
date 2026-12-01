/**
 * WorkflowService.gs — the news State Machine.
 *
 * Every status change of NEWS_REQUESTS goes through Workflow_apply_(). It:
 *   1. checks the transition exists in TRANSITIONS,
 *   2. checks the actor (OWNER / role / role+assignment / SYSTEM),
 *   3. runs the guard (business preconditions),
 *   4. writes the new status with optimistic concurrency (row_version),
 *   5. appends STATUS_HISTORY + AUDIT_LOGS, and runs side effects (SLA, notifications).
 *
 * Actor tokens:
 *   'OWNER'          — the user who owns the news
 *   'ROLE:<CODE>'    — any user holding the role
 *   'ASSIGNED:<CODE>'— a user holding the role AND actively assigned to this news in that role
 *   'SYSTEM'         — only internal services (e.g. approval invalidation), never a client call
 *
 * SUPER_ADMIN has no bypass: it is not listed as an actor on workflow steps.
 */

var C_ = 'ROLE:PR_COORDINATOR';

var TRANSITIONS = {
  DRAFT: {
    SUBMITTED: { actors: ['OWNER'], guard: 'submission' },
    CANCELLED: { actors: ['OWNER'] }
  },
  SUBMITTED: {
    RECEIVED: { actors: [C_] },
    NEED_INFO: { actors: [C_], remark: true },
    CANCELLED: { actors: ['OWNER', C_], remark: true }
  },
  RECEIVED: {
    NEED_INFO: { actors: [C_], remark: true },
    ASSIGNED: { actors: [C_], guard: 'hasContentEditor' },
    CANCELLED: { actors: [C_], remark: true }
  },
  NEED_INFO: {
    SUBMITTED: { actors: ['OWNER'], guard: 'submission' },
    CANCELLED: { actors: ['OWNER', C_], remark: true }
  },
  ASSIGNED: {
    CONTENT_PROCESSING: { actors: ['ASSIGNED:CONTENT_EDITOR'] },
    NEED_INFO: { actors: [C_], remark: true },
    CANCELLED: { actors: [C_], remark: true }
  },
  CONTENT_PROCESSING: {
    CONTENT_REVIEW: { actors: ['ASSIGNED:CONTENT_EDITOR'], guard: 'hasContentDraft' },
    NEED_INFO: { actors: [C_, 'ASSIGNED:CONTENT_EDITOR'], remark: true },
    CANCELLED: { actors: [C_], remark: true }
  },
  CONTENT_REVIEW: {
    CONTENT_APPROVED: { actors: ['ASSIGNED:REVIEWER'], guard: 'reviewerNotEditor' },
    CONTENT_REVISION: { actors: ['ASSIGNED:REVIEWER'], remark: true }
  },
  CONTENT_REVISION: {
    CONTENT_REVIEW: { actors: ['ASSIGNED:CONTENT_EDITOR'], guard: 'hasContentDraft' },
    CANCELLED: { actors: [C_], remark: true }
  },
  CONTENT_APPROVED: {
    MEDIA_PRODUCTION: { actors: [C_, 'ASSIGNED:CONTENT_EDITOR'], guard: 'hasMediaTasks' },
    PENDING_APPROVAL: { actors: ['ASSIGNED:REVIEWER'], guard: 'readyForApproval' },
    CONTENT_REVISION: { actors: ['ASSIGNED:REVIEWER', C_], remark: true }
  },
  MEDIA_PRODUCTION: {
    MEDIA_REVIEW: { actors: ['ASSIGNED:MEDIA_CREATOR'], guard: 'allMediaSubmitted' },
    CANCELLED: { actors: [C_], remark: true }
  },
  MEDIA_REVIEW: {
    PENDING_APPROVAL: { actors: ['ASSIGNED:REVIEWER'], guard: 'allMediaPassedBySeparateReviewer' },
    MEDIA_REVISION: { actors: ['ASSIGNED:REVIEWER'], remark: true }
  },
  MEDIA_REVISION: {
    MEDIA_REVIEW: { actors: ['ASSIGNED:MEDIA_CREATOR'], guard: 'allMediaSubmitted' },
    CANCELLED: { actors: [C_], remark: true }
  },
  PENDING_APPROVAL: {
    APPROVED: { actors: ['ROLE:APPROVER'], guard: 'validApprovalRecorded' },
    CONTENT_REVISION: { actors: ['ROLE:APPROVER'], remark: true },
    MEDIA_REVISION: { actors: ['ROLE:APPROVER'], remark: true },
    REJECTED: { actors: ['ROLE:APPROVER'], remark: true }
  },
  APPROVED: {
    SCHEDULED: { actors: ['ASSIGNED:PUBLISHER'], guard: 'validApproval' },
    PARTIALLY_PUBLISHED: { actors: ['ASSIGNED:PUBLISHER'], guard: 'somePublished' },
    PUBLISHED: { actors: ['ASSIGNED:PUBLISHER'], guard: 'allPublished' },
    CONTENT_REVISION: { actors: ['SYSTEM'], remark: true },
    MEDIA_REVISION: { actors: ['SYSTEM'], remark: true }
  },
  SCHEDULED: {
    PARTIALLY_PUBLISHED: { actors: ['ASSIGNED:PUBLISHER'], guard: 'somePublished' },
    PUBLISHED: { actors: ['ASSIGNED:PUBLISHER'], guard: 'allPublished' },
    CONTENT_REVISION: { actors: ['SYSTEM'], remark: true },
    MEDIA_REVISION: { actors: ['SYSTEM'], remark: true }
  },
  PARTIALLY_PUBLISHED: {
    PUBLISHED: { actors: ['ASSIGNED:PUBLISHER'], guard: 'allPublished' }
  },
  PUBLISHED: {
    COMPLETED: { actors: [C_] }
  },
  COMPLETED: {},
  REJECTED: {},
  CANCELLED: {}
};

/** Public description of allowed next statuses for a user (used by UI to render only valid actions). */
function Workflow_allowedNext_(user, news) {
  var out = [];
  var from = TRANSITIONS[news.status] || {};
  Object.keys(from).forEach(function (to) {
    var role = Workflow_matchActor_(user, news, from[to].actors);
    if (role) out.push({ status: to, label: STATUS_TH[to], remarkRequired: !!from[to].remark });
  });
  return out;
}

/** Returns the actor role token satisfied by the user, or null. `user` may be the SYSTEM pseudo-user. */
function Workflow_matchActor_(user, news, actors) {
  for (var i = 0; i < actors.length; i++) {
    var a = actors[i];
    if (a === 'SYSTEM') { if (user.isSystem) return 'SYSTEM'; continue; }
    if (user.isSystem) continue;
    if (a === 'OWNER' && news.owner_id === user.user_id) return 'OWNER';
    var parts = a.split(':');
    if (parts[0] === 'ROLE' && Auth_hasRole_(user, parts[1])) return parts[1];
    if (parts[0] === 'ASSIGNED' && Auth_hasRole_(user, parts[1]) && Authz_isAssigned_(user, news.news_id, parts[1])) return parts[1];
  }
  return null;
}

var SYSTEM_ACTOR = { user_id: 'SYSTEM', roles: [], isSystem: true };

/**
 * Apply a transition. MUST be called inside withLock_().
 * opts: { remark, expectedVersion, extraPatch }
 */
function Workflow_apply_(user, newsId, toStatus, opts) {
  var o = opts || {};
  var news = Repo_findById_('NEWS_REQUESTS', newsId);
  if (!news || toBool_(news.is_deleted)) fail_(ERR.NOT_FOUND);
  if (!user.isSystem && !Authz_canViewNews_(user, news)) fail_(ERR.NOT_FOUND);

  var from = news.status;
  var oldVersion = toNum_(news.row_version);
  var rule = (TRANSITIONS[from] || {})[toStatus];
  if (!rule) fail_(ERR.INVALID_TRANSITION, 'ไม่สามารถเปลี่ยนสถานะจาก "' + STATUS_TH[from] + '" เป็น "' + (STATUS_TH[toStatus] || toStatus) + '" ได้');

  var actorRole = Workflow_matchActor_(user, news, rule.actors);
  if (!actorRole) fail_(ERR.FORBIDDEN, 'คุณไม่มีสิทธิ์เปลี่ยนสถานะเป็น "' + STATUS_TH[toStatus] + '"');

  var remark = cleanText_(o.remark, 2000);
  if (rule.remark && !remark) fail_(ERR.VALIDATION, 'กรุณาระบุเหตุผลหรือรายละเอียดประกอบ');

  if (rule.guard) Workflow_runGuard_(rule.guard, user, news);

  var patch = o.extraPatch || {};
  patch.status = toStatus;
  Workflow_sideEffectPatch_(news, from, toStatus, patch);

  var updated = Repo_update_('NEWS_REQUESTS', newsId, patch, o.expectedVersion);

  Repo_insert_('STATUS_HISTORY', {
    news_id: newsId,
    task_id: o.taskId || '',
    previous_status: from,
    new_status: toStatus,
    actor_id: user.user_id,
    actor_role: actorRole,
    remark: remark,
    timestamp: nowIso_(),
    request_id: currentRequestId_(),
    version: updated.row_version
  });
  Audit_log_(user.user_id, 'STATUS_CHANGE', 'NEWS_REQUESTS', newsId, oldVersion, updated.row_version,
    { from: from, to: toStatus });

  Notify_onStatusChange_(updated, from, toStatus, remark, user);
  return updated;
}

/** Field updates that accompany specific transitions (timestamps + SLA). */
function Workflow_sideEffectPatch_(news, from, to, patch) {
  var now = nowIso_();
  if (to === STATUS.SUBMITTED && from === STATUS.DRAFT) {
    patch.submitted_at = now;
    patch.due_at = SLA_computeDue_(now, news.priority_confirmed || news.priority_requested, 'completion');
  }
  if (to === STATUS.SUBMITTED && from === STATUS.NEED_INFO) {
    // Resume SLA: extend the due date by the working time spent waiting for information.
    patch.due_at = SLA_extendForPause_(news);
  }
  if (to === STATUS.RECEIVED && !news.received_at) patch.received_at = now;
  if (to === STATUS.COMPLETED) patch.completed_at = now;
}

function Workflow_runGuard_(name, user, news) {
  var g = WORKFLOW_GUARDS[name];
  if (!g) fail_(ERR.INTERNAL, 'Unknown guard ' + name);
  var msg = g(user, news);
  if (msg) fail_(ERR.INVALID_TRANSITION, msg);
}

/** Guards return an error message (Thai) or '' when the precondition holds. */
var WORKFLOW_GUARDS = {
  submission: function (user, news) {
    var errs = News_submissionErrors_(news);
    return errs.length ? 'ข้อมูลยังไม่พร้อมส่ง: ' + errs.join(', ') : '';
  },
  hasContentEditor: function (user, news) {
    return Repo_where_('ASSIGNMENTS', { news_id: news.news_id, assigned_role: ROLE.CONTENT_EDITOR, status: 'ACTIVE' }).length
      ? '' : 'กรุณามอบหมายฝ่ายคิดรายละเอียดข่าวก่อน';
  },
  hasContentDraft: function (user, news) {
    return Repo_where_('AI_CONTENTS', { news_id: news.news_id, content_type: 'FULL_CONTENT' }).length ? '' : 'ยังไม่มีร่างรายละเอียดข่าว (แท็บ "รายละเอียดข่าว")';
  },
  reviewerNotEditor: function (user, news) {
    return Authz_isAssigned_(user, news.news_id, ROLE.CONTENT_EDITOR) ? 'ผู้ตรวจสอบเนื้อหาต้องไม่ใช่ผู้จัดทำเนื้อหา' : '';
  },
  hasMediaTasks: function (user, news) {
    return Repo_where_('MEDIA_TASKS', { news_id: news.news_id }).length ? '' : 'ยังไม่ได้สร้างงานผลิตสื่อ';
  },
  noMediaRequested: function (user, news) {
    return Repo_where_('NEWS_MEDIA_REQUESTS', { news_id: news.news_id }).length ? 'ข่าวนี้มีคำขอผลิตสื่อ ต้องผ่านขั้นตอนผลิตสื่อก่อน' : '';
  },
  allMediaSubmitted: function (user, news) {
    var tasks = Repo_where_('MEDIA_TASKS', { news_id: news.news_id });
    if (!tasks.length) return 'ไม่พบงานผลิตสื่อ';
    var missing = tasks.filter(function (t) { return !t.current_version_id || ['SUBMITTED', 'PASSED'].indexOf(t.status) < 0; });
    return missing.length ? 'ยังมีงานผลิตสื่อที่ยังไม่ส่งตรวจสอบ ' + missing.map(function (t) { return t.task_code; }).join(', ') : '';
  },
  readyForApproval: function (user, news) {
    if (!Repo_where_('NEWS_MEDIA_REQUESTS', { news_id: news.news_id }).length && !Repo_where_('MEDIA_TASKS', { news_id: news.news_id }).length) return '';
    return WORKFLOW_GUARDS.allMediaPassedBySeparateReviewer(user, news);
  },
  allMediaPassedBySeparateReviewer: function (user, news) {
    var tasks = Repo_where_('MEDIA_TASKS', { news_id: news.news_id });
    for (var i = 0; i < tasks.length; i++) {
      var v = Repo_findById_('MEDIA_VERSIONS', tasks[i].current_version_id);
      if (!v) return 'ไม่พบเวอร์ชันผลงานของ ' + tasks[i].task_code;
      if (v.created_by === user.user_id) return 'ผู้ตรวจสอบต้องไม่ใช่ผู้ผลิตผลงาน ' + tasks[i].task_code;
      if (v.review_status !== 'PASSED') return 'ผลงาน ' + tasks[i].task_code + ' ยังไม่ผ่านการตรวจสอบ';
    }
    return '';
  },
  validApprovalRecorded: function (user, news) {
    return Approval_currentValid_(news.news_id) ? '' : 'ต้องบันทึกผลการอนุมัติผ่าน Approval Center';
  },
  validApproval: function (user, news) {
    return Approval_currentValid_(news.news_id) ? '' : 'ผลการอนุมัติถูกยกเลิกหรือไม่พบ';
  },
  somePublished: function (user, news) {
    var s = Publishing_summary_(news.news_id);
    if (!Approval_currentValid_(news.news_id)) return 'ผลการอนุมัติถูกยกเลิกหรือไม่พบ';
    return s.published > 0 && s.published < s.requested ? '' : 'ต้องบันทึกการเผยแพร่อย่างน้อย 1 ช่องทาง (แต่ยังไม่ครบ)';
  },
  allPublished: function (user, news) {
    var s = Publishing_summary_(news.news_id);
    if (!Approval_currentValid_(news.news_id)) return 'ผลการอนุมัติถูกยกเลิกหรือไม่พบ';
    return s.requested > 0 && s.published >= s.requested ? '' : 'ยังบันทึกการเผยแพร่ไม่ครบทุกช่องทางที่ร้องขอ';
  }
};

/**
 * Minimal approval/publishing lookups used by guards. Full Approval Center / Publishing Center
 * services (Phase 5) build on these same records.
 */
function Approval_currentValid_(newsId) {
  var list = Repo_where_('APPROVALS', function (a) {
    return a.news_id === newsId && a.result === 'APPROVED' && toBool_(a.is_valid);
  });
  if (!list.length) return null;
  var ap = list[list.length - 1];
  // The approval is bound to exact versions: it is only valid while those versions are still current.
  if (ap.content_version_id) {
    var fc = Repo_where_('AI_CONTENTS', { news_id: newsId, content_type: 'FULL_CONTENT' })
      .sort(function (a, b) { return toNum_(b.content_version) - toNum_(a.content_version); })[0];
    if (!fc || fc.content_id !== ap.content_version_id) return null;
  }
  var bound = parseJson_(ap.approved_media_versions_json, []);
  for (var i = 0; i < bound.length; i++) {
    var t = Repo_findById_('MEDIA_TASKS', bound[i].task_id);
    if (!t || t.current_version_id !== bound[i].version_id) return null;
  }
  return ap;
}

function Publishing_summary_(newsId) {
  var requested = Repo_where_('NEWS_PLATFORM_REQUESTS', { news_id: newsId }).length;
  var seen = {};
  Repo_where_('PUBLICATIONS', function (p) {
    return p.news_id === newsId && p.status === 'PUBLISHED' && (p.publication_url || p.evidence_file_id);
  }).forEach(function (p) { seen[p.platform_id] = true; });
  var published = Object.keys(seen).length;
  return { requested: requested, published: published };
}

/**
 * Called when content or media changes after approval: invalidates approvals and
 * sends the news back through review. MUST be called inside withLock_().
 */
function Workflow_invalidateApproval_(newsId, target, reason) {
  var approvals = Repo_where_('APPROVALS', function (a) { return a.news_id === newsId && toBool_(a.is_valid); });
  approvals.forEach(function (a) { Repo_update_('APPROVALS', a.approval_id, { is_valid: false }); });
  var news = Repo_getById_('NEWS_REQUESTS', newsId);
  if (news.status === STATUS.APPROVED || news.status === STATUS.SCHEDULED) {
    Workflow_apply_(SYSTEM_ACTOR, newsId, target, { remark: reason || 'มีการแก้ไขหลังอนุมัติ' });
  }
}

/** Map statuses to coarse Kanban columns (9.4). */
var KANBAN_COLUMNS = [
  { key: 'NEW', label: 'ข่าวใหม่', statuses: ['SUBMITTED', 'RECEIVED'] },
  { key: 'WAIT_INFO', label: 'รอข้อมูล', statuses: ['NEED_INFO'] },
  { key: 'ANALYSIS', label: 'วิเคราะห์ข่าว', statuses: ['ASSIGNED', 'CONTENT_PROCESSING', 'CONTENT_REVISION'] },
  { key: 'PRODUCTION', label: 'ผลิตสื่อ', statuses: ['CONTENT_APPROVED', 'MEDIA_PRODUCTION', 'MEDIA_REVISION'] },
  { key: 'REVIEW', label: 'ตรวจสอบ', statuses: ['CONTENT_REVIEW', 'MEDIA_REVIEW'] },
  { key: 'APPROVAL', label: 'รออนุมัติ', statuses: ['PENDING_APPROVAL'] },
  { key: 'PUBLISH', label: 'รอเผยแพร่', statuses: ['APPROVED', 'SCHEDULED', 'PARTIALLY_PUBLISHED'] },
  { key: 'DONE', label: 'เสร็จสิ้น', statuses: ['PUBLISHED', 'COMPLETED'] }
];

/** Progress percentage for the tracking UI. */
var STATUS_PROGRESS = {
  DRAFT: 0, SUBMITTED: 10, NEED_INFO: 10, RECEIVED: 15, ASSIGNED: 20, CONTENT_PROCESSING: 30, CONTENT_REVIEW: 40,
  CONTENT_REVISION: 35, CONTENT_APPROVED: 50, MEDIA_PRODUCTION: 60, MEDIA_REVIEW: 70, MEDIA_REVISION: 65,
  PENDING_APPROVAL: 80, APPROVED: 85, SCHEDULED: 88, PARTIALLY_PUBLISHED: 92, PUBLISHED: 96, COMPLETED: 100,
  REJECTED: 100, CANCELLED: 100
};
