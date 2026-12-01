/* Pure helper tests (no services). */

test('fiscalYearBE_: Oct 1 starts the next fiscal year (Bangkok time)', function () {
  assert.equal(fiscalYearBE_('2026-09-30T16:59:00Z'), 2569, '30 Sep 23:59 BKK');
  assert.equal(fiscalYearBE_('2026-09-30T17:00:00Z'), 2570, '1 Oct 00:00 BKK');
  assert.equal(fiscalYearBE_('2027-03-01T00:00:00Z'), 2570);
});

test('academicYearBE_: starts in May by default', function () {
  assert.equal(academicYearBE_('2026-04-30T05:00:00Z', 5), 2568);
  assert.equal(academicYearBE_('2026-05-16T05:00:00Z', 5), 2569);
});

test('news codes follow PR-[FY]-[5 digits] and sub-codes', function () {
  assert.equal(newsCode_(2570, 1), 'PR-2570-00001');
  assert.equal(newsCode_(2570, 12345), 'PR-2570-12345');
  assert.equal(subCode_('PR-2570-00001', 'M', 1), 'PR-2570-00001-M01');
  assert.equal(subCode_('PR-2570-00001', 'C', 1), 'PR-2570-00001-C01');
});

test('sanitizeCell_ neutralises spreadsheet formulas', function () {
  assert.equal(sanitizeCell_('=IMPORTXML("http://x")'), '\'=IMPORTXML("http://x")');
  assert.equal(sanitizeCell_('+1+1'), "'+1+1");
  assert.equal(sanitizeCell_('-2'), "'-2");
  assert.equal(sanitizeCell_('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(sanitizeCell_('ปกติ'), 'ปกติ');
  assert.equal(sanitizeCell_(true), 'true');
  assert.equal(sanitizeCell_(5), '5');
  assert.equal(sanitizeCell_(null), '');
});

test('redact_ removes emails and long tokens from logs', function () {
  var s = redact_('user a.b@school.ac.th key AIzaSyA1234567890123456789012345678901234');
  assert.ok(s.indexOf('@school') < 0, 'email removed');
  assert.ok(s.indexOf('AIza') < 0, 'token removed');
  assert.ok(redact_('id 8106f0de-7024-45e5-b482-99f1614b72db').indexOf('8106f0de-7024-45e5-b482-99f1614b72db') >= 0, 'UUIDs are kept');
});

test('Validation_level_ thresholds', function () {
  assert.equal(Validation_level_(49).code, 'INSUFFICIENT');
  assert.equal(Validation_level_(50).code, 'PARTIAL');
  assert.equal(Validation_level_(80).code, 'ALMOST');
  assert.equal(Validation_level_(100).code, 'COMPLETE');
});

test('5W1H: advance news does not require outcomes; award news requires award fields', function () {
  var advance = Validation_completeness_({ event_mode: 'ONSITE' }, 'EVENT', 'ADVANCE');
  assert.ok(!advance.missing.some(function (m) { return m.field === 'outcomes'; }), 'no outcomes for advance');
  var post = Validation_completeness_({ event_mode: 'ONSITE' }, 'EVENT', 'POST_EVENT');
  assert.ok(post.missing.some(function (m) { return m.field === 'outcomes'; }), 'outcomes for post-event');
  var award = Validation_completeness_({ event_mode: 'ONSITE' }, 'AWARD', 'POST_EVENT');
  ['competition_name', 'awards', 'award_recipients', 'award_evidence'].forEach(function (f) {
    assert.ok(award.missing.some(function (m) { return m.field === f; }), 'award requires ' + f);
  });
});

test('5W1H: online events require a URL instead of a venue', function () {
  var r = Validation_completeness_({ event_mode: 'ONLINE' }, 'EVENT', 'ADVANCE');
  assert.ok(r.missing.some(function (m) { return m.field === 'online_url'; }));
  assert.ok(!r.missing.some(function (m) { return m.field === 'venue'; }));
});

test('5W1H: a fully filled record scores 100', function () {
  var d = { organizer: 'x', responsible_teachers_json: '[{"name":"ครู ก"}]', target_group: 'x', participant_count: '30', verifier: 'x',
    title: 'x', activity_description: 'x', key_topics: 'x', achievements: 'x', event_start_at: '2026-01-01', event_end_at: '2026-01-02',
    event_start_time: '09:00', event_mode: 'ONSITE', venue: 'x', province: 'x', background: 'x', objectives: 'x', benefits: 'x',
    activity_process: 'x', outcomes: 'x' };
  var r = Validation_completeness_(d, 'EVENT', 'POST_EVENT');
  assert.equal(r.score, 100, JSON.stringify(r.missing));
});

test('Validation_toConfirm_ flags inconsistent dates', function () {
  var r = Validation_toConfirm_({ event_start_at: '2026-02-02', event_end_at: '2026-02-01' });
  assert.equal(r.length, 1);
});

test('Validation_magicMatches_ detects renamed files', function () {
  var png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
  var pdf = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0, 0, 0, 0];
  assert.ok(Validation_magicMatches_('png', png));
  assert.ok(!Validation_magicMatches_('png', pdf), 'pdf renamed to png must fail');
  assert.ok(Validation_magicMatches_('pdf', pdf));
});

test('Validation_driveUrl_ accepts only Google Drive links', function () {
  assert.equal(Validation_driveUrl_('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view'), '1AbCdEfGhIjKlMnOpQrStUvWxYz012345');
  assert.equal(Validation_driveUrl_('https://evil.example.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345'), '');
  assert.equal(Validation_driveUrl_('javascript:alert(1)'), '');
});

test('SLA: working minutes skip nights and weekends', function () {
  var cfg = { start: 510, end: 990, days: [1, 2, 3, 4, 5], holidays: [] };
  // Fri 2026-11-27 16:00 BKK (09:00Z) + 60 working min -> Mon 2026-11-30 09:00 BKK (02:00Z)
  var due = SLA_addWorkingMinutes_('2026-11-27T09:00:00Z', 60, cfg);
  assert.equal(due.toISOString(), '2026-11-30T02:00:00.000Z');
  assert.equal(SLA_workingMinutesBetween_('2026-11-27T09:00:00Z', '2026-11-30T02:00:00Z', cfg), 60);
});

test('SLA: holidays are skipped', function () {
  var cfg = { start: 510, end: 990, days: [1, 2, 3, 4, 5], holidays: ['2026-11-30'] };
  var due = SLA_addWorkingMinutes_('2026-11-27T09:00:00Z', 60, cfg);
  assert.equal(due.toISOString(), '2026-12-01T02:00:00.000Z');
});

test('SLA: start before office hours begins at office start', function () {
  var cfg = { start: 510, end: 990, days: [1, 2, 3, 4, 5], holidays: [] };
  // Tue 2026-12-01 06:00 BKK (2026-11-30T23:00Z) + 30 -> 09:00 BKK (02:00Z)
  assert.equal(SLA_addWorkingMinutes_('2026-11-30T23:00:00Z', 30, cfg).toISOString(), '2026-12-01T02:00:00.000Z');
});

test('Repo_paginate_ clamps page size and sorts', function () {
  var rows = [{ k: 'b' }, { k: 'a' }, { k: 'c' }];
  var p = Repo_paginate_(rows, 1, 1000, 'k', 'asc');
  assert.equal(p.pageSize, 100);
  assert.deepEqual(p.items.map(function (r) { return r.k; }), ['a', 'b', 'c']);
});
