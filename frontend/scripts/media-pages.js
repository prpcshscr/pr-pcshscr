/* media-pages.js — Media Production Center, Review Center, Approval Center, Publishing Center, Media Library. */
'use strict';

const TASK_COLOR = { PENDING: 'b-gray', ASSIGNED: 'b-blue', IN_PROGRESS: 'b-yellow', SUBMITTED: 'b-navy', REVISION: 'b-orange', PASSED: 'b-green', FINAL: 'b-green' };
const REVIEW_TH = { DRAFT: 'ยังไม่ส่ง', PENDING: 'รอตรวจสอบ', PASSED: 'ผ่าน', FAILED: 'ไม่ผ่าน' };
const RESULT_BADGE = { PASS: ['b-green', 'ผ่าน'], FAIL: ['b-red', 'ไม่ผ่าน'], NA: ['b-gray', 'ไม่เกี่ยวข้อง'] };

function taskBadge(s, th) { return `<span class="badge ${TASK_COLOR[s] || 'b-gray'}">${esc(th || s)}</span>`; }
function resultBadge(r) { const b = RESULT_BADGE[r] || ['b-gray', r]; return `<span class="badge ${b[0]}">${esc(b[1])}</span>`; }

/* ---------- shared pieces ---------- */
function versionHtml(v, opts) {
  const o = opts || {};
  return `<div class="file-item" style="align-items:flex-start">
    <div class="thumb" ${v.is_image ? `data-thumb="${esc(v.version_id)}"` : ''} style="width:96px;height:96px">${icon(v.is_link ? 'link' : v.is_image ? 'image' : 'file')}</div>
    <div class="meta"><div class="name">${o.label ? esc(o.label) + ' · ' : ''}V${String(v.version_number).padStart(2, '0')} — ${esc(v.file_name)}</div>
      <div class="sub">${esc(v.created_by_name)} · ${fmtDateTime(v.created_at)}${v.file_size ? ' · ' + (v.file_size / 1048576).toFixed(2) + ' MB' : ''}
        · ตรวจสอบ: <b>${esc(REVIEW_TH[v.review_status] || v.review_status || '-')}</b>${v.is_final ? ' · <span class="badge b-green">FINAL</span>' : ''}</div>
      ${v.note ? `<div class="small">${esc(v.note)}</div>` : ''}
      ${o.showReviews && v.reviews && v.reviews.length ? v.reviews.map(reviewSummaryHtml).join('') : ''}</div>
    <button class="btn btn-sm" data-media-dl="${esc(v.version_id)}">${icon(v.is_link ? 'external-link' : 'download')} ${v.is_link ? 'เปิด' : 'ดาวน์โหลด'}</button></div>`;
}
function reviewSummaryHtml(r) {
  const failed = (r.checklist || []).filter((c) => c.result !== 'PASS');
  return `<div class="t-remark" style="margin-top:6px">${resultBadge(r.result === 'PASS' ? 'PASS' : 'FAIL')} <b>${esc(r.reviewer_name)}</b> <span class="small muted">${fmtDateTime(r.reviewed_at)}</span>
    ${r.remark ? `<div>${esc(r.remark)}</div>` : ''}${failed.length ? `<ul class="small" style="margin:4px 0">${failed.map((c) => `<li>${esc(c.label)}: ${resultBadge(c.result)} ${esc(c.note)}</li>`).join('')}</ul>` : ''}
    ${r.has_feedback_file && r.review_id ? `<button class="btn btn-sm" data-feedback="${esc(r.review_id)}">${icon('paperclip')} ไฟล์ข้อเสนอแนะ</button>` : ''}</div>`;
}
async function loadThumbs(root) {
  for (const el of root.querySelectorAll('[data-thumb]')) {
    try { const t = await api('apiMediaThumb', el.dataset.thumb); if (t.src) el.innerHTML = `<img src="${esc(t.src)}" alt="ตัวอย่างผลงาน" style="width:100%;height:100%;object-fit:cover;border-radius:8px">`; } catch (e) { /* keep icon */ }
  }
}
function bindMediaDownloads(root) {
  root.querySelectorAll('[data-media-dl]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { const f = await api('apiMediaDownload', b.dataset.mediaDl); if (f.url) window.open(f.url, '_blank', 'noopener'); else downloadBase64(f.name, f.mimeType, f.base64); }
    catch (err) { showError(err); } finally { b.disabled = false; }
  }));
  root.querySelectorAll('[data-feedback]').forEach((b) => b.addEventListener('click', async () => {
    try { const f = await api('apiReviewFeedbackFile', b.dataset.feedback); downloadBase64(f.name, f.mimeType, f.base64); } catch (err) { showError(err); }
  }));
}
async function fileToPayload(input) {
  const f = input && input.files && input.files[0];
  if (!f) return null;
  return { file_name: f.name, mime_type: f.type, base64: await readBase64(f) };
}

function checklistHtml(items, prefix) {
  return `<table class="data"><thead><tr><th>รายการตรวจสอบ</th><th>ผ่าน</th><th>ไม่ผ่าน</th><th>ไม่เกี่ยวข้อง</th><th>เหตุผล (จำเป็นเมื่อไม่ผ่าน/ไม่เกี่ยวข้อง)</th></tr></thead><tbody>
    ${items.map((c, i) => `<tr data-chk="${esc(c.code)}"><td>${i + 1}. ${esc(c.label)}</td>
      ${['PASS', 'FAIL', 'NA'].map((r) => `<td><input type="radio" name="${prefix}_${esc(c.code)}" value="${r}" aria-label="${esc(c.label)} ${RESULT_BADGE[r][1]}"></td>`).join('')}
      <td><input class="input" data-note style="padding:4px 8px"></td></tr>`).join('')}</tbody></table>
    <div class="btn-row" style="margin-top:6px"><button type="button" class="btn btn-sm" data-allpass>${icon('check-check')} ทำเครื่องหมายผ่านทั้งหมด</button></div>`;
}
function bindChecklist(root) {
  const b = root.querySelector('[data-allpass]');
  if (b) b.addEventListener('click', () => root.querySelectorAll('[data-chk]').forEach((tr) => { tr.querySelector('input[value="PASS"]').checked = true; }));
}
function readChecklist(root) {
  return Array.from(root.querySelectorAll('[data-chk]')).map((tr) => {
    const sel = tr.querySelector('input[type=radio]:checked');
    return { code: tr.dataset.chk, result: sel ? sel.value : '', note: tr.querySelector('[data-note]').value };
  });
}
function reviewFormHtml(checklist, prefix, title) {
  return `<div class="card" data-review-form="${prefix}"><h2>${icon('clipboard-check')} ${esc(title)}</h2>${checklistHtml(checklist, prefix)}
    <div class="field" style="margin-top:10px"><label>ความคิดเห็นเพิ่มเติม</label><textarea class="textarea" data-remark></textarea></div>
    <div class="field"><label>แนบไฟล์ข้อเสนอแนะ (ถ้ามี)</label><input type="file" data-feedback-file accept=".jpg,.jpeg,.png,.pdf,.docx"></div>
    <p class="small muted">ผลการตรวจสอบคำนวณจาก Checklist: มีข้อ "ไม่ผ่าน" อย่างน้อย 1 ข้อ = ส่งกลับแก้ไข</p>
    <button class="btn btn-primary" data-submit-review>${icon('send')} บันทึกผลการตรวจสอบ</button></div>`;
}

/* ===================== Media tasks ===================== */
async function renderMediaTasks(el) {
  const state = { page: 1, scope: 'mine', status: '' };
  el.innerHTML = `<div class="page-head"><div><h1>งานผลิตสื่อ</h1><p>Banner, Infographic, จดหมายข่าว, VDO/VTR และสื่ออื่น ๆ</p></div></div>
    <div class="card"><div class="toolbar">${can('news.view_all') ? `<select class="select" id="scope"><option value="mine">งานของฉัน</option><option value="all">งานทั้งหมด</option></select>` : ''}
    <select class="select" id="st"><option value="">ทุกสถานะ</option>${Object.keys(TASK_COLOR).map((s) => `<option value="${s}">${esc(s)}</option>`).join('')}</select></div><div id="tbl">${skeleton(4)}</div></div>`;
  const load = async () => {
    const box = el.querySelector('#tbl');
    try {
      const page = await api('apiMediaTasks', state);
      box.innerHTML = page.items.length ? `<div class="table-wrap"><table class="data stack"><thead><tr><th>รหัสงาน</th><th>ข่าว</th><th>ประเภทสื่อ</th><th>ผู้รับผิดชอบ</th><th>กำหนดส่ง</th><th>สถานะงาน</th><th>สถานะข่าว</th></tr></thead><tbody>
        ${page.items.map((t) => `<tr class="row-link" data-id="${esc(t.task_id)}" tabindex="0"><td data-label="รหัสงาน"><b>${esc(t.task_code)}</b></td><td data-label="ข่าว">${esc(t.news_title)}</td>
          <td data-label="ประเภท">${esc(t.media_type)}</td><td data-label="ผู้รับผิดชอบ">${esc(t.assignee_name || '-')}</td>
          <td data-label="กำหนดส่ง">${fmtDateTime(t.due_at)} ${t.overdue ? '<span class="badge b-red">เกินกำหนด</span>' : ''}</td>
          <td data-label="สถานะงาน">${taskBadge(t.status, t.status_th)}</td><td data-label="สถานะข่าว">${statusBadge(t.news_status, t.news_status_th)}</td></tr>`).join('')}</tbody></table></div>${pagerHtml(page)}`
        : emptyState('ไม่มีงานผลิตสื่อ', 'clapperboard');
      refreshIcons();
      box.querySelectorAll('[data-id]').forEach((tr) => tr.addEventListener('click', () => Router.go('#/media/task/' + tr.dataset.id)));
      box.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
    } catch (err) { box.innerHTML = errorState(err); refreshIcons(); }
  };
  const sc = el.querySelector('#scope'); if (sc) sc.addEventListener('change', (e) => { state.scope = e.target.value; state.page = 1; load(); });
  el.querySelector('#st').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; load(); });
  await load();
}

async function renderMediaTask(el, params) {
  const d = await api('apiMediaTask', params[0]);
  const t = d.task, b = d.brief;
  const cur = d.versions.find((v) => v.version_id === t.current_version_id);
  el.innerHTML = `<div class="page-head"><div><h1>${esc(t.task_code)} · ${esc(t.media_type)}</h1>
      <p><a href="#/news/${esc(d.news.news_id)}">${esc(d.news.news_code)}</a> · ${esc(d.news.title)} · ${statusBadge(d.news.status, d.news.status_th)} · ${taskBadge(t.status, t.status_th)}</p></div>
      ${d.can_submit ? `<button class="btn btn-primary" id="submitTask">${icon('send')} ส่งตรวจสอบเวอร์ชันล่าสุด</button>` : ''}</div>
    ${d.upload_invalidates_approval ? `<div class="alert alert-warn">${icon('alert-triangle')} ข่าวนี้อนุมัติแล้ว การอัปโหลดเวอร์ชันใหม่จะยกเลิกผลอนุมัติ และต้องตรวจสอบ/อนุมัติใหม่</div>` : ''}
    <div class="grid grid-2">
      <div class="card"><h2>${icon('clipboard-list')} Production Brief ${d.brief_saved ? '' : '<span class="badge b-gray">ร่างอัตโนมัติ</span>'}</h2>
        <dl class="kv">${d.brief_fields.map(([k, label]) => `<dt>${esc(label)}</dt><dd>${esc(k === 'due_at' ? fmtDateTime(b[k]) : (b[k] || '—'))}</dd>`).join('')}</dl>
        <button class="btn btn-sm" id="copyBrief">${icon('copy')} คัดลอก Brief</button></div>
      <div>
        ${d.can_upload ? `<div class="card"><h2>${icon('upload')} อัปโหลดเวอร์ชันใหม่</h2>
          <p class="small muted">ทุกการอัปโหลดเป็นเวอร์ชันใหม่ ไฟล์เดิมไม่ถูกเขียนทับ · ไฟล์ไม่เกิน ${d.max_upload_mb} MB · วิดีโอขนาดใหญ่ให้ใช้ลิงก์ Google Drive</p>
          <div class="field"><label for="mFile">ไฟล์ผลงาน</label><input id="mFile" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.mp4,.pptx,.docx"></div>
          <div class="field"><label for="mLink">หรือ ลิงก์ Google Drive</label><input id="mLink" class="input" type="url" placeholder="https://drive.google.com/file/d/..."></div>
          <div class="field"><label for="mNote">หมายเหตุเวอร์ชัน</label><input id="mNote" class="input" maxlength="1000"></div>
          <button class="btn btn-navy" id="mUpload">${icon('upload-cloud')} อัปโหลด</button></div>` : ''}
        ${cur ? `<div class="card"><h2>${icon('star')} เวอร์ชันปัจจุบัน</h2>${versionHtml(cur, { showReviews: true })}</div>` : ''}
      </div></div>
    <div class="card"><h2>${icon('history')} ประวัติเวอร์ชัน (${d.versions.length})</h2>
      ${d.versions.length > 1 ? `<div class="toolbar"><label class="small">เปรียบเทียบ</label><select class="select" id="cmpA">${d.versions.map((v) => `<option value="${esc(v.version_id)}">V${v.version_number}</option>`).join('')}</select>
        <select class="select" id="cmpB">${d.versions.map((v, i) => `<option value="${esc(v.version_id)}" ${i === 1 ? 'selected' : ''}>V${v.version_number}</option>`).join('')}</select><button class="btn btn-sm" id="cmpBtn">${icon('columns-2')} เปรียบเทียบ</button></div><div id="cmp"></div>` : ''}
      ${d.versions.length ? `<div class="files">${d.versions.map((v) => versionHtml(v, { showReviews: true })).join('')}</div>` : emptyState('ยังไม่มีผลงาน', 'image')}</div>`;
  refreshIcons(); bindMediaDownloads(el); loadThumbs(el);
  el.querySelector('#copyBrief').addEventListener('click', () => copyText(d.brief_fields.map(([k, label]) => label + ': ' + (k === 'due_at' ? fmtDateTime(b[k]) : (b[k] || '-'))).join('\n')));
  const up = el.querySelector('#mUpload');
  if (up) up.addEventListener('click', async () => {
    const link = el.querySelector('#mLink').value.trim(), note = el.querySelector('#mNote').value;
    const file = await fileToPayload(el.querySelector('#mFile'));
    if (!file && !link) { toast('กรุณาเลือกไฟล์หรือใส่ลิงก์', 'error'); return; }
    if (d.upload_invalidates_approval && !(await confirmDialog('ยืนยันการอัปโหลดหลังอนุมัติ', 'ผลอนุมัติจะถูกยกเลิกและต้องตรวจสอบใหม่', 'อัปโหลด', true))) return;
    up.disabled = true; up.innerHTML = `${icon('loader')} กำลังอัปโหลด...`; refreshIcons();
    try {
      const v = await api('apiMediaUpload', file ? Object.assign({ task_id: t.task_id, note }, file) : { task_id: t.task_id, note, url: link });
      toast('อัปโหลด V' + String(v.version_number).padStart(2, '0') + ' แล้ว — กด "ส่งตรวจสอบ" เมื่อพร้อม', 'success'); Router.reload();
    } catch (err) { showError(err); up.disabled = false; up.innerHTML = `${icon('upload-cloud')} ลองอีกครั้ง`; refreshIcons(); }
  });
  const sb = el.querySelector('#submitTask');
  if (sb) sb.addEventListener('click', async () => {
    if (!(await confirmDialog('ส่งตรวจสอบ', 'ส่งเวอร์ชันล่าสุดให้ฝ่ายตรวจสอบ', 'ส่งตรวจสอบ'))) return;
    try { const r = await api('apiMediaSubmit', t.task_id); toast(r.news_moved_to_review ? 'ส่งแล้ว — งานสื่อครบ ข่าวเข้าสู่การตรวจสอบสื่อ' : 'ส่งแล้ว — รองานสื่ออื่นของข่าวนี้', 'success'); Router.reload(); } catch (err) { showError(err); }
  });
  const cb = el.querySelector('#cmpBtn');
  if (cb) cb.addEventListener('click', () => {
    const a = d.versions.find((v) => v.version_id === el.querySelector('#cmpA').value), bb = d.versions.find((v) => v.version_id === el.querySelector('#cmpB').value);
    const box = el.querySelector('#cmp');
    box.innerHTML = `<div class="grid grid-2">${[a, bb].map((v) => `<div>${versionHtml(v, { showReviews: true })}</div>`).join('')}</div>`;
    refreshIcons(); bindMediaDownloads(box); loadThumbs(box);
  });
}

/* ===================== Review Center ===================== */
async function renderReviewQueue(el) {
  const list = await api('apiReviewQueue');
  const kind = { CONTENT: ['b-blue', 'ตรวจสอบเนื้อหา'], MEDIA: ['b-yellow', 'ตรวจสอบสื่อ'], PROPOSE: ['b-green', 'รอเสนออนุมัติ'] };
  el.innerHTML = `<div class="page-head"><div><h1>Review Center</h1><p>ข่าวที่คุณได้รับมอบหมายให้ตรวจสอบ</p></div></div>
    <div class="card">${list.length ? `<table class="data stack"><thead><tr><th>เลขรับข่าว</th><th>ชื่อกิจกรรม</th><th>งาน</th><th>สื่อรอตรวจ</th><th>กำหนดเสร็จ</th></tr></thead><tbody>
      ${list.map((n) => `<tr class="row-link" data-id="${esc(n.news_id)}" tabindex="0"><td data-label="เลขรับข่าว"><b>${esc(n.news_code)}</b></td><td data-label="ชื่อ">${esc(n.title)}</td>
        <td data-label="งาน"><span class="badge ${kind[n.kind][0]}">${kind[n.kind][1]}</span></td><td data-label="สื่อรอตรวจ">${n.pending_media || '-'}</td><td data-label="กำหนดเสร็จ">${fmtDateTime(n.due_at)}</td></tr>`).join('')}</tbody></table>`
      : emptyState('ไม่มีงานรอตรวจสอบ', 'search-check')}</div>`;
  refreshIcons();
  el.querySelectorAll('[data-id]').forEach((tr) => tr.addEventListener('click', () => Router.go('#/review/' + tr.dataset.id)));
}

function contentSectionHtml(d) {
  const full = d.content.FULL_CONTENT;
  const types = d.content_types.filter((t) => d.content[t.type]);
  return `<div class="card"><h2>${icon('file-text')} เนื้อหาที่ส่งตรวจ</h2>
    ${types.length ? `<div class="toolbar"><select class="select" id="ctSel">${types.map((t) => `<option value="${t.type}" ${t.type === 'FULL_CONTENT' ? 'selected' : ''}>${esc(t.label)} (v${d.content[t.type].content_version})</option>`).join('')}</select>
      <a class="btn btn-sm" href="#/news/${esc(d.news.news_id)}/content">${icon('sparkles')} เปิด AI Workspace</a></div><div id="ctView"></div>` : emptyState('ยังไม่มีเนื้อหา', 'file-text')}
    ${full && full.warnings && full.warnings.length ? `<div class="alert alert-warn">${icon('shield-alert')}<div>${full.warnings.map(esc).join('<br>')}</div></div>` : ''}</div>`;
}
function bindContentSection(el, d) {
  const sel = el.querySelector('#ctSel'); if (!sel) return;
  const draw = () => { const t = d.content_types.find((x) => x.type === sel.value); el.querySelector('#ctView').innerHTML = contentViewHtml(t.fields, d.content[sel.value].data); refreshIcons(); };
  sel.addEventListener('change', draw); draw();
}

async function renderReview(el, params) {
  const d = await api('apiReviewDetail', params[0]);
  CONTENT_CTX.ideologies = d.ideologies;
  const n = d.news;
  el.innerHTML = `<div class="page-head"><div><h1>ตรวจสอบ: ${esc(n.title)}</h1><p><a href="#/news/${esc(n.news_id)}">${esc(n.news_code)}</a> · ${statusBadge(n.status, n.status_th)}</p></div>
      ${d.can_propose ? `<button class="btn btn-primary" id="propose">${icon('stamp')} เสนออนุมัติ</button>` : ''}</div>
    ${contentSectionHtml(d)}
    ${d.can_review_content ? reviewFormHtml(d.checklist, 'content', 'Review Checklist — เนื้อหาข่าว') : ''}
    ${d.tasks.length ? `<div class="card"><h2>${icon('clapperboard')} สื่อประชาสัมพันธ์</h2>${d.tasks.map((t) => `<div style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px">
      <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(t.task_code)} · ${esc(t.media_type)}</b>${taskBadge(t.status, t.status_th)}</div>
      ${t.version ? versionHtml(t.version, { showReviews: true }) : '<p class="muted small">ยังไม่มีผลงาน</p>'}
      ${t.own_work && t.status === 'SUBMITTED' ? `<div class="alert alert-info">${icon('info')} คุณเป็นผู้ผลิตเวอร์ชันนี้ จึงตรวจสอบไม่ได้</div>` : ''}
      ${t.can_review ? reviewFormHtml(d.checklist, 'm_' + t.version.version_id, 'Review Checklist — ' + t.task_code) : ''}</div>`).join('')}</div>` : ''}
    <div class="card"><h2>${icon('history')} ประวัติการตรวจสอบ</h2>${d.reviews.length ? d.reviews.map((r) => `<div><b>${r.type === 'CONTENT' ? 'เนื้อหา' : esc(r.task_code)}</b>${reviewSummaryHtml(r)}</div>`).join('') : emptyState('ยังไม่มี', 'history')}</div>`;
  refreshIcons(); bindMediaDownloads(el); loadThumbs(el); bindContentSection(el, d);
  el.querySelectorAll('[data-review-form]').forEach((form) => {
    bindChecklist(form);
    form.querySelector('[data-submit-review]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const payload = { checklist: readChecklist(form), remark: form.querySelector('[data-remark]').value, feedback_file: await fileToPayload(form.querySelector('[data-feedback-file]')) };
      const missing = payload.checklist.filter((c) => !c.result || (c.result !== 'PASS' && !c.note.trim()));
      if (missing.length) { toast('กรุณาประเมินให้ครบ และระบุเหตุผลข้อที่ไม่ผ่าน/ไม่เกี่ยวข้อง (' + missing.length + ' ข้อ)', 'error'); return; }
      const fails = payload.checklist.filter((c) => c.result === 'FAIL').length;
      if (!(await confirmDialog('บันทึกผลการตรวจสอบ', fails ? `ไม่ผ่าน ${fails} ข้อ — จะส่งกลับแก้ไข` : 'ผ่านทุกข้อ', 'บันทึก', !!fails))) return;
      btn.disabled = true;
      try {
        const key = form.dataset.reviewForm;
        const r = key === 'content' ? await api('apiReviewContent', n.news_id, payload) : await api('apiReviewMedia', key.substring(2), payload);
        toast(r.result === 'PASS' ? 'บันทึกผล: ผ่าน' : 'บันทึกผล: ส่งกลับแก้ไข', r.result === 'PASS' ? 'success' : '');
        Router.reload();
      } catch (err) { showError(err); btn.disabled = false; }
    });
  });
  const pr = el.querySelector('#propose');
  if (pr) pr.addEventListener('click', async () => {
    if (!(await confirmDialog('เสนออนุมัติ', 'ส่งข่าวนี้ให้ผู้บริหารพิจารณาอนุมัติ', 'เสนออนุมัติ'))) return;
    try { await api('apiTransition', n.news_id, 'PENDING_APPROVAL', '', n.row_version); toast('เสนออนุมัติแล้ว', 'success'); Router.go('#/review'); } catch (err) { showError(err); }
  });
}

/* ===================== Approval Center ===================== */
async function renderApprovalQueue(el) {
  const list = await api('apiApprovalQueue');
  el.innerHTML = `<div class="page-head"><div><h1>Approval Center</h1><p>ข่าวที่ผ่านการตรวจสอบและรอการอนุมัติ</p></div></div>
    <div class="card">${list.length ? `<table class="data stack"><thead><tr><th>เลขรับข่าว</th><th>ชื่อกิจกรรม</th><th>สื่อ</th><th>ต้องการเผยแพร่</th><th>ความเร่งด่วน</th></tr></thead><tbody>
      ${list.map((n) => `<tr class="row-link" data-id="${esc(n.news_id)}" tabindex="0"><td data-label="เลขรับข่าว"><b>${esc(n.news_code)}</b></td><td data-label="ชื่อ">${esc(n.title)}</td><td data-label="สื่อ">${n.media_count}</td>
        <td data-label="ต้องการเผยแพร่">${fmtDate(n.requested_publish_at)}</td><td data-label="ความเร่งด่วน">${priorityBadge(n.priority)}</td></tr>`).join('')}</tbody></table>`
      : emptyState('ไม่มีข่าวรออนุมัติ', 'stamp')}</div>`;
  refreshIcons();
  el.querySelectorAll('[data-id]').forEach((tr) => tr.addEventListener('click', () => Router.go('#/approval/' + tr.dataset.id)));
}

async function renderApproval(el, params) {
  const d = await api('apiApprovalDetail', params[0]);
  CONTENT_CTX.ideologies = d.ideologies;
  const n = d.news, km = d.content.KEY_MESSAGE ? d.content.KEY_MESSAGE.data : null;
  el.innerHTML = `<div class="page-head"><div><h1>พิจารณาอนุมัติ</h1><p><a href="#/news/${esc(n.news_id)}">${esc(n.news_code)}</a> · ${esc(n.title)} · ${statusBadge(n.status, n.status_th)}</p></div></div>
    ${d.can_decide ? `<div class="card" style="border-top:4px solid var(--orange)"><h2>${icon('stamp')} การพิจารณา</h2>
      <div class="field"><label for="apRemark">ความเห็น / เหตุผล (จำเป็นเมื่อขอปรับแก้หรือไม่อนุมัติ)</label><textarea id="apRemark" class="textarea"></textarea></div>
      <div class="btn-row"><button class="btn btn-primary" data-dec="APPROVE">${icon('check')} อนุมัติ</button>
        <button class="btn" data-dec="CHANGES_CONTENT">${icon('pencil')} ขอปรับแก้เนื้อหา</button>
        ${d.tasks.length ? `<button class="btn" data-dec="CHANGES_MEDIA">${icon('image')} ขอปรับแก้สื่อ</button>` : ''}
        <button class="btn btn-danger" data-dec="REJECT">${icon('x')} ไม่อนุมัติ</button></div>
      <p class="small muted">การอนุมัติผูกกับเนื้อหา v${d.content.FULL_CONTENT ? d.content.FULL_CONTENT.content_version : '-'} และสื่อเวอร์ชันที่แสดงด้านล่าง หากมีการแก้ไขภายหลัง ผลอนุมัติจะถูกยกเลิกอัตโนมัติ</p></div>` : ''}
    <div class="grid grid-2">
      <div class="card"><h2>${icon('info')} รายละเอียดข่าว</h2><dl class="kv">
        <dt>ผู้ส่ง</dt><dd>${esc(d.request.owner_name)}</dd><dt>วันที่จัด</dt><dd>${fmtDate(d.request.event_start_at)}</dd>
        <dt>ต้องการเผยแพร่</dt><dd>${fmtDate(d.request.requested_publish_at)}</dd><dt>ช่องทาง</dt><dd>${esc(d.platforms.join(', ') || '-')}</dd>
        <dt>หน่วยงานผู้จัด</dt><dd>${esc(d.detail.organizer || '-')}</dd><dt>สถานที่</dt><dd>${esc([d.detail.venue, d.detail.province].filter(Boolean).join(' ') || '-')}</dd></dl>
        ${km ? `<h2 style="margin-top:14px">${icon('target')} Key Message</h2><p><b>${esc(km.main_point || '')}</b></p><p>${esc(km.key_message_full || '')}</p>` : ''}</div>
      <div class="card"><h2>${icon('clipboard-check')} ผลการตรวจสอบ</h2>${d.reviews.length ? d.reviews.map((r) => `<div><b>${r.type === 'CONTENT' ? 'เนื้อหา' : esc(r.task_code)}</b>${reviewSummaryHtml(r)}</div>`).join('') : emptyState('ไม่มี', 'clipboard')}</div>
    </div>
    ${contentSectionHtml(d)}
    ${d.tasks.length ? `<div class="card"><h2>${icon('images')} ตัวอย่างสื่อ</h2><div class="files">${d.tasks.map((t) => t.version ? versionHtml(t.version, { label: t.task_code + ' ' + t.media_type }) : '').join('')}</div></div>` : ''}
    <div class="card"><h2>${icon('history')} ประวัติการดำเนินงาน</h2><ul class="timeline">${d.history.map((h) => `<li><b>${esc(h.status_th)}</b> <span class="small muted">${esc(h.actor_name)} · ${fmtDateTime(h.timestamp)}</span>${h.remark ? `<div class="t-remark">${esc(h.remark)}</div>` : ''}</li>`).join('')}</ul></div>`;
  refreshIcons(); bindMediaDownloads(el); loadThumbs(el); bindContentSection(el, d);
  el.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', async () => {
    const dec = b.dataset.dec, remark = el.querySelector('#apRemark').value.trim();
    if (dec !== 'APPROVE' && !remark) { toast('กรุณาระบุเหตุผล', 'error'); el.querySelector('#apRemark').classList.add('invalid'); return; }
    if (!(await confirmDialog('ยืนยัน', b.textContent.trim() + ' — ' + n.news_code, b.textContent.trim(), dec === 'REJECT'))) return;
    b.disabled = true;
    try { const r = await api('apiApprovalDecide', n.news_id, dec, remark, n.row_version); toast('บันทึกแล้ว: ' + r.status, 'success'); Router.go('#/approval'); }
    catch (err) { showError(err); b.disabled = false; }
  }));
}

/* ===================== Publishing Center ===================== */
async function renderPublishQueue(el) {
  const list = await api('apiPublishQueue');
  el.innerHTML = `<div class="page-head"><div><h1>Publishing Center</h1><p>ข่าวที่ได้รับอนุมัติและมอบหมายให้คุณเผยแพร่</p></div></div>
    <div class="card">${list.length ? `<table class="data stack"><thead><tr><th>เลขรับข่าว</th><th>ชื่อกิจกรรม</th><th>สถานะ</th><th>ช่องทาง</th><th>ต้องการเผยแพร่</th></tr></thead><tbody>
      ${list.map((n) => `<tr class="row-link" data-id="${esc(n.news_id)}" tabindex="0"><td data-label="เลขรับข่าว"><b>${esc(n.news_code)}</b></td><td data-label="ชื่อ">${esc(n.title)}</td>
        <td data-label="สถานะ">${statusBadge(n.status, n.status_th)}</td><td data-label="ช่องทาง">${n.published}/${n.requested}</td><td data-label="ต้องการเผยแพร่">${fmtDate(n.requested_publish_at)}</td></tr>`).join('')}</tbody></table>`
      : emptyState('ไม่มีงานรอเผยแพร่', 'megaphone')}</div>`;
  refreshIcons();
  el.querySelectorAll('[data-id]').forEach((tr) => tr.addEventListener('click', () => Router.go('#/publish/' + tr.dataset.id)));
}

const PUB_BADGE = { REQUESTED: ['b-gray', 'ยังไม่เผยแพร่'], SCHEDULED: ['b-blue', 'กำหนดเวลาแล้ว'], PUBLISHED: ['b-green', 'เผยแพร่แล้ว'] };

async function renderPublish(el, params) {
  const d = await api('apiPublishDetail', params[0]);
  const n = d.news;
  el.innerHTML = `<div class="page-head"><div><h1>เผยแพร่: ${esc(n.title)}</h1><p><a href="#/news/${esc(n.news_id)}">${esc(n.news_code)}</a> · ${statusBadge(n.status, n.status_th)}
      ${d.approval ? ` · อนุมัติโดย ${esc(d.approval.approver_name)} ${fmtDateTime(d.approval.approved_at)}` : ''}</p></div></div>
    ${!d.approval ? `<div class="alert alert-error">${icon('ban')} ไม่มีผลอนุมัติที่มีผล — ห้ามเผยแพร่</div>` : ''}
    <div class="card"><h2>${icon('download')} ไฟล์ Final ที่ได้รับอนุมัติ</h2>${d.finals.length ? `<div class="files">${d.finals.map((v) => versionHtml(v, { label: v.task_code })).join('')}</div>` : '<p class="muted small">ข่าวนี้ไม่มีสื่อ (เผยแพร่เฉพาะข้อความ)</p>'}</div>
    ${d.platforms.map((p) => {
      const b = PUB_BADGE[p.status] || ['b-gray', p.status], pub = p.publication;
      return `<div class="card" data-plat="${esc(p.platform_id)}"><h2>${icon('share-2')} ${esc(p.platform)} <span class="badge ${b[0]}">${b[1]}</span></h2>
        ${pub && pub.status !== 'REQUESTED' ? `<dl class="kv">${pub.scheduled_at ? `<dt>กำหนดเผยแพร่</dt><dd>${fmtDateTime(pub.scheduled_at)}</dd>` : ''}${pub.published_at ? `<dt>เผยแพร่เมื่อ</dt><dd>${fmtDateTime(pub.published_at)} โดย ${esc(pub.published_by)}</dd>` : ''}
          ${pub.url ? `<dt>URL</dt><dd><a href="${esc(pub.url)}" target="_blank" rel="noopener">${esc(pub.url)}</a></dd>` : ''}${pub.has_evidence ? `<dt>หลักฐาน</dt><dd><button class="btn btn-sm" data-evidence="${esc(pub.publication_id)}">${icon('paperclip')} เปิดหลักฐาน</button></dd>` : ''}
          ${pub.remark ? `<dt>หมายเหตุ</dt><dd>${esc(pub.remark)}</dd>` : ''}</dl>` : ''}
        <div class="field"><label>Caption / ข้อความสำหรับช่องทางนี้</label><textarea class="textarea" readonly data-caption>${esc(p.caption)}</textarea>
          <div><button class="btn btn-sm" data-copy-cap>${icon('copy')} คัดลอก Caption</button></div></div>
        ${d.can_publish && p.status !== 'PUBLISHED' ? `<div class="grid grid-2">
          <div class="field"><label>กำหนดวันเวลาเผยแพร่</label><div class="btn-row"><input type="datetime-local" class="input" data-sched style="flex:1"><button class="btn" data-do-sched>${icon('calendar-clock')} บันทึกกำหนดการ</button></div></div>
          <div></div>
          <div class="field"><label>URL ที่เผยแพร่ (https://)</label><input class="input" type="url" data-url></div>
          <div class="field"><label>วันเวลาที่เผยแพร่จริง</label><input type="datetime-local" class="input" data-at></div>
          <div class="field"><label>หลักฐานการเผยแพร่ (ภาพหน้าจอ/ภาพถ่าย — จำเป็นถ้าไม่มี URL เช่น จอ LED, เสียงตามสาย)</label><input type="file" data-evid accept=".jpg,.jpeg,.png,.pdf"></div>
          <div class="field"><label>หมายเหตุ</label><input class="input" data-remark></div></div>
          <button class="btn btn-primary" data-do-record>${icon('check-circle-2')} บันทึกการเผยแพร่</button>` : ''}
        ${pub && p.status === 'PUBLISHED' && d.can_record_metrics ? `<details style="margin-top:10px"><summary><b>บันทึกสถิติ</b> (${p.metrics.length} ครั้ง)</summary>
          ${p.metrics.length ? `<table class="data"><thead><tr><th>วันที่</th><th>Reach</th><th>Impr.</th><th>Views</th><th>Reactions</th><th>Comments</th><th>Shares</th><th>Engagements</th></tr></thead><tbody>${p.metrics.map((m) => `<tr><td>${fmtDate(m.recorded_at)}</td>${['reach', 'impressions', 'views', 'reactions', 'comments', 'shares', 'engagements'].map((k) => `<td>${esc(m[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
          <div class="grid grid-4" style="margin-top:8px">${['reach', 'impressions', 'views', 'reactions', 'comments', 'shares', 'engagements'].map((k) => `<div class="field"><label>${k}</label><input class="input" type="number" min="0" data-m="${k}"></div>`).join('')}</div>
          <button class="btn btn-sm btn-navy" data-do-metrics="${esc(pub.publication_id)}">${icon('bar-chart-3')} บันทึกสถิติ</button></details>` : ''}</div>`;
    }).join('')}`;
  refreshIcons(); bindMediaDownloads(el); loadThumbs(el);
  el.querySelectorAll('[data-plat]').forEach((card) => {
    const pid = card.dataset.plat;
    card.querySelector('[data-copy-cap]').addEventListener('click', () => copyText(card.querySelector('[data-caption]').value));
    const ev = card.querySelector('[data-evidence]');
    if (ev) ev.addEventListener('click', async () => { try { const f = await api('apiPublishEvidence', ev.dataset.evidence); downloadBase64(f.name, f.mimeType, f.base64); } catch (err) { showError(err); } });
    const sch = card.querySelector('[data-do-sched]');
    if (sch) sch.addEventListener('click', async () => {
      const at = fromLocalInput(card.querySelector('[data-sched]').value); if (!at) { toast('กรุณาเลือกวันเวลา', 'error'); return; }
      try { await api('apiPublishSchedule', n.news_id, pid, at); toast('บันทึกกำหนดการแล้ว', 'success'); Router.reload(); } catch (err) { showError(err); }
    });
    const rec = card.querySelector('[data-do-record]');
    if (rec) rec.addEventListener('click', async () => {
      const url = card.querySelector('[data-url]').value.trim(), evidence = await fileToPayload(card.querySelector('[data-evid]'));
      if (!url && !evidence) { toast('ต้องมี URL หรือหลักฐานการเผยแพร่', 'error'); return; }
      if (!(await confirmDialog('ยืนยันการเผยแพร่', 'ยืนยันว่าเผยแพร่บนช่องทางนี้แล้วจริง', 'ยืนยัน'))) return;
      rec.disabled = true;
      try {
        const r = await api('apiPublishRecord', n.news_id, pid, { url, evidence, published_at: fromLocalInput(card.querySelector('[data-at]').value), remark: card.querySelector('[data-remark]').value });
        toast(`บันทึกแล้ว (${r.published}/${r.requested} ช่องทาง)`, 'success'); Router.reload();
      } catch (err) { showError(err); rec.disabled = false; }
    });
    const mt = card.querySelector('[data-do-metrics]');
    if (mt) mt.addEventListener('click', async () => {
      const m = {}; card.querySelectorAll('[data-m]').forEach((i) => { m[i.dataset.m] = i.value; });
      try { await api('apiPublishMetrics', mt.dataset.doMetrics, m); toast('บันทึกสถิติแล้ว', 'success'); Router.reload(); } catch (err) { showError(err); }
    });
  });
}

/* ===================== Media Library ===================== */
async function renderLibrary(el) {
  const state = { page: 1, fiscal_year: '', media_type_id: '', search: '', mine: !can('news.view_all') };
  el.innerHTML = `<div class="page-head"><div><h1>คลังผลงาน</h1><p>ผลงานฉบับ Final ที่ได้รับอนุมัติ${can('news.view_all') ? '' : ' ของข่าวที่คุณส่ง'}</p></div></div>
    <div class="card"><div class="toolbar"><input class="input" id="q" placeholder="ค้นหา"><select class="select" id="fy"><option value="">ทุกปีงบประมาณ</option></select>
      <select class="select" id="mt"><option value="">ทุกประเภทสื่อ</option>${App.lookups.media_types.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></div>
    <div id="grid">${skeleton(4)}</div></div>`;
  let fyLoaded = false;
  const load = async () => {
    const box = el.querySelector('#grid');
    try {
      const page = await api('apiMediaLibrary', state);
      if (!fyLoaded) { el.querySelector('#fy').insertAdjacentHTML('beforeend', page.fiscal_years.map((y) => `<option value="${esc(y)}">ปีงบประมาณ ${esc(y)}</option>`).join('')); fyLoaded = true; }
      box.innerHTML = page.items.length ? `<div class="grid grid-3">${page.items.map((x) => `<div class="card" style="padding:12px">
          <div class="thumb" ${x.is_image ? `data-thumb="${esc(x.version_id)}"` : ''} style="width:100%;height:160px;background:#f3f4f6;border-radius:8px;display:grid;place-items:center">${icon(x.is_link ? 'link' : 'image')}</div>
          <div style="font-weight:600;margin-top:8px">${esc(x.title)}</div><div class="small muted">${esc(x.news_code)} · ${esc(x.media_type)} · ปีงบ ${esc(x.fiscal_year)}</div>
          <div class="small" style="word-break:break-all">${esc(x.file_name)}</div>
          <div class="btn-row" style="margin-top:8px"><button class="btn btn-sm" data-media-dl="${esc(x.version_id)}">${icon('download')} ดาวน์โหลด</button>
          ${x.links.map((l) => `<button class="btn btn-sm" data-copy-link="${esc(l.url)}">${icon('link')} ${esc(l.platform)}</button>`).join('')}</div></div>`).join('')}</div>${pagerHtml(page)}`
        : emptyState('ยังไม่มีผลงานในคลัง', 'images');
      refreshIcons(); bindMediaDownloads(box); loadThumbs(box);
      box.querySelectorAll('[data-copy-link]').forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copyLink)));
      box.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
    } catch (err) { box.innerHTML = errorState(err); refreshIcons(); }
  };
  el.querySelector('#q').addEventListener('input', debounce((e) => { state.search = e.target.value; state.page = 1; load(); }, 400));
  el.querySelector('#fy').addEventListener('change', (e) => { state.fiscal_year = e.target.value; state.page = 1; load(); });
  el.querySelector('#mt').addEventListener('change', (e) => { state.media_type_id = e.target.value; state.page = 1; load(); });
  await load();
}
