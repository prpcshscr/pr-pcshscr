/* admin-pages.js — Admin Portal: dashboard, inbox, action panel, task board, calendar, users, settings, audit. */
'use strict';

const CHART_COLORS = ['#102350', '#F18521', '#2563EB', '#16A34A', '#EAB308', '#DC2626', '#7c3aed', '#0891b2', '#db2777', '#65a30d'];
let charts = [];

function currentFiscalYearBE() { const d = new Date(Date.now() + 7 * 3600000); return (d.getUTCMonth() + 1 >= 10 ? d.getUTCFullYear() + 1 : d.getUTCFullYear()) + 543; }

/* ===================== Dashboard ===================== */
async function renderAdminDashboard(el) {
  let staff = [];
  try { staff = await api('apiReportStaff'); } catch (e) { staff = []; }
  el.innerHTML = `<div class="page-head"><div><h1>Dashboard งานประชาสัมพันธ์</h1><p>ข้อมูลจริงจากฐานข้อมูล</p></div>
    <div class="btn-row">${can('report.export') ? `<button class="btn" id="exp">${icon('file-down')} Export รายการข่าว (CSV)</button>` : ''}
      ${can('report.export') || can('dashboard.executive') ? `<a class="btn btn-navy" href="#/reports">${icon('file-bar-chart')} รายงานฉบับเต็ม</a>` : ''}</div></div>
    <div class="card" style="margin-bottom:16px">${reportFilterHtml(staff, false)}</div><div id="dash">${skeleton(8)}</div>`;
  let f = readReportFilters(el);
  const load = async () => {
    const box = el.querySelector('#dash');
    try {
      const d = await api('apiAdminDashboard', f);
      const c = d.cards;
      const st = (label, v, color, ic, go) => `<div class="stat ${color} ${go ? 'clickable' : ''}" ${go ? `data-go="${go}" tabindex="0"` : ''}><div class="label">${icon(ic)} ${label}</div><div class="value">${v === null ? '-' : v}</div></div>`;
      box.innerHTML = `<div class="grid grid-4">
        ${st('ข่าวทั้งหมด', c.total, 'c-navy', 'files')}${st('ข่าวใหม่รอรับเรื่อง', c.new_waiting, 'c-orange', 'inbox', '#/admin/inbox')}
        ${st('รอข้อมูลเพิ่มเติม', c.need_info, 'c-orange', 'message-circle-warning')}${st('กำลังดำเนินการ', c.in_progress, '', 'loader')}
        ${st('กำลังผลิตสื่อ', c.media_production, 'c-yellow', 'clapperboard')}${st('รอตรวจสอบ', c.in_review, '', 'search-check')}
        ${st('รออนุมัติ', c.pending_approval, 'c-navy', 'stamp')}${st('รอเผยแพร่', c.waiting_publish, 'c-green', 'calendar-clock')}
        ${st('เกินกำหนด', c.overdue, 'c-red', 'alarm-clock-off')}${st('เผยแพร่แล้ว', c.published, 'c-green', 'megaphone')}
        ${st('ปิดงานเรียบร้อย', c.completed, 'c-green', 'badge-check')}${st('อัตราตาม SLA (%)', c.sla_rate, 'c-green', 'timer')}</div>
        <div class="grid grid-2" style="margin-top:16px">
          ${chartCard('cMonthly', 'จำนวนข่าวรายเดือน', d.charts.monthly)}${chartCard('cCat', 'ข่าวแยกตามประเภท', d.charts.by_category)}
          ${chartCard('cDep', 'ข่าวแยกตามกลุ่มงาน/กลุ่มสาระ', d.charts.by_department)}${chartCard('cStatus', 'ข่าวแยกตามสถานะ', d.charts.by_status)}
          ${chartCard('cMedia', 'สื่อแยกตามประเภท', d.charts.by_media_type)}${chartCard('cPlat', 'ช่องทางเผยแพร่', d.charts.by_platform)}
          ${chartCard('cLoad', 'ภาระงานรายบุคคล (งานที่กำลังดำเนินการ)', d.charts.workload)}
          ${chartCard('cSat', 'ความพึงพอใจ (เฉลี่ย 1–5, n=' + d.survey_count + ')', d.charts.satisfaction.map((s) => ({ label: s.label, count: s.value })))}</div>
        <p class="small muted">ข้อมูล ณ ${fmtDateTime(d.generated_at)}</p>`;
      refreshIcons();
      charts.forEach((ch) => ch.destroy()); charts = [];
      drawChart('cMonthly', 'line', d.charts.monthly);
      drawChart('cCat', 'bar', d.charts.by_category, true);
      drawChart('cDep', 'bar', d.charts.by_department, true);
      drawChart('cStatus', 'doughnut', d.charts.by_status);
      drawChart('cMedia', 'bar', d.charts.by_media_type);
      drawChart('cPlat', 'bar', d.charts.by_platform);
      drawChart('cLoad', 'bar', d.charts.workload, true);
      drawChart('cSat', 'bar', d.charts.satisfaction.map((s) => ({ label: s.label, count: s.value })), false, 5);
      box.querySelectorAll('[data-go]').forEach((s) => s.addEventListener('click', () => Router.go(s.dataset.go)));
    } catch (err) { box.innerHTML = errorState(err); refreshIcons(); }
  };
  el.querySelectorAll('[data-f]').forEach((i) => i.addEventListener('change', () => { f = readReportFilters(el); load(); }));
  const ex = el.querySelector('#exp');
  if (ex) ex.addEventListener('click', async () => { try { const r = await api('apiExportNewsCsv', f); downloadText(r.file_name, r.mime_type, r.content); } catch (err) { showError(err); } });
  await load();
}

function chartCard(id, title, data) {
  return `<div class="card"><h2>${esc(title)}</h2>${data && data.length ? `<div class="chart-box"><canvas id="${id}" role="img" aria-label="${esc(title)}"></canvas></div>` : emptyState('ยังไม่มีข้อมูล', 'bar-chart-3')}</div>`;
}
function drawChart(id, type, data, horizontal, max) {
  const cv = document.getElementById(id); if (!cv || !window.Chart || !data.length) return;
  charts.push(new Chart(cv, {
    type,
    data: { labels: data.map((x) => x.label), datasets: [{ data: data.map((x) => x.count), backgroundColor: type === 'line' ? 'rgba(241,133,33,.15)' : CHART_COLORS, borderColor: type === 'line' ? '#F18521' : undefined, fill: type === 'line', tension: .3 }] },
    options: { responsive: true, maintainAspectRatio: false, indexAxis: horizontal ? 'y' : 'x',
      plugins: { legend: { display: type === 'doughnut', position: 'right' } },
      scales: type === 'doughnut' ? {} : { [horizontal ? 'x' : 'y']: { beginAtZero: true, max, ticks: { precision: 0 } } } }
  }));
}

/* ===================== Inbox / all news ===================== */
async function renderInbox(el, params, mode) {
  const isInbox = mode !== 'all';
  const state = { page: 1, pageSize: 20, search: '', status: isInbox ? ['SUBMITTED', 'RECEIVED', 'NEED_INFO'] : '', priority: '', category_id: '', department_id: '', sortKey: 'submitted_at', sortDir: isInbox ? 'asc' : 'desc', overdueOnly: false };
  el.innerHTML = `<div class="page-head"><div><h1>${isInbox ? 'News Inbox — ข่าวเข้าใหม่' : 'รายการข่าวทั้งหมด'}</h1><p>${isInbox ? 'ข่าวที่รอรับเรื่อง รอข้อมูล และรับเรื่องแล้ว' : 'ข่าวที่คุณมีสิทธิ์เข้าถึง'}</p></div></div>
    <div class="card"><div class="toolbar">
      <input class="input" id="q" placeholder="ค้นหา" aria-label="ค้นหา">
      ${isInbox ? '' : `<select class="select" id="st" aria-label="สถานะ"><option value="">ทุกสถานะ</option>${App.lookups.statuses.filter((s) => s.id !== 'DRAFT').map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>`}
      <select class="select" id="pr" aria-label="ความเร่งด่วน"><option value="">ทุกความเร่งด่วน</option>${App.lookups.priorities.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
      <select class="select" id="dep" aria-label="กลุ่มงาน"><option value="">ทุกกลุ่มงาน</option>${App.lookups.departments.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</select>
      <label class="check" style="margin:0"><input type="checkbox" id="od"> เฉพาะเกินกำหนด</label>
    </div><div id="tbl">${skeleton(6)}</div></div>`;
  const load = async () => {
    const box = el.querySelector('#tbl');
    try {
      const page = await api('apiAdminList', state);
      box.innerHTML = page.items.length ? `<div class="table-wrap"><table class="data stack"><thead><tr>
        <th class="sortable" data-sort="news_code">เลขรับข่าว</th><th>ชื่อกิจกรรม</th><th>ผู้ส่งข่าว</th><th class="sortable" data-sort="submitted_at">วันที่ส่ง</th>
        <th class="sortable" data-sort="requested_publish_at">ต้องการเผยแพร่</th><th>ครบถ้วน</th><th>Priority</th><th>Status</th><th class="sortable" data-sort="due_at">กำหนดเสร็จ</th></tr></thead><tbody>
        ${page.items.map((n) => `<tr class="row-link" data-id="${esc(n.news_id)}" tabindex="0">
          <td data-label="เลขรับข่าว"><b>${esc(n.news_code)}</b></td><td data-label="ชื่อกิจกรรม">${esc(n.title)}<div class="small muted">${esc(n.category)}</div></td>
          <td data-label="ผู้ส่ง">${esc(n.owner_name)}</td><td data-label="วันที่ส่ง">${fmtDateTime(n.submitted_at)}</td><td data-label="ต้องการเผยแพร่">${fmtDate(n.requested_publish_at)}</td>
          <td data-label="ครบถ้วน">${n.completeness_score}%</td><td data-label="Priority">${priorityBadge(n.priority)}</td>
          <td data-label="Status">${statusBadge(n.status, n.status_th)} ${slaBadge(n.sla_state)}</td><td data-label="กำหนดเสร็จ">${fmtDateTime(n.due_at)}</td></tr>`).join('')}
        </tbody></table></div>${pagerHtml(page)}` : emptyState(isInbox ? 'ไม่มีข่าวใหม่ในขณะนี้' : 'ไม่พบข่าว', 'inbox');
      refreshIcons();
      box.querySelectorAll('[data-id]').forEach((tr) => { const go = () => Router.go('#/news/' + tr.dataset.id); tr.addEventListener('click', go); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); });
      box.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
      box.querySelectorAll('[data-sort]').forEach((th) => th.addEventListener('click', () => { state.sortDir = state.sortKey === th.dataset.sort && state.sortDir === 'asc' ? 'desc' : 'asc'; state.sortKey = th.dataset.sort; load(); }));
    } catch (err) { box.innerHTML = errorState(err); refreshIcons(); }
  };
  el.querySelector('#q').addEventListener('input', debounce((e) => { state.search = e.target.value; state.page = 1; load(); }, 400));
  const st = el.querySelector('#st'); if (st) st.addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; load(); });
  el.querySelector('#pr').addEventListener('change', (e) => { state.priority = e.target.value; state.page = 1; load(); });
  el.querySelector('#dep').addEventListener('change', (e) => { state.department_id = e.target.value; state.page = 1; load(); });
  el.querySelector('#od').addEventListener('change', (e) => { state.overdueOnly = e.target.checked; state.page = 1; load(); });
  await load();
}

/* ===================== Admin action panel (inside news detail) ===================== */
const TRANSITION_STYLE = { NEED_INFO: 'btn', CANCELLED: 'btn-danger', REJECTED: 'btn-danger', CONTENT_REVISION: 'btn', MEDIA_REVISION: 'btn' };
const ROLE_TH = { PR_COORDINATOR: 'ฝ่ายประสานงาน', CONTENT_EDITOR: 'ฝ่ายคิดรายละเอียดข่าว', MEDIA_CREATOR: 'ฝ่ายผลิตสื่อ', REVIEWER: 'ฝ่ายตรวจสอบ', APPROVER: 'ผู้อนุมัติ', PUBLISHER: 'ฝ่ายเผยแพร่' };

function renderAdminPanel(box, d) {
  if (!box) return;
  const n = d.news;
  const canAssign = can('news.assign');
  const next = d.allowed_next;
  box.innerHTML = `<div class="card" style="margin-bottom:16px;border-top:4px solid var(--orange)"><h2>${icon('settings-2')} การดำเนินการของเจ้าหน้าที่</h2>
    <div class="btn-row" style="margin-bottom:12px"><a class="btn btn-primary" href="#/news/${esc(n.news_id)}/content">${icon('sparkles')} AI Workspace / รายละเอียดข่าว</a>
      ${['CONTENT_REVIEW', 'MEDIA_REVIEW', 'CONTENT_APPROVED'].indexOf(n.status) >= 0 ? `<a class="btn" href="#/review/${esc(n.news_id)}">${icon('search-check')} หน้าตรวจสอบ</a>` : ''}
      ${n.status === 'PENDING_APPROVAL' ? `<a class="btn" href="#/approval/${esc(n.news_id)}">${icon('stamp')} หน้าพิจารณาอนุมัติ</a>` : ''}
      ${['APPROVED', 'SCHEDULED', 'PARTIALLY_PUBLISHED', 'PUBLISHED'].indexOf(n.status) >= 0 ? `<a class="btn" href="#/publish/${esc(n.news_id)}">${icon('megaphone')} หน้าเผยแพร่</a>` : ''}
      ${d.media_tasks.map((t) => `<a class="btn btn-sm" href="#/media/task/${esc(t.task_id)}">${icon('clapperboard')} ${esc(t.task_code)}</a>`).join('')}</div>
    ${next.length ? `<div class="btn-row" style="margin-bottom:12px">${next.map((t) => `<button class="btn ${TRANSITION_STYLE[t.status] || 'btn-navy'}" data-to="${esc(t.status)}" data-remark="${t.remarkRequired ? 1 : 0}">${esc(actionLabel(t))}</button>`).join('')}</div>`
      : '<p class="small muted">ไม่มีการเปลี่ยนสถานะที่คุณดำเนินการได้ในขั้นตอนนี้</p>'}
    ${can('news.set_priority') ? `<div class="grid grid-2"><div class="field"><label for="setPri">ยืนยันระดับความเร่งด่วน</label><div class="btn-row"><select id="setPri" class="select" style="flex:1">
      ${App.lookups.priorities.map((p) => `<option value="${p.id}" ${(n.priority_confirmed || n.priority_requested) === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><button class="btn" id="priBtn">บันทึก</button></div></div>
      <div class="field"><label for="setDue">กำหนด Deadline</label><div class="btn-row"><input id="setDue" type="datetime-local" class="input" style="flex:1" value="${esc(toDateTimeInput(n.due_at))}"><button class="btn" id="dueBtn">บันทึก</button></div></div></div>` : ''}
    ${canAssign ? `<h2 style="margin-top:8px">${icon('user-plus')} มอบหมายผู้รับผิดชอบ</h2>
      <div class="grid grid-2"><div class="field"><label for="asRole">บทบาท</label><select id="asRole" class="select">${Object.keys(ROLE_TH).map((r) => `<option value="${r}">${ROLE_TH[r]}</option>`).join('')}</select></div>
      <div class="field"><label for="asTask">งานผลิตสื่อ (เฉพาะฝ่ายผลิตสื่อ)</label><select id="asTask" class="select"><option value="">— ทั้งข่าว —</option>${d.media_tasks.map((t) => `<option value="${esc(t.task_id)}">${esc(t.task_code)} ${esc(t.media_type)}</option>`).join('')}</select></div></div>
      <div class="field"><label for="asUser">ผู้รับมอบหมาย (เรียงตามภาระงานน้อยไปมาก)</label><select id="asUser" class="select"><option value="">กำลังโหลด...</option></select></div>
      <div class="field"><label for="asDue">กำหนดส่ง</label><input id="asDue" type="datetime-local" class="input"></div>
      <button class="btn btn-navy" id="asBtn">${icon('user-check')} มอบหมาย</button>
      ${d.assignments.length ? `<table class="data" style="margin-top:12px"><tbody>${d.assignments.map((a) => `<tr><td>${esc(a.role_th)}</td><td>${esc(a.assignee_name)}</td><td>${fmtDate(a.due_at)}</td><td><button class="btn btn-sm btn-ghost" data-unassign="${esc(a.assignment_id)}" aria-label="ยกเลิกการมอบหมาย">${icon('x')}</button></td></tr>`).join('')}</tbody></table>` : ''}` : ''}
  </div>`;
  refreshIcons();

  box.querySelectorAll('[data-to]').forEach((b) => b.addEventListener('click', async () => {
    const to = b.dataset.to;
    let remark = '';
    if (b.dataset.remark === '1') { remark = await promptRemark(b.textContent.trim(), to === 'NEED_INFO' ? 'รายการข้อมูลที่ต้องการเพิ่มเติม' : 'เหตุผล', true); if (remark === null) return; }
    else if (!(await confirmDialog('ยืนยันการดำเนินการ', b.textContent.trim() + ' — ' + (n.news_code || '')))) return;
    try { await api('apiTransition', n.news_id, to, remark, Number(n.row_version)); toast('ดำเนินการเรียบร้อย', 'success'); Router.reload(); } catch (err) { showError(err); }
  }));
  const pri = box.querySelector('#priBtn');
  if (pri) pri.addEventListener('click', async () => { try { await api('apiSetPriority', n.news_id, box.querySelector('#setPri').value, Number(n.row_version)); toast('บันทึกแล้ว', 'success'); Router.reload(); } catch (err) { showError(err); } });
  const due = box.querySelector('#dueBtn');
  if (due) due.addEventListener('click', async () => { const v = fromLocalInput(box.querySelector('#setDue').value); if (!v) return; try { await api('apiSetDue', n.news_id, v, Number(n.row_version)); toast('บันทึกแล้ว', 'success'); Router.reload(); } catch (err) { showError(err); } });

  if (canAssign) {
    const roleSel = box.querySelector('#asRole'), userSel = box.querySelector('#asUser');
    const loadCandidates = async () => {
      userSel.innerHTML = '<option value="">กำลังโหลด...</option>';
      try {
        const list = await api('apiAssignCandidates', roleSel.value);
        userSel.innerHTML = list.length ? list.map((u) => `<option value="${esc(u.user_id)}">${esc(u.full_name)} — งานปัจจุบัน ${u.active_tasks}</option>`).join('') : '<option value="">ไม่มีผู้ใช้ในบทบาทนี้</option>';
      } catch (err) { showError(err); }
    };
    roleSel.addEventListener('change', loadCandidates); loadCandidates();
    box.querySelector('#asBtn').addEventListener('click', async () => {
      if (!userSel.value) { toast('กรุณาเลือกผู้รับมอบหมาย', 'error'); return; }
      try {
        await api('apiAssign', { news_id: n.news_id, role: roleSel.value, assignee_id: userSel.value, task_id: box.querySelector('#asTask').value, due_at: fromLocalInput(box.querySelector('#asDue').value) });
        toast('มอบหมายงานแล้ว', 'success'); Router.reload();
      } catch (err) { showError(err); }
    });
    box.querySelectorAll('[data-unassign]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog('ยกเลิกการมอบหมาย', 'ต้องการยกเลิกการมอบหมายนี้หรือไม่', 'ยกเลิกการมอบหมาย', true))) return;
      try { await api('apiCancelAssignment', b.dataset.unassign); Router.reload(); } catch (err) { showError(err); }
    }));
  }
}
function actionLabel(t) {
  const map = { RECEIVED: 'รับเรื่อง', NEED_INFO: 'ขอข้อมูลเพิ่มเติม', ASSIGNED: 'ยืนยันการมอบหมายงาน', CANCELLED: 'ส่งคืน / ยกเลิกงาน', CONTENT_PROCESSING: 'เริ่มจัดทำรายละเอียดข่าว',
    CONTENT_REVIEW: 'ส่งตรวจสอบเนื้อหา', CONTENT_APPROVED: 'เนื้อหาผ่านการตรวจสอบ', CONTENT_REVISION: 'ส่งกลับแก้ไขเนื้อหา', MEDIA_PRODUCTION: 'เริ่มผลิตสื่อ',
    MEDIA_REVIEW: 'ส่งตรวจสอบสื่อ', MEDIA_REVISION: 'ส่งกลับแก้ไขสื่อ', PENDING_APPROVAL: 'เสนออนุมัติ', APPROVED: 'อนุมัติ', REJECTED: 'ไม่อนุมัติ',
    SCHEDULED: 'กำหนดเวลาเผยแพร่', PARTIALLY_PUBLISHED: 'เผยแพร่บางช่องทาง', PUBLISHED: 'เผยแพร่ครบแล้ว', COMPLETED: 'ปิดงาน' };
  return map[t.status] || t.label;
}

/* ===================== Task board (Kanban) ===================== */
const COL_TARGET = { NEW: 'RECEIVED', WAIT_INFO: 'NEED_INFO', ANALYSIS: 'CONTENT_PROCESSING', PRODUCTION: 'MEDIA_PRODUCTION', REVIEW: null, APPROVAL: 'PENDING_APPROVAL', PUBLISH: null, DONE: 'COMPLETED' };
const COL_CLASS = { PRODUCTION: 'w-prod', PUBLISH: 'w-pub', DONE: 'w-pub' };

async function renderBoard(el) {
  el.innerHTML = `<div class="page-head"><div><h1>Task Board</h1><p>ลากการ์ดเพื่อเปลี่ยนสถานะ — ระบบอนุญาตเฉพาะขั้นตอนที่บทบาทและ Workflow กำหนด</p></div></div><div id="kb">${skeleton(6)}</div>`;
  const cols = await api('apiBoard', {});
  const kb = el.querySelector('#kb');
  kb.innerHTML = `<div class="kanban">${cols.map((c) => `<div class="k-col" data-col="${c.key}" aria-label="${esc(c.label)}"><h3>${esc(c.label)} <span class="badge b-gray">${c.items.length}</span></h3>
    ${c.items.map((n) => `<div class="k-card ${COL_CLASS[c.key] || ''}" draggable="true" data-id="${esc(n.news_id)}" data-status="${esc(n.status)}" data-ver="${n.row_version}" tabindex="0">
      <div class="k-code">${esc(n.news_code)} · ${statusBadge(n.status, n.status_th)}</div><div style="font-weight:600;margin:4px 0">${esc(n.short_title || n.title)}</div>
      <div class="small muted">${esc(n.owner_name)} · ${fmtDate(n.due_at)}</div><div>${priorityBadge(n.priority)} ${slaBadge(n.sla_state)}</div></div>`).join('') || '<p class="small muted" style="padding:6px">—</p>'}</div>`).join('')}</div>`;
  refreshIcons();
  let dragged = null, origin = null;
  kb.querySelectorAll('.k-card').forEach((card) => {
    card.addEventListener('dragstart', (e) => { dragged = card; origin = card.parentElement; card.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    card.addEventListener('dblclick', () => Router.go('#/news/' + card.dataset.id));
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter') Router.go('#/news/' + card.dataset.id); });
  });
  kb.querySelectorAll('.k-col').forEach((col) => {
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drop-ok'); });
    col.addEventListener('dragleave', () => col.classList.remove('drop-ok'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault(); col.classList.remove('drop-ok');
      if (!dragged || col === origin) return;
      const card = dragged, from = origin; dragged = null;
      const target = COL_TARGET[col.dataset.col];
      if (!target) { toast('คอลัมน์นี้ต้องดำเนินการจากหน้ารายละเอียดข่าว', 'error'); return; }
      col.appendChild(card); // optimistic
      let remark = '';
      if (target === 'NEED_INFO') { remark = await promptRemark('ขอข้อมูลเพิ่มเติม', 'รายการข้อมูลที่ต้องการ', true); if (remark === null) { from.appendChild(card); return; } }
      try { await api('apiTransition', card.dataset.id, target, remark, Number(card.dataset.ver)); toast('เปลี่ยนสถานะแล้ว', 'success'); Router.reload(); }
      catch (err) { from.appendChild(card); showError(err); } // revert card on failure
    });
  });
}

/* ===================== Calendar ===================== */
async function renderCalendar(el) {
  const now = new Date(Date.now() + 7 * 3600000);
  const state = { y: now.getUTCFullYear(), m: now.getUTCMonth(), view: 'month' };
  el.innerHTML = `<div class="page-head"><div><h1>PR Calendar</h1></div><div class="btn-row">
    <button class="btn" id="prev" aria-label="ก่อนหน้า">${icon('chevron-left')}</button><b id="title" style="min-width:160px;text-align:center;align-self:center"></b><button class="btn" id="next" aria-label="ถัดไป">${icon('chevron-right')}</button>
    <select class="select" id="view" style="width:auto"><option value="month">รายเดือน</option><option value="week">รายสัปดาห์</option><option value="list">รายการ</option></select></div></div>
    <div class="small" style="margin-bottom:10px">${[['EVENT', 'วันจัดกิจกรรม'], ['DEADLINE', 'Deadline'], ['PUBLISH_REQUEST', 'วันที่ต้องการเผยแพร่'], ['MEDIA_DUE', 'กำหนดผลิตสื่อ'], ['PUBLISHED', 'เผยแพร่จริง']].map(([k, l]) => `<span class="ev ev-${k}" style="display:inline-block;margin-right:6px;padding:1px 8px;border-radius:4px">${l}</span>`).join('')}</div>
    <div id="cal">${skeleton(6)}</div>`;
  refreshIcons();
  const ymd = (ms) => new Date(ms + 7 * 3600000).toISOString().substring(0, 10);
  const draw = async () => {
    let start, days;
    if (state.view === 'week') {
      const base = Date.UTC(state.y, state.m, state.d || 1) - 7 * 3600000;
      const dow = (new Date(base + 7 * 3600000).getUTCDay() + 6) % 7;
      start = base - dow * 86400000; days = 7;
    } else {
      const first = Date.UTC(state.y, state.m, 1) - 7 * 3600000;
      const dow = (new Date(first + 7 * 3600000).getUTCDay() + 6) % 7;
      start = first - dow * 86400000; days = 42;
    }
    const end = start + days * 86400000 - 1;
    el.querySelector('#title').textContent = new Date(Date.UTC(state.y, state.m, 15)).toLocaleDateString('th-TH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const box = el.querySelector('#cal');
    try {
      const events = await api('apiCalendar', new Date(start).toISOString(), new Date(end).toISOString());
      const byDay = {};
      events.forEach((e) => { (byDay[ymd(new Date(e.date).getTime())] = byDay[ymd(new Date(e.date).getTime())] || []).push(e); });
      const evHtml = (e) => `<a class="ev ev-${esc(e.type)}" href="#/news/${esc(e.news_id)}" title="${esc(e.label + ': ' + e.title)}">${esc(e.news_code || '')} ${esc(e.title)}</a>`;
      if (state.view === 'list') {
        box.innerHTML = events.length ? `<div class="card"><table class="data"><tbody>${events.map((e) => `<tr><td>${fmtDateTime(e.date)}</td><td><span class="ev ev-${esc(e.type)}" style="display:inline-block">${esc(e.label)}</span></td><td><a href="#/news/${esc(e.news_id)}">${esc(e.news_code)} ${esc(e.title)}</a></td></tr>`).join('')}</tbody></table></div>` : emptyState('ไม่มีกำหนดการในช่วงนี้', 'calendar');
      } else {
        const today = ymd(Date.now());
        let html = '<div class="cal">' + ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'].map((d) => `<div class="dow">${d}</div>`).join('');
        for (let i = 0; i < days; i++) {
          const ms = start + i * 86400000, key = ymd(ms), dnum = Number(key.substring(8));
          const other = state.view === 'month' && Number(key.substring(5, 7)) - 1 !== state.m;
          html += `<div class="day ${other ? 'other' : ''} ${key === today ? 'today' : ''}" ${state.view === 'week' ? 'style="min-height:220px"' : ''}><span class="dnum">${dnum}</span>${(byDay[key] || []).map(evHtml).join('')}</div>`;
        }
        box.innerHTML = html + '</div>';
      }
      refreshIcons();
    } catch (err) { box.innerHTML = errorState(err); refreshIcons(); }
  };
  const shift = (dir) => {
    if (state.view === 'week') { const d = new Date(Date.UTC(state.y, state.m, (state.d || 1) + dir * 7)); state.y = d.getUTCFullYear(); state.m = d.getUTCMonth(); state.d = d.getUTCDate(); }
    else { const d = new Date(Date.UTC(state.y, state.m + dir, 1)); state.y = d.getUTCFullYear(); state.m = d.getUTCMonth(); state.d = 1; }
    draw();
  };
  el.querySelector('#prev').addEventListener('click', () => shift(-1));
  el.querySelector('#next').addEventListener('click', () => shift(1));
  el.querySelector('#view').addEventListener('change', (e) => { state.view = e.target.value; if (state.view === 'week') state.d = now.getUTCDate(); draw(); });
  await draw();
}

/* ===================== Users ===================== */
async function renderUsers(el) {
  const state = { page: 1, pageSize: 25, search: '' };
  el.innerHTML = `<div class="page-head"><div><h1>จัดการผู้ใช้งาน</h1><p>เฉพาะบัญชีที่อยู่ในรายชื่อนี้เท่านั้นที่เข้าสู่ระบบได้</p></div><button class="btn btn-primary" id="addU">${icon('user-plus')} เพิ่มผู้ใช้</button></div>
    <div class="card"><div class="toolbar"><input class="input" id="q" placeholder="ค้นหาชื่อหรืออีเมล"></div><div id="tbl">${skeleton(5)}</div></div>`;
  const load = async () => {
    const box = el.querySelector('#tbl');
    const page = await api('apiUsersList', state);
    box.innerHTML = page.items.length ? `<div class="table-wrap"><table class="data stack"><thead><tr><th>ชื่อ–นามสกุล</th><th>อีเมล</th><th>ตำแหน่ง</th><th>บทบาท</th><th>สถานะ</th><th>เข้าใช้ล่าสุด</th><th></th></tr></thead><tbody>
      ${page.items.map((u) => `<tr><td data-label="ชื่อ">${esc(u.full_name)}</td><td data-label="อีเมล">${esc(u.email)}</td><td data-label="ตำแหน่ง">${esc(u.position)}</td>
      <td data-label="บทบาท">${u.roles.map((r) => `<span class="badge b-navy">${esc(ROLE_TH[r] || (r === 'SUPER_ADMIN' ? 'ผู้ดูแลระบบสูงสุด' : r))}</span>`).join(' ') || '<span class="muted small">ครูและบุคลากร</span>'}</td>
      <td data-label="สถานะ">${u.is_active === 'true' ? '<span class="badge b-green">ใช้งาน</span>' : '<span class="badge b-red">ระงับ</span>'}</td><td data-label="ล่าสุด">${fmtDateTime(u.last_login_at)}</td>
      <td><button class="btn btn-sm" data-edit="${esc(u.user_id)}">${icon('pencil')} แก้ไข</button></td></tr>`).join('')}</tbody></table></div>${pagerHtml(page)}` : emptyState('ไม่พบผู้ใช้', 'users');
    refreshIcons();
    box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => editUser(page.items.find((u) => u.user_id === b.dataset.edit), load)));
    box.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
  };
  el.querySelector('#q').addEventListener('input', debounce((e) => { state.search = e.target.value; state.page = 1; load(); }, 400));
  el.querySelector('#addU').addEventListener('click', () => editUser(null, load));
  await load();
}

function editUser(u, reload) {
  const roles = ['PR_COORDINATOR', 'CONTENT_EDITOR', 'MEDIA_CREATOR', 'REVIEWER', 'APPROVER', 'PUBLISHER', 'SUPER_ADMIN'];
  const has = (r) => u && u.roles.indexOf(r) >= 0;
  modal({
    title: u ? 'แก้ไขผู้ใช้' : 'เพิ่มผู้ใช้', okText: 'บันทึก',
    body: `<div class="field"><label for="uEmail">อีเมลโรงเรียน <span class="req">*</span></label><input id="uEmail" class="input" type="email" value="${esc(u ? u.email : '')}"></div>
      <div class="field"><label for="uName">ชื่อ–นามสกุล <span class="req">*</span></label><input id="uName" class="input" value="${esc(u ? u.full_name : '')}"></div>
      <div class="field"><label for="uPos">ตำแหน่ง</label><input id="uPos" class="input" value="${esc(u ? u.position : '')}"></div>
      <div class="field"><label for="uPhone">โทรศัพท์</label><input id="uPhone" class="input" value="${esc(u ? u.phone : '')}"></div>
      <div class="field"><label for="uDep">กลุ่มงาน/กลุ่มสาระ</label><select id="uDep" class="select"><option value="">—</option>${App.lookups.departments.map((d) => `<option value="${esc(d.id)}" ${u && u.department_id === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
      <label class="check"><input type="checkbox" id="uActive" ${!u || u.is_active === 'true' ? 'checked' : ''}> เปิดใช้งานบัญชี</label>
      <fieldset><legend>บทบาท (ทุกคนมีบทบาทครูและบุคลากรโดยอัตโนมัติ)</legend>${roles.map((r) => `<label class="check"><input type="checkbox" data-role="${r}" ${has(r) ? 'checked' : ''}> ${esc(ROLE_TH[r] || 'ผู้ดูแลระบบสูงสุด')}</label>`).join('')}</fieldset>`,
    onOk: async (root) => {
      const saved = await api('apiUserSave', { user_id: u ? u.user_id : '', row_version: u ? Number(u.row_version) : '', email: root.querySelector('#uEmail').value,
        full_name: root.querySelector('#uName').value, position: root.querySelector('#uPos').value, phone: root.querySelector('#uPhone').value,
        department_id: root.querySelector('#uDep').value, is_active: root.querySelector('#uActive').checked });
      await api('apiUserSetRoles', saved.user_id, Array.from(root.querySelectorAll('[data-role]:checked')).map((c) => c.dataset.role));
      toast('บันทึกผู้ใช้แล้ว', 'success'); reload();
    }
  });
}

/* ===================== Settings & audit ===================== */
async function renderSettings(el) {
  const list = await api('apiSettingsList');
  el.innerHTML = `<div class="page-head"><div><h1>ตั้งค่าระบบ</h1><p>API Key และ Secret ตั้งค่าได้ที่ Script Properties เท่านั้น ไม่แสดงในหน้านี้</p></div>
    ${can('backup.run') ? `<button class="btn" id="bk">${icon('database-backup')} สำรองข้อมูลตอนนี้</button>` : ''}</div>
    <div class="card"><table class="data stack"><thead><tr><th>การตั้งค่า</th><th>ค่า</th><th></th></tr></thead><tbody>
    ${list.map((s) => `<tr><td data-label="การตั้งค่า"><b>${esc(s.description)}</b><div class="small muted">${esc(s.key)}</div></td>
      <td data-label="ค่า">${s.type === 'boolean' ? `<select class="select" data-key="${esc(s.key)}"><option value="true" ${s.value === 'true' ? 'selected' : ''}>เปิด</option><option value="false" ${s.value !== 'true' ? 'selected' : ''}>ปิด</option></select>`
        : `<input class="input" data-key="${esc(s.key)}" value="${esc(s.value)}">`}</td><td><button class="btn btn-sm" data-save="${esc(s.key)}">บันทึก</button></td></tr>`).join('')}</tbody></table></div>`;
  if (can('backup.run')) { el.insertAdjacentHTML('beforeend', '<div class="card" id="bkList"></div>'); drawBackups(el.querySelector('#bkList')); }
  el.insertAdjacentHTML('beforeend', '<div class="card" id="diag"></div>'); drawDiagnostics(el.querySelector('#diag'));
  refreshIcons();
  el.querySelectorAll('[data-save]').forEach((b) => b.addEventListener('click', async () => {
    const inp = el.querySelector(`[data-key="${b.dataset.save}"]`);
    try { await api('apiSettingUpdate', b.dataset.save, inp.value); toast('บันทึกแล้ว', 'success'); } catch (err) { showError(err); }
  }));
  const bk = el.querySelector('#bk');
  if (bk) bk.addEventListener('click', async () => { bk.disabled = true; try { const r = await api('apiBackupNow'); toast(r.verified ? 'สำรองข้อมูลและตรวจสอบสำเร็จ' : 'สำรองแล้ว แต่ตรวจสอบไฟล์ไม่ผ่าน', r.verified ? 'success' : 'error'); drawBackups(el.querySelector('#bkList')); } catch (err) { showError(err); } finally { bk.disabled = false; } });
}

async function renderAudit(el) {
  const state = { page: 1, pageSize: 50 };
  el.innerHTML = `<div class="page-head"><h1>Audit Logs</h1></div><div class="card" id="tbl">${skeleton(6)}</div>`;
  const load = async () => {
    const box = el.querySelector('#tbl');
    const page = await api('apiAuditList', state);
    box.innerHTML = page.items.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>เวลา</th><th>Action</th><th>Entity</th><th>Actor</th><th>ผล</th><th>รายละเอียด</th></tr></thead><tbody>
      ${page.items.map((a) => `<tr><td>${fmtDateTime(a.timestamp)}</td><td>${esc(a.action)}</td><td class="small">${esc(a.entity_type)}<br>${esc(a.entity_id)}</td><td class="small">${esc(a.actor_name || a.actor_id)}</td><td>${esc(a.result)}</td><td class="small">${esc(a.sanitized_detail)}</td></tr>`).join('')}</tbody></table></div>${pagerHtml(page)}`
      : emptyState('ยังไม่มีบันทึก', 'scroll-text');
    refreshIcons();
    box.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
  };
  await load();
}
