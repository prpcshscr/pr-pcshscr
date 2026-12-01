/* user-pages.js — User Portal: dashboard, submission form, my news, detail/tracking, notifications. */
'use strict';

/* ===================== Dashboard ===================== */
async function renderHome(el) {
  const d = await api('apiUserDashboard');
  const c = d.counts;
  const stat = (label, value, color, ic, q) => `<div class="stat clickable ${color}" tabindex="0" data-go="#/my-news${q ? '?status=' + q : ''}">
    <div class="label">${icon(ic)} ${label}</div><div class="value">${value}</div></div>`;
  el.innerHTML = `
    <div class="page-head"><div><h1>สวัสดี ${esc(App.boot.user.full_name || '')}</h1><p>ติดตามข่าวประชาสัมพันธ์ของคุณ</p></div>
      <a class="btn btn-primary btn-lg" href="#/news/new">${icon('plus-circle')} ส่งข่าวประชาสัมพันธ์ใหม่</a></div>
    <div class="grid grid-4">
      ${stat('ข่าวทั้งหมดของฉัน', c.total, 'c-navy', 'files')}
      ${stat('แบบร่าง', c.draft, '', 'file-pen', 'DRAFT')}
      ${stat('ส่งข่าวแล้ว', c.submitted, '', 'send', 'SUBMITTED')}
      ${stat('อยู่ระหว่างดำเนินการ', c.in_progress, 'c-yellow', 'loader', '')}
      ${stat('รอเพิ่มเติมข้อมูล', c.need_info, 'c-orange', 'message-circle-warning', 'NEED_INFO')}
      ${stat('เผยแพร่แล้ว', c.published, 'c-green', 'megaphone', 'PUBLISHED')}
      ${stat('เสร็จสิ้น', c.completed, 'c-green', 'badge-check', 'COMPLETED')}
    </div>
    ${c.need_info ? `<div class="alert alert-warn" style="margin-top:16px">${icon('alert-triangle')} มีข่าว ${c.need_info} รายการที่เจ้าหน้าที่ขอข้อมูลเพิ่มเติม</div>` : ''}
    <div class="grid grid-2" style="margin-top:16px">
      <div class="card"><h2>${icon('clock')} ข่าวล่าสุด</h2>${d.recent.length ? newsMiniList(d.recent) : emptyState('ยังไม่มีข่าว เริ่มส่งข่าวแรกของคุณได้เลย', 'newspaper')}</div>
      <div class="card"><h2>${icon('bell')} การแจ้งเตือนล่าสุด</h2>${d.notifications.length ? d.notifications.map(notifItem).join('') : emptyState('ไม่มีการแจ้งเตือน', 'bell-off')}
        <div style="margin-top:8px"><a href="#/notifications">ดูทั้งหมด</a></div></div>
    </div>`;
  el.querySelectorAll('[data-go]').forEach((s) => {
    const go = () => Router.go(s.dataset.go);
    s.addEventListener('click', go); s.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
  bindNotifClicks(el);
}

function newsMiniList(items) {
  return `<div>${items.map((n) => `<a href="#/news/${esc(n.news_id)}" style="display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--line);text-decoration:none;color:inherit">
    <div style="min-width:0"><div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(n.title || '(ยังไม่มีชื่อกิจกรรม)')}</div>
    <div class="small muted">${esc(n.news_code || 'แบบร่าง')} · อัปเดต ${fmtDateTime(n.updated_at)}</div></div>
    <div>${statusBadge(n.status, n.status_th)}</div></a>`).join('')}</div>`;
}

/* ===================== Submission form ===================== */
const FORM_STEPS = ['ข้อมูลทั่วไป', 'รายละเอียด 5W1H', 'ความต้องการด้านสื่อ', 'ไฟล์แนบ', 'ตรวจสอบและยืนยัน'];

const W5H1_FIELDS = {
  WHO: [['organizer', 'หน่วยงานผู้จัด'], ['chairman', 'ประธานในพิธี (ชื่อ–นามสกุล และตำแหน่ง)'], ['key_persons_json', 'บุคคลสำคัญ / วิทยากร', 'persons'],
    ['responsible_teachers_json', 'ครูผู้รับผิดชอบ', 'persons'], ['target_group', 'กลุ่มเป้าหมาย'], ['grade_levels', 'ระดับชั้น'],
    ['participant_count', 'จำนวนผู้เข้าร่วม', 'number'], ['external_organizations', 'หน่วยงานภายนอก'],
    ['award_recipients', 'ผู้ได้รับรางวัล', 'textarea', 'AWARD'], ['verifier', 'ผู้รับรองความถูกต้องของข้อมูล']],
  WHAT: [['activity_description', 'รายละเอียดกิจกรรม', 'textarea'], ['key_topics', 'หัวข้อสำคัญ', 'textarea'], ['sub_activities', 'กิจกรรมย่อย', 'textarea'],
    ['competition_name', 'ชื่อการแข่งขัน', 'text', 'AWARD'], ['awards', 'รางวัลหรือความสำเร็จ', 'textarea'],
    ['achievements', 'ผลงานหรือชิ้นงาน', 'textarea', 'POST'], ['statistics', 'ตัวเลขหรือสถิติสำคัญ', 'textarea']],
  WHEN: [['event_start_time', 'เวลาเริ่มต้น', 'time'], ['event_end_time', 'เวลาสิ้นสุด', 'time'], ['award_announced_at', 'วันที่ประกาศผลหรือมอบรางวัล', 'date']],
  WHERE: [['event_mode', 'รูปแบบกิจกรรม', 'mode'], ['venue', 'สถานที่'], ['building', 'อาคารหรือห้อง'], ['school_or_org', 'โรงเรียนหรือหน่วยงาน'],
    ['province', 'จังหวัด'], ['country', 'ประเทศ'], ['online_url', 'ลิงก์กิจกรรมออนไลน์', 'url']],
  WHY: [['background', 'ที่มาและความสำคัญ', 'textarea'], ['objectives', 'วัตถุประสงค์', 'textarea'], ['skills', 'ทักษะหรือคุณลักษณะที่ต้องการพัฒนา', 'textarea'], ['benefits', 'ประโยชน์ที่คาดว่าจะได้รับ', 'textarea']],
  HOW: [['activity_process', 'รูปแบบและขั้นตอนการดำเนินกิจกรรม', 'textarea'], ['outcomes', 'ผลลัพธ์ที่เกิดขึ้น', 'textarea', 'POST'],
    ['future_application', 'การนำความรู้หรือผลงานไปต่อยอด', 'textarea', 'POST']]
};
const W5H1_TH = { WHO: 'WHO — ใคร', WHAT: 'WHAT — ทำอะไร', WHEN: 'WHEN — เมื่อใด', WHERE: 'WHERE — ที่ไหน', WHY: 'WHY — ทำไม', HOW: 'HOW — อย่างไร' };

let F = null; // current form state

function newFormState() {
  return { news_id: null, row_version: null, status: 'DRAFT', step: 0, idempotency_key: uuid(), submit_key: null,
    request: { news_type: 'POST_EVENT', priority_requested: 'NORMAL', department_id: App.boot.user.department_id || '' },
    detail: { country: 'ประเทศไทย', province: 'เชียงราย', event_mode: 'ONSITE' }, media: [], platforms: [],
    attachments: [], completeness: null, saving: false, dirty: false, pendingSave: false, lastSavedAt: null };
}

async function renderNewsForm(el, params) {
  const editId = params && params[0];
  F = newFormState();
  if (editId) {
    const d = await api('apiGetNewsDetail', editId);
    if (!d.can_edit) { el.innerHTML = `<div class="alert alert-warn">${icon('lock')} ข่าวนี้ไม่อยู่ในสถานะที่แก้ไขได้</div>`; return; }
    F.news_id = d.news.news_id; F.row_version = Number(d.news.row_version); F.status = d.news.status;
    Object.keys(d.news).forEach((k) => { F.request[k] = d.news[k]; });
    Object.keys(d.detail || {}).forEach((k) => { F.detail[k] = d.detail[k]; });
    F.media = d.media_requests.map((m) => m.media_type_id);
    F.mediaRatio = d.media_requests[0] ? d.media_requests[0].required_ratio : '';
    F.platforms = d.platform_requests.map((p) => p.platform_id);
    F.attachments = d.attachments.filter((a) => a.is_deleted !== 'true').map((a) => ({ id: a.attachment_id, name: a.file_name, size: Number(a.file_size), status: 'done', description: a.description, is_primary: a.is_primary === 'true', link: a.external_url }));
    F.completeness = d.completeness;
    F.needInfoRemark = (d.history.filter((h) => h.new_status === 'NEED_INFO').pop() || {}).remark;
  }
  drawForm(el);
}

function drawForm(el) {
  const L = App.lookups;
  const r = F.request, d = F.detail;
  const opt = (list, val, ph) => `<option value="">${esc(ph || '— เลือก —')}</option>` + list.map((x) => `<option value="${esc(x.id)}" ${x.id === val ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const kind = (L.categories.find((c) => c.id === r.category_id) || {}).kind || 'EVENT';
  const isPost = r.news_type !== 'ADVANCE';
  const learningAreas = L.departments.filter((x) => x.type === 'LEARNING_AREA');
  const workGroups = L.departments.filter((x) => x.type !== 'LEARNING_AREA');

  const fieldHtml = ([key, label, type, cond]) => {
    if (cond === 'AWARD' && kind !== 'AWARD') return '';
    if (cond === 'POST' && !isPost) return '';
    const v = d[key] || '';
    if (type === 'textarea') return `<div class="field"><label for="f_${key}">${esc(label)}</label><textarea id="f_${key}" class="textarea" data-d="${key}" maxlength="5000">${esc(v)}</textarea></div>`;
    if (type === 'persons') {
      let list = []; try { list = JSON.parse(v || '[]'); } catch (e) { list = []; }
      const text = list.map((p) => (typeof p === 'object' ? [p.name, p.position].filter(Boolean).join(' | ') : p)).join('\n');
      return `<div class="field"><label for="f_${key}">${esc(label)}</label><textarea id="f_${key}" class="textarea" data-persons="${key}" placeholder="หนึ่งคนต่อหนึ่งบรรทัด: ชื่อ–นามสกุล | ตำแหน่ง">${esc(text)}</textarea><span class="hint">พิมพ์หนึ่งคนต่อบรรทัด คั่นชื่อกับตำแหน่งด้วย |</span></div>`;
    }
    if (type === 'mode') return `<div class="field"><label for="f_${key}">${esc(label)}</label><select id="f_${key}" class="select" data-d="${key}">
      ${[['ONSITE', 'On-site'], ['ONLINE', 'Online'], ['HYBRID', 'Hybrid']].map((o) => `<option value="${o[0]}" ${v === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select></div>`;
    if (type === 'date') return `<div class="field"><label for="f_${key}">${esc(label)}</label><input id="f_${key}" type="date" class="input" data-d-date="${key}" value="${esc(toDateInput(v))}"></div>`;
    return `<div class="field"><label for="f_${key}">${esc(label)}</label><input id="f_${key}" class="input" type="${type === 'number' ? 'number' : type === 'time' ? 'time' : type === 'url' ? 'url' : 'text'}" data-d="${key}" value="${esc(v)}" maxlength="1000"></div>`;
  };

  const steps = [
    /* Step 1 */ `<div class="card"><h2>${icon('info')} ข้อมูลทั่วไป</h2>
      <div class="grid grid-2">
        <div class="field"><label>ชื่อผู้ส่งข้อมูล</label><input class="input" value="${esc(App.boot.user.full_name)}" disabled></div>
        <div class="field"><label for="f_contact">เบอร์โทรศัพท์หรือช่องทางติดต่อ <span class="req">*</span></label><input id="f_contact" class="input" data-r="contact" value="${esc(r.contact || App.boot.user.phone || '')}" maxlength="200"></div>
        <div class="field"><label for="f_la">กลุ่มสาระการเรียนรู้</label><select id="f_la" class="select" data-d="learning_area">${opt(learningAreas, d.learning_area)}</select></div>
        <div class="field"><label for="f_dep">กลุ่มงานหรือฝ่าย</label><select id="f_dep" class="select" data-r="department_id">${opt(workGroups.length ? workGroups : L.departments, r.department_id)}</select></div>
        <div class="field"><label for="f_coord">ผู้ประสานงาน</label><input id="f_coord" class="input" data-r="coordinator_name" value="${esc(r.coordinator_name || '')}" maxlength="200"></div>
        <div class="field"><label for="f_cat">ประเภทข่าว <span class="req">*</span></label><select id="f_cat" class="select" data-r="category_id" data-redraw="1">${opt(L.categories, r.category_id)}</select></div>
        <div class="field"><label for="f_type">ช่วงเวลาของข่าว <span class="req">*</span></label><select id="f_type" class="select" data-r="news_type" data-redraw="1">
          <option value="POST_EVENT" ${isPost ? 'selected' : ''}>ข่าวหลังจัดกิจกรรม</option><option value="ADVANCE" ${!isPost ? 'selected' : ''}>ข่าวล่วงหน้า / ประชาสัมพันธ์ก่อนจัด</option></select></div>
        <div class="field"><label for="f_pri">ระดับความเร่งด่วน <span class="req">*</span></label><select id="f_pri" class="select" data-r="priority_requested">${L.priorities.map((p) => `<option value="${p.id}" ${r.priority_requested === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label for="f_title">ชื่อกิจกรรมอย่างเป็นทางการ <span class="req">*</span></label><input id="f_title" class="input" data-r="title" value="${esc(r.title || '')}" maxlength="500"></div>
      <div class="field"><label for="f_short">ชื่อกิจกรรมฉบับย่อ</label><input id="f_short" class="input" data-r="short_title" value="${esc(r.short_title || '')}" maxlength="200"></div>
      <div class="grid grid-3">
        <div class="field"><label for="f_start">วันที่เริ่มกิจกรรม <span class="req">*</span></label><input id="f_start" type="date" class="input" data-r-date="event_start_at" value="${esc(toDateInput(r.event_start_at))}"></div>
        <div class="field"><label for="f_end">วันที่สิ้นสุดกิจกรรม</label><input id="f_end" type="date" class="input" data-r-date="event_end_at" value="${esc(toDateInput(r.event_end_at))}"></div>
        <div class="field"><label for="f_pub">วันที่ต้องการเผยแพร่ <span class="req">*</span></label><input id="f_pub" type="date" class="input" data-r-date="requested_publish_at" value="${esc(toDateInput(r.requested_publish_at))}"></div>
      </div></div>`,
    /* Step 2 */ `${isPost ? '' : `<div class="alert alert-info">${icon('info')} ข่าวล่วงหน้า: ไม่ต้องกรอกผลลัพธ์ที่ยังไม่เกิดขึ้น</div>`}
      ${kind === 'AWARD' ? `<div class="alert alert-info">${icon('award')} ข่าวรางวัล: กรุณาระบุชื่อการแข่งขัน รางวัล ผู้ได้รับรางวัล และแนบหลักฐาน</div>` : ''}
      ${Object.keys(W5H1_FIELDS).map((dim) => `<fieldset><legend>${W5H1_TH[dim]}</legend>
        ${dim === 'WHEN' ? `<p class="small muted">วันที่เริ่ม/สิ้นสุดกิจกรรมกรอกไว้ในขั้นตอนที่ 1</p>` : ''}
        ${dim === 'WHAT' ? `<p class="small muted">ชื่อกิจกรรม: <b>${esc(r.title || '-')}</b></p>` : ''}
        <div class="grid grid-2">${W5H1_FIELDS[dim].filter((f) => f[2] !== 'textarea' && f[2] !== 'persons').map(fieldHtml).join('')}</div>
        ${W5H1_FIELDS[dim].filter((f) => f[2] === 'textarea' || f[2] === 'persons').map(fieldHtml).join('')}
        ${kind === 'AWARD' && dim === 'HOW' ? fieldHtml(['award_evidence', 'หลักฐานการได้รับรางวัล (อธิบาย และแนบไฟล์ในขั้นตอนที่ 4)', 'textarea']) : ''}
      </fieldset>`).join('')}`,
    /* Step 3 */ `<div class="card"><h2>${icon('image')} ประเภทสื่อที่ต้องการ</h2>
      <div class="chips" data-multi="media">${L.media_types.map((m) => `<button type="button" class="chip ${F.media.indexOf(m.id) >= 0 ? 'on' : ''}" data-id="${esc(m.id)}" aria-pressed="${F.media.indexOf(m.id) >= 0}">${esc(m.name)}</button>`).join('')}</div></div>
      <div class="card"><h2>${icon('share-2')} ช่องทางเผยแพร่</h2>
      <div class="chips" data-multi="platforms">${L.platforms.map((p) => `<button type="button" class="chip ${F.platforms.indexOf(p.id) >= 0 ? 'on' : ''}" data-id="${esc(p.id)}" aria-pressed="${F.platforms.indexOf(p.id) >= 0}">${esc(p.name)}</button>`).join('')}</div></div>
      <div class="card"><h2>${icon('notebook-pen')} ข้อมูลเพิ่มเติม</h2><div class="grid grid-2">
        <div class="field"><label for="f_mtg">กลุ่มเป้าหมายของสื่อ</label><input id="f_mtg" class="input" data-d="media_target_group" value="${esc(d.media_target_group || '')}"></div>
        <div class="field"><label for="f_mr">อัตราส่วนสื่อ</label><input id="f_mr" class="input" data-d="media_ratio" value="${esc(d.media_ratio || '')}" placeholder="เช่น 16:9, 4:5, A4"></div>
        <div class="field"><label for="f_mna">วันและเวลาที่ต้องการใช้สื่อ</label><input id="f_mna" type="datetime-local" class="input" data-d-dt="media_needed_at" value="${esc(toDateTimeInput(d.media_needed_at))}"></div></div>
        <div class="field"><label for="f_mkm">ข้อความสำคัญ</label><textarea id="f_mkm" class="textarea" data-d="media_key_message">${esc(d.media_key_message || '')}</textarea></div>
        <div class="field"><label for="f_mn">รายละเอียดเพิ่มเติม</label><textarea id="f_mn" class="textarea" data-d="media_notes">${esc(d.media_notes || '')}</textarea></div></div>`,
    /* Step 4 */ `<div class="card"><h2>${icon('paperclip')} ไฟล์แนบ</h2>
      <p class="small muted">รองรับ ${esc(L.allowed_extensions.join(', ').toUpperCase())} · สูงสุด ${L.max_upload_mb} MB ต่อไฟล์ · ไฟล์ใหญ่กว่านี้ (เช่น วิดีโอ) ให้แนบเป็นลิงก์ Google Drive</p>
      <div class="dropzone" id="dz" tabindex="0" role="button" aria-label="เลือกไฟล์หรือวางไฟล์ที่นี่">${icon('upload-cloud')}<div>ลากไฟล์มาวาง หรือ <b>คลิกเพื่อเลือกไฟล์</b></div></div>
      <input type="file" id="fileInput" multiple hidden accept="${esc(L.allowed_extensions.map((e) => '.' + e).join(','))}">
      <div class="files" id="fileList"></div>
      <div class="field" style="margin-top:16px"><label for="f_link">แนบลิงก์ Google Drive</label>
        <div class="btn-row"><input id="f_link" class="input" style="flex:1" type="url" placeholder="https://drive.google.com/file/d/..."><button class="btn" id="addLink" type="button">${icon('link')} เพิ่มลิงก์</button></div></div></div>`,
    /* Step 5 */ `<div id="reviewBox">${skeleton(5)}</div>`
  ];

  el.innerHTML = `
    <div class="page-head"><div><h1>${F.news_id ? 'แก้ไขข่าวประชาสัมพันธ์' : 'ส่งข่าวประชาสัมพันธ์ใหม่'}</h1>
      <p>${F.request.news_code ? esc(F.request.news_code) + ' · ' : ''}${statusBadge(F.status)}</p></div>
      <div class="autosave" id="saveState" aria-live="polite">${F.lastSavedAt ? 'บันทึกร่างแล้ว ' + fmtDateTime(F.lastSavedAt) : ''}</div></div>
    ${F.status === 'NEED_INFO' && F.needInfoRemark ? `<div class="alert alert-warn">${icon('message-circle-warning')}<div><b>เจ้าหน้าที่ขอข้อมูลเพิ่มเติม:</b><br>${esc(F.needInfoRemark)}</div></div>` : ''}
    <nav class="stepper" aria-label="ขั้นตอน">${FORM_STEPS.map((s, i) => `<div class="step ${i === F.step ? 'active' : ''} ${i < F.step ? 'done' : ''}" data-step="${i}" tabindex="0" role="button"><span class="num">${i + 1}</span><span>${s}</span></div>`).join('')}</nav>
    <form id="newsForm" novalidate>${steps[F.step]}</form>
    <div class="form-actions">
      <div class="btn-row"><button class="btn" id="prevBtn" ${F.step === 0 ? 'disabled' : ''}>${icon('chevron-left')} ย้อนกลับ</button>
        <button class="btn" id="saveBtn">${icon('save')} บันทึกร่าง</button></div>
      ${F.step < 4 ? `<button class="btn btn-navy" id="nextBtn">ถัดไป ${icon('chevron-right')}</button>` : ''}
    </div>`;
  refreshIcons();
  bindForm(el);
  if (F.step === 3) drawFileList();
  if (F.step === 4) drawReview();
}

function collectForm(el) {
  el.querySelectorAll('[data-r]').forEach((i) => { F.request[i.dataset.r] = i.value; });
  el.querySelectorAll('[data-r-date]').forEach((i) => { F.request[i.dataset.rDate] = fromLocalInput(i.value); });
  el.querySelectorAll('[data-d]').forEach((i) => { F.detail[i.dataset.d] = i.value; });
  el.querySelectorAll('[data-d-date]').forEach((i) => { F.detail[i.dataset.dDate] = fromLocalInput(i.value); });
  el.querySelectorAll('[data-d-dt]').forEach((i) => { F.detail[i.dataset.dDt] = fromLocalInput(i.value); });
  el.querySelectorAll('[data-persons]').forEach((i) => {
    F.detail[i.dataset.persons] = JSON.stringify(i.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const [name, position] = l.split('|').map((s) => s.trim()); return { name, position: position || '' };
    }));
  });
}

const scheduleAutoSave = debounce(() => saveDraft(false), 2500);

function bindForm(el) {
  const form = el.querySelector('#newsForm');
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', () => { F.dirty = true; scheduleAutoSave(); });
  form.addEventListener('change', (e) => {
    F.dirty = true; collectForm(el);
    if (e.target.dataset.redraw) { drawForm(el); }
    scheduleAutoSave();
  });
  form.querySelectorAll('[data-multi]').forEach((group) => {
    group.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip'); if (!chip) return;
      const key = group.dataset.multi; const id = chip.dataset.id;
      const i = F[key].indexOf(id);
      if (i >= 0) F[key].splice(i, 1); else F[key].push(id);
      chip.classList.toggle('on'); chip.setAttribute('aria-pressed', i < 0);
      F.dirty = true; scheduleAutoSave();
    });
  });
  const goStep = async (n) => {
    collectForm(el);
    if (n > F.step && F.step === 0 && !validateStep1(el)) return;
    if (F.dirty || !F.news_id) await saveDraft(false);
    F.step = n; drawForm(el);
  };
  el.querySelector('#prevBtn').addEventListener('click', () => goStep(F.step - 1));
  const next = el.querySelector('#nextBtn'); if (next) next.addEventListener('click', () => goStep(F.step + 1));
  el.querySelector('#saveBtn').addEventListener('click', async () => { collectForm(el); await saveDraft(true); });
  el.querySelectorAll('.step').forEach((s) => {
    const fn = () => goStep(Number(s.dataset.step));
    s.addEventListener('click', fn); s.addEventListener('keydown', (e) => { if (e.key === 'Enter') fn(); });
  });
  if (F.step === 3) bindUpload(el);
}

function validateStep1(el) {
  const req = [['f_title', 'title'], ['f_cat', 'category_id'], ['f_contact', 'contact'], ['f_start', 'event_start_at'], ['f_pub', 'requested_publish_at']];
  let ok = true;
  req.forEach(([id]) => { const i = el.querySelector('#' + id); const bad = !i.value.trim(); i.classList.toggle('invalid', bad); if (bad) ok = false; });
  if (!ok) toast('กรุณากรอกข้อมูลที่จำเป็นให้ครบ', 'error');
  return ok;
}

/** Save draft. Serialised: never two saves in flight; never creates duplicates (idempotency key). */
async function saveDraft(manual) {
  const form = document.getElementById('newsForm');
  if (form) collectForm(document.getElementById('view'));
  if (F.saving) { F.pendingSave = true; return; }
  if (!F.news_id && !F.request.title && !manual) return; // nothing worth saving yet
  F.saving = true;
  const st = document.getElementById('saveState'); if (st) st.textContent = 'กำลังบันทึก...';
  try {
    const res = await api('apiSaveDraft', {
      news_id: F.news_id, row_version: F.row_version, idempotency_key: F.idempotency_key,
      request: F.request, detail: F.detail,
      media: F.media.map((id) => ({ media_type_id: id, required_ratio: F.detail.media_ratio || '' })),
      platforms: F.platforms
    });
    F.news_id = res.news_id; F.row_version = res.row_version; F.completeness = res.completeness; F.dirty = false;
    F.lastSavedAt = new Date().toISOString();
    if (st) st.textContent = 'บันทึกร่างแล้ว ' + fmtDateTime(F.lastSavedAt);
    if (manual) toast('บันทึกร่างแล้ว', 'success');
  } catch (err) {
    if (st) st.textContent = 'บันทึกไม่สำเร็จ';
    showError(err);
  } finally {
    F.saving = false;
    if (F.pendingSave) { F.pendingSave = false; saveDraft(false); }
  }
}

/* ----- Upload ----- */
const UPLOAD_CONCURRENCY = 2;
let uploadQueue = [], uploadActive = 0;

function bindUpload(el) {
  const dz = el.querySelector('#dz'), input = el.querySelector('#fileInput');
  dz.addEventListener('click', () => input.click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));
  input.addEventListener('change', () => { addFiles(input.files); input.value = ''; });
  el.querySelector('#addLink').addEventListener('click', async () => {
    const url = el.querySelector('#f_link').value.trim(); if (!url) return;
    await ensureSaved();
    try {
      const a = await api('apiAddDriveLink', { news_id: F.news_id, url });
      F.attachments.push({ id: a.attachment_id, name: a.file_name, size: Number(a.file_size), status: 'done', link: a.external_url });
      el.querySelector('#f_link').value = ''; drawFileList(); toast('เพิ่มลิงก์แล้ว', 'success');
    } catch (err) { showError(err); }
  });
}

async function ensureSaved() { if (!F.news_id || F.dirty) await saveDraft(true); }

function addFiles(fileList) {
  const L = App.lookups;
  Array.from(fileList).forEach((file) => {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const item = { local: uuid(), name: file.name, size: file.size, file, status: 'queued', error: '' };
    if (L.allowed_extensions.indexOf(ext) < 0) { item.status = 'error'; item.error = 'ไม่รองรับไฟล์ประเภทนี้'; }
    else if (file.size > L.max_upload_mb * 1024 * 1024) { item.status = 'error'; item.error = 'ไฟล์ใหญ่เกิน ' + L.max_upload_mb + ' MB — กรุณาใช้ลิงก์ Google Drive'; }
    if (/^image\//.test(file.type)) item.preview = URL.createObjectURL(file);
    F.attachments.push(item);
    if (item.status === 'queued') uploadQueue.push(item);
  });
  drawFileList(); pumpUploads();
}

async function pumpUploads() {
  if (!uploadQueue.length || uploadActive >= UPLOAD_CONCURRENCY) return;
  await ensureSaved();
  if (!F.news_id) return;
  while (uploadQueue.length && uploadActive < UPLOAD_CONCURRENCY) {
    const item = uploadQueue.shift(); uploadActive++;
    uploadOne(item).finally(() => { uploadActive--; pumpUploads(); });
  }
}

function readBase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = () => rej(new Error('อ่านไฟล์ไม่สำเร็จ'));
    r.readAsDataURL(file);
  });
}

async function uploadOne(item) {
  item.status = 'uploading'; item.error = ''; drawFileList();
  try {
    const b64 = await readBase64(item.file);
    const a = await api('apiUploadAttachment', { news_id: F.news_id, file_name: item.name, mime_type: item.file.type, base64: b64 });
    item.id = a.attachment_id; item.status = 'done'; delete item.file;
  } catch (err) { item.status = 'error'; item.error = err.message || 'อัปโหลดไม่สำเร็จ'; }
  drawFileList();
}

function drawFileList() {
  const box = document.getElementById('fileList'); if (!box) return;
  const visible = F.attachments.filter((a) => a.status !== 'deleted');
  box.innerHTML = visible.length ? visible.map((a) => `<div class="file-item" data-local="${esc(a.local || a.id)}">
      ${a.preview ? `<img class="thumb" src="${esc(a.preview)}" alt="">` : `<div class="thumb">${icon(a.link ? 'link' : 'file')}</div>`}
      <div class="meta"><div class="name">${esc(a.name)}</div>
        <div class="sub">${a.size ? (a.size / 1048576).toFixed(2) + ' MB · ' : ''}${a.status === 'uploading' ? 'กำลังอัปโหลด...' : a.status === 'queued' ? 'รออัปโหลด' : a.status === 'error' ? `<span style="color:var(--error)">${esc(a.error)}</span>` : 'อัปโหลดแล้ว'}${a.is_primary ? ' · <b>ภาพหลัก</b>' : ''}</div>
        ${a.status === 'done' ? `<input class="input" style="margin-top:4px;padding:4px 8px;font-size:13px" placeholder="คำอธิบายภาพ" data-desc="${esc(a.id)}" value="${esc(a.description || '')}">` : ''}</div>
      <div class="btn-row">
        ${a.status === 'error' && a.file ? `<button class="btn btn-sm" data-retry="${esc(a.local)}">${icon('rotate-ccw')} ลองใหม่</button>` : ''}
        ${a.status === 'done' && !a.link ? `<button class="btn btn-sm" data-primary="${esc(a.id)}" title="ตั้งเป็นภาพหลัก">${icon('star')}</button>` : ''}
        ${a.status === 'done' || a.status === 'error' ? `<button class="btn btn-sm btn-ghost" data-del="${esc(a.local || a.id)}" aria-label="ลบไฟล์">${icon('trash-2')}</button>` : ''}
      </div></div>`).join('') : '';
  refreshIcons();
  box.onclick = async (e) => {
    const retry = e.target.closest('[data-retry]'), del = e.target.closest('[data-del]'), prim = e.target.closest('[data-primary]');
    if (retry) { const it = F.attachments.find((x) => x.local === retry.dataset.retry); uploadQueue.push(it); it.status = 'queued'; drawFileList(); pumpUploads(); }
    if (del) {
      const it = F.attachments.find((x) => (x.local || x.id) === del.dataset.del);
      if (it.id) { try { await api('apiDeleteAttachment', it.id); } catch (err) { showError(err); return; } }
      it.status = 'deleted'; drawFileList();
    }
    if (prim) {
      try { await api('apiUpdateAttachment', { attachment_id: prim.dataset.primary, is_primary: true }); F.attachments.forEach((x) => { x.is_primary = x.id === prim.dataset.primary; }); drawFileList(); } catch (err) { showError(err); }
    }
  };
  box.querySelectorAll('[data-desc]').forEach((inp) => inp.addEventListener('change', async () => {
    try { await api('apiUpdateAttachment', { attachment_id: inp.dataset.desc, description: inp.value }); const it = F.attachments.find((x) => x.id === inp.dataset.desc); it.description = inp.value; } catch (err) { showError(err); }
  }));
}

/* ----- Review & submit ----- */
function scoreHtml(c) {
  const color = c.score >= 80 ? 'var(--success)' : c.score >= 50 ? 'var(--prod)' : 'var(--error)';
  return `<div class="score"><div class="ring" style="--p:${c.score};--c:${color}"><span>${c.score}%</span></div>
    <div style="flex:1"><div style="font-weight:600;margin-bottom:6px">${esc(c.level.text)}</div>
    <div class="dim-bars">${Object.keys(c.dimensions).map((k) => `<div class="d"><div class="progress"><div style="width:${c.dimensions[k]}%;background:${c.dimensions[k] === 100 ? 'var(--success)' : 'var(--prod)'}"></div></div>${k} ${c.dimensions[k]}%</div>`).join('')}</div></div></div>`;
}

async function drawReview() {
  const box = document.getElementById('reviewBox');
  await saveDraft(false);
  if (!F.news_id) { box.innerHTML = `<div class="alert alert-warn">กรุณากรอกข้อมูลขั้นตอนที่ 1 ก่อน</div>`; return; }
  const d = await api('apiGetNewsDetail', F.news_id);
  F.row_version = Number(d.news.row_version);
  const c = d.completeness, n = d.news, det = d.detail || {};
  const cat = (App.lookups.categories.find((x) => x.id === n.category_id) || {}).name || '-';
  const kv = (pairs) => `<dl class="kv">${pairs.filter((p) => p[1]).map((p) => `<dt>${esc(p[0])}</dt><dd>${esc(p[1])}</dd>`).join('')}</dl>`;
  box.innerHTML = `
    <div class="card"><h2>${icon('gauge')} คะแนนความครบถ้วน 5W1H</h2>${scoreHtml(c)}
      ${c.missing.length ? `<div class="alert alert-warn" style="margin-top:14px">${icon('list-checks')}<div><b>ข้อมูลที่ยังขาด:</b> ${c.missing.map((m) => esc(m.label)).join(', ')}</div></div>` : ''}
      ${c.toConfirm.length ? `<div class="alert alert-info">${icon('help-circle')}<div><b>ข้อมูลที่ควรตรวจสอบ:</b> ${c.toConfirm.map(esc).join(' · ')}</div></div>` : ''}</div>
    <div class="card"><h2>${icon('file-text')} สรุปข้อมูล</h2>${kv([['ชื่อกิจกรรม', n.title], ['ชื่อย่อ', n.short_title], ['ประเภทข่าว', cat], ['วันที่จัด', fmtDate(n.event_start_at) + (n.event_end_at ? ' – ' + fmtDate(n.event_end_at) : '')],
      ['วันที่ต้องการเผยแพร่', fmtDate(n.requested_publish_at)], ['ช่องทางติดต่อ', n.contact], ['หน่วยงานผู้จัด', det.organizer], ['สถานที่', [det.venue, det.building, det.province].filter(Boolean).join(' ')],
      ['รายละเอียด', det.activity_description], ['สื่อที่ต้องการ', d.media_requests.map((m) => m.media_type).join(', ')], ['ช่องทางเผยแพร่', d.platform_requests.map((p) => p.platform).join(', ')],
      ['ไฟล์แนบ', d.attachments.filter((a) => a.is_deleted !== 'true').length + ' ไฟล์']])}</div>
    <div class="card"><h2>${icon('shield-check')} การรับรอง</h2>
      <label class="check"><input type="checkbox" id="cAcc" ${n.certified_accuracy === 'true' ? 'checked' : ''}> ข้าพเจ้ารับรองว่าข้อมูลข้างต้นถูกต้องตามความเป็นจริง</label>
      <label class="check"><input type="checkbox" id="cRights" ${n.certified_rights === 'true' ? 'checked' : ''}> ข้าพเจ้ารับรองว่ามีสิทธิ์ใช้ภาพและเอกสารที่แนบ และได้รับความยินยอมจากบุคคลในภาพตามที่จำเป็น</label>
      <div class="form-actions"><span></span><button class="btn btn-primary btn-lg" id="submitBtn">${icon('send')} ${n.status === 'NEED_INFO' ? 'ส่งข้อมูลเพิ่มเติม' : 'ยืนยันส่งข่าว'}</button></div></div>`;
  refreshIcons();
  box.querySelector('#submitBtn').addEventListener('click', submitNews);
}

async function submitNews() {
  const acc = document.getElementById('cAcc').checked, rights = document.getElementById('cRights').checked;
  if (!acc || !rights) { toast('กรุณายืนยันการรับรองทั้งสองข้อ', 'error'); return; }
  F.request.certified_accuracy = true; F.request.certified_rights = true;
  await saveDraft(true);
  const ok = await confirmDialog('ยืนยันการส่งข่าว', 'เมื่อส่งแล้วจะไม่สามารถแก้ไขได้ จนกว่าเจ้าหน้าที่จะขอข้อมูลเพิ่มเติม', 'ส่งข่าว');
  if (!ok) return;
  if (!F.submit_key) F.submit_key = uuid(); // reused on retry → server returns the same result, no duplicates
  const btn = document.getElementById('submitBtn'); btn.disabled = true;
  try {
    const res = await api('apiSubmitNews', F.news_id, F.row_version, F.submit_key);
    const el = document.getElementById('view');
    el.innerHTML = `<div class="card" style="max-width:640px;margin:40px auto;text-align:center">
      <div style="color:var(--success)">${icon('check-circle-2')}</div><h1 style="color:var(--navy)">ส่งข่าวสำเร็จ</h1>
      <p>เลขรับข่าวของคุณคือ</p><div style="font-size:28px;font-weight:700;color:var(--orange);margin-bottom:12px">${esc(res.news_code)}</div>
      <p class="muted">ฝ่ายประสานงานได้รับการแจ้งเตือนแล้ว คุณสามารถติดตามสถานะได้ที่หน้ารายละเอียดข่าว</p>
      <div class="btn-row" style="justify-content:center"><a class="btn btn-navy" href="#/news/${esc(res.news_id)}">${icon('eye')} ติดตามสถานะ</a><a class="btn" href="#/home">กลับหน้าหลัก</a></div></div>`;
    refreshIcons(); F = null;
  } catch (err) { btn.disabled = false; showError(err); }
}

/* ===================== My News ===================== */
async function renderMyNews(el) {
  const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
  const state = { page: 1, pageSize: 15, search: '', status: qs.get('status') || '', category_id: '', sortKey: 'updated_at', sortDir: 'desc' };
  el.innerHTML = `<div class="page-head"><div><h1>ข่าวของฉัน</h1></div><a class="btn btn-primary" href="#/news/new">${icon('plus')} ส่งข่าวใหม่</a></div>
    <div class="card"><div class="toolbar">
      <input class="input" id="q" placeholder="ค้นหาชื่อกิจกรรม / เลขรับข่าว" aria-label="ค้นหา">
      <select class="select" id="st" aria-label="สถานะ"><option value="">ทุกสถานะ</option>${App.lookups.statuses.map((s) => `<option value="${s.id}" ${s.id === state.status ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <select class="select" id="cat" aria-label="ประเภทข่าว"><option value="">ทุกประเภท</option>${App.lookups.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
      <select class="select" id="sort" aria-label="เรียงลำดับ"><option value="updated_at">อัปเดตล่าสุด</option><option value="submitted_at">วันที่ส่ง</option><option value="requested_publish_at">วันที่ต้องการเผยแพร่</option></select>
    </div><div id="tbl">${skeleton(5)}</div></div>`;
  const load = async () => {
    const box = el.querySelector('#tbl');
    try {
      const page = await api('apiListMyNews', state);
      box.innerHTML = page.items.length ? `<div class="table-wrap"><table class="data stack"><thead><tr><th>เลขรับข่าว</th><th>ชื่อกิจกรรม</th><th>ประเภท</th><th>วันที่ส่ง</th><th>ต้องการเผยแพร่</th><th>สถานะ</th><th>ความเร่งด่วน</th><th>ความคืบหน้า</th></tr></thead><tbody>
        ${page.items.map((n) => `<tr class="row-link" data-id="${esc(n.news_id)}" tabindex="0">
          <td data-label="เลขรับข่าว">${esc(n.news_code || '—')}</td><td data-label="ชื่อกิจกรรม"><b>${esc(n.title || '(ไม่มีชื่อ)')}</b></td><td data-label="ประเภท">${esc(n.category)}</td>
          <td data-label="วันที่ส่ง">${fmtDate(n.submitted_at)}</td><td data-label="ต้องการเผยแพร่">${fmtDate(n.requested_publish_at)}</td>
          <td data-label="สถานะ">${statusBadge(n.status, n.status_th)}</td><td data-label="ความเร่งด่วน">${priorityBadge(n.priority)}</td>
          <td data-label="ความคืบหน้า"><div class="progress"><div style="width:${n.progress}%"></div></div></td></tr>`).join('')}</tbody></table></div>${pagerHtml(page)}`
        : emptyState('ไม่พบข่าวตามเงื่อนไข', 'newspaper');
      refreshIcons();
      box.querySelectorAll('[data-id]').forEach((tr) => {
        const go = () => Router.go('#/news/' + tr.dataset.id);
        tr.addEventListener('click', go); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      });
      box.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
    } catch (err) { box.innerHTML = errorState(err); refreshIcons(); }
  };
  el.querySelector('#q').addEventListener('input', debounce((e) => { state.search = e.target.value; state.page = 1; load(); }, 400));
  el.querySelector('#st').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; load(); });
  el.querySelector('#cat').addEventListener('change', (e) => { state.category_id = e.target.value; state.page = 1; load(); });
  el.querySelector('#sort').addEventListener('change', (e) => { state.sortKey = e.target.value; load(); });
  await load();
}

/* ===================== News detail & tracking ===================== */
async function renderNewsDetail(el, params) {
  const d = await api('apiGetNewsDetail', params[0]);
  const n = d.news, det = d.detail || {};
  const cat = (App.lookups.categories.find((x) => x.id === n.category_id) || {}).name || '-';
  const kv = (pairs) => `<dl class="kv">${pairs.filter((p) => p[1]).map((p) => `<dt>${esc(p[0])}</dt><dd>${esc(p[1])}</dd>`).join('')}</dl>`;
  const persons = (j) => { try { return JSON.parse(j || '[]').map((p) => [p.name, p.position].filter(Boolean).join(' — ')).join('\n'); } catch (e) { return ''; } };
  const needInfo = d.history.filter((h) => h.new_status === 'NEED_INFO').pop();

  el.innerHTML = `
    <div class="page-head"><div><h1>${esc(n.title || '(ไม่มีชื่อ)')}</h1>
      <p>${esc(n.news_code || 'แบบร่าง')} · ${statusBadge(n.status, d.status_th)} ${priorityBadge(n.priority_confirmed || n.priority_requested)} ${slaBadge(d.sla_state)}</p></div>
      <div class="btn-row">
        ${d.can_edit ? `<a class="btn btn-primary" href="#/news/edit/${esc(n.news_id)}">${icon('pencil')} ${n.status === 'NEED_INFO' ? 'เพิ่มเติมข้อมูล' : 'แก้ไข / ส่งข่าว'}</a>` : ''}
        <button class="btn" onclick="window.print()">${icon('printer')} พิมพ์</button></div></div>
    ${n.status === 'NEED_INFO' && needInfo ? `<div class="alert alert-warn">${icon('message-circle-warning')}<div><b>ข้อมูลที่ต้องเพิ่มเติม:</b><br>${esc(needInfo.remark)}</div></div>` : ''}
    <div class="card" style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;font-size:13px"><span>ความคืบหน้า</span><b>${d.progress}%</b></div>
      <div class="progress" style="height:10px;margin-top:6px"><div style="width:${d.progress}%"></div></div>
      <div class="small muted" style="margin-top:6px">ส่งเมื่อ ${fmtDateTime(n.submitted_at)} · กำหนดเสร็จ ${fmtDateTime(n.due_at)}</div></div>
    ${App.boot.is_staff && !d.is_owner ? '<div id="adminPanel"></div>' : ''}
    <div class="grid grid-2">
      <div>
        <div class="card"><h2>${icon('file-text')} ข้อมูลข่าวต้นฉบับ</h2>${kv([['ประเภทข่าว', cat], ['ผู้ส่ง', d.owner_name], ['ช่องทางติดต่อ', n.contact], ['ผู้ประสานงาน', n.coordinator_name],
          ['วันที่จัด', fmtDate(n.event_start_at) + (n.event_end_at ? ' – ' + fmtDate(n.event_end_at) : '') + (det.event_start_time ? ' เวลา ' + det.event_start_time + (det.event_end_time ? '–' + det.event_end_time : '') : '')],
          ['วันที่ต้องการเผยแพร่', fmtDate(n.requested_publish_at)], ['หน่วยงานผู้จัด', det.organizer], ['ประธาน', det.chairman], ['บุคคลสำคัญ', persons(det.key_persons_json)],
          ['ครูผู้รับผิดชอบ', persons(det.responsible_teachers_json)], ['กลุ่มเป้าหมาย', det.target_group], ['จำนวนผู้เข้าร่วม', det.participant_count],
          ['สถานที่', [det.venue, det.building, det.school_or_org, det.province, det.country].filter(Boolean).join(' ')], ['ลิงก์ออนไลน์', det.online_url],
          ['รายละเอียดกิจกรรม', det.activity_description], ['หัวข้อสำคัญ', det.key_topics], ['การแข่งขัน', det.competition_name], ['รางวัล', det.awards], ['ผู้ได้รับรางวัล', det.award_recipients],
          ['ที่มาและความสำคัญ', det.background], ['วัตถุประสงค์', det.objectives], ['ประโยชน์', det.benefits], ['ขั้นตอนดำเนินงาน', det.activity_process], ['ผลลัพธ์', det.outcomes],
          ['สื่อที่ต้องการ', d.media_requests.map((m) => m.media_type).join(', ')], ['ช่องทางเผยแพร่', d.platform_requests.map((p) => p.platform).join(', ')]])}</div>
        <div class="card"><h2>${icon('gauge')} ความครบถ้วน 5W1H</h2>${scoreHtml(d.completeness)}</div>
        <div class="card"><h2>${icon('paperclip')} ไฟล์แนบ</h2>${d.attachments.filter((a) => a.is_deleted !== 'true').length ? `<div class="files">${d.attachments.filter((a) => a.is_deleted !== 'true').map((a) => `
          <div class="file-item"><div class="thumb">${icon(a.external_url ? 'link' : 'file')}</div><div class="meta"><div class="name">${esc(a.file_name)}</div><div class="sub">${esc(a.description || '')}${a.is_primary === 'true' ? ' · ภาพหลัก' : ''}</div></div>
          ${a.external_url ? `<a class="btn btn-sm" href="${esc(a.external_url)}" target="_blank" rel="noopener">${icon('external-link')} เปิด</a>` : `<button class="btn btn-sm" data-dl="${esc(a.attachment_id)}">${icon('download')} ดาวน์โหลด</button>`}</div>`).join('')}</div>` : emptyState('ไม่มีไฟล์แนบ', 'paperclip')}</div>
      </div>
      <div>
        <div class="card"><h2>${icon('history')} Timeline การดำเนินงาน</h2>${d.history.length ? `<ul class="timeline">${d.history.map((h) => `<li><div><b>${esc(h.status_th)}</b> <span class="small muted">${esc(h.actor_name)}</span></div>
          <div class="t-time">${fmtDateTime(h.timestamp)}</div>${h.remark ? `<div class="t-remark">${esc(h.remark)}</div>` : ''}</li>`).join('')}</ul>` : emptyState('ยังไม่มีความเคลื่อนไหว', 'history')}</div>
        ${d.assignments.length ? `<div class="card"><h2>${icon('users')} ผู้รับผิดชอบ</h2>${d.assignments.map((a) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)"><span>${esc(a.role_th)}</span><b>${esc(a.assignee_name)}</b></div>`).join('')}</div>` : ''}
        ${d.media_tasks.length ? `<div class="card"><h2>${icon('clapperboard')} สถานะงานผลิตสื่อ</h2><table class="data"><tbody>${d.media_tasks.map((t) => `<tr><td>${esc(t.task_code)}</td><td>${esc(t.media_type)}</td><td>${esc(t.status)}</td><td>${fmtDate(t.due_at)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${d.final_media && d.final_media.length ? `<div class="card"><h2>${icon('download')} ผลงานที่ดาวน์โหลดได้</h2>${d.final_media.map((v) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)"><span>${esc(v.file_name)}</span><button class="btn btn-sm" data-media-dl="${esc(v.version_id)}">${icon('download')} ดาวน์โหลด</button></div>`).join('')}</div>` : ''}
        ${d.publications.length ? `<div class="card"><h2>${icon('megaphone')} ลิงก์เผยแพร่</h2>${d.publications.map((p) => `<div style="padding:6px 0"><b>${esc(p.platform)}</b> · ${fmtDate(p.published_at)}<br><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url)}</a></div>`).join('')}</div>` : ''}
        ${d.can_survey ? `<div class="card" id="surveyCard"></div>` : d.survey_done ? `<div class="alert alert-info">${icon('heart')} ขอบคุณสำหรับการประเมินความพึงพอใจ</div>` : ''}
        <div class="card"><h2>${icon('message-square')} ความคิดเห็น / ติดต่อเจ้าหน้าที่</h2>
          <div id="comments">${d.comments.length ? d.comments.map((c) => `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><b>${esc(c.author_name)}</b>
            ${c.visibility === 'INTERNAL' ? '<span class="badge b-gray">ภายใน</span>' : ''} <span class="small muted">${fmtDateTime(c.created_at)}</span><div style="white-space:pre-wrap">${esc(c.text)}</div></div>`).join('') : '<p class="muted small">ยังไม่มีความคิดเห็น</p>'}</div>
          ${n.status !== 'DRAFT' ? `<div class="field" style="margin-top:10px"><label for="cmt" class="sr-only">ข้อความ</label><textarea id="cmt" class="textarea" placeholder="พิมพ์ข้อความ" maxlength="2000"></textarea></div>
          <div class="btn-row">${App.boot.is_staff && !d.is_owner ? `<label class="check" style="margin:0"><input type="checkbox" id="cmtInternal"> ภายในทีมเท่านั้น</label>` : ''}<button class="btn btn-navy" id="cmtBtn">${icon('send')} ส่งข้อความ</button></div>` : ''}</div>
      </div>
    </div>`;
  refreshIcons();
  el.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { const f = await api('apiDownloadAttachment', b.dataset.dl); if (f.url) window.open(f.url, '_blank', 'noopener'); else downloadBase64(f.name, f.mimeType, f.base64); }
    catch (err) { showError(err); } finally { b.disabled = false; }
  }));
  bindMediaDownloads(el);
  const cb = el.querySelector('#cmtBtn');
  if (cb) cb.addEventListener('click', async () => {
    const text = el.querySelector('#cmt').value.trim(); if (!text) return;
    cb.disabled = true;
    try { const internal = el.querySelector('#cmtInternal'); await api('apiAddComment', n.news_id, text, internal && internal.checked ? 'INTERNAL' : 'PUBLIC'); toast('ส่งข้อความแล้ว', 'success'); Router.reload(); }
    catch (err) { showError(err); cb.disabled = false; }
  });
  if (d.can_survey) drawSurvey(el.querySelector('#surveyCard'), n.news_id);
  if (App.boot.is_staff && !d.is_owner && typeof renderAdminPanel === 'function') renderAdminPanel(el.querySelector('#adminPanel'), d);
}

function drawSurvey(box, newsId) {
  const items = [['speed_score', 'ความรวดเร็ว'], ['accuracy_score', 'ความถูกต้อง'], ['media_quality_score', 'คุณภาพของสื่อ'], ['coordination_score', 'การประสานงาน'], ['overall_score', 'ความพึงพอใจโดยรวม']];
  const scores = {};
  box.innerHTML = `<h2>${icon('star')} ประเมินความพึงพอใจ</h2>${items.map(([k, label]) => `<div class="field"><label>${label}</label><div class="stars" data-k="${k}" role="radiogroup" aria-label="${label}">
    ${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-v="${i}" role="radio" aria-checked="false">${i}</button>`).join('')}</div></div>`).join('')}
    <div class="field"><label for="sug">ข้อเสนอแนะ</label><textarea id="sug" class="textarea" maxlength="2000"></textarea></div>
    <button class="btn btn-primary" id="svBtn">${icon('send')} ส่งแบบประเมิน</button>`;
  refreshIcons();
  box.querySelectorAll('.stars').forEach((g) => g.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    scores[g.dataset.k] = Number(b.dataset.v);
    g.querySelectorAll('button').forEach((x) => { const on = Number(x.dataset.v) <= scores[g.dataset.k]; x.classList.toggle('on', on); x.setAttribute('aria-checked', x === b); });
  }));
  box.querySelector('#svBtn').addEventListener('click', async () => {
    if (items.some(([k]) => !scores[k])) { toast('กรุณาให้คะแนนให้ครบทุกข้อ', 'error'); return; }
    try { await api('apiSubmitSurvey', newsId, Object.assign({ suggestion: box.querySelector('#sug').value }, scores)); toast('ขอบคุณสำหรับการประเมิน', 'success'); Router.reload(); }
    catch (err) { showError(err); }
  });
}

/* ===================== Notifications ===================== */
function notifItem(n) {
  const unread = n.is_read !== 'true';
  return `<div class="notif ${unread ? 'unread' : ''}" data-nid="${esc(n.notification_id)}" data-news="${esc(n.news_id)}" tabindex="0">
    ${unread ? '<span class="dot"></span>' : '<span style="width:8px"></span>'}<div><b>${esc(n.title)}</b><div class="small">${esc(n.message)}</div><div class="small muted">${fmtDateTime(n.created_at)}</div></div></div>`;
}
function bindNotifClicks(root) {
  root.querySelectorAll('[data-nid]').forEach((it) => {
    const open = async () => {
      if (it.classList.contains('unread')) { try { await api('apiMarkNotificationsRead', [it.dataset.nid], false); updateUnread(-1); } catch (e) { /* ignore */ } }
      if (it.dataset.news) Router.go('#/news/' + it.dataset.news);
    };
    it.addEventListener('click', open); it.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  });
}
function updateUnread(delta, absolute) {
  App.boot.unread = absolute !== undefined ? absolute : Math.max(0, App.boot.unread + delta);
  document.querySelectorAll('.unread-count').forEach((b) => { b.textContent = App.boot.unread; b.style.display = App.boot.unread ? '' : 'none'; });
}

async function renderNotifications(el) {
  const state = { page: 1, pageSize: 20, unreadOnly: false };
  el.innerHTML = `<div class="page-head"><h1>การแจ้งเตือน</h1><div class="btn-row">
    <label class="check" style="margin:0"><input type="checkbox" id="uo"> เฉพาะที่ยังไม่อ่าน</label>
    <button class="btn" id="allRead">${icon('check-check')} อ่านทั้งหมดแล้ว</button></div></div><div class="card" id="nl">${skeleton(5)}</div>`;
  const load = async () => {
    const box = el.querySelector('#nl');
    const page = await api('apiListNotifications', state);
    updateUnread(0, page.unread);
    box.innerHTML = page.items.length ? page.items.map(notifItem).join('') + pagerHtml(page) : emptyState('ไม่มีการแจ้งเตือน', 'bell-off');
    refreshIcons(); bindNotifClicks(box);
    box.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
  };
  el.querySelector('#uo').addEventListener('change', (e) => { state.unreadOnly = e.target.checked; state.page = 1; load(); });
  el.querySelector('#allRead').addEventListener('click', async () => { try { await api('apiMarkNotificationsRead', [], true); updateUnread(0, 0); load(); } catch (err) { showError(err); } });
  await load();
}
