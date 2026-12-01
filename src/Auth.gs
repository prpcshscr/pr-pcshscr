/**
 * Auth.gs — server-side authentication.
 *
 * Deployment model: Web App "Execute as: Me (owner)", "Who has access: anyone within <domain>".
 * Identity = Session.getActiveUser().getEmail(). In a same-domain Workspace deployment this is the
 * signed-in user. Session.getEffectiveUser() (the owner) is NEVER used as the user's identity.
 * If the email is empty (e.g. consumer accounts / cross-domain), access is denied.
 */

var AUTH_MEMO_ = null;

function Auth_activeEmail_() {
  // GitHub Pages mode: identity comes from a Google ID token verified by ApiGateway.gs (doPost) for THIS request only.
  if (REQUEST_CTX_.verifiedEmail) return REQUEST_CTX_.verifiedEmail;
  var email = '';
  try { email = Session.getActiveUser().getEmail(); } catch (e) { email = ''; }
  return String(email || '').trim().toLowerCase();
}

function Auth_allowedDomains_() {
  return getProp_(PROP.ALLOWED_DOMAINS, '')
    .split(',')
    .map(function (d) { return d.trim().toLowerCase(); })
    .filter(function (d) { return d; });
}

function Auth_isDomainAllowed_(email) {
  var domains = Auth_allowedDomains_();
  if (!domains.length) return false; // fail closed: domains must be configured
  var domain = email.split('@')[1] || '';
  return domains.indexOf(domain) >= 0;
}

/** Resolve the current user (+ role codes) from server-side data only. */
function Auth_currentUser_() {
  if (AUTH_MEMO_) return AUTH_MEMO_;
  var email = Auth_activeEmail_();
  if (!email) fail_(ERR.AUTH_NO_EMAIL);
  if (!Auth_isDomainAllowed_(email)) fail_(ERR.AUTH_DOMAIN);

  var user = null;
  var users = Db_read_('USERS').rows;
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].email).toLowerCase() === email) { user = users[i]; break; }
  }
  if (!user) fail_(ERR.AUTH_NOT_REGISTERED);
  if (!toBool_(user.is_active)) fail_(ERR.AUTH_SUSPENDED);

  var roles = Auth_rolesOf_(user.user_id);
  AUTH_MEMO_ = {
    user_id: user.user_id,
    email: email,
    full_name: user.full_name,
    department_id: user.department_id,
    position: user.position,
    phone: user.phone,
    roles: roles
  };
  return AUTH_MEMO_;
}

/** Role codes for a user. Every active registered user implicitly has USER. */
function Auth_rolesOf_(userId) {
  var roleById = {};
  Db_read_('ROLES').rows.forEach(function (r) { if (toBool_(r.is_active)) roleById[r.role_id] = r.role_code; });
  var codes = [ROLE.USER];
  Db_read_('USER_ROLES').rows.forEach(function (ur) {
    if (ur.user_id === userId && roleById[ur.role_id] && codes.indexOf(roleById[ur.role_id]) < 0) {
      codes.push(roleById[ur.role_id]);
    }
  });
  return codes;
}

function Auth_hasRole_(user, role) {
  return user.roles.indexOf(role) >= 0;
}

function Auth_isStaff_(user) {
  return user.roles.some(function (r) { return r !== ROLE.USER; });
}

function Auth_touchLogin_(user) {
  try {
    withLock_(function () { Repo_update_('USERS', user.user_id, { last_login_at: nowIso_() }); }, 5000);
  } catch (e) { /* non-critical */ }
}
