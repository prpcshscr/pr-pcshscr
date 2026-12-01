/**
 * gas-mocks.js — in-memory fakes of the Apps Script services used by src/*.gs.
 * Environment-neutral (runs in Node vm and in a browser). Not a full emulation:
 * only the calls the code makes. Sheets store values as strings like a '@'-formatted sheet.
 */
/* eslint-disable no-unused-vars */
var MOCK = null;

function installGasMocks(g) {
  MOCK = { fetches: [], fetchHandler: null, props: {}, cache: {}, sheetsById: {}, files: {}, folders: {}, triggers: [], mails: [], activeEmail: '', effectiveEmail: 'owner@school.ac.th', lockHeld: false, idSeq: 0 };
  var nextId = function (p) { MOCK.idSeq++; return (p || 'id') + '_' + MOCK.idSeq + '_' + Math.random().toString(36).slice(2, 10); };

  g.Utilities = {
    getUuid: function () { return g.crypto && g.crypto.randomUUID ? g.crypto.randomUUID() : nextId('uuid'); },
    base64Decode: function (s) { var bin = g.atob(s); var a = []; for (var i = 0; i < bin.length; i++) a.push(bin.charCodeAt(i) > 127 ? bin.charCodeAt(i) - 256 : bin.charCodeAt(i)); return a; },
    base64Encode: function (bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i] & 0xff); return g.btoa(s); },
    newBlob: function (bytes, mime, name) { return { bytes: bytes, mime: mime, name: name, getBytes: function () { return bytes; }, getContentType: function () { return mime; },
      getDataAsString: function () { return typeof bytes === 'string' ? bytes : String.fromCharCode.apply(null, bytes); },
      setName: function (n) { this.name = n; return this; }, getName: function () { return this.name; } }; },
    sleep: function () {},
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    computeDigest: function (alg, s) { var h = 2166136261, out = []; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } for (var k = 0; k < 32; k++) { h = Math.imul(h ^ k, 2654435761) >>> 0; out.push((h & 0xff) > 127 ? (h & 0xff) - 256 : (h & 0xff)); } return out; },
    base64EncodeWebSafe: function (bytes) { return g.Utilities.base64Encode(bytes).replace(/\+/g, '-').replace(/\//g, '_'); },
    formatDate: function (d) { return new Date(d).toISOString().replace(/[-:]/g, '').replace('T', '-').substring(0, 15); }
  };

  g.PropertiesService = { getScriptProperties: function () { return {
    getProperty: function (k) { return Object.prototype.hasOwnProperty.call(MOCK.props, k) ? MOCK.props[k] : null; },
    setProperty: function (k, v) { MOCK.props[k] = String(v); }
  }; } };

  g.CacheService = { getScriptCache: function () { return {
    get: function (k) { return Object.prototype.hasOwnProperty.call(MOCK.cache, k) ? MOCK.cache[k] : null; },
    put: function (k, v) { MOCK.cache[k] = String(v); },
    remove: function (k) { delete MOCK.cache[k]; }
  }; } };

  g.LockService = { getScriptLock: function () { return {
    tryLock: function () { if (MOCK.lockHeld) return false; MOCK.lockHeld = true; return true; },
    waitLock: function () { if (MOCK.lockHeld) throw new Error('lock timeout'); MOCK.lockHeld = true; },
    releaseLock: function () { MOCK.lockHeld = false; }
  }; } };

  g.Session = {
    getActiveUser: function () { return { getEmail: function () { return MOCK.activeEmail; } }; },
    getEffectiveUser: function () { return { getEmail: function () { return MOCK.effectiveEmail; } }; }
  };

  function makeSheet(name) {
    var data = []; // 2D array of strings
    var sh = {
      _data: data,
      getName: function () { return name; },
      setName: function (n) { name = n; return sh; },
      getLastRow: function () { for (var r = data.length - 1; r >= 0; r--) if (data[r].some(function (v) { return v !== ''; })) return r + 1; return 0; },
      getLastColumn: function () { var m = 0; data.forEach(function (row) { for (var c = row.length - 1; c >= 0; c--) if (row[c] !== '') { m = Math.max(m, c + 1); break; } }); return m; },
      getMaxRows: function () { return Math.max(1000, data.length); },
      getMaxColumns: function () { return 26; },
      setFrozenRows: function () {},
      getRange: function (row, col, nr, nc) {
        if (typeof row === 'string') { row = 1; col = 1; nr = 1; nc = 1; }
        nr = nr || 1; nc = nc || 1;
        var range = {
          getValues: function () {
            var out = [];
            for (var r = 0; r < nr; r++) { var line = []; for (var c = 0; c < nc; c++) line.push(((data[row - 1 + r] || [])[col - 1 + c]) === undefined ? '' : data[row - 1 + r][col - 1 + c]); out.push(line); }
            return out;
          },
          setValues: function (vals) {
            if (vals.length !== nr || vals[0].length !== nc) throw new Error('setValues dimension mismatch');
            for (var r = 0; r < nr; r++) {
              while (data.length < row + r) data.push([]);
              var line = data[row - 1 + r];
              for (var c = 0; c < nc; c++) {
                var v = vals[r][c];
                var s = v === null || v === undefined ? '' : String(v);
                if (s.charAt(0) === "'") s = s.substring(1); // Sheets stores apostrophe-prefixed text literally
                while (line.length < col + c) line.push('');
                line[col - 1 + c] = s;
              }
            }
            return range;
          },
          setNumberFormat: function () { return range; }, setFontWeight: function () { return range; },
          setBackground: function () { return range; }, setFontColor: function () { return range; }
        };
        return range;
      }
    };
    return sh;
  }

  function makeSpreadsheet(id, name) {
    var sheets = {}; var order = [];
    var ss = {
      getId: function () { return id; }, getName: function () { return name; },
      getSheetByName: function (n) { return sheets[n] || null; },
      insertSheet: function (n) { sheets[n] = makeSheet(n); order.push(n); return sheets[n]; },
      getSheets: function () { return order.map(function (n) { return sheets[n]; }); },
      deleteSheet: function (sh) { delete sheets[sh.getName()]; order = order.filter(function (n) { return n !== sh.getName(); }); },
      setSpreadsheetTimeZone: function () {}
    };
    ss.insertSheet('Sheet1');
    MOCK.sheetsById[id] = ss;
    return ss;
  }

  g.SpreadsheetApp = {
    create: function (name) { return makeSpreadsheet(nextId('ss'), name); },
    openById: function (id) { if (!MOCK.sheetsById[id]) throw new Error('Spreadsheet not found'); return MOCK.sheetsById[id]; },
    flush: function () {}
  };

  function makeFile(name, blob, parentId) {
    var id = nextId('file');
    var f = { id: id, name: name, blob: blob, parents: [parentId], trashed: false,
      getId: function () { return id; }, getName: function () { return f.name; }, setName: function (n) { f.name = n; return f; },
      getSize: function () { return blob ? blob.bytes.length : 0; }, getMimeType: function () { return blob ? blob.mime : 'application/octet-stream'; },
      getBlob: function () { return blob; }, setTrashed: function (t) { f.trashed = t; }, getThumbnail: function () { return null; },
      moveTo: function (folder) { f.parents = [folder.getId()]; return f; },
      makeCopy: function (n, folder) { return makeFile(n, blob, folder.getId()); }, getDateCreated: function () { return new Date(); } };
    MOCK.files[id] = f;
    return f;
  }
  function makeFolder(name, parentId) {
    var id = nextId('folder');
    var fo = { id: id, name: name, parentId: parentId,
      getId: function () { return id; }, getName: function () { return fo.name; }, setName: function (n) { fo.name = n; return fo; },
      createFolder: function (n) { return makeFolder(n, id); },
      getFoldersByName: function (n) { var list = Object.keys(MOCK.folders).map(function (k) { return MOCK.folders[k]; }).filter(function (x) { return x.parentId === id && x.name === n; }); var i = 0; return { hasNext: function () { return i < list.length; }, next: function () { return list[i++]; } }; },
      getParents: function () { var p = [MOCK.folders[fo.parentId]].filter(Boolean); var i = 0; return { hasNext: function () { return i < p.length; }, next: function () { return p[i++]; } }; },
      moveTo: function (folder) { fo.parentId = folder.getId(); return fo; },
      createFile: function (blob) { return makeFile(blob.name, blob, id); },
      getFiles: function () { var list = Object.keys(MOCK.files).map(function (k) { return MOCK.files[k]; }).filter(function (f) { return f.parents.indexOf(id) >= 0 && !f.trashed; }); var i = 0; return { hasNext: function () { return i < list.length; }, next: function () { return list[i++]; } }; }
    };
    MOCK.folders[id] = fo;
    return fo;
  }
  g.DriveApp = {
    createFolder: function (n) { return makeFolder(n, 'MYDRIVE'); },
    getFolderById: function (id) { if (!MOCK.folders[id]) throw new Error('No folder'); return MOCK.folders[id]; },
    getFileById: function (id) {
      if (MOCK.files[id] && !MOCK.sheetsById[id]) return MOCK.files[id];
      if (MOCK.files[id] && MOCK.sheetsById[id] && MOCK.files[id].parents[0] !== 'MYDRIVE') return MOCK.files[id];
      if (MOCK.sheetsById[id]) {
        var src = MOCK.sheetsById[id];
        var f = makeFile(src.getName(), { bytes: [], mime: 'application/vnd.google-apps.spreadsheet' }, 'MYDRIVE');
        f.makeCopy = function (n, folder) { // a real copy is a spreadsheet with the same sheets
          var copy = makeSpreadsheet(nextId('ss'), n);
          src.getSheets().forEach(function (sh) { if (!copy.getSheetByName(sh.getName())) copy.insertSheet(sh.getName()); });
          var cf = makeFile(n, { bytes: [], mime: 'application/vnd.google-apps.spreadsheet' }, folder.getId());
          delete MOCK.files[cf.id]; cf.id = copy.getId(); cf.getId = function () { return copy.getId(); }; MOCK.files[copy.getId()] = cf;
          return cf;
        };
        return f;
      }
      throw new Error('No file');
    }
  };

  g.ScriptApp = {
    getProjectTriggers: function () { return MOCK.triggers.map(function (t) { return { getHandlerFunction: function () { return t; } }; }); },
    newTrigger: function (fn) { var b = { timeBased: function () { return b; }, everyMinutes: function () { return b; }, everyHours: function () { return b; }, atHour: function () { return b; }, everyDays: function () { return b; }, inTimezone: function () { return b; }, create: function () { MOCK.triggers.push(fn); } }; return b; },
    getOAuthToken: function () { return 'oauth-test-token'; },
    getService: function () { return { getUrl: function () { return 'https://script.google.com/a/macros/school/s/test/exec'; } }; }
  };
  g.HtmlService = { createHtmlOutput: function (html) { MOCK.lastHtml = html; return { getBlob: function () { return { getAs: function (mime) { return g.Utilities.newBlob('%PDF-mock ' + html.length, mime, 'out.pdf'); } }; } }; } };
  g.ContentService = { MimeType: { JSON: 'application/json' }, createTextOutput: function (s) { var o = { content: s, mime: 'text/plain', setMimeType: function (m) { o.mime = m; return o; }, getContent: function () { return o.content; } }; return o; } };
  g.MailApp = { sendEmail: function (o) { MOCK.mails.push(o); }, getRemainingDailyQuota: function () { return 1500 - MOCK.mails.length; } };
  /** UrlFetchApp: records requests; MOCK.fetchHandler(req) returns {code, body}. Records whether the script lock was held. */
  g.UrlFetchApp = { fetch: function (url, opts) {
    var req = { url: url, opts: opts, payload: typeof opts.payload === 'object' ? opts.payload : JSON.parse(opts.payload || '{}'), lockHeld: MOCK.lockHeld };
    MOCK.fetches.push(req);
    var r = MOCK.fetchHandler ? MOCK.fetchHandler(req) : { code: 500, body: '{}' };
    return { getResponseCode: function () { return r.code; }, getContentText: function () { return typeof r.body === 'string' ? r.body : JSON.stringify(r.body); },
      getBlob: function () { return g.Utilities.newBlob(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), r.mime || 'application/octet-stream', 'download'); } };
  } };
}
