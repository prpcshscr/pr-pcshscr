/* GitHub Pages mode — doPost JSON gateway with Google ID-token sign-in. Google's tokeninfo is mocked. */

var CLIENT_ID = 'test-client.apps.googleusercontent.com';

/** Fake ID token: header.claims.signature, where claims are what the mocked tokeninfo will return. */
function fakeIdToken(claims) {
  var b64 = function (o) { return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'); };
  return b64({ alg: 'RS256' }) + '.' + b64(claims) + '.sig';
}
function goodClaims(email, extra) {
  var c = { iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: String(Math.floor(Date.now() / 1000) + 3600), email: email, email_verified: 'true' };
  Object.keys(extra || {}).forEach(function (k) { c[k] = extra[k]; });
  return c;
}
function mockTokeninfo() {
  MOCK.tokeninfoCalls = 0;
  MOCK.fetchHandler = function (req) {
    if (req.url.indexOf('tokeninfo') < 0) return { code: 500, body: {} };
    MOCK.tokeninfoCalls++;
    var part = String(req.payload.id_token).split('.')[1];
    if (part === 'invalid') return { code: 400, body: { error: 'invalid_token' } };
    var json = decodeURIComponent(escape(atob(part.replace(/-/g, '+').replace(/_/g, '/'))));
    return { code: 200, body: JSON.parse(json) };
  };
}
function post(fn, args, token) {
  var out = doPost({ postData: { contents: JSON.stringify({ fn: fn, args: args || [], idToken: token }) } });
  assert.equal(out.mime, 'application/json');
  return JSON.parse(out.getContent());
}
function gatewayWorld() {
  freshSystem();
  MOCK.props.GOOGLE_CLIENT_ID = CLIENT_ID;
  createUser('teacher@school.ac.th', 'ครู', []);
  createUser('other@school.ac.th', 'อีกคน', []);
  createUser('coord@school.ac.th', 'ประสาน', ['PR_COORDINATOR']);
  mockTokeninfo();
  MOCK.activeEmail = ''; // Pages mode: no Apps Script session identity at all
  AUTH_MEMO_ = null;
}

test('GW: valid Google token → api call runs as that user (same RBAC as HTML Service mode)', function () {
  gatewayWorld();
  var r = post('apiBootstrap', [], fakeIdToken(goodClaims('teacher@school.ac.th')));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.user.email, 'teacher@school.ac.th');
  assert.deepEqual(r.data.user.roles, ['USER']);
  assert.equal(REQUEST_CTX_.verifiedEmail, '', 'identity cleared after the request');
});

test('GW: rejects missing/garbled/invalid tokens, wrong audience, wrong issuer, expired, unverified email', function () {
  gatewayWorld();
  var bad = [
    [undefined, 'missing'], ['not-a-jwt', 'garbled'], ['a.invalid.c', 'rejected by Google'],
    [fakeIdToken(goodClaims('teacher@school.ac.th', { aud: 'someone-else.apps.googleusercontent.com' })), 'audience'],
    [fakeIdToken(goodClaims('teacher@school.ac.th', { iss: 'https://evil.example.com' })), 'issuer'],
    [fakeIdToken(goodClaims('teacher@school.ac.th', { exp: String(Math.floor(Date.now() / 1000) - 10) })), 'expired'],
    [fakeIdToken(goodClaims('teacher@school.ac.th', { email_verified: 'false' })), 'unverified email']
  ];
  bad.forEach(function (b) {
    AUTH_MEMO_ = null;
    var r = post('apiBootstrap', [], b[0]);
    assert.equal(r.ok, false, b[1]); assert.equal(r.error.code, 'AUTH_TOKEN', b[1]);
  });
});

test('GW: domain allowlist and USERS allowlist still apply', function () {
  gatewayWorld();
  var r = post('apiBootstrap', [], fakeIdToken(goodClaims('someone@gmail.com')));
  assert.equal(r.error.code, 'AUTH_DOMAIN');
  AUTH_MEMO_ = null;
  r = post('apiBootstrap', [], fakeIdToken(goodClaims('stranger@school.ac.th')));
  assert.equal(r.error.code, 'AUTH_NOT_REGISTERED');
});

test('GW: only api* functions are reachable (setup, triggers, private functions blocked)', function () {
  gatewayWorld();
  var t = fakeIdToken(goodClaims('teacher@school.ac.th'));
  ['runSetup', 'runDiagnostics', 'trigger_processQueue', 'setupSystem_', 'Repo_all_', 'doGet', 'doPost', 'eval', 'constructor', 'api', 'apiNotExisting'].forEach(function (fn) {
    var r = post(fn, [], t);
    assert.equal(r.ok, false, fn); assert.equal(r.error.code, 'NOT_FOUND', fn);
  });
  var r = doPost({ postData: { contents: 'not json' } });
  assert.equal(JSON.parse(r.getContent()).error.code, 'VALIDATION');
});

test('GW: object-level security holds — another user cannot read my news via the API', function () {
  gatewayWorld();
  var me = fakeIdToken(goodClaims('teacher@school.ac.th'));
  var d = post('apiSaveDraft', [validDraft()], me);
  assert.equal(d.ok, true, JSON.stringify(d.error));
  AUTH_MEMO_ = null;
  var other = post('apiGetNewsDetail', [d.data.news_id], fakeIdToken(goodClaims('other@school.ac.th')));
  assert.equal(other.ok, false); assert.equal(other.error.code, 'NOT_FOUND');
  AUTH_MEMO_ = null;
  var forbidden = post('apiAdminList', [{}], me);
  assert.equal(forbidden.error.code, 'FORBIDDEN');
});

test('GW: verified tokens are cached (hash key), so Google is not called on every request', function () {
  gatewayWorld();
  var t = fakeIdToken(goodClaims('teacher@school.ac.th'));
  post('apiLookups', [], t); AUTH_MEMO_ = null; post('apiLookups', [], t); AUTH_MEMO_ = null; post('apiLookups', [], t);
  assert.equal(MOCK.tokeninfoCalls, 1);
  assert.ok(Object.keys(MOCK.cache).every(function (k) { return k.indexOf(t) < 0; }), 'raw token never used as a cache key');
});

test('GW: not configured without GOOGLE_CLIENT_ID; HTML Service mode unaffected', function () {
  gatewayWorld();
  delete MOCK.props.GOOGLE_CLIENT_ID;
  var r = post('apiBootstrap', [], fakeIdToken(goodClaims('teacher@school.ac.th')));
  assert.equal(r.error.code, 'NOT_CONFIGURED');
  MOCK.activeEmail = 'teacher@school.ac.th'; AUTH_MEMO_ = null;
  assert.equal(apiBootstrap().ok, true, 'google.script.run path still uses the Apps Script session');
});
