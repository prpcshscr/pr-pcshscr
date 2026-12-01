/**
 * ApiGateway.gs — JSON API for a frontend hosted OUTSIDE Apps Script (GitHub Pages).
 *
 *   POST <web app /exec URL>   Content-Type: text/plain   (a "simple" CORS request: no preflight)
 *   body: {"fn":"apiBootstrap","args":[...],"idToken":"<Google ID token>"}
 *   reply: the same {ok, data | error, requestId} envelope as google.script.run
 *
 * Identity: the browser signs in with Google Identity Services and sends the ID token. The server verifies it
 * with Google (tokeninfo) and checks: issuer, audience == Script Property GOOGLE_CLIENT_ID, expiry,
 * email_verified and the domain allowlist. Only then is the email used — for this request only — and the usual
 * USERS allowlist + RBAC apply exactly as in the HTML Service mode. Role/email/user id from the client are never used.
 *
 * Only functions named api* can be called. Setup, triggers and private functions are unreachable.
 * Deployment for this mode: Execute as "Me", Who has access "Anyone" (Google sign-in is enforced by the token check).
 */

var GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
var TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';

/** Verify a Google ID token and return the verified, allowlisted email. Throws AppError AUTH_TOKEN / AUTH_DOMAIN. */
function Gateway_verifyIdToken_(idToken) {
  var clientId = getProp_(PROP.GOOGLE_CLIENT_ID);
  if (!clientId) fail_(ERR.NOT_CONFIGURED, 'ยังไม่ได้ตั้งค่า GOOGLE_CLIENT_ID ใน Script Properties');
  var token = String(idToken || '');
  if (!/^[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+$/.test(token) || token.length > 4096) fail_(ERR.AUTH_TOKEN);

  // Cache verified tokens (keyed by a hash, never the token itself) until shortly before they expire.
  var digest = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  var cache = CacheService.getScriptCache();
  var cached = parseJson_(cache.get('idt:' + digest), null);
  if (cached && cached.exp * 1000 > Date.now()) return cached.email;

  var res = UrlFetchApp.fetch(TOKENINFO_URL, { method: 'post', payload: { id_token: token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) fail_(ERR.AUTH_TOKEN);
  var c = parseJson_(res.getContentText(), {});
  var exp = toNum_(c.exp, 0);
  if (GOOGLE_ISSUERS.indexOf(c.iss) < 0) fail_(ERR.AUTH_TOKEN);
  if (c.aud !== clientId) fail_(ERR.AUTH_TOKEN);
  if (!exp || exp * 1000 <= Date.now()) fail_(ERR.AUTH_TOKEN);
  if (String(c.email_verified) !== 'true') fail_(ERR.AUTH_TOKEN);
  var email = String(c.email || '').trim().toLowerCase();
  if (!email) fail_(ERR.AUTH_TOKEN);
  if (!Auth_isDomainAllowed_(email)) fail_(ERR.AUTH_DOMAIN);

  var ttl = Math.min(Math.floor(exp - Date.now() / 1000) - 60, 21600);
  if (ttl > 0) cache.put('idt:' + digest, JSON.stringify({ email: email, exp: exp }), ttl);
  return email;
}

function Gateway_json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Web App POST entry point (GitHub Pages frontend). */
function doPost(e) {
  REQUEST_CTX_.verifiedEmail = '';
  REQUEST_CTX_.requestId = uuid_();
  var body = parseJson_(e && e.postData && e.postData.contents, null);
  if (!body || typeof body.fn !== 'string') {
    return Gateway_json_({ ok: false, error: { code: ERR.VALIDATION, message: ERR_TH.VALIDATION, details: null }, requestId: REQUEST_CTX_.requestId });
  }
  var fn = body.fn;
  var target = /^api[A-Z]\w*$/.test(fn) ? globalThis[fn] : null;
  if (typeof target !== 'function') {
    return Gateway_json_({ ok: false, error: { code: ERR.NOT_FOUND, message: ERR_TH.NOT_FOUND, details: null }, requestId: REQUEST_CTX_.requestId });
  }
  try {
    REQUEST_CTX_.verifiedEmail = Gateway_verifyIdToken_(body.idToken);
  } catch (err) {
    return Gateway_json_(errorEnvelope_(err, 'gateway:' + fn));
  }
  var args = Array.isArray(body.args) ? body.args.slice(0, 10) : [];
  var result;
  try {
    result = target.apply(null, args); // every api* goes through handle_(): user lookup, RBAC, rate limit, safe errors
  } finally {
    REQUEST_CTX_.verifiedEmail = '';
  }
  return Gateway_json_(result);
}
