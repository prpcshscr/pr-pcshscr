/* Phase 6 — reports, exports, reference data, permission matrix, backups. Uses pipeline() from phase5.test.js. */

/** A completed news item with publications, metrics, a revision and a survey. */
function completedWorld() {
  var ids = pipeline('MEDIA_REVIEW');
  Review_submitMedia_(as('reviewer@school.ac.th'), ids.v1, { checklist: withFail('BRAND_CI', 'โลโก้ผิดสี') }); // 1 revision
  var v2 = Media_upload_(as('creator@school.ac.th'), { task_id: ids.taskId, file_name: 'b.png', mime_type: 'image/png', base64: pngB64() });
  Media_submitTask_(as('creator@school.ac.th'), ids.taskId);
  Review_submitMedia_(as('reviewer@school.ac.th'), v2.version_id, { checklist: allPass() });
  News_transition_(as('reviewer@school.ac.th'), ids.newsId, 'PENDING_APPROVAL', '');
  Approval_decide_(as('approver@school.ac.th'), ids.newsId, 'APPROVE', '');
  var p1 = Publishing_record_(as('publisher@school.ac.th'), ids.newsId, ids.fb, { url: 'https://www.facebook.com/p/1' });
  Publishing_record_(as('publisher@school.ac.th'), ids.newsId, ids.led, { url: 'https://pcshscr.example/led/1' });
  Publishing_metrics_(as('publisher@school.ac.th'), p1.publication_id, { reach: 100, views: 50 });
  Publishing_metrics_(as('publisher@school.ac.th'), p1.publication_id, { reach: 300, views: 120 }); // later snapshot wins
  News_transition_(as('coord@school.ac.th'), ids.newsId, 'COMPLETED', '');
  News_submitSurvey_(as('teacher@school.ac.th'), ids.newsId, { speed_score: 5, accuracy_score: 4, media_quality_score: 5, coordination_score: 4, overall_score: 5, suggestion: 'บริการรวดเร็ว' });
  return ids;
}

test('P6 report: figures come from real records (counts, revisions, metrics latest snapshot, survey, per person)', function () {
  var ids = completedWorld();
  var r = Report_build_(as('coord@school.ac.th'), {}, 'PR');
  var s = r.sections.summary;
  assert.equal(s.total, 1); assert.equal(s.completed, 1); assert.equal(s.published, 1);
  assert.equal(s.revisions, 1, 'media revision counted');
  assert.equal(s.media_produced, 1); assert.equal(s.publications, 2);
  assert.equal(s.metrics.reach, 300, 'latest snapshot, not sum of snapshots');
  assert.ok(s.avg_turnaround_working_hours !== null && s.avg_response_working_minutes !== null);
  var fb = r.sections.platforms.filter(function (p) { return p.label === 'Facebook'; })[0];
  assert.equal(fb.published, 1); assert.equal(fb.views, 120);
  assert.equal(r.sections.media[0].versions, 2);
  assert.equal(r.sections.satisfaction.overall, 5); assert.deepEqual(r.sections.satisfaction.suggestions, ['บริการรวดเร็ว']);
  assert.ok(r.sections.per_person.some(function (p) { return p.label === 'ตรวจ' && p.done >= 1; }));
  assert.equal(r.sections.top_reach[0].reach, 300);
  var aar = Report_build_(as('coord@school.ac.th'), {}, 'AAR').sections.aar;
  assert.ok(aar.to_improve.some(function (x) { return /ส่งกลับแก้ไข 1/.test(x); }));
  assert.equal(aar.revision_reasons[0].label, 'โลโก้ สี และอัตลักษณ์โรงเรียน', 'most failed checklist item');
});

test('P6 report: filters and empty state (no invented data); USER forbidden', function () {
  completedWorld();
  var r = Report_build_(as('coord@school.ac.th'), { fiscal_year: '2500' }, 'EXECUTIVE');
  assert.equal(r.sections.summary.total, 0);
  assert.deepEqual(r.sections.by_period, []);
  assert.equal(r.sections.summary.sla_rate, null);
  assert.equal(r.sections.satisfaction.overall, null);
  assert.ok(!r.sections.per_person, 'executive report has no per-person section');
  assert.throwsCode(function () { Report_build_(as('teacher@school.ac.th'), {}, 'PR'); }, 'FORBIDDEN');
  var day = Report_build_(as('coord@school.ac.th'), { granularity: 'day' }, 'PR');
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(day.sections.by_period[0].key));
});

test('P6 export CSV: all sections, BOM, formula guard, saved to 03_EXPORTS/Monthly, audited', function () {
  var ids = completedWorld();
  Repo_update_('NEWS_REQUESTS', ids.newsId, { title: '=HYPERLINK("http://evil")' });
  var out = Report_export_(as('coord@school.ac.th'), {}, 'PR', 'csv');
  assert.ok(out.base64 && /\.csv$/.test(out.file_name));
  var file = MOCK.files[out.drive_file_id];
  assert.ok(file && /^PR-PCSHSCR_PR_\d{8}-\d{4,6}\.csv$/.test(file.name), file && file.name);
  assert.equal(MOCK.folders[file.parents[0]].name, 'Monthly');
  var raw = file.blob.bytes;
  assert.ok(raw.indexOf('"\'=HYPERLINK') >= 0, 'formula prefixed');
  ['สรุปภาพรวม', 'การเผยแพร่และสถิติรายช่องทาง', 'ความพึงพอใจ'].forEach(function (h) { assert.ok(raw.indexOf(h) >= 0, 'section ' + h); });
  assert.ok(raw.charCodeAt(0) === 0xfeff, 'BOM for Excel Thai');
  assert.ok(Repo_first_('AUDIT_LOGS', { action: 'REPORT_EXPORT' }));
  assert.throwsCode(function () { Report_export_(as('coord@school.ac.th'), {}, 'PR', 'exe'); }, 'VALIDATION');
});

test('P6 export XLSX: temp spreadsheet exported with server token, then trashed; annual folder', function () {
  completedWorld();
  MOCK.fetches = [];
  MOCK.fetchHandler = function (req) { return { code: 200, body: 'PK-xlsx-bytes', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }; };
  var before = Object.keys(MOCK.sheetsById).length;
  var out = Report_export_(as('coord@school.ac.th'), { fiscal_year: String(fiscalYearBE_(new Date())) }, 'FISCAL_YEAR', 'XLSX');
  var req = MOCK.fetches[0];
  assert.ok(/\/export\?format=xlsx$/.test(req.url), req.url);
  assert.equal(req.opts.headers.Authorization, 'Bearer oauth-test-token');
  var tmpId = Object.keys(MOCK.sheetsById)[before];
  var tmp = MOCK.sheetsById[tmpId];
  assert.ok(tmp.getSheets().length >= 5, 'one sheet per section');
  assert.equal(tmp.getSheets()[0].getName(), 'สรุปภาพรวม');
  assert.ok(/\.xlsx$/.test(out.file_name));
  assert.equal(MOCK.folders[MOCK.files[out.drive_file_id].parents[0]].name, 'Annual');
  assert.ok(out.base64 && !JSON.stringify(out).match(/oauth-test-token/), 'token never returned to the client');
});

test('P6 export PDF: HTML escaped, saved and returned', function () {
  var ids = completedWorld();
  Repo_update_('NEWS_REQUESTS', ids.newsId, { title: '<script>alert(1)</script>' });
  var out = Report_export_(as('coord@school.ac.th'), {}, 'PR', 'PDF');
  assert.ok(/\.pdf$/.test(out.file_name));
  assert.ok(MOCK.lastHtml.indexOf('<script>alert') < 0 && MOCK.lastHtml.indexOf('&lt;script&gt;') >= 0, 'escaped');
  assert.ok(MOCK.lastHtml.indexOf('รายงานงานประชาสัมพันธ์') >= 0);
});

test('P6 reference data: create/update/deactivate with validation; admin only', function () {
  freshSystem();
  createUser('coord@school.ac.th', 'ประสาน', ['PR_COORDINATOR']);
  var admin = function () { return as(OWNER); };
  assert.throwsCode(function () { RefData_list_(as('coord@school.ac.th'), 'PLATFORMS'); }, 'FORBIDDEN');
  assert.throwsCode(function () { RefData_list_(admin(), 'USERS'); }, 'VALIDATION', 'not an editable table');
  var r = RefData_save_(admin(), 'DEPARTMENTS', { department_code: 'pr_team', department_name: 'งานประชาสัมพันธ์', department_type: 'WORK_GROUP', is_active: true });
  var dep = Repo_findById_('DEPARTMENTS', r.id);
  assert.equal(dep.department_code, 'PR_TEAM');
  assert.throwsCode(function () { RefData_save_(admin(), 'DEPARTMENTS', { department_code: 'PR_TEAM', department_name: 'ซ้ำ', department_type: 'WORK_GROUP' }); }, 'VALIDATION', 'duplicate code');
  assert.throwsCode(function () { RefData_save_(admin(), 'PLATFORMS', { platform_name: 'X', platform_url: 'http://x' }); }, 'VALIDATION', 'https only');
  assert.throwsCode(function () { RefData_save_(admin(), 'SLA_SETTINGS', { priority_code: 'URGENT', response_minutes: 10, completion_minutes: 100 }); }, 'VALIDATION');
  var cat = RefData_list_(admin(), 'NEWS_CATEGORIES').rows.filter(function (c) { return c.category_name === 'ข่าวรับสมัคร'; })[0];
  assert.equal(cat.kind, 'ANNOUNCEMENT');
  RefData_save_(admin(), 'NEWS_CATEGORIES', { id: cat.id, category_name: cat.category_name, description: cat.description, kind: 'EVENT', is_active: false });
  var saved = Repo_findById_('NEWS_CATEGORIES', cat.id);
  assert.equal(JSON.parse(saved.required_fields_json).kind, 'EVENT');
  assert.equal(JSON.parse(saved.required_fields_json).code, 'ADMISSION', 'other JSON keys kept');
  assert.ok(!News_lookups_().categories.some(function (c) { return c.id === cat.id; }), 'inactive hidden from the form');
  // SLA row actually used
  RefData_save_(admin(), 'SLA_SETTINGS', { id: Repo_first_('SLA_SETTINGS', { priority_code: 'NORMAL' }).sla_id, priority_code: 'NORMAL', response_minutes: 60, completion_minutes: 480, working_hours_only: true, is_active: true });
  assert.equal(SLA_rule_('NORMAL').completion_minutes, 480);
});

test('P6 permission matrix: changes take effect; SUPER_ADMIN admin rights are locked', function () {
  freshSystem();
  createUser('coord@school.ac.th', 'ประสาน', ['PR_COORDINATOR']);
  var m = Perms_matrix_(as(OWNER));
  var coordRole = m.roles.filter(function (r) { return r.role_code === 'PR_COORDINATOR'; })[0];
  var permId = function (code) { return m.permissions.filter(function (p) { return p.permission_code === code; })[0].permission_id; };
  var current = m.granted.filter(function (g) { return g.indexOf(coordRole.role_id + '|') === 0; }).map(function (g) { return g.split('|')[1]; });
  assert.ok(Authz_can_(as('coord@school.ac.th'), PERM.REPORT_EXPORT));
  Perms_setRole_(as(OWNER), coordRole.role_id, current.filter(function (id) { return id !== permId('report.export'); }));
  assert.ok(!Authz_can_(as('coord@school.ac.th'), PERM.REPORT_EXPORT), 'removed');
  var sa = m.roles.filter(function (r) { return r.role_code === 'SUPER_ADMIN'; })[0];
  assert.throwsCode(function () { Perms_setRole_(as(OWNER), sa.role_id, [permId('audit.view')]); }, 'VALIDATION');
  assert.throwsCode(function () { Perms_matrix_(as('coord@school.ac.th')); }, 'FORBIDDEN');
  assert.ok(m.locked.length === 2);
});

test('P6 backups: manual backup listed with status; retention setting respected', function () {
  freshSystem();
  Backup_manual_(as(OWNER));
  Backup_manual_(as(OWNER));
  var b = Backup_list_(as(OWNER));
  assert.equal(b.files.length, 2);
  assert.equal(b.last_backup_result, 'VERIFIED');
  Settings_update_(as(OWNER), 'backup_retention_count', '1');
  Backup_manual_(as(OWNER));
  assert.equal(Backup_list_(as(OWNER)).files.length, 1, 'older backups trashed');
});
