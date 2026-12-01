/**
 * Database.gs — low-level Google Sheets access.
 * - Header mapping (columns located by name, never by fixed index)
 * - Batch read (one getValues per sheet per execution) and batch write
 * - Formula-injection sanitization on every write
 * - Per-execution read cache, invalidated on write
 * Google Sheets has no transactions: callers use withLock_() + row_version + idempotency keys.
 */

var DB_STATE_ = { ss: null, tables: {} };

function Db_spreadsheet_() {
  if (DB_STATE_.ss) return DB_STATE_.ss;
  var id = getProp_(PROP.SPREADSHEET_ID);
  if (!id) fail_(ERR.NOT_CONFIGURED, 'ยังไม่ได้ตั้งค่า SPREADSHEET_ID กรุณารัน runSetup() จาก Apps Script Editor');
  DB_STATE_.ss = SpreadsheetApp.openById(id);
  return DB_STATE_.ss;
}

function Db_sheet_(name) {
  if (!SCHEMA[name]) fail_(ERR.INTERNAL, 'Unknown table: ' + name);
  var sh = Db_spreadsheet_().getSheetByName(name);
  if (!sh) fail_(ERR.NOT_CONFIGURED, 'ไม่พบชีต ' + name + ' กรุณารัน runSetup()');
  return sh;
}

/**
 * Read a whole table once per execution. Returns {headers, index, rows}
 * where rows are plain objects with a hidden `_row` (1-based sheet row) used only for writes.
 */
function Db_read_(name) {
  if (DB_STATE_.tables[name]) return DB_STATE_.tables[name];
  var sh = Db_sheet_(name);
  var lastRow = sh.getLastRow();
  var lastCol = sh.getLastColumn();
  var values = lastRow >= 1 && lastCol >= 1 ? sh.getRange(1, 1, lastRow, lastCol).getValues() : [[]];
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var index = {};
  headers.forEach(function (h, i) { if (h) index[h] = i; });
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var empty = true;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      var v = row[c];
      if (v instanceof Date) v = v.toISOString();
      if (v !== '' && v !== null) empty = false;
      obj[headers[c]] = v === null || v === undefined ? '' : (typeof v === 'string' ? v : String(v));
    }
    if (empty) continue;
    Object.defineProperty(obj, '_row', { value: r + 1, enumerable: false });
    rows.push(obj);
  }
  var table = { headers: headers, index: index, rows: rows, colIndex: {} }; // colIndex: lazily built value→rows maps
  DB_STATE_.tables[name] = table;
  return table;
}

/** value → rows map for one column of a table (built once per read; dropped when the table is written). */
function Db_columnIndex_(name, column) {
  var table = Db_read_(name);
  if (table.colIndex[column]) return table.colIndex[column];
  var map = {};
  table.rows.forEach(function (r) { var k = String(r[column]); (map[k] = map[k] || []).push(r); });
  table.colIndex[column] = map;
  return map;
}

function Db_invalidate_(name) {
  if (name) delete DB_STATE_.tables[name]; else DB_STATE_.tables = {};
}

function Db_toRow_(headers, obj) {
  return headers.map(function (h) {
    if (!h) return '';
    var v = obj[h];
    if (typeof v === 'string' && v.length > APP.CELL_CHAR_LIMIT) {
      fail_(ERR.VALIDATION, 'ข้อมูลในช่อง ' + h + ' ยาวเกินกว่าที่ระบบรองรับ');
    }
    return sanitizeCell_(v);
  });
}

/** Append one or many objects in a single setValues call. */
function Db_append_(name, objs) {
  var list = Array.isArray(objs) ? objs : [objs];
  if (!list.length) return [];
  var table = Db_read_(name);
  var sh = Db_sheet_(name);
  var values = list.map(function (o) { return Db_toRow_(table.headers, o); });
  var start = sh.getLastRow() + 1;
  var range = sh.getRange(start, 1, values.length, table.headers.length);
  range.setNumberFormat('@'); // rows beyond the pre-formatted area must also stay plain text
  range.setValues(values);
  Db_invalidate_(name);
  return list;
}

/** Overwrite full rows (objects must come from Db_read_ so they carry `_row`). */
function Db_writeRows_(name, rowObjs) {
  if (!rowObjs.length) return;
  var table = Db_read_(name);
  var sh = Db_sheet_(name);
  // Group contiguous rows to minimise service calls.
  var sorted = rowObjs.slice().sort(function (a, b) { return a._row - b._row; });
  var i = 0;
  while (i < sorted.length) {
    var j = i;
    while (j + 1 < sorted.length && sorted[j + 1]._row === sorted[j]._row + 1) j++;
    var chunk = sorted.slice(i, j + 1).map(function (o) { return Db_toRow_(table.headers, o); });
    sh.getRange(sorted[i]._row, 1, chunk.length, table.headers.length).setValues(chunk);
    i = j + 1;
  }
  Db_invalidate_(name);
}

/** Run fn while holding the script lock. Never call AI/UrlFetch inside. */
var LOCK_STATE_ = { held: false };

function withLock_(fn, timeoutMs) {
  if (LOCK_STATE_.held) return fn(); // already inside a critical section in this execution
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(timeoutMs || 20000)) fail_(ERR.LOCK_TIMEOUT);
  LOCK_STATE_.held = true;
  try {
    Db_invalidate_(); // re-read inside the lock to see other executions' writes
    return fn();
  } finally {
    LOCK_STATE_.held = false;
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}
