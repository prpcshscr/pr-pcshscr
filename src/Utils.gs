/**
 * Utils.gs — pure helpers (no Sheets/Drive access). Safe to unit-test in Node.
 */

function uuid_() {
  return Utilities.getUuid();
}

function nowIso_() {
  return new Date().toISOString();
}

function getProp_(key, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  return (v === null || v === undefined || v === '') ? (fallback === undefined ? '' : fallback) : v;
}

function setProp_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
}

/** Parts of a date in Asia/Bangkok, independent of the script timezone. */
function bangkokParts_(date) {
  var d = date instanceof Date ? date : new Date(date);
  var shifted = new Date(d.getTime() + 7 * 3600 * 1000); // Bangkok is UTC+7, no DST
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay() === 0 ? 7 : shifted.getUTCDay() // 1=Mon..7=Sun
  };
}

/** Thai fiscal year (Buddhist Era): 1 Oct – 30 Sep. 1 Oct 2026 (CE) => 2570. */
function fiscalYearBE_(date) {
  var p = bangkokParts_(date);
  return (p.month >= 10 ? p.year + 1 : p.year) + 543;
}

/** Academic year (BE); start month configurable (default May). */
function academicYearBE_(date, startMonth) {
  var p = bangkokParts_(date);
  var sm = Number(startMonth) || 5;
  return (p.month >= sm ? p.year : p.year - 1) + 543;
}

function newsCode_(fiscalYear, seq) {
  return 'PR-' + fiscalYear + '-' + padNumber_(seq, 5);
}

function subCode_(newsCode, prefix, seq) {
  return newsCode + '-' + prefix + padNumber_(seq, 2);
}

function padNumber_(n, len) {
  var s = String(Math.floor(Number(n)));
  while (s.length < len) s = '0' + s;
  return s;
}

/**
 * Spreadsheet formula-injection guard. Text starting with = + - @ (or tab/CR)
 * is prefixed with an apostrophe so Sheets stores it as literal text.
 */
function sanitizeCell_(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'object') value = JSON.stringify(value);
  var s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

function toBool_(v) {
  return v === true || v === 'true' || v === 'TRUE' || v === 1 || v === '1';
}

function toNum_(v, fallback) {
  var n = Number(v);
  return isNaN(n) || v === '' || v === null || v === undefined ? (fallback === undefined ? 0 : fallback) : n;
}

function parseJson_(s, fallback) {
  if (s === null || s === undefined || s === '') return fallback;
  if (typeof s === 'object') return s;
  try { return JSON.parse(s); } catch (e) { return fallback; }
}

/** Trim + length-limit a user string. Does not HTML-escape (frontend escapes on render). */
function cleanText_(v, maxLen) {
  if (v === null || v === undefined) return '';
  var s = String(v).replace(/\u0000/g, '').trim();
  var limit = maxLen || 5000;
  return s.length > limit ? s.substring(0, limit) : s;
}

function isValidEmail_(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''));
}

function isIsoDate_(s) {
  if (!s) return false;
  var d = new Date(s);
  return !isNaN(d.getTime());
}

function pick_(obj, keys) {
  var out = {};
  keys.forEach(function (k) { if (obj && Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k]; });
  return out;
}

/** Mask an email for logs: jo***@domain */
function maskEmail_(email) {
  var s = String(email || '');
  var at = s.indexOf('@');
  if (at < 1) return '***';
  return s.substring(0, Math.min(2, at)) + '***' + s.substring(at);
}

function fileExtension_(name) {
  var m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}

function safeFileName_(name) {
  return String(name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').substring(0, 150);
}
