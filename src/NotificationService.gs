/**
 * NotificationService.gs — in-app notifications (primary) + queued email (optional).
 * Messages contain only the news code/title and a status — never student personal data.
 */

function Notify_usersWithRole_(roleCode) {
  var role = Repo_first_('ROLES', { role_code: roleCode });
  if (!role) return [];
  var active = {};
  Repo_all_('USERS').forEach(function (u) { if (toBool_(u.is_active)) active[u.user_id] = true; });
  return Repo_where_('USER_ROLES', { role_id: role.role_id })
    .map(function (ur) { return ur.user_id; })
    .filter(function (id) { return active[id]; });
}

function Notify_assignees_(newsId, role) {
  return Repo_where_('ASSIGNMENTS', function (a) {
    return a.news_id === newsId && a.status === 'ACTIVE' && (!role || a.assigned_role === role);
  }).map(function (a) { return a.assignee_id; });
}

/**
 * Create in-app notifications for unique recipients; optionally queue email.
 * dedupeKey (optional) prevents the same notification being created twice.
 */
function Notify_send_(recipientIds, newsId, type, title, message, dedupeKey) {
  var seen = {};
  var unique = (recipientIds || []).filter(function (id) {
    if (!id || seen[id] || id === 'SYSTEM') return false;
    seen[id] = true; return true;
  });
  if (!unique.length) return;
  if (dedupeKey) {
    var cache = CacheService.getScriptCache();
    if (cache.get('nd:' + dedupeKey)) return;
    cache.put('nd:' + dedupeKey, '1', 6 * 3600);
  }
  var now = nowIso_();
  Repo_insertMany_('NOTIFICATIONS', unique.map(function (id) {
    return { recipient_id: id, news_id: newsId || '', notification_type: type, title: title,
      message: cleanText_(message, 500), is_read: false, created_at: now, read_at: '' };
  }));
  if (toBool_(Settings_get_('email_notifications_enabled'))) {
    unique.forEach(function (id) {
      Queue_enqueue_('EMAIL', newsId, { recipient_id: id, title: title, message: cleanText_(message, 500) },
        dedupeKey ? dedupeKey + ':' + id : '');
    });
  }
}

function Notify_onStatusChange_(news, from, to, remark, actor) {
  var label = (news.news_code || 'ข่าว') + ' ' + news.title;
  var owner = [news.owner_id];
  var coord = Notify_usersWithRole_(ROLE.PR_COORDINATOR);
  var map = {
    SUBMITTED: from === STATUS.NEED_INFO
      ? [coord.concat(Notify_assignees_(news.news_id, ROLE.PR_COORDINATOR)), 'NEWS_INFO_ADDED', 'ผู้ส่งเพิ่มเติมข้อมูลแล้ว']
      : [coord, 'NEWS_NEW', 'มีข่าวใหม่รอรับเรื่อง'],
    RECEIVED: [owner, 'NEWS_RECEIVED', 'รับเรื่องแล้ว'],
    NEED_INFO: [owner, 'NEWS_NEED_INFO', 'ต้องการข้อมูลเพิ่มเติม'],
    ASSIGNED: [owner, 'NEWS_ASSIGNED', 'มอบหมายผู้รับผิดชอบแล้ว'],
    CONTENT_REVIEW: [Notify_assignees_(news.news_id, ROLE.REVIEWER), 'REVIEW_PENDING', 'มีเนื้อหารอตรวจสอบ'],
    CONTENT_REVISION: [Notify_assignees_(news.news_id, ROLE.CONTENT_EDITOR), 'REVISION_REQUIRED', 'เนื้อหาต้องแก้ไข'],
    MEDIA_PRODUCTION: [Notify_assignees_(news.news_id, ROLE.MEDIA_CREATOR), 'TASK_ASSIGNED', 'มีงานผลิตสื่อ'],
    MEDIA_REVIEW: [Notify_assignees_(news.news_id, ROLE.REVIEWER), 'REVIEW_PENDING', 'มีสื่อรอตรวจสอบ'],
    MEDIA_REVISION: [Notify_assignees_(news.news_id, ROLE.MEDIA_CREATOR), 'REVISION_REQUIRED', 'สื่อต้องแก้ไข'],
    PENDING_APPROVAL: [Notify_usersWithRole_(ROLE.APPROVER), 'APPROVAL_PENDING', 'มีข่าวรออนุมัติ'],
    APPROVED: [owner.concat(Notify_assignees_(news.news_id, ROLE.PUBLISHER)), 'NEWS_APPROVED', 'อนุมัติแล้ว'],
    PUBLISHED: [owner.concat(coord), 'NEWS_PUBLISHED', 'เผยแพร่แล้ว'],
    PARTIALLY_PUBLISHED: [owner, 'NEWS_PUBLISHED', 'เผยแพร่บางช่องทางแล้ว'],
    COMPLETED: [owner, 'NEWS_COMPLETED', 'ปิดงานแล้ว กรุณาประเมินความพึงพอใจ'],
    REJECTED: [owner.concat(Notify_assignees_(news.news_id)), 'NEWS_REJECTED', 'ไม่ได้รับอนุมัติ'],
    CANCELLED: [owner.concat(Notify_assignees_(news.news_id)), 'NEWS_CANCELLED', 'ยกเลิกงาน']
  };
  var m = map[to];
  if (!m) return;
  var recipients = m[0].filter(function (id) { return id !== actor.user_id; });
  var msg = label + (remark ? ' — ' + remark : '');
  Notify_send_(recipients, news.news_id, m[1], m[2], msg);
}

/** Client: list my notifications (paginated). */
function Notify_listMine_(user, query) {
  var q = query || {};
  var rows = Repo_where_('NOTIFICATIONS', { recipient_id: user.user_id });
  if (q.unreadOnly) rows = rows.filter(function (r) { return !toBool_(r.is_read); });
  var unread = rows.filter(function (r) { return !toBool_(r.is_read); }).length;
  var page = Repo_paginate_(rows, q.page, q.pageSize || 20, 'created_at', 'desc');
  page.items = page.items.map(function (n) { return Repo_public_(n); });
  page.unread = q.unreadOnly ? page.total : unread;
  return page;
}

function Notify_markRead_(user, ids, all) {
  return withLock_(function () {
    var rows = Repo_where_('NOTIFICATIONS', function (n) {
      return n.recipient_id === user.user_id && !toBool_(n.is_read) && (all || (ids || []).indexOf(n.notification_id) >= 0);
    });
    var now = nowIso_();
    rows.forEach(function (r) { r.is_read = true; r.read_at = now; });
    Db_writeRows_('NOTIFICATIONS', rows);
    return { updated: rows.length };
  });
}

function Notify_unreadCount_(user) {
  return Repo_where_('NOTIFICATIONS', function (n) { return n.recipient_id === user.user_id && !toBool_(n.is_read); }).length;
}
