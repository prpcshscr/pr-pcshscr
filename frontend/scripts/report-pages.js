/* report-pages.js — Reports & exports, reference data, permission matrix, backups. */
'use strict';

const KIND_OPTIONS = [['PR', 'รายงานงานประชาสัมพันธ์'], ['EXECUTIVE', 'รายงานสำหรับผู้บริหาร'], ['ACTION_PLAN', 'รายงานผลตามแผนปฏิบัติการ'],
  ['FISCAL_YEAR', 'รายงานประจำปีงบประมาณ'], ['AAR', 'การทบทวนผล (AAR)']];
const METRIC_TH = { reach: 'Reach', impressions: 'Impressions', views: 'Views', reactions: 'Reactions', comments: 'Comments', shares: 'Shares', engagements: 'Engagements' };
let reportCharts = [];

function currentAcademicYearBE() { const d = new Date(Date.now() + 7 * 3600000); return (d.getUTCMonth() + 1 >= 5 ? d.getUTCFullYear() : d.getUTCFullYear() - 1) + 543; }

/** Filter bar shared with the dashboard. Returns html; read with readReportFilters(). */
function reportFilterHtml(staff, withGranularity) {
  const fy = currentFiscalYearBE(), ay = currentAcademicYearBE();
  return `<div class="toolbar" style="margin:0">
    <select class="select" data-f="fiscal_year" aria-label="ปีงบประมาณ"><option value="">ทุกปีงบประมาณ</option>${[fy + 1, fy, fy - 1, fy - 2].map((y) => `<option value="${y}" ${y === fy ? 'selected' : ''}>ปีงบประมาณ ${y}</option>`).join('')}</select>
    <select class="select" data-f="academic_year" aria-label="ปีการศึกษา"><option value="">ทุกปีการศึกษา</option>${[ay, ay - 1, ay - 2].map((y) => `<option value="${y}">ปีการศึกษา ${y}</option>`).join('')}</select>
    <select class="select" data-f="department_id" aria-label="กลุ่มงาน"><option value="">ทุกกลุ่มงาน</option>${App.lookups.departments.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</select>
    <select class="select" data-f="category_id" aria-label="ประเภทข่าว"><option value="">ทุกประเภท</option>${App.lookups.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
    <select class="select" data-f="assignee_id" aria-label="ผู้รับผิดชอบ"><option value="">ทุกผู้รับผิดชอบ</option>${(staff || []).map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select>
    <label class="small">ตั้งแต่ <input type="date" class="input" data-f="from" style="width:auto"></label>
    <label class="small">ถึง <input type="date" class="input" data-f="to" style="width:auto"></label>
    ${withGranularity ? `<select class="select" data-f="granularity" aria-label="ช่วงเวลา"><option value="month">รายเดือน</option><option value="day">รายวัน</option><option value="year">รายปี</option></select>` : ''}</div>`;
}
function readReportFilters(root) {
  const f = {};
  root.querySelectorAll('[data-f]').forEach((i) => {
    let v = i.value;
    if (i.dataset.f === 'from') v = fromLocalInput(v);
    if (i.dataset.f === 'to') v = v ? new Date(new Date(fromLocalInput(v)).getTime() + 86399999).toISOString() : '';
    f[i.dataset.f] = v;
  });
  return f;
}

async function renderReports(el) {
  let staff = [];
  try { staff = await api('apiReportStaff'); } catch (e) { staff = []; }
  el.innerHTML = `<div class="page-head"><div><h1>รายงานและสถิติ</h1><p>ข้อมูลจริงจากฐานข้อมูลเท่านั้น</p></div>
      <div class="btn-row">${can('report.export') ? `<button class="btn" data-exp="CSV">${icon('file-text')} CSV</button><button class="btn" data-exp="XLSX">${icon('file-spreadsheet')} XLSX</button>
        <button class="btn" data-exp="PDF">${icon('file-down')} PDF</button>` : ''}<button class="btn" onclick="window.print()">${icon('printer')} พิมพ์</button></div></div>
    <div class="card" style="margin-bottom:16px"><div class="toolbar"><select class="select" id="kind" aria-label="ประเภทรายงาน">${KIND_OPTIONS.map((k) => `<option value="${k[0]}">${esc(k[1])}</option>`).join('')}</select></div>
      ${reportFilterHtml(staff, true)}</div>
    <div id="rep">${skeleton(8)}</div>`;
  refreshIcons();
  const load = async () => {
    const box = el.querySelector('#rep');
    box.innerHTML = skeleton(8);
    try { drawReport(box, await api('apiReportBuild', readReportFilters(el), el.querySelector('#kind').value)); }
    catch (err) { box.innerHTML = errorState(err); refreshIcons(); }
  };
  el.querySelectorAll('[data-f], #kind').forEach((i) => i.addEventListener('change', load));
  el.querySelectorAll('[data-exp]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true; const label = b.innerHTML; b.innerHTML = `${icon('loader')} กำลังสร้างไฟล์...`; refreshIcons();
    try { const r = await api('apiReportExport', readReportFilters(el), el.querySelector('#kind').value, b.dataset.exp); downloadBase64(r.file_name, r.mime_type, r.base64); toast('สร้างไฟล์แล้ว และบันทึกสำเนาใน 03_EXPORTS', 'success'); }
    catch (err) { showError(err); } finally { b.disabled = false; b.innerHTML = label; refreshIcons(); }
  }));
  await load();
}

function tableHtml(header, rows) {
  return rows.length ? `<div class="table-wrap"><table class="data"><thead><tr>${header.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c === null || c === undefined ? '-' : c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : emptyState('ไม่มีข้อมูล', 'inbox');
}

function drawReport(box, r) {
  const s = r.sections.summary, S = r.sections;
  const st = (label, v, color, ic) => `<div class="stat ${color}"><div class="label">${icon(ic)} ${esc(label)}</div><div class="value">${v === null ? '-' : esc(v)}</div></div>`;
  box.innerHTML = `<h2 style="color:var(--navy)">${esc(r.title)}</h2><p class="small muted">สร้างเมื่อ ${fmtDateTime(r.generated_at)}</p>
    <div class="grid grid-4">${st('ข่าวทั้งหมด', s.total, 'c-navy', 'files')}${st('ปิดงานแล้ว', s.completed, 'c-green', 'badge-check')}${st('เผยแพร่แล้ว', s.published, 'c-green', 'megaphone')}
      ${st('กำลังดำเนินการ', s.in_progress, '', 'loader')}${st('เกินกำหนด', s.overdue, 'c-red', 'alarm-clock-off')}${st('อัตราตาม SLA (%)', s.sla_rate, 'c-green', 'timer')}
      ${st('เวลาดำเนินงานเฉลี่ย (ชม.ทำการ)', s.avg_turnaround_working_hours, '', 'hourglass')}${st('รับเรื่องเฉลี่ย (นาทีทำการ)', s.avg_response_working_minutes, '', 'inbox')}
      ${st('ส่งกลับแก้ไข (ครั้ง)', s.revisions, 'c-orange', 'rotate-ccw')}${st('ขอข้อมูลเพิ่ม (ครั้ง)', s.need_info, 'c-orange', 'message-circle-warning')}
      ${st('สื่อที่ผลิตเสร็จ', s.media_produced, 'c-yellow', 'clapperboard')}${st('รายการเผยแพร่', s.publications, 'c-green', 'share-2')}</div>
    <div class="grid grid-4" style="margin-top:12px">${Object.keys(METRIC_TH).map((k) => st(METRIC_TH[k], s.metrics[k], 'c-navy', 'activity')).join('')}</div>
    <div class="grid grid-2" style="margin-top:16px">
      ${S.by_period ? chartCard('rPeriod', 'จำนวนข่าวตามช่วงเวลา', S.by_period) : ''}${S.by_category ? chartCard('rCat', 'ข่าวแยกตามประเภท', S.by_category) : ''}
      ${S.by_learning_area ? chartCard('rLa', 'ข่าวแยกตามกลุ่มสาระ', S.by_learning_area) : ''}${S.by_department ? chartCard('rDep', 'ข่าวแยกตามกลุ่มงาน', S.by_department) : ''}
      ${S.by_status ? chartCard('rStatus', 'ข่าวแยกตามสถานะ', S.by_status) : ''}</div>
    ${S.media ? `<div class="card"><h2>${icon('clapperboard')} สื่อที่ผลิต</h2>${tableHtml(['ประเภทสื่อ', 'จำนวนที่ขอ', 'เสร็จ (Final)', 'จำนวนเวอร์ชัน'], S.media.map((x) => [x.label, x.requested, x.final, x.versions]))}</div>` : ''}
    ${S.platforms ? `<div class="card"><h2>${icon('share-2')} การเผยแพร่และสถิติรายช่องทาง</h2>${tableHtml(['ช่องทาง', 'ขอเผยแพร่', 'เผยแพร่แล้ว'].concat(Object.values(METRIC_TH)), S.platforms.map((x) => [x.label, x.requested, x.published].concat(Object.keys(METRIC_TH).map((k) => x[k]))))}</div>` : ''}
    ${S.per_person ? `<div class="card"><h2>${icon('users')} ภาระงานรายบุคคล</h2>${tableHtml(['บุคคล', 'บทบาท', 'งานทั้งหมด', 'กำลังทำ', 'เสร็จ'], S.per_person.map((x) => [x.label, x.roles, x.total, x.active, x.done]))}</div>` : ''}
    ${S.satisfaction ? `<div class="card"><h2>${icon('star')} ความพึงพอใจ (n=${S.satisfaction.count})</h2>${tableHtml(['ความรวดเร็ว', 'ความถูกต้อง', 'คุณภาพสื่อ', 'การประสานงาน', 'ภาพรวม'],
      S.satisfaction.count ? [[S.satisfaction.speed, S.satisfaction.accuracy, S.satisfaction.media_quality, S.satisfaction.coordination, S.satisfaction.overall]] : [])}
      ${S.satisfaction.suggestions.length ? `<h3 class="small">ข้อเสนอแนะ</h3><ul>${S.satisfaction.suggestions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>` : ''}
    ${S.aar ? `<div class="card"><h2>${icon('lightbulb')} AAR</h2><div class="grid grid-2"><div><b>สิ่งที่ทำได้ดี</b><ul>${S.aar.went_well.map((x) => `<li>${esc(x)}</li>`).join('') || '<li class="muted">—</li>'}</ul></div>
      <div><b>สิ่งที่ควรปรับปรุง</b><ul>${S.aar.to_improve.map((x) => `<li>${esc(x)}</li>`).join('') || '<li class="muted">—</li>'}</ul></div></div>
      <b>รายการตรวจสอบที่ไม่ผ่านบ่อย</b>${tableHtml(['รายการ', 'จำนวนครั้ง'], S.aar.revision_reasons.map((x) => [x.label, x.count]))}</div>` : ''}
    ${S.overdue ? `<div class="card"><h2>${icon('alarm-clock-off')} งานเกินกำหนด</h2>${tableHtml(['เลขรับข่าว', 'ชื่อกิจกรรม', 'สถานะ', 'กำหนดเสร็จ'], S.overdue.map((x) => [x.news_code, x.title, x.status, fmtDateTime(x.due_at)]))}</div>` : ''}
    ${S.top_reach ? `<div class="card"><h2>${icon('trending-up')} ข่าวที่มีการเข้าถึงสูงสุด</h2>${tableHtml(['เลขรับข่าว', 'ชื่อกิจกรรม', 'ช่องทาง', 'Reach', 'Views', 'Engagements'], S.top_reach.map((x) => [x.news_code, x.title, x.platform, x.reach, x.views, x.engagements]))}</div>` : ''}`;
  refreshIcons();
  reportCharts.forEach((c) => c.destroy()); reportCharts = [];
  const before = charts.length;
  if (S.by_period) drawChart('rPeriod', 'line', S.by_period);
  if (S.by_category) drawChart('rCat', 'bar', S.by_category, true);
  if (S.by_learning_area) drawChart('rLa', 'bar', S.by_learning_area, true);
  if (S.by_department) drawChart('rDep', 'bar', S.by_department, true);
  if (S.by_status) drawChart('rStatus', 'doughnut', S.by_status);
  reportCharts = charts.splice(before);
}

/* ===================== Reference data ===================== */
const REF_TABS = [['NEWS_CATEGORIES', 'ประเภทข่าว'], ['MEDIA_TYPES', 'ประเภทสื่อ'], ['PLATFORMS', 'ช่องทางเผยแพร่'], ['DEPARTMENTS', 'กลุ่มสาระ/กลุ่มงาน'], ['SLA_SETTINGS', 'SLA'], ['HOLIDAYS', 'วันหยุด']];

async function renderRefData(el) {
  const tab = (location.hash.split('?t=')[1]) || 'NEWS_CATEGORIES';
  el.innerHTML = `<div class="page-head"><div><h1>ข้อมูลอ้างอิง</h1><p>รายการที่เลิกใช้ให้ปิด "ใช้งาน" แทนการลบ (ข่าวเดิมยังอ้างอิงอยู่)</p></div></div>
    <div class="tabs" role="tablist">${REF_TABS.map(([k, l]) => `<a class="tab ${k === tab ? 'on' : ''}" href="#/admin/reference?t=${k}" role="tab">${esc(l)}</a>`).join('')}</div>
    <div class="card" id="refBox">${skeleton(5)}</div>`;
  const box = el.querySelector('#refBox');
  if (tab === 'HOLIDAYS') return drawHolidays(box);
  const d = await api('apiRefDataList', tab);
  const cell = (f, v) => f.kind === 'bool' ? (v ? '<span class="badge b-green">ใช้งาน</span>' : '<span class="badge b-gray">ปิด</span>')
    : f.kind === 'enum' ? esc((f.options.find((o) => o[0] === v) || [v, v || '-'])[1])
    : f.kind === 'ref' ? esc(((d.refs[f.key] || []).find((o) => o.id === v) || { name: v ? '?' : 'ทั้งข่าว' }).name) : esc(v === '' || v === undefined ? '-' : v);
  box.innerHTML = `<div class="btn-row" style="margin-bottom:10px"><button class="btn btn-primary" id="addRef">${icon('plus')} เพิ่ม${esc(d.label)}</button></div>
    ${d.rows.length ? `<div class="table-wrap"><table class="data stack"><thead><tr>${d.fields.map((f) => `<th>${esc(f.label)}</th>`).join('')}<th></th></tr></thead><tbody>
      ${d.rows.map((r) => `<tr>${d.fields.map((f) => `<td data-label="${esc(f.label)}">${cell(f, r[f.key])}</td>`).join('')}<td><button class="btn btn-sm" data-edit="${esc(r.id)}">${icon('pencil')} แก้ไข</button></td></tr>`).join('')}</tbody></table></div>` : emptyState('ยังไม่มีข้อมูล', 'list')}`;
  refreshIcons();
  const edit = (row) => modal({
    title: (row ? 'แก้ไข' : 'เพิ่ม') + d.label, okText: 'บันทึก',
    body: d.fields.map((f) => {
      const v = row ? row[f.key] : (f.kind === 'bool' ? true : '');
      const id = 'rf_' + f.key, lab = `<label for="${id}">${esc(f.label)} ${f.required ? '<span class="req">*</span>' : ''}</label>`;
      if (f.kind === 'bool') return `<label class="check"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
      if (f.kind === 'enum') return `<div class="field">${lab}<select id="${id}" class="select"><option value="">—</option>${f.options.map((o) => `<option value="${o[0]}" ${o[0] === v ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></div>`;
      if (f.kind === 'ref') return `<div class="field">${lab}<select id="${id}" class="select"><option value="">— ทั้งข่าว —</option>${(d.refs[f.key] || []).map((o) => `<option value="${esc(o.id)}" ${o.id === v ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>`;
      return `<div class="field">${lab}<input id="${id}" class="input" ${f.kind === 'number' ? 'type="number"' : ''} value="${esc(v === undefined ? '' : v)}"></div>`;
    }).join(''),
    onOk: async (root) => {
      const out = { id: row ? row.id : '' };
      d.fields.forEach((f) => { const i = root.querySelector('#rf_' + f.key); out[f.key] = f.kind === 'bool' ? i.checked : i.value; });
      await api('apiRefDataSave', tab, out); toast('บันทึกแล้ว', 'success'); Router.reload();
    }
  });
  box.querySelector('#addRef').addEventListener('click', () => edit(null));
  box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => edit(d.rows.find((r) => r.id === b.dataset.edit))));
}

async function drawHolidays(box) {
  const list = await api('apiSettingsList');
  const s = list.find((x) => x.key === 'holidays_json');
  let days = []; try { days = JSON.parse(s.value || '[]'); } catch (e) { days = []; }
  const draw = () => {
    days.sort();
    box.innerHTML = `<p class="small muted">วันหยุดราชการ/วันหยุดของโรงเรียน ใช้ในการคำนวณ SLA (ไม่นับเป็นวันทำการ)</p>
      <div class="btn-row"><input type="date" class="input" id="hd" style="width:auto"><button class="btn btn-navy" id="hdAdd">${icon('plus')} เพิ่มวันหยุด</button></div>
      <div class="chips" style="margin-top:12px">${days.map((d) => `<span class="chip">${esc(fmtDate(d + 'T00:00:00+07:00'))} <button class="btn btn-sm btn-ghost" data-rm="${esc(d)}" aria-label="ลบ">${icon('x')}</button></span>`).join('') || '<span class="muted small">ยังไม่มีวันหยุด</span>'}</div>
      <button class="btn btn-primary" id="hdSave" style="margin-top:12px">${icon('save')} บันทึก</button>`;
    refreshIcons();
    box.querySelector('#hdAdd').addEventListener('click', () => { const v = box.querySelector('#hd').value; if (v && days.indexOf(v) < 0) { days.push(v); draw(); } });
    box.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { days = days.filter((x) => x !== b.dataset.rm); draw(); }));
    box.querySelector('#hdSave').addEventListener('click', async () => { try { await api('apiSettingUpdate', 'holidays_json', JSON.stringify(days)); toast('บันทึกวันหยุดแล้ว', 'success'); } catch (err) { showError(err); } });
  };
  draw();
}

/* ===================== Permission matrix ===================== */
async function renderPermissions(el) {
  const m = await api('apiPermsMatrix');
  const granted = new Set(m.granted), locked = new Set(m.locked);
  el.innerHTML = `<div class="page-head"><div><h1>บทบาทและสิทธิ์</h1><p>ติ๊กเพื่อกำหนดสิทธิ์ของแต่ละบทบาท แล้วกดบันทึกในคอลัมน์ของบทบาทนั้น · การตรวจสิทธิ์ทั้งหมดทำที่ Server</p></div></div>
    <div class="alert alert-info">${icon('info')}<div>สิทธิ์ตามขั้นตอนงาน (เช่น ต้องได้รับมอบหมายก่อนตรวจสอบ, ผู้ผลิตตรวจงานตนเองไม่ได้) เป็นกฎของ Workflow และไม่สามารถปิดได้จากหน้านี้</div></div>
    <div class="card table-wrap"><table class="data"><thead><tr><th>สิทธิ์</th>${m.roles.map((r) => `<th style="text-align:center">${esc(r.role_name)}<div class="small muted">${esc(r.role_code)}</div></th>`).join('')}</tr></thead><tbody>
      ${m.permissions.map((p) => `<tr><td><code>${esc(p.permission_code)}</code></td>${m.roles.map((r) => { const key = r.role_id + '|' + p.permission_id;
        return `<td style="text-align:center"><input type="checkbox" data-role="${esc(r.role_id)}" data-perm="${esc(p.permission_id)}" ${granted.has(key) ? 'checked' : ''} ${locked.has(key) ? 'disabled title="สิทธิ์จำเป็น ไม่สามารถถอดได้"' : ''} aria-label="${esc(r.role_code + ' ' + p.permission_code)}"></td>`; }).join('')}</tr>`).join('')}
      <tr><td></td>${m.roles.map((r) => `<td style="text-align:center"><button class="btn btn-sm btn-navy" data-save-role="${esc(r.role_id)}">บันทึก</button></td>`).join('')}</tr></tbody></table></div>`;
  refreshIcons();
  el.querySelectorAll('[data-save-role]').forEach((b) => b.addEventListener('click', async () => {
    const roleId = b.dataset.saveRole;
    const ids = Array.from(el.querySelectorAll(`[data-role="${roleId}"]:checked`)).map((c) => c.dataset.perm);
    if (!(await confirmDialog('บันทึกสิทธิ์', 'เปลี่ยนสิทธิ์ของบทบาทนี้ (มีผลทันที และบันทึกใน Audit Log)', 'บันทึก'))) return;
    try { await api('apiPermsSetRole', roleId, ids); toast('บันทึกสิทธิ์แล้ว', 'success'); } catch (err) { showError(err); Router.reload(); }
  }));
}

/* ===================== Diagnostics (inside the settings page) ===================== */
function drawDiagnostics(box) {
  box.innerHTML = `<h2>${icon('stethoscope')} ตรวจสอบระบบ (Diagnostics)</h2>
    <p class="small muted">ตรวจการติดตั้ง ความเร็วการอ่าน Sheets, Drive, PDF, XLSX, คิวงาน, การสำรองข้อมูล — ไฟล์ทดสอบถูกลบทิ้งอัตโนมัติ</p>
    <div class="btn-row"><button class="btn btn-navy" data-diag="0">${icon('play')} ตรวจสอบระบบ</button>
      <button class="btn" data-diag="1" title="เรียก AI จริง 1 ครั้ง">${icon('sparkles')} ตรวจสอบพร้อมทดสอบ AI</button></div><div id="diagOut" style="margin-top:12px"></div>`;
  refreshIcons();
  box.querySelectorAll('[data-diag]').forEach((b) => b.addEventListener('click', async () => {
    const out = box.querySelector('#diagOut'); out.innerHTML = skeleton(4); b.disabled = true;
    try {
      const r = await api('apiDiagnostics', b.dataset.diag === '1');
      out.innerHTML = `<div class="alert ${r.ok ? 'alert-info' : 'alert-warn'}">${icon(r.ok ? 'check-circle-2' : 'alert-triangle')} ${r.ok ? 'ผ่านทุกข้อ' : 'ไม่ผ่าน ' + r.failed + ' ข้อ'} จาก ${r.total} ข้อ · ${r.ms} ms</div>` +
        tableHtml(['รายการ', 'ผล', 'เวลา (ms)', 'รายละเอียด'], r.checks.map((c) => [c.name, c.ok ? 'ผ่าน' : 'ไม่ผ่าน', c.ms, c.detail]));
      refreshIcons();
    } catch (err) { out.innerHTML = errorState(err); refreshIcons(); } finally { b.disabled = false; }
  }));
}

/* ===================== Backups (inside the settings page) ===================== */
async function drawBackups(box) {
  try {
    const b = await api('apiBackupList');
    box.innerHTML = `<h2>${icon('database-backup')} การสำรองข้อมูล</h2>
      <p>ล่าสุด: <b>${fmtDateTime(b.last_backup_at)}</b> ${b.last_backup_result ? `<span class="badge ${b.last_backup_result === 'VERIFIED' ? 'b-green' : 'b-red'}">${esc(b.last_backup_result)}</span>` : ''} · เก็บล่าสุด ${b.retention} ไฟล์</p>
      ${b.files.length ? tableHtml(['ไฟล์สำรอง', 'สร้างเมื่อ'], b.files.map((f) => [f.name, fmtDateTime(f.created_at)])) : emptyState('ยังไม่มีไฟล์สำรอง', 'database')}
      <p class="small muted">การกู้คืนทำด้วยมือตามคู่มือ (DEPLOYMENT.md ข้อ 8) ระบบไม่เขียนทับฐานข้อมูลจริงอัตโนมัติ</p>`;
    refreshIcons();
  } catch (err) { box.innerHTML = errorState(err); refreshIcons(); }
}
