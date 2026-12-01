/**
 * Repository.gs — entity-level helpers on top of Database.gs.
 * Never exposed to the client: there is no generic "read sheet X" API.
 */

function Repo_all_(table, includeDeleted) {
  var rows = Db_read_(table).rows;
  if (includeDeleted || SCHEMA[table].indexOf('is_deleted') < 0) return rows;
  return rows.filter(function (r) { return !toBool_(r.is_deleted); });
}

function Repo_findById_(table, id) {
  if (!id) return null;
  var hit = Db_columnIndex_(table, PK[table])[String(id)];
  return hit ? hit[0] : null;
}

function Repo_getById_(table, id) {
  var r = Repo_findById_(table, id);
  if (!r || toBool_(r.is_deleted)) fail_(ERR.NOT_FOUND);
  return r;
}

/** where: object of exact matches, or predicate function. */
function Repo_where_(table, where, includeDeleted) {
  if (typeof where === 'function') return Repo_all_(table, includeDeleted).filter(where);
  var keys = Object.keys(where || {});
  if (!keys.length) return Repo_all_(table, includeDeleted);
  // Use the column index for the first key, then filter the (small) candidate list.
  var candidates = Db_columnIndex_(table, keys[0])[String(where[keys[0]])] || [];
  var checkDeleted = !includeDeleted && SCHEMA[table].indexOf('is_deleted') >= 0;
  return candidates.filter(function (r) {
    if (checkDeleted && toBool_(r.is_deleted)) return false;
    for (var i = 1; i < keys.length; i++) if (String(r[keys[i]]) !== String(where[keys[i]])) return false;
    return true;
  });
}

function Repo_first_(table, where) {
  var list = Repo_where_(table, where);
  return list.length ? list[0] : null;
}

/** Insert with defaults (id, created_at, row_version). Returns the stored object. */
function Repo_insert_(table, obj) {
  var cols = SCHEMA[table];
  var rec = {};
  cols.forEach(function (c) { rec[c] = obj[c] === undefined ? '' : obj[c]; });
  if (!rec[PK[table]]) rec[PK[table]] = uuid_();
  var now = nowIso_();
  if (cols.indexOf('created_at') >= 0 && !rec.created_at) rec.created_at = now;
  if (cols.indexOf('updated_at') >= 0 && !rec.updated_at) rec.updated_at = now;
  if (cols.indexOf('row_version') >= 0) rec.row_version = 1;
  if (cols.indexOf('is_deleted') >= 0 && rec.is_deleted === '') rec.is_deleted = false;
  Db_append_(table, rec);
  return rec;
}

function Repo_insertMany_(table, objs) {
  var cols = SCHEMA[table];
  var now = nowIso_();
  var recs = objs.map(function (obj) {
    var rec = {};
    cols.forEach(function (c) { rec[c] = obj[c] === undefined ? '' : obj[c]; });
    if (!rec[PK[table]]) rec[PK[table]] = uuid_();
    if (cols.indexOf('created_at') >= 0 && !rec.created_at) rec.created_at = now;
    if (cols.indexOf('updated_at') >= 0 && !rec.updated_at) rec.updated_at = now;
    if (cols.indexOf('row_version') >= 0) rec.row_version = 1;
    return rec;
  });
  Db_append_(table, recs);
  return recs;
}

/**
 * Update by id with optimistic concurrency. If expectedVersion is given and the
 * table has row_version, a mismatch raises CONFLICT (prevents lost updates).
 */
function Repo_update_(table, id, patch, expectedVersion) {
  var row = Repo_findById_(table, id);
  if (!row) fail_(ERR.NOT_FOUND);
  var cols = SCHEMA[table];
  var hasVersion = cols.indexOf('row_version') >= 0;
  if (hasVersion && expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== '' &&
      toNum_(row.row_version) !== toNum_(expectedVersion)) {
    fail_(ERR.CONFLICT);
  }
  var oldVersion = toNum_(row.row_version);
  Object.keys(patch).forEach(function (k) {
    if (k === PK[table] || k === 'row_version' || cols.indexOf(k) < 0) return;
    row[k] = patch[k];
  });
  if (cols.indexOf('updated_at') >= 0) row.updated_at = nowIso_();
  if (hasVersion) row.row_version = oldVersion + 1;
  Db_writeRows_(table, [row]);
  return row;
}

function Repo_softDelete_(table, id) {
  return Repo_update_(table, id, { is_deleted: true });
}

/** Server-side pagination + sort. */
function Repo_paginate_(rows, page, pageSize, sortKey, sortDir) {
  var size = Math.min(Math.max(toNum_(pageSize, 20), 1), 100);
  var p = Math.max(toNum_(page, 1), 1);
  var sorted = rows.slice();
  if (sortKey) {
    var dir = sortDir === 'asc' ? 1 : -1;
    sorted.sort(function (a, b) {
      var x = a[sortKey] || '', y = b[sortKey] || '';
      return x < y ? -dir : x > y ? dir : 0;
    });
  }
  return {
    items: sorted.slice((p - 1) * size, p * size),
    page: p,
    pageSize: size,
    total: sorted.length,
    totalPages: Math.max(1, Math.ceil(sorted.length / size))
  };
}

/** Strip non-enumerable/internal fields before returning to the client. */
function Repo_public_(row, omit) {
  if (!row) return null;
  var out = {};
  Object.keys(row).forEach(function (k) { if (!omit || omit.indexOf(k) < 0) out[k] = row[k]; });
  return out;
}

/** SYSTEM_SETTINGS lookup with per-execution + short CacheService caching. */
var SETTINGS_MEMO_ = null;
function Settings_all_() {
  if (SETTINGS_MEMO_) return SETTINGS_MEMO_;
  var cache = CacheService.getScriptCache();
  var cached = cache.get('settings:v1');
  if (cached) { SETTINGS_MEMO_ = JSON.parse(cached); return SETTINGS_MEMO_; }
  var map = {};
  DEFAULT_SETTINGS.forEach(function (s) { map[s[0]] = s[1]; });
  try {
    Db_read_('SYSTEM_SETTINGS').rows.forEach(function (r) { map[r.setting_key] = r.setting_value; });
  } catch (e) { /* not configured yet: defaults */ }
  cache.put('settings:v1', JSON.stringify(map), 300);
  SETTINGS_MEMO_ = map;
  return map;
}

function Settings_get_(key) {
  return Settings_all_()[key];
}

function Settings_invalidate_() {
  SETTINGS_MEMO_ = null;
  CacheService.getScriptCache().remove('settings:v1');
}
