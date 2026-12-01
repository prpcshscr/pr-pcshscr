/**
 * harness.js — tiny test runner + fixtures shared by the Node and browser runners.
 * Tests run against the real src/*.gs code with in-memory service mocks (gas-mocks.js).
 */
/* eslint-disable no-unused-vars */
var TESTS = [];
var G_ = (typeof globalThis !== 'undefined') ? globalThis : this;

function test(name, fn) { TESTS.push({ name: name, fn: fn }); }

var assert = {
  ok: function (v, msg) { if (!v) throw new Error(msg || 'expected truthy, got ' + JSON.stringify(v)); },
  equal: function (a, b, msg) { if (a !== b) throw new Error((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); },
  deepEqual: function (a, b, msg) { var x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((msg ? msg + ': ' : '') + 'expected ' + y + ', got ' + x); },
  throwsCode: function (fn, code, msg) {
    try { fn(); } catch (e) {
      if (e && e.code === code) return e;
      throw new Error((msg ? msg + ': ' : '') + 'expected AppError ' + code + ', got ' + (e && (e.code || e.message)));
    }
    throw new Error((msg ? msg + ': ' : '') + 'expected AppError ' + code + ', but nothing was thrown');
  }
};

/** Simulate a new Apps Script execution for `email`. Returns the resolved server-side user. */
function as(email) {
  MOCK.activeEmail = email;
  AUTH_MEMO_ = null; PERM_MEMO_ = null; SETTINGS_MEMO_ = null; LOCK_STATE_.held = false;
  DB_STATE_.tables = {};
  REQUEST_CTX_.requestId = null;
  return Auth_currentUser_();
}

var OWNER = 'owner@school.ac.th';

function freshSystem() {
  installGasMocks(G_);
  AUTH_MEMO_ = null; PERM_MEMO_ = null; SETTINGS_MEMO_ = null;
  DB_STATE_ = { ss: null, tables: {} }; LOCK_STATE_ = { held: false };
  REQUEST_CTX_ = { requestId: null, verifiedEmail: '' };
  MOCK.props.ADMIN_EMAIL = OWNER;
  MOCK.props.ALLOWED_DOMAINS = 'school.ac.th';
  MOCK.activeEmail = OWNER;
  var summary = setupSystem_();
  return summary;
}

/** Create a user with roles (as setup data, bypassing the API). */
function createUser(email, name, roles) {
  MOCK.activeEmail = OWNER;
  var u = Repo_insert_('USERS', { email: email, full_name: name, is_active: true });
  (roles || []).forEach(function (code) {
    var r = Repo_first_('ROLES', { role_code: code });
    Repo_insert_('USER_ROLES', { user_id: u.user_id, role_id: r.role_id, assigned_by: 'TEST', assigned_at: nowIso_() });
  });
  return u;
}

function categoryId(code) {
  var c = Repo_all_('NEWS_CATEGORIES').filter(function (x) { return parseJson_(x.required_fields_json, {}).code === code; })[0];
  return c.category_id;
}

/** A complete, valid draft payload. */
function validDraft(overrides) {
  var p = {
    idempotency_key: Utilities.getUuid(),
    request: {
      title: 'ค่ายวิทยาศาสตร์ ม.4', short_title: 'ค่ายวิทย์', category_id: categoryId('ACADEMIC'), news_type: 'POST_EVENT',
      contact: '0800000000', event_start_at: '2026-11-20T01:00:00.000Z', event_end_at: '2026-11-21T09:00:00.000Z',
      requested_publish_at: '2026-12-05T01:00:00.000Z', priority_requested: 'NORMAL', certified_accuracy: true, certified_rights: true
    },
    detail: { organizer: 'กลุ่มสาระวิทยาศาสตร์', activity_description: 'กิจกรรมทดลองปฏิบัติการ', event_mode: 'ONSITE' },
    media: [], platforms: []
  };
  if (overrides) Object.keys(overrides).forEach(function (k) { p[k] = overrides[k]; });
  return p;
}

function runAll(filter) {
  var results = [];
  TESTS.forEach(function (t) {
    if (filter && t.name.indexOf(filter) < 0) return;
    var started = Date.now();
    try { t.fn(); results.push({ name: t.name, ok: true, ms: Date.now() - started }); }
    catch (e) { results.push({ name: t.name, ok: false, error: String(e && (e.stack || e.message) || e).split('\n').slice(0, 4).join('\n') }); }
  });
  return results;
}
