/**
 * ErrorHandler.gs — AppError type and the handle_() wrapper used by every client-callable API.
 */

function AppError(code, message, details) {
  this.name = 'AppError';
  this.code = code;
  this.message = message;
  this.details = details || null;
}
AppError.prototype = Object.create(Error.prototype);
AppError.prototype.constructor = AppError;

var ERR = {
  AUTH_NO_EMAIL: 'AUTH_NO_EMAIL',
  AUTH_DOMAIN: 'AUTH_DOMAIN',
  AUTH_NOT_REGISTERED: 'AUTH_NOT_REGISTERED',
  AUTH_SUSPENDED: 'AUTH_SUSPENDED',
  AUTH_TOKEN: 'AUTH_TOKEN',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  VALIDATION: 'VALIDATION',
  CONFLICT: 'CONFLICT',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  RATE_LIMIT: 'RATE_LIMIT',
  LOCK_TIMEOUT: 'LOCK_TIMEOUT',
  NOT_CONFIGURED: 'NOT_CONFIGURED',
  INTERNAL: 'INTERNAL'
};

var ERR_TH = {
  AUTH_NO_EMAIL: 'ไม่สามารถยืนยันตัวตนจากบัญชี Google ได้ กรุณาเข้าสู่ระบบด้วยบัญชีของโรงเรียน หรือติดต่อผู้ดูแลระบบ',
  AUTH_DOMAIN: 'บัญชีนี้ไม่ได้อยู่ในโดเมนที่ได้รับอนุญาต',
  AUTH_NOT_REGISTERED: 'บัญชีนี้ยังไม่ได้ลงทะเบียนในระบบ กรุณาติดต่อผู้ดูแลระบบ',
  AUTH_SUSPENDED: 'บัญชีนี้ถูกระงับการใช้งาน',
  AUTH_TOKEN: 'กรุณาเข้าสู่ระบบด้วยบัญชี Google อีกครั้ง',
  FORBIDDEN: 'คุณไม่มีสิทธิ์ดำเนินการนี้',
  NOT_FOUND: 'ไม่พบข้อมูลที่ต้องการ',
  VALIDATION: 'ข้อมูลไม่ถูกต้องหรือไม่ครบถ้วน',
  CONFLICT: 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดข้อมูลใหม่',
  INVALID_TRANSITION: 'ไม่สามารถเปลี่ยนสถานะตามที่ร้องขอได้',
  RATE_LIMIT: 'มีการส่งคำขอถี่เกินไป กรุณารอสักครู่',
  LOCK_TIMEOUT: 'ระบบกำลังประมวลผลคำขออื่น กรุณาลองใหม่อีกครั้ง',
  NOT_CONFIGURED: 'ระบบยังไม่ได้ตั้งค่าเรียบร้อย กรุณาติดต่อผู้ดูแลระบบ',
  INTERNAL: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง'
};

function fail_(code, message, details) {
  throw new AppError(code, message || ERR_TH[code] || ERR_TH.INTERNAL, details);
}

/** Per-execution request context (Apps Script runs one request per execution). */
var REQUEST_CTX_ = { requestId: null, verifiedEmail: '' };

function currentRequestId_() {
  if (!REQUEST_CTX_.requestId) REQUEST_CTX_.requestId = uuid_();
  return REQUEST_CTX_.requestId;
}

/**
 * Wrap a client API call: authenticate, rate-limit, run, map errors to a safe envelope.
 * fn receives (user) — the server-resolved user. Returns {ok, data} or {ok:false, error}.
 */
function handle_(operation, fn, options) {
  var started = Date.now();
  REQUEST_CTX_.requestId = uuid_();
  var opts = options || {};
  try {
    var user = Auth_currentUser_();
    if (!opts.skipRateLimit) rateLimit_(user.user_id);
    var data = fn(user);
    logPerf_(operation, started, true);
    return { ok: true, data: data === undefined ? null : data, requestId: REQUEST_CTX_.requestId };
  } catch (e) {
    logPerf_(operation, started, false);
    return errorEnvelope_(e, operation);
  }
}

function errorEnvelope_(e, operation) {
  var isApp = e && e.name === 'AppError';
  var code = isApp ? e.code : ERR.INTERNAL;
  if (!isApp) {
    // Never return stack traces or raw messages to the client. Log a sanitized version.
    console.error(JSON.stringify({ op: operation, requestId: REQUEST_CTX_.requestId, error: redact_(String(e && e.message)) }));
  }
  var env = getProp_(PROP.APP_ENV, 'production');
  return {
    ok: false,
    error: {
      code: code,
      message: isApp ? e.message : ERR_TH.INTERNAL,
      details: isApp ? e.details : (env === 'development' ? redact_(String(e && e.message)) : null)
    },
    requestId: REQUEST_CTX_.requestId
  };
}

/** Remove emails and long tokens from log text. */
function redact_(text) {
  return String(text || '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/[A-Za-z0-9_\-]{32,}/g, function (m) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m) ? m : '[token]'; });
}

function logPerf_(operation, started, ok) {
  var ms = Date.now() - started;
  if (ms > 5000 || !ok) console.log(JSON.stringify({ op: operation, ms: ms, ok: ok, requestId: REQUEST_CTX_.requestId }));
}

/** Simple per-user fixed-window rate limit using CacheService. */
function rateLimit_(userId) {
  var limit = toNum_(Settings_get_('rate_limit_per_minute'), 60);
  var cache = CacheService.getScriptCache();
  var key = 'rl:' + userId + ':' + Math.floor(Date.now() / 60000);
  var count = toNum_(cache.get(key), 0) + 1;
  cache.put(key, String(count), 90);
  if (count > limit) fail_(ERR.RATE_LIMIT);
}
