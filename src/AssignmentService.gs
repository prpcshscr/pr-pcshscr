/**
 * AssignmentService.gs — assigning people to news/media tasks, workload, priority and deadlines.
 * Separation of duties: a reviewer on a news item cannot also be its content editor or media creator.
 */

var ASSIGNABLE_ROLES = [ROLE.PR_COORDINATOR, ROLE.CONTENT_EDITOR, ROLE.MEDIA_CREATOR, ROLE.REVIEWER, ROLE.APPROVER, ROLE.PUBLISHER];
var CLOSED_STATUSES_ = [STATUS.DRAFT, STATUS.COMPLETED, STATUS.REJECTED, STATUS.CANCELLED];

/** Create one MEDIA_TASK per requested media type (idempotent). Call inside withLock_(). */
function Assignment_ensureMediaTasks_(news) {
  var existing = Repo_where_('MEDIA_TASKS', { news_id: news.news_id });
  var have = {};
  existing.forEach(function (t) { have[t.media_type_id] = true; });
  var seq = existing.length;
  var created = [];
  Repo_where_('NEWS_MEDIA_REQUESTS', { news_id: news.news_id }).forEach(function (req) {
    if (have[req.media_type_id]) return;
    seq++;
    var mt = Repo_findById_('MEDIA_TYPES', req.media_type_id) || {};
    var due = req.due_at || (news.requested_publish_at && new Date(news.requested_publish_at) > new Date()
      ? news.requested_publish_at
      : new Date(Date.now() + toNum_(mt.default_sla_hours, 48) * 3600000).toISOString());
    created.push(Repo_insert_('MEDIA_TASKS', {
      news_id: news.news_id, media_type_id: req.media_type_id, task_code: subCode_(news.news_code, 'M', seq),
      assignee_id: '', status: 'PENDING', production_brief: '', due_at: due, current_version_id: ''
    }));
  });
  return created;
}

/** People holding a role, with their current active workload. */
function Assignment_candidates_(user, role) {
  Authz_require_(user, PERM.NEWS_ASSIGN);
  if (ASSIGNABLE_ROLES.indexOf(role) < 0) fail_(ERR.VALIDATION);
  var users = {};
  Repo_all_('USERS').forEach(function (u) { if (toBool_(u.is_active)) users[u.user_id] = u; });
  var load = {};
  Repo_where_('ASSIGNMENTS', { status: 'ACTIVE' }).forEach(function (a) { load[a.assignee_id] = (load[a.assignee_id] || 0) + 1; });
  return Notify_usersWithRole_(role).filter(function (id) { return users[id]; }).map(function (id) {
    return { user_id: id, full_name: users[id].full_name, position: users[id].position, active_tasks: load[id] || 0 };
  }).sort(function (a, b) { return a.active_tasks - b.active_tasks; });
}

function Assignment_conflictMessage_(newsId, assigneeId, role) {
  var active = Repo_where_('ASSIGNMENTS', function (a) { return a.news_id === newsId && a.assignee_id === assigneeId && a.status === 'ACTIVE'; })
    .map(function (a) { return a.assigned_role; });
  if (role === ROLE.REVIEWER && (active.indexOf(ROLE.CONTENT_EDITOR) >= 0 || active.indexOf(ROLE.MEDIA_CREATOR) >= 0)) {
    return 'ผู้ตรวจสอบต้องไม่ใช่ผู้จัดทำเนื้อหาหรือผู้ผลิตสื่อของข่าวเดียวกัน';
  }
  if ((role === ROLE.CONTENT_EDITOR || role === ROLE.MEDIA_CREATOR) && active.indexOf(ROLE.REVIEWER) >= 0) {
    return 'บุคคลนี้เป็นผู้ตรวจสอบของข่าวนี้อยู่แล้ว';
  }
  return '';
}

/** p: { news_id, role, assignee_id, task_id?, due_at? } */
function Assignment_assign_(user, p) {
  Authz_require_(user, PERM.NEWS_ASSIGN);
  if (ASSIGNABLE_ROLES.indexOf(p.role) < 0) fail_(ERR.VALIDATION, 'บทบาทไม่ถูกต้อง');
  if (p.due_at && !isIsoDate_(p.due_at)) fail_(ERR.VALIDATION, 'รูปแบบวันที่ไม่ถูกต้อง');
  return withLock_(function () {
    var news = Repo_getById_('NEWS_REQUESTS', p.news_id);
    if (CLOSED_STATUSES_.indexOf(news.status) >= 0) fail_(ERR.VALIDATION, 'ไม่สามารถมอบหมายงานในสถานะนี้');
    var assignee = Repo_findById_('USERS', p.assignee_id);
    if (!assignee || !toBool_(assignee.is_active)) fail_(ERR.VALIDATION, 'ไม่พบผู้รับมอบหมาย');
    if (Auth_rolesOf_(assignee.user_id).indexOf(p.role) < 0) fail_(ERR.VALIDATION, 'ผู้รับมอบหมายไม่มีบทบาท ' + ROLE_NAMES_TH[p.role]);
    var conflict = Assignment_conflictMessage_(news.news_id, assignee.user_id, p.role);
    if (conflict) fail_(ERR.VALIDATION, conflict);

    var task = null;
    if (p.task_id) {
      task = Repo_getById_('MEDIA_TASKS', p.task_id);
      if (task.news_id !== news.news_id) fail_(ERR.VALIDATION);
      if (p.role !== ROLE.MEDIA_CREATOR) fail_(ERR.VALIDATION, 'งานผลิตสื่อมอบหมายได้เฉพาะฝ่ายผลิตสื่อ');
      // One creator per task: cancel the previous active assignment on this task.
      Repo_where_('ASSIGNMENTS', { task_id: task.task_id, status: 'ACTIVE' }).forEach(function (a) {
        Repo_update_('ASSIGNMENTS', a.assignment_id, { status: 'CANCELLED' });
      });
      Repo_update_('MEDIA_TASKS', task.task_id, { assignee_id: assignee.user_id, due_at: p.due_at || task.due_at, status: task.status === 'PENDING' ? 'ASSIGNED' : task.status });
    } else {
      var dup = Repo_where_('ASSIGNMENTS', function (a) {
        return a.news_id === news.news_id && a.assignee_id === assignee.user_id && a.assigned_role === p.role && !a.task_id && a.status === 'ACTIVE';
      });
      if (dup.length) return Repo_public_(dup[0]);
    }
    var rec = Repo_insert_('ASSIGNMENTS', {
      news_id: news.news_id, task_id: task ? task.task_id : '', assignee_id: assignee.user_id, assigned_role: p.role,
      assigned_by: user.user_id, assigned_at: nowIso_(), due_at: p.due_at || news.due_at || '', status: 'ACTIVE', completed_at: ''
    });
    Audit_log_(user.user_id, 'ASSIGN', 'ASSIGNMENTS', rec.assignment_id, '', 1, { news_id: news.news_id, role: p.role });
    Notify_send_([assignee.user_id], news.news_id, 'TASK_ASSIGNED', 'มีงานใหม่ที่ได้รับมอบหมาย',
      (task ? task.task_code : news.news_code) + ' ' + news.title + ' (' + ROLE_NAMES_TH[p.role] + ')');
    return Repo_public_(rec);
  });
}

function Assignment_cancel_(user, assignmentId) {
  Authz_require_(user, PERM.NEWS_ASSIGN);
  return withLock_(function () {
    var a = Repo_getById_('ASSIGNMENTS', assignmentId);
    Repo_update_('ASSIGNMENTS', assignmentId, { status: 'CANCELLED' });
    if (a.task_id) Repo_update_('MEDIA_TASKS', a.task_id, { assignee_id: '' });
    Audit_log_(user.user_id, 'UNASSIGN', 'ASSIGNMENTS', assignmentId, '', '', { news_id: a.news_id });
    return { cancelled: true };
  });
}

/** Coordinator confirms priority; due date is recomputed from submission time. */
function Assignment_setPriority_(user, newsId, priority, rowVersion) {
  Authz_require_(user, PERM.NEWS_SET_PRIORITY);
  if (!PRIORITY[priority]) fail_(ERR.VALIDATION);
  return withLock_(function () {
    var news = Repo_getById_('NEWS_REQUESTS', newsId);
    if (CLOSED_STATUSES_.indexOf(news.status) >= 0) fail_(ERR.VALIDATION);
    var patch = { priority_confirmed: priority };
    if (news.submitted_at) patch.due_at = SLA_computeDue_(news.submitted_at, priority, 'completion');
    var u = Repo_update_('NEWS_REQUESTS', newsId, patch, rowVersion);
    Audit_log_(user.user_id, 'SET_PRIORITY', 'NEWS_REQUESTS', newsId, toNum_(u.row_version) - 1, u.row_version, { priority: priority });
    return { row_version: toNum_(u.row_version), due_at: u.due_at };
  });
}

/** Manual deadline override (audited). */
function Assignment_setDue_(user, newsId, dueAt, rowVersion) {
  Authz_require_(user, PERM.NEWS_ASSIGN);
  if (!isIsoDate_(dueAt)) fail_(ERR.VALIDATION, 'รูปแบบวันที่ไม่ถูกต้อง');
  return withLock_(function () {
    var u = Repo_update_('NEWS_REQUESTS', newsId, { due_at: new Date(dueAt).toISOString() }, rowVersion);
    Audit_log_(user.user_id, 'SET_DUE', 'NEWS_REQUESTS', newsId, toNum_(u.row_version) - 1, u.row_version, { due_at: u.due_at });
    return { row_version: toNum_(u.row_version), due_at: u.due_at };
  });
}

/** Kanban data: news grouped into columns (visible items only). */
function Assignment_board_(user, query) {
  var q = query || {};
  var cats = News_categoryNames_();
  var users = Users_nameMap_();
  var cutoff = Date.now() - 30 * 24 * 3600000; // finished items: last 30 days only
  var rows = News_applyQuery_(News_visibleForStaff_(user), q).filter(function (n) {
    return ['COMPLETED', 'PUBLISHED'].indexOf(n.status) < 0 || new Date(n.updated_at).getTime() >= cutoff;
  }).sort(function (a, b) { return (a.due_at || '9') < (b.due_at || '9') ? -1 : 1; })
    .map(function (n) { var r = News_listRow_(n, cats); r.owner_name = users[n.owner_id] || ''; return r; });
  return KANBAN_COLUMNS.map(function (col) {
    return { key: col.key, label: col.label, statuses: col.statuses,
      items: rows.filter(function (n) { return col.statuses.indexOf(n.status) >= 0; }) };
  });
}

/** Calendar events for a date range (event dates, deadlines, requested publish dates, real publish dates). */
function Assignment_calendar_(user, fromIso, toIso) {
  var from = new Date(fromIso).getTime(), to = new Date(toIso).getTime();
  if (isNaN(from) || isNaN(to) || to - from > 100 * 24 * 3600000) fail_(ERR.VALIDATION, 'ช่วงวันที่ไม่ถูกต้อง');
  var visible = News_visibleForStaff_(user);
  var ids = {};
  visible.forEach(function (n) { ids[n.news_id] = n; });
  var inRange = function (d) { var t = new Date(d).getTime(); return d && t >= from && t <= to; };
  var events = [];
  Repo_all_('NEWS_REQUESTS').forEach(function (n) {
    if (!ids[n.news_id]) return;
    var base = { news_id: n.news_id, news_code: n.news_code, title: n.short_title || n.title };
    if (inRange(n.event_start_at)) events.push(Object.assign({ type: 'EVENT', date: n.event_start_at, label: 'วันจัดกิจกรรม' }, base));
    if (inRange(n.due_at)) events.push(Object.assign({ type: 'DEADLINE', date: n.due_at, label: 'Deadline' }, base));
    if (inRange(n.requested_publish_at)) events.push(Object.assign({ type: 'PUBLISH_REQUEST', date: n.requested_publish_at, label: 'วันที่ต้องการเผยแพร่' }, base));
  });
  Repo_all_('MEDIA_TASKS').forEach(function (t) {
    if (ids[t.news_id] && inRange(t.due_at)) events.push({ type: 'MEDIA_DUE', date: t.due_at, label: 'กำหนดผลิตสื่อ', news_id: t.news_id, news_code: t.task_code, title: ids[t.news_id].title });
  });
  Repo_all_('PUBLICATIONS').forEach(function (p) {
    if (ids[p.news_id] && p.status === 'PUBLISHED' && inRange(p.published_at)) events.push({ type: 'PUBLISHED', date: p.published_at, label: 'เผยแพร่จริง', news_id: p.news_id, news_code: ids[p.news_id].news_code, title: ids[p.news_id].title });
  });
  return events.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
}
