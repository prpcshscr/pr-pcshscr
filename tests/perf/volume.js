#!/usr/bin/env node
/**
 * Volume test: seeds a multi-year dataset into the in-memory mocks and times the heaviest read paths.
 * Measures the CODE's algorithmic cost only. Real Google Sheets reads add ~0.5–3 s per table read and are
 * the dominant cost in production (see docs/TEST_CASES.md, Phase 7).
 * Usage: node tests/perf/volume.js [newsCount]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const FIRST = ['Config.gs', 'Utils.gs', 'ErrorHandler.gs'];
const gs = FIRST.concat(fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.gs') && FIRST.indexOf(f) < 0).sort());
const ctx = vm.createContext({ console, crypto: globalThis.crypto, atob, btoa });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'tests/helpers/gas-mocks.js'), 'utf8'), ctx);
vm.runInContext(gs.map((f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8')).join('\n'), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'tests/helpers/harness.js'), 'utf8'), ctx);

const N = Number(process.argv[2]) || 3000;
const result = vm.runInContext(`(function (N) {
  freshSystem();
  var staff = [];
  for (var i = 0; i < 40; i++) staff.push(createUser('staff' + i + '@school.ac.th', 'Staff ' + i, ['PR_COORDINATOR', 'REVIEWER']).user_id);
  var teachers = [];
  for (var t = 0; t < 150; t++) teachers.push(createUser('t' + t + '@school.ac.th', 'Teacher ' + t, []).user_id);
  var cats = Repo_all_('NEWS_CATEGORIES').map(function (c) { return c.category_id; });
  var media = Repo_all_('MEDIA_TYPES').map(function (m) { return m.media_type_id; });
  var plats = Repo_all_('PLATFORMS').map(function (p) { return p.platform_id; });
  var statuses = ['SUBMITTED', 'RECEIVED', 'ASSIGNED', 'CONTENT_PROCESSING', 'MEDIA_PRODUCTION', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'COMPLETED', 'COMPLETED', 'COMPLETED'];
  var news = [], details = [], assigns = [], tasks = [], versions = [], pubs = [], metrics = [], hist = [], preqs = [];
  var start = Date.now() - 3 * 365 * 86400000;
  for (var n = 0; n < N; n++) {
    var id = Utilities.getUuid(), at = new Date(start + n * (3 * 365 * 86400000 / N)).toISOString();
    var st = statuses[n % statuses.length];
    news.push({ news_id: id, news_code: newsCode_(fiscalYearBE_(at), n + 1), owner_id: teachers[n % teachers.length], category_id: cats[n % cats.length],
      title: 'News ' + n, status: st, priority_requested: 'NORMAL', submitted_at: at, received_at: at, due_at: at, completed_at: st === 'COMPLETED' ? at : '',
      fiscal_year: fiscalYearBE_(at), academic_year: academicYearBE_(at, 5), is_deleted: false, updated_at: at });
    details.push({ news_id: id, organizer: 'x' });
    for (var a = 0; a < 3; a++) assigns.push({ news_id: id, assignee_id: staff[(n + a) % staff.length], assigned_role: 'REVIEWER', status: 'ACTIVE' });
    for (var m = 0; m < 2; m++) {
      var tid = Utilities.getUuid(), vid = Utilities.getUuid();
      tasks.push({ task_id: tid, news_id: id, media_type_id: media[(n + m) % media.length], task_code: 'T' + n + m, status: 'FINAL', current_version_id: vid });
      versions.push({ version_id: vid, news_id: id, task_id: tid, version_number: 1, file_name: 'f.png', mime_type: 'image/png', is_final: true, created_at: at });
    }
    for (var p = 0; p < 2; p++) {
      var pid = Utilities.getUuid();
      preqs.push({ news_id: id, platform_id: plats[p], status: 'PUBLISHED' });
      pubs.push({ publication_id: pid, news_id: id, platform_id: plats[p], status: 'PUBLISHED', publication_url: 'https://x/' + n, published_at: at });
      metrics.push({ publication_id: pid, recorded_at: at, reach: n, views: n });
    }
    for (var h = 0; h < 6; h++) hist.push({ news_id: id, previous_status: '', new_status: h === 3 ? 'CONTENT_REVISION' : 'RECEIVED', actor_id: staff[0], timestamp: at });
  }
  var t0 = Date.now();
  Repo_insertMany_('NEWS_REQUESTS', news); Repo_insertMany_('NEWS_DETAILS', details); Repo_insertMany_('ASSIGNMENTS', assigns);
  Repo_insertMany_('MEDIA_TASKS', tasks); Repo_insertMany_('MEDIA_VERSIONS', versions); Repo_insertMany_('PUBLICATIONS', pubs);
  Repo_insertMany_('PUBLICATION_METRICS', metrics); Repo_insertMany_('STATUS_HISTORY', hist); Repo_insertMany_('NEWS_PLATFORM_REQUESTS', preqs);
  var seedMs = Date.now() - t0;
  var coord = function () { return as('staff0@school.ac.th'); };
  var timings = {};
  var time = function (name, fn) { var s = Date.now(); fn(); timings[name] = Date.now() - s; };
  time('adminList page 1', function () { News_listAdmin_(coord(), { page: 1, pageSize: 20 }); });
  time('adminDashboard (all years)', function () { Report_adminDashboard_(coord(), {}); });
  time('report PR (all years)', function () { Report_build_(coord(), {}, 'PR'); });
  time('report filtered by assignee', function () { Report_build_(coord(), { assignee_id: staff[1] }, 'PR'); });
  time('kanban board', function () { Assignment_board_(coord(), {}); });
  time('media library page 1', function () { Media_library_(coord(), { page: 1 }); });
  time('my news (teacher)', function () { News_listMine_(as('t1@school.ac.th'), { page: 1 }); });
  return { news: N, rows: news.length + details.length + assigns.length + tasks.length + versions.length + pubs.length + metrics.length + hist.length + preqs.length, seedMs: seedMs, timings: timings };
})(${N})`, ctx);
console.log(JSON.stringify(result, null, 2));
