/**
 * ReportService.gs — statistics computed from real sheet data only. Empty data -> zeros / empty arrays.
 */

function Report_filterNews_(user, f) {
  var q = f || {};
  var rows = News_visibleForStaff_(user);
  var from = q.from ? new Date(q.from).getTime() : null;
  var to = q.to ? new Date(q.to).getTime() : null;
  return rows.filter(function (n) {
    var t = new Date(n.submitted_at || n.created_at).getTime();
    if (from && t < from) return false;
    if (to && t > to) return false;
    if (q.fiscal_year && String(n.fiscal_year) !== String(q.fiscal_year)) return false;
    if (q.academic_year && String(n.academic_year) !== String(q.academic_year)) return false;
    if (q.department_id && n.department_id !== q.department_id) return false;
    if (q.category_id && n.category_id !== q.category_id) return false;
    if (q.assignee_id) {
      var hit = Repo_where_('ASSIGNMENTS', { news_id: n.news_id, assignee_id: q.assignee_id }).length;
      if (!hit) return false;
    }
    return true;
  });
}

function Report_countBy_(rows, keyFn, labelMap) {
  var m = {};
  rows.forEach(function (r) { var k = keyFn(r) || '-'; m[k] = (m[k] || 0) + 1; });
  return Object.keys(m).map(function (k) { return { key: k, label: (labelMap && labelMap[k]) || (k === '-' ? 'ไม่ระบุ' : k), count: m[k] }; })
    .sort(function (a, b) { return b.count - a.count; });
}

function Report_adminDashboard_(user, filters) {
  Authz_requireAny_(user, [PERM.DASHBOARD_ADMIN, PERM.DASHBOARD_EXECUTIVE]);
  var rows = Report_filterNews_(user, filters);
  var has = function (list) { return rows.filter(function (n) { return list.indexOf(n.status) >= 0; }).length; };
  var overdue = rows.filter(function (n) { return SLA_state_(n) === 'OVERDUE'; }).length;

  // SLA compliance among completed/published items with a due date.
  var finished = rows.filter(function (n) { return (n.status === 'COMPLETED' || n.status === 'PUBLISHED') && n.due_at; });
  var onTime = finished.filter(function (n) {
    var doneAt = n.completed_at || n.updated_at;
    return new Date(doneAt).getTime() <= new Date(n.due_at).getTime();
  }).length;

  var cats = News_categoryNames_();
  var deps = {}; Repo_all_('DEPARTMENTS').forEach(function (d) { deps[d.department_id] = d.department_name; });
  var mediaNames = {}; Repo_all_('MEDIA_TYPES').forEach(function (m) { mediaNames[m.media_type_id] = m.media_type_name; });
  var platNames = {}; Repo_all_('PLATFORMS').forEach(function (p) { platNames[p.platform_id] = p.platform_name; });
  var ids = {}; rows.forEach(function (n) { ids[n.news_id] = true; });
  var users = Users_nameMap_();

  var monthly = Report_countBy_(rows, function (n) {
    var p = bangkokParts_(n.submitted_at || n.created_at);
    return (p.year + 543) + '-' + padNumber_(p.month, 2);
  }).sort(function (a, b) { return a.key < b.key ? -1 : 1; });

  var surveys = Repo_all_('SATISFACTION_SURVEYS').filter(function (s) { return ids[s.news_id]; });
  var avg = function (k) { return surveys.length ? Math.round(surveys.reduce(function (s, x) { return s + toNum_(x[k]); }, 0) / surveys.length * 100) / 100 : null; };

  return {
    cards: {
      total: rows.length,
      new_waiting: has(['SUBMITTED']),
      need_info: has(['NEED_INFO']),
      in_progress: has(['RECEIVED', 'ASSIGNED', 'CONTENT_PROCESSING', 'CONTENT_REVISION', 'CONTENT_APPROVED']),
      media_production: has(['MEDIA_PRODUCTION', 'MEDIA_REVISION']),
      in_review: has(['CONTENT_REVIEW', 'MEDIA_REVIEW']),
      pending_approval: has(['PENDING_APPROVAL']),
      waiting_publish: has(['APPROVED', 'SCHEDULED', 'PARTIALLY_PUBLISHED']),
      overdue: overdue,
      published: has(['PUBLISHED']),
      completed: has(['COMPLETED']),
      sla_rate: finished.length ? Math.round(onTime / finished.length * 100) : null
    },
    charts: {
      monthly: monthly,
      by_category: Report_countBy_(rows, function (n) { return n.category_id; }, cats),
      by_department: Report_countBy_(rows, function (n) { return n.department_id; }, deps),
      by_status: Report_countBy_(rows, function (n) { return n.status; }, STATUS_TH),
      by_media_type: Report_countBy_(Repo_all_('MEDIA_TASKS').filter(function (t) { return ids[t.news_id]; }), function (t) { return t.media_type_id; }, mediaNames),
      by_platform: Report_countBy_(Repo_all_('PUBLICATIONS').filter(function (p) { return ids[p.news_id] && p.status === 'PUBLISHED'; }), function (p) { return p.platform_id; }, platNames),
      workload: Report_countBy_(Repo_where_('ASSIGNMENTS', { status: 'ACTIVE' }).filter(function (a) { return ids[a.news_id]; }), function (a) { return a.assignee_id; }, users),
      satisfaction: surveys.length ? [
        { key: 'speed', label: 'ความรวดเร็ว', value: avg('speed_score') },
        { key: 'accuracy', label: 'ความถูกต้อง', value: avg('accuracy_score') },
        { key: 'media', label: 'คุณภาพสื่อ', value: avg('media_quality_score') },
        { key: 'coord', label: 'การประสานงาน', value: avg('coordination_score') },
        { key: 'overall', label: 'ภาพรวม', value: avg('overall_score') }
      ] : []
    },
    survey_count: surveys.length,
    generated_at: nowIso_()
  };
}

/** CSV export of the filtered news list (UTF-8 with BOM so Excel shows Thai correctly). */
function Report_exportNewsCsv_(user, filters) {
  Authz_require_(user, PERM.REPORT_EXPORT);
  var rows = Report_filterNews_(user, filters);
  var cats = News_categoryNames_();
  var users = Users_nameMap_();
  var header = ['เลขรับข่าว', 'ชื่อกิจกรรม', 'ประเภทข่าว', 'ผู้ส่ง', 'สถานะ', 'ความเร่งด่วน', 'วันที่ส่ง', 'วันที่ต้องการเผยแพร่', 'กำหนดเสร็จ', 'คะแนนความครบถ้วน', 'ปีงบประมาณ'];
  var esc = function (v) {
    var s = String(v === undefined || v === null ? '' : v);
    if (/^[=+\-@]/.test(s)) s = "'" + s; // CSV formula injection guard
    return '"' + s.replace(/"/g, '""') + '"';
  };
  var lines = [header.map(esc).join(',')];
  rows.forEach(function (n) {
    lines.push([n.news_code, n.title, cats[n.category_id] || '', users[n.owner_id] || '', STATUS_TH[n.status],
      PRIORITY_TH[n.priority_confirmed || n.priority_requested] || '', n.submitted_at, n.requested_publish_at, n.due_at,
      n.completeness_score, n.fiscal_year].map(esc).join(','));
  });
  Audit_log_(user.user_id, 'REPORT_EXPORT', 'NEWS_REQUESTS', '', '', '', { rows: rows.length, format: 'csv' });
  return { file_name: 'PR-PCSHSCR_news_' + new Date().toISOString().substring(0, 10) + '.csv', mime_type: 'text/csv', content: '﻿' + lines.join('\r\n') };
}

/* =====================================================================================
 * Phase 6 — full reports (§20). All numbers come from the database; empty data → zeros / [].
 * ===================================================================================== */

var REPORT_KINDS = {
  PR: { title: 'รายงานงานประชาสัมพันธ์', sections: ['summary', 'by_period', 'by_learning_area', 'by_department', 'by_category', 'by_status', 'media', 'platforms', 'per_person', 'satisfaction', 'overdue', 'top_reach'] },
  EXECUTIVE: { title: 'รายงานสำหรับผู้บริหาร', sections: ['summary', 'by_period', 'by_category', 'platforms', 'satisfaction', 'top_reach'] },
  ACTION_PLAN: { title: 'รายงานผลตามแผนปฏิบัติการ', sections: ['summary', 'by_period', 'by_department', 'by_learning_area', 'media', 'platforms'] },
  FISCAL_YEAR: { title: 'รายงานประจำปีงบประมาณ', sections: ['summary', 'by_period', 'by_learning_area', 'by_department', 'by_category', 'media', 'platforms', 'per_person', 'satisfaction'] },
  AAR: { title: 'การทบทวนผลการดำเนินงาน (AAR)', sections: ['summary', 'aar', 'overdue', 'satisfaction'] }
};

var METRIC_KEYS = ['reach', 'impressions', 'views', 'reactions', 'comments', 'shares', 'engagements'];

function Report_periodKey_(iso, granularity) {
  var p = bangkokParts_(iso);
  var y = p.year + 543;
  if (granularity === 'day') return y + '-' + padNumber_(p.month, 2) + '-' + padNumber_(p.day, 2);
  if (granularity === 'year') return String(fiscalYearBE_(iso));
  return y + '-' + padNumber_(p.month, 2);
}

/** Latest metrics row per publication (metrics are cumulative snapshots). */
function Report_latestMetrics_(publicationId) {
  var rows = Repo_where_('PUBLICATION_METRICS', { publication_id: publicationId })
    .sort(function (a, b) { return a.recorded_at < b.recorded_at ? 1 : -1; });
  return rows[0] || null;
}

function Report_avg_(a) {
  return a.length ? Math.round(a.reduce(function (s, x) { return s + x; }, 0) / a.length * 10) / 10 : null;
}

/** Build a report. filters: Report_filterNews_ filters + granularity (day|month|year). kind: key of REPORT_KINDS. */
function Report_build_(user, filters, kind) {
  Authz_requireAny_(user, [PERM.REPORT_EXPORT, PERM.DASHBOARD_EXECUTIVE]);
  var k = REPORT_KINDS[kind] ? kind : 'PR';
  var f = filters || {};
  var gran = ['day', 'month', 'year'].indexOf(f.granularity) >= 0 ? f.granularity : 'month';
  var rows = Report_filterNews_(user, f).filter(function (n) { return n.submitted_at; });
  var ids = {}; rows.forEach(function (n) { ids[n.news_id] = n; });
  var users = Users_nameMap_();
  var cats = News_categoryNames_();
  var deps = {}; Repo_all_('DEPARTMENTS').forEach(function (d) { deps[d.department_id] = d.department_name; });
  var mediaNames = {}; Repo_all_('MEDIA_TYPES').forEach(function (m) { mediaNames[m.media_type_id] = m.media_type_name; });
  var platNames = {}; Repo_all_('PLATFORMS').forEach(function (p) { platNames[p.platform_id] = p.platform_name; });
  var history = Repo_all_('STATUS_HISTORY').filter(function (h) { return ids[h.news_id]; });
  var cfg = SLA_config_();
  var out = { kind: k, title: REPORT_KINDS[k].title, filters: f, granularity: gran, generated_at: nowIso_(), sections: {} };
  var want = function (s) { return REPORT_KINDS[k].sections.indexOf(s) >= 0; };

  var completed = rows.filter(function (n) { return n.status === 'COMPLETED'; });
  var finished = rows.filter(function (n) { return (n.status === 'COMPLETED' || n.status === 'PUBLISHED') && n.due_at; });
  var onTime = finished.filter(function (n) { return new Date(n.completed_at || n.updated_at) <= new Date(n.due_at); }).length;
  var turnaround = completed.filter(function (n) { return n.completed_at; }).map(function (n) { return SLA_workingMinutesBetween_(n.submitted_at, n.completed_at, cfg) / 60; });
  var response = rows.filter(function (n) { return n.received_at; }).map(function (n) { return SLA_workingMinutesBetween_(n.submitted_at, n.received_at, cfg); });
  var revisions = history.filter(function (h) { return h.new_status === 'CONTENT_REVISION' || h.new_status === 'MEDIA_REVISION'; });
  var tasks = Repo_all_('MEDIA_TASKS').filter(function (t) { return ids[t.news_id]; });
  var pubs = Repo_all_('PUBLICATIONS').filter(function (p) { return ids[p.news_id] && p.status === 'PUBLISHED'; });
  var metricTotals = {}; METRIC_KEYS.forEach(function (m) { metricTotals[m] = 0; });
  pubs.forEach(function (p) { var m = Report_latestMetrics_(p.publication_id); if (m) METRIC_KEYS.forEach(function (key) { metricTotals[key] += toNum_(m[key]); }); });
  out.sections.summary = {
    total: rows.length,
    completed: completed.length,
    published: rows.filter(function (n) { return n.status === 'PUBLISHED' || n.status === 'COMPLETED'; }).length,
    in_progress: rows.filter(function (n) { return ['COMPLETED', 'PUBLISHED', 'REJECTED', 'CANCELLED'].indexOf(n.status) < 0; }).length,
    rejected: rows.filter(function (n) { return n.status === 'REJECTED'; }).length,
    cancelled: rows.filter(function (n) { return n.status === 'CANCELLED'; }).length,
    overdue: rows.filter(function (n) { return SLA_state_(n) === 'OVERDUE'; }).length,
    sla_rate: finished.length ? Math.round(onTime / finished.length * 100) : null,
    avg_turnaround_working_hours: Report_avg_(turnaround),
    avg_response_working_minutes: Report_avg_(response),
    revisions: revisions.length,
    need_info: history.filter(function (h) { return h.new_status === 'NEED_INFO'; }).length,
    media_produced: tasks.filter(function (t) { return t.status === 'FINAL'; }).length,
    publications: pubs.length,
    metrics: metricTotals
  };

  if (want('by_period')) out.sections.by_period = Report_countBy_(rows, function (n) { return Report_periodKey_(n.submitted_at, gran); })
    .sort(function (a, b) { return a.key < b.key ? -1 : 1; });
  if (want('by_learning_area')) {
    var la = {}; Repo_all_('NEWS_DETAILS').forEach(function (d) { if (ids[d.news_id]) la[d.news_id] = d.learning_area; });
    out.sections.by_learning_area = Report_countBy_(rows, function (n) { return la[n.news_id]; }, deps);
  }
  if (want('by_department')) out.sections.by_department = Report_countBy_(rows, function (n) { return n.department_id; }, deps);
  if (want('by_category')) out.sections.by_category = Report_countBy_(rows, function (n) { return n.category_id; }, cats);
  if (want('by_status')) out.sections.by_status = Report_countBy_(rows, function (n) { return n.status; }, STATUS_TH);
  if (want('media')) {
    var mt = {};
    tasks.forEach(function (t) {
      var r = mt[t.media_type_id] = mt[t.media_type_id] || { label: mediaNames[t.media_type_id] || '-', requested: 0, final: 0, versions: 0 };
      r.requested++; if (t.status === 'FINAL') r.final++;
      r.versions += Repo_where_('MEDIA_VERSIONS', { task_id: t.task_id }).length;
    });
    out.sections.media = Object.keys(mt).map(function (x) { return mt[x]; }).sort(function (a, b) { return b.requested - a.requested; });
  }
  if (want('platforms')) {
    var pl = {};
    Repo_all_('NEWS_PLATFORM_REQUESTS').filter(function (r) { return ids[r.news_id]; }).forEach(function (r) {
      var x = pl[r.platform_id];
      if (!x) { x = pl[r.platform_id] = { label: platNames[r.platform_id] || '-', requested: 0, published: 0 }; METRIC_KEYS.forEach(function (m) { x[m] = 0; }); }
      x.requested++;
    });
    pubs.forEach(function (p) {
      var x = pl[p.platform_id]; if (!x) return;
      x.published++;
      var m = Report_latestMetrics_(p.publication_id);
      if (m) METRIC_KEYS.forEach(function (key) { x[key] += toNum_(m[key]); });
    });
    out.sections.platforms = Object.keys(pl).map(function (x) { return pl[x]; }).sort(function (a, b) { return b.requested - a.requested; });
  }
  if (want('per_person')) {
    var pp = {};
    Repo_all_('ASSIGNMENTS').filter(function (a) { return ids[a.news_id] && a.status !== 'CANCELLED'; }).forEach(function (a) {
      var x = pp[a.assignee_id] = pp[a.assignee_id] || { label: users[a.assignee_id] || '-', total: 0, active: 0, done: 0, roles: {} };
      x.total++;
      var n = ids[a.news_id];
      if (['COMPLETED', 'PUBLISHED', 'REJECTED', 'CANCELLED'].indexOf(n.status) >= 0) x.done++; else x.active++;
      x.roles[ROLE_NAMES_TH[a.assigned_role] || a.assigned_role] = true;
    });
    out.sections.per_person = Object.keys(pp).map(function (x) { var r = pp[x]; r.roles = Object.keys(r.roles).join(', '); return r; })
      .sort(function (a, b) { return b.total - a.total; });
  }
  if (want('satisfaction')) {
    var sv = Repo_all_('SATISFACTION_SURVEYS').filter(function (s) { return ids[s.news_id]; });
    var a2 = function (key) { return Report_avg_(sv.map(function (s) { return toNum_(s[key]); })); };
    out.sections.satisfaction = { count: sv.length, speed: a2('speed_score'), accuracy: a2('accuracy_score'), media_quality: a2('media_quality_score'),
      coordination: a2('coordination_score'), overall: a2('overall_score'),
      suggestions: sv.filter(function (s) { return s.suggestion; }).map(function (s) { return s.suggestion; }).slice(0, 50) };
  }
  if (want('overdue')) out.sections.overdue = rows.filter(function (n) { return SLA_state_(n) === 'OVERDUE'; }).map(function (n) {
    return { news_code: n.news_code, title: n.title, status: STATUS_TH[n.status], due_at: n.due_at };
  });
  if (want('top_reach')) out.sections.top_reach = pubs.map(function (p) {
    var m = Report_latestMetrics_(p.publication_id) || {};
    return { news_code: ids[p.news_id].news_code, title: ids[p.news_id].title, platform: platNames[p.platform_id] || '', url: p.publication_url,
      reach: toNum_(m.reach), views: toNum_(m.views), engagements: toNum_(m.engagements) };
  }).sort(function (a, b) { return b.reach - a.reach; }).slice(0, 10);
  if (want('aar')) {
    var s = out.sections.summary;
    var sat = k === 'AAR' ? Report_avg_(Repo_all_('SATISFACTION_SURVEYS').filter(function (x) { return ids[x.news_id]; }).map(function (x) { return toNum_(x.overall_score); })) : null;
    out.sections.aar = {
      went_well: [
        s.sla_rate !== null ? 'ดำเนินงานตาม SLA ' + s.sla_rate + '%' : '',
        s.completed ? 'ปิดงานสำเร็จ ' + s.completed + ' ข่าว' : '',
        sat !== null ? 'ความพึงพอใจโดยรวมเฉลี่ย ' + sat + '/5' : ''
      ].filter(Boolean),
      to_improve: [
        s.overdue ? 'งานเกินกำหนด ' + s.overdue + ' ข่าว' : '',
        s.revisions ? 'ส่งกลับแก้ไข ' + s.revisions + ' ครั้ง' : '',
        s.need_info ? 'ขอข้อมูลเพิ่มเติม ' + s.need_info + ' ครั้ง (ควรปรับแบบฟอร์มหรือการสื่อสารกับผู้ส่ง)' : ''
      ].filter(Boolean),
      // Most frequent failed checklist items across all reviews (content + media) of the reported news.
      revision_reasons: (function () {
        var items = [];
        Repo_all_('REVIEWS').filter(function (rv) { return ids[rv.news_id] && rv.result === 'FAIL'; }).forEach(function (rv) {
          parseJson_(rv.checklist_json, []).forEach(function (c) { if (c.result === 'FAIL') items.push(c); });
        });
        return Report_countBy_(items, function (c) { return c.label; }).slice(0, 10);
      })()
    };
  }
  return out;
}

/* ---------------- Tabular form (shared by CSV / XLSX / PDF) ---------------- */

var SECTION_TH = {
  summary: 'สรุปภาพรวม', by_period: 'จำนวนข่าวตามช่วงเวลา', by_learning_area: 'ข่าวแยกตามกลุ่มสาระ', by_department: 'ข่าวแยกตามกลุ่มงาน',
  by_category: 'ข่าวแยกตามประเภท', by_status: 'ข่าวแยกตามสถานะ', media: 'สื่อที่ผลิต', platforms: 'การเผยแพร่และสถิติรายช่องทาง',
  per_person: 'ภาระงานรายบุคคล', satisfaction: 'ความพึงพอใจ', overdue: 'งานเกินกำหนด', top_reach: 'ข่าวที่มีการเข้าถึงสูงสุด', aar: 'AAR'
};

function Report_dash_(v) { return v === null || v === undefined ? '-' : v; }

function Report_tables_(rep) {
  var t = [];
  var s = rep.sections.summary;
  t.push({ name: SECTION_TH.summary, header: ['ตัวชี้วัด', 'ค่า'], rows: [
    ['จำนวนข่าวทั้งหมด', s.total], ['ปิดงานแล้ว', s.completed], ['เผยแพร่แล้ว', s.published], ['กำลังดำเนินการ', s.in_progress],
    ['ไม่อนุมัติ', s.rejected], ['ยกเลิก', s.cancelled], ['เกินกำหนด', s.overdue], ['อัตราตาม SLA (%)', Report_dash_(s.sla_rate)],
    ['ระยะเวลาดำเนินงานเฉลี่ย (ชั่วโมงทำการ)', Report_dash_(s.avg_turnaround_working_hours)],
    ['เวลารับเรื่องเฉลี่ย (นาทีทำการ)', Report_dash_(s.avg_response_working_minutes)],
    ['จำนวนครั้งที่ส่งกลับแก้ไข', s.revisions], ['จำนวนครั้งที่ขอข้อมูลเพิ่ม', s.need_info], ['สื่อที่ผลิตเสร็จ (Final)', s.media_produced],
    ['รายการเผยแพร่', s.publications]
  ].concat(METRIC_KEYS.map(function (m) { return ['รวม ' + m, s.metrics[m]]; })) });
  ['by_period', 'by_learning_area', 'by_department', 'by_category', 'by_status'].forEach(function (k) {
    if (rep.sections[k]) t.push({ name: SECTION_TH[k], header: ['รายการ', 'จำนวน'], rows: rep.sections[k].map(function (r) { return [r.label, r.count]; }) });
  });
  if (rep.sections.media) t.push({ name: SECTION_TH.media, header: ['ประเภทสื่อ', 'จำนวนที่ขอ', 'เสร็จ (Final)', 'จำนวนเวอร์ชัน'], rows: rep.sections.media.map(function (r) { return [r.label, r.requested, r.final, r.versions]; }) });
  if (rep.sections.platforms) t.push({ name: SECTION_TH.platforms, header: ['ช่องทาง', 'ขอเผยแพร่', 'เผยแพร่แล้ว'].concat(METRIC_KEYS), rows: rep.sections.platforms.map(function (r) { return [r.label, r.requested, r.published].concat(METRIC_KEYS.map(function (m) { return r[m]; })); }) });
  if (rep.sections.per_person) t.push({ name: SECTION_TH.per_person, header: ['บุคคล', 'บทบาท', 'งานทั้งหมด', 'กำลังทำ', 'เสร็จ'], rows: rep.sections.per_person.map(function (r) { return [r.label, r.roles, r.total, r.active, r.done]; }) });
  if (rep.sections.satisfaction) {
    var sv = rep.sections.satisfaction;
    t.push({ name: SECTION_TH.satisfaction, header: ['ด้าน', 'คะแนนเฉลี่ย (1–5)'], rows: [['จำนวนผู้ประเมิน', sv.count], ['ความรวดเร็ว', Report_dash_(sv.speed)], ['ความถูกต้อง', Report_dash_(sv.accuracy)],
      ['คุณภาพของสื่อ', Report_dash_(sv.media_quality)], ['การประสานงาน', Report_dash_(sv.coordination)], ['ภาพรวม', Report_dash_(sv.overall)]]
      .concat(sv.suggestions.map(function (x) { return ['ข้อเสนอแนะ', x]; })) });
  }
  if (rep.sections.overdue) t.push({ name: SECTION_TH.overdue, header: ['เลขรับข่าว', 'ชื่อกิจกรรม', 'สถานะ', 'กำหนดเสร็จ'], rows: rep.sections.overdue.map(function (r) { return [r.news_code, r.title, r.status, r.due_at]; }) });
  if (rep.sections.top_reach) t.push({ name: SECTION_TH.top_reach, header: ['เลขรับข่าว', 'ชื่อกิจกรรม', 'ช่องทาง', 'URL', 'Reach', 'Views', 'Engagements'], rows: rep.sections.top_reach.map(function (r) { return [r.news_code, r.title, r.platform, r.url, r.reach, r.views, r.engagements]; }) });
  if (rep.sections.aar) {
    var a = rep.sections.aar;
    t.push({ name: SECTION_TH.aar, header: ['หัวข้อ', 'รายละเอียด'], rows: a.went_well.map(function (x) { return ['สิ่งที่ทำได้ดี', x]; })
      .concat(a.to_improve.map(function (x) { return ['สิ่งที่ควรปรับปรุง', x]; }))
      .concat(a.revision_reasons.map(function (r) { return ['รายการตรวจสอบที่ไม่ผ่านบ่อย (' + r.count + ' ครั้ง)', r.label]; })) });
  }
  return t;
}

function Report_csvCell_(v) {
  var s = String(v === undefined || v === null ? '' : v);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

/** Escape for the PDF HTML. */
function Report_h_(v) {
  return String(v === undefined || v === null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function Report_filterText_(f) {
  var parts = [];
  if (f.fiscal_year) parts.push('ปีงบประมาณ ' + f.fiscal_year);
  if (f.academic_year) parts.push('ปีการศึกษา ' + f.academic_year);
  if (f.from) parts.push('ตั้งแต่ ' + String(f.from).substring(0, 10));
  if (f.to) parts.push('ถึง ' + String(f.to).substring(0, 10));
  return parts.join(' · ') || 'ทุกช่วงเวลา';
}

function Report_html_(rep) {
  var tables = Report_tables_(rep);
  return '<html><head><meta charset="utf-8"><style>body{font-family:"Sarabun","Noto Sans Thai",sans-serif;font-size:11pt;color:#1f2937}' +
    'h1{color:#102350;font-size:18pt;margin:0}h2{color:#102350;font-size:13pt;border-bottom:2px solid #F18521;padding-bottom:2px;margin-top:18px}' +
    'table{border-collapse:collapse;width:100%;margin-top:6px}th,td{border:1px solid #d1d5db;padding:4px 6px;text-align:left;font-size:10pt}th{background:#eef1f6}</style></head><body>' +
    '<h1>' + Report_h_(rep.title) + '</h1><div>' + Report_h_(APP.SCHOOL_NAME_TH) + '</div><div style="color:#6b7280">' + Report_h_(Report_filterText_(rep.filters)) +
    ' · สร้างเมื่อ ' + Report_h_(Utilities.formatDate(new Date(rep.generated_at), APP.TIMEZONE, 'yyyy-MM-dd HH:mm')) + '</div>' +
    tables.map(function (t) {
      return '<h2>' + Report_h_(t.name) + '</h2>' + (t.rows.length ? '<table><tr>' + t.header.map(function (h) { return '<th>' + Report_h_(h) + '</th>'; }).join('') + '</tr>' +
        t.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + Report_h_(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>' : '<p>ไม่มีข้อมูล</p>');
    }).join('') + '</body></html>';
}

/**
 * Export a report. format: CSV | XLSX | PDF. Saved to 03_EXPORTS/Monthly (Annual for FISCAL_YEAR) and returned as base64. Audited.
 */
function Report_export_(user, filters, kind, format) {
  Authz_require_(user, PERM.REPORT_EXPORT);
  var fmt = String(format || '').toUpperCase();
  if (['CSV', 'XLSX', 'PDF'].indexOf(fmt) < 0) fail_(ERR.VALIDATION, 'รูปแบบไฟล์ไม่ถูกต้อง');
  var rep = Report_build_(user, filters, kind);
  var tables = Report_tables_(rep);
  var stamp = Utilities.formatDate(new Date(), APP.TIMEZONE, 'yyyyMMdd-HHmm');
  var base = 'PR-PCSHSCR_' + rep.kind + '_' + stamp;
  var blob;
  if (fmt === 'CSV') {
    var lines = [];
    tables.forEach(function (t) {
      lines.push(Report_csvCell_(t.name));
      lines.push(t.header.map(Report_csvCell_).join(','));
      t.rows.forEach(function (r) { lines.push(r.map(Report_csvCell_).join(',')); });
      lines.push('');
    });
    blob = Utilities.newBlob('﻿' + lines.join('\r\n'), 'text/csv', base + '.csv');
  } else if (fmt === 'PDF') {
    blob = HtmlService.createHtmlOutput(Report_html_(rep)).getBlob().getAs('application/pdf');
    blob.setName(base + '.pdf');
  } else {
    blob = Report_xlsxBlob_(tables, base);
  }
  var folder = Drive_systemFolder_('03_EXPORTS', rep.kind === 'FISCAL_YEAR' ? 'Annual' : 'Monthly');
  var file = folder.createFile(blob);
  Audit_log_(user.user_id, 'REPORT_EXPORT', 'REPORT', file.getId(), '', '', { kind: rep.kind, format: fmt });
  return { file_name: file.getName(), mime_type: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()), drive_file_id: file.getId() };
}

/**
 * XLSX: write each table to a sheet of a temporary spreadsheet, export it through the Drive export URL
 * (server-side OAuth token, never sent to the browser), then trash the temporary spreadsheet.
 */
function Report_xlsxBlob_(tables, base) {
  var ss = SpreadsheetApp.create(base + '_tmp');
  try {
    tables.forEach(function (t, i) {
      var sh = i === 0 ? ss.getSheets()[0] : ss.insertSheet('S' + (i + 1));
      sh.setName(t.name.substring(0, 90));
      var width = t.header.length;
      var values = [t.header].concat(t.rows.map(function (r) {
        var row = r.map(function (c) { return sanitizeCell_(c); });
        while (row.length < width) row.push('');
        return row.slice(0, width);
      }));
      sh.getRange(1, 1, values.length, width).setNumberFormat('@').setValues(values);
    });
    SpreadsheetApp.flush();
    var res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx',
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) fail_(ERR.INTERNAL, 'ส่งออก XLSX ไม่สำเร็จ กรุณาลองใหม่');
    var blob = res.getBlob();
    blob.setName(base + '.xlsx');
    return blob;
  } finally {
    try { DriveApp.getFileById(ss.getId()).setTrashed(true); } catch (e) { /* ignore */ }
  }
}
