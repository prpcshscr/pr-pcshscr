/**
 * Authorization.gs — RBAC + object-level authorization. All checks run on the server.
 * ROLE_PERMISSION_MAP is the default seeded into PERMISSIONS / ROLE_PERMISSIONS by setup.
 * At runtime the sheet is authoritative so SUPER_ADMIN can adjust it.
 */

var ROLE_PERMISSION_MAP = {
  USER: [PERM.NEWS_CREATE, PERM.NEWS_VIEW_OWN],
  PR_COORDINATOR: [PERM.NEWS_VIEW_ALL, PERM.NEWS_RECEIVE, PERM.NEWS_REQUEST_INFO, PERM.NEWS_ASSIGN,
    PERM.NEWS_SET_PRIORITY, PERM.NEWS_CLOSE, PERM.NEWS_CANCEL_ANY, PERM.DASHBOARD_ADMIN, PERM.REPORT_EXPORT],
  CONTENT_EDITOR: [PERM.NEWS_VIEW_ASSIGNED, PERM.CONTENT_EDIT, PERM.CONTENT_AI],
  MEDIA_CREATOR: [PERM.NEWS_VIEW_ASSIGNED, PERM.MEDIA_UPLOAD],
  REVIEWER: [PERM.NEWS_VIEW_ASSIGNED, PERM.REVIEW_PERFORM],
  APPROVER: [PERM.NEWS_VIEW_ALL, PERM.APPROVAL_DECIDE, PERM.DASHBOARD_EXECUTIVE, PERM.DASHBOARD_ADMIN, PERM.REPORT_EXPORT],
  PUBLISHER: [PERM.NEWS_VIEW_ASSIGNED, PERM.PUBLISH_RECORD],
  SUPER_ADMIN: [PERM.NEWS_VIEW_ALL, PERM.DASHBOARD_ADMIN, PERM.REPORT_EXPORT, PERM.USER_MANAGE,
    PERM.SETTINGS_MANAGE, PERM.AUDIT_VIEW, PERM.BACKUP_RUN]
};

var PERM_MEMO_ = null;

/** role_code -> [permission_code] from sheets, falling back to defaults when tables are empty. */
function Authz_rolePermissions_() {
  if (PERM_MEMO_) return PERM_MEMO_;
  var map = {};
  try {
    var roleCode = {};
    Db_read_('ROLES').rows.forEach(function (r) { if (toBool_(r.is_active)) roleCode[r.role_id] = r.role_code; });
    var permCode = {};
    Db_read_('PERMISSIONS').rows.forEach(function (p) { permCode[p.permission_id] = p.permission_code; });
    Db_read_('ROLE_PERMISSIONS').rows.forEach(function (rp) {
      var rc = roleCode[rp.role_id], pc = permCode[rp.permission_id];
      if (!rc || !pc) return;
      (map[rc] = map[rc] || []).push(pc);
    });
  } catch (e) { map = {}; }
  if (!Object.keys(map).length) map = ROLE_PERMISSION_MAP;
  PERM_MEMO_ = map;
  return map;
}

function Authz_can_(user, permission) {
  var map = Authz_rolePermissions_();
  return user.roles.some(function (r) { return (map[r] || []).indexOf(permission) >= 0; });
}

function Authz_require_(user, permission) {
  if (!Authz_can_(user, permission)) fail_(ERR.FORBIDDEN);
}

function Authz_requireAny_(user, permissions) {
  for (var i = 0; i < permissions.length; i++) if (Authz_can_(user, permissions[i])) return;
  fail_(ERR.FORBIDDEN);
}

/** Active assignments of a user on a news item (optionally for a role). */
function Authz_assignmentsOf_(userId, newsId, role) {
  return Repo_where_('ASSIGNMENTS', function (a) {
    return a.assignee_id === userId && a.news_id === newsId && a.status !== 'CANCELLED' &&
      (!role || a.assigned_role === role);
  });
}

function Authz_isAssigned_(user, newsId, role) {
  return Authz_assignmentsOf_(user.user_id, newsId, role).length > 0;
}

/** Object-level read access to a news item. */
function Authz_canViewNews_(user, news) {
  if (!news || toBool_(news.is_deleted)) return false;
  if (news.owner_id === user.user_id) return true;
  if (news.status === STATUS.DRAFT) return false; // drafts are private to the owner
  if (Authz_can_(user, PERM.NEWS_VIEW_ALL)) return true;
  if (Authz_can_(user, PERM.NEWS_VIEW_ASSIGNED) && Authz_isAssigned_(user, news.news_id)) return true;
  return false;
}

/** Load a news item and enforce view access. Returns NOT_FOUND (not FORBIDDEN) to avoid ID probing. */
function Authz_loadNewsForView_(user, newsId) {
  var news = Repo_findById_('NEWS_REQUESTS', newsId);
  if (!news || !Authz_canViewNews_(user, news)) fail_(ERR.NOT_FOUND);
  return news;
}

function Authz_isOwner_(user, news) {
  return news.owner_id === user.user_id;
}
