/* content-pages.js — AI Workspace (12 tabs), Production Briefs, AI prompt administration. */
'use strict';

let WS = null; // workspace state
const CONTENT_CTX = { ideologies: [], needsCheck: 'ต้องตรวจสอบข้อมูลเพิ่มเติม' };

async function renderWorkspace(el, params) {
  const newsId = params[0];
  const data = await api('apiContentWorkspace', newsId);
  const prevTab = WS && WS.newsId === newsId ? WS.tab : 'COMPLETENESS';
  WS = { newsId, data, tab: prevTab, editing: null, draft: null };
  CONTENT_CTX.ideologies = data.ideologies; CONTENT_CTX.needsCheck = data.needs_check_text;
  drawWorkspace(el);
}

function wsDirty() { return WS && WS.editing; }

function drawWorkspace(el) {
  const d = WS.data, n = d.news;
  const ai = d.ai;
  el.innerHTML = `
    <div class="page-head"><div><h1>AI Workspace — รายละเอียดข่าว</h1>
      <p><a href="#/news/${esc(n.news_id)}">${esc(n.news_code)}</a> · ${esc(n.title)} · ${statusBadge(n.status, n.status_th)}</p></div>
      <div class="btn-row">
        <span class="badge ${ai.enabled ? 'b-green' : 'b-gray'}" title="${esc(ai.reason || '')}">${icon('sparkles')} ${ai.enabled ? 'AI: ' + esc(ai.provider) + ' / ' + esc(ai.model) : 'AI ไม่พร้อมใช้งาน'}</span>
        ${d.can_start ? `<button class="btn btn-navy" id="wsStart">${icon('play')} เริ่มจัดทำรายละเอียดข่าว</button>` : ''}
        ${d.can_submit_review ? `<button class="btn btn-primary" id="wsSubmit">${icon('send')} ส่งตรวจสอบ</button>` : ''}
      </div></div>
    ${!ai.enabled && d.can_edit ? `<div class="alert alert-info">${icon('info')}<div>AI ไม่พร้อมใช้งาน (${esc(ai.reason)}) — ยังจัดทำเนื้อหาด้วยตนเองได้ทุกแท็บ</div></div>` : ''}
    ${d.edit_will_invalidate ? `<div class="alert alert-warn">${icon('alert-triangle')}<div>ข่าวนี้อนุมัติแล้ว การแก้ไขเนื้อหาจะ<b>ยกเลิกผลอนุมัติ</b>และส่งกลับไปตรวจสอบใหม่</div></div>` : ''}
    ${!d.can_edit ? `<div class="alert alert-info">${icon('eye')}<div>โหมดดูอย่างเดียว — แก้ไขได้เฉพาะฝ่ายคิดรายละเอียดข่าวที่ได้รับมอบหมาย ในสถานะ "กำลังจัดทำ" หรือ "กำลังแก้ไขเนื้อหา"</div></div>` : ''}
    <div class="tabs" role="tablist">${d.tabs.map((t) => {
      const latest = t !== 'COMPLETENESS' && d.types[t].latest;
      const label = t === 'COMPLETENESS' ? 'ตรวจสอบความครบถ้วน' : d.types[t].label;
      return `<button role="tab" class="tab ${WS.tab === t ? 'on' : ''}" data-tab="${t}" aria-selected="${WS.tab === t}">${esc(label)}${latest ? ` <span class="badge b-gray">v${latest.content_version}</span>` : ''}</button>`;
    }).join('')}</div>
    <div class="card" id="tabPanel"></div>
    ${d.media_tasks.length ? `<div class="card"><h2>${icon('clipboard-list')} Production Brief (งานผลิตสื่อ)</h2><div id="briefs"></div></div>` : ''}`;
  refreshIcons();
  el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', async () => {
    if (wsDirty() && !(await confirmDialog('ยังไม่ได้บันทึก', 'มีการแก้ไขที่ยังไม่ได้บันทึก ต้องการออกจากแท็บนี้หรือไม่', 'ออกโดยไม่บันทึก', true))) return;
    WS.tab = b.dataset.tab; WS.editing = null; drawWorkspace(el);
  }));
  const st = el.querySelector('#wsStart');
  if (st) st.addEventListener('click', async () => { try { await api('apiTransition', n.news_id, 'CONTENT_PROCESSING', '', n.row_version); toast('เริ่มจัดทำแล้ว', 'success'); Router.reload(); } catch (err) { showError(err); } });
  const sb = el.querySelector('#wsSubmit');
  if (sb) sb.addEventListener('click', async () => {
    if (wsDirty()) { toast('กรุณาบันทึกการแก้ไขก่อน', 'error'); return; }
    if (!d.types.FULL_CONTENT.latest) { toast('ต้องมีเนื้อหาในแท็บ "รายละเอียดข่าว" ก่อนส่งตรวจสอบ', 'error'); return; }
    if (!(await confirmDialog('ส่งตรวจสอบเนื้อหา', 'ระบบจะส่งเวอร์ชันล่าสุดของทุกแท็บให้ฝ่ายตรวจสอบ และล็อกไม่ให้แก้ไขระหว่างตรวจ', 'ส่งตรวจสอบ'))) return;
    try { const r = await api('apiContentSubmitReview', n.news_id, n.row_version); toast('ส่งตรวจสอบแล้ว (' + r.submitted_versions + ' เวอร์ชัน)', 'success'); Router.reload(); } catch (err) { showError(err); }
  });
  drawTab(el.querySelector('#tabPanel'));
  const bx = el.querySelector('#briefs'); if (bx) drawBriefs(bx);
}

/* ---------- Tab content ---------- */
function drawTab(box) {
  const d = WS.data;
  if (WS.tab === 'COMPLETENESS') {
    const c = d.completeness;
    box.innerHTML = `<h2>${icon('gauge')} ตรวจสอบความครบถ้วน 5W1H</h2>${scoreHtml(c)}
      <p class="small muted">คะแนนคำนวณโดยระบบจากช่องข้อมูลตามประเภทข่าว (ไม่ใช้ AI กำหนดคะแนน)</p>
      ${c.missing.length ? `<div class="alert alert-warn">${icon('list-checks')}<div><b>ข้อมูลที่ยังขาด</b><ul>${c.missing.map((m) => `<li>${esc(m.dimension)} — ${esc(m.label)}</li>`).join('')}</ul></div></div>` : `<div class="alert alert-info">${icon('check')} ข้อมูลครบถ้วน</div>`}
      ${c.toConfirm.length ? `<div class="alert alert-info">${icon('help-circle')}<div><b>ข้อมูลที่ต้องยืนยัน</b><ul>${c.toConfirm.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div></div>` : ''}
      ${c.suggestions.length ? `<div><b>ข้อเสนอแนะในการขอข้อมูลเพิ่มเติม</b><ul>${c.suggestions.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
        <button class="btn btn-sm" id="copySug">${icon('copy')} คัดลอกรายการ</button></div>` : ''}
      ${d.ai_input_preview ? `<details style="margin-top:14px"><summary class="small">ข้อมูลที่จะส่งให้ AI (ตัดเบอร์โทร อีเมล และข้อมูลติดต่อออกแล้ว)</summary>
        <pre class="small" style="white-space:pre-wrap;background:#f9fafb;padding:10px;border-radius:8px">${esc(JSON.stringify(d.ai_input_preview, null, 2))}</pre></details>` : ''}`;
    refreshIcons();
    const cs = box.querySelector('#copySug'); if (cs) cs.addEventListener('click', () => copyText(c.suggestions.map((s) => '- ' + s).join('\n')));
    return;
  }
  const t = d.types[WS.tab], latest = t.latest, editing = WS.editing === WS.tab;
  const meta = latest ? `<div class="small muted">เวอร์ชัน ${latest.content_version} · ${latest.source === 'AI' ? 'สร้างด้วย AI (' + esc(latest.model) + ', prompt ' + esc(latest.prompt_version) + ')' : 'แก้ไขโดยเจ้าหน้าที่'}
      · ${esc(latest.created_by_name)} · ${fmtDateTime(latest.created_at)} · ${contentStatusBadge(latest.status)} · ข้อมูลข่าวเวอร์ชัน ${esc(latest.input_version)}</div>` : '<div class="small muted">ยังไม่มีเนื้อหา</div>';
  const canAi = d.can_edit && d.ai.enabled;
  box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:flex-start"><div><h2 style="margin-bottom:4px">${esc(t.label)}</h2>${meta}</div>
    <div class="btn-row">
      ${canAi && !editing ? `<button class="btn btn-primary" data-act="gen">${icon('sparkles')} ${latest ? 'สร้างใหม่' : 'สร้างด้วย AI'}</button>` : ''}
      ${d.can_edit && !editing ? `<button class="btn" data-act="edit">${icon('pencil')} ${latest ? 'แก้ไข' : 'เขียนเอง'}</button>` : ''}
      ${editing ? `<button class="btn btn-navy" data-act="save">${icon('save')} บันทึกร่าง</button><button class="btn" data-act="cancel">ยกเลิก</button>` : ''}
      ${latest && !editing ? `<button class="btn" data-act="copy">${icon('copy')} คัดลอก</button>` : ''}
      ${t.versions ? `<button class="btn" data-act="hist">${icon('history')} ประวัติเวอร์ชัน (${t.versions})</button>` : ''}
      ${d.can_submit_review && !editing ? `<button class="btn" data-act="submit">${icon('send')} ส่งตรวจสอบ</button>` : ''}
    </div></div>
    ${latest && latest.warnings.length && !editing ? `<div class="alert alert-warn" style="margin-top:12px">${icon('shield-alert')}<div>${latest.warnings.map(esc).join('<br>')}</div></div>` : ''}
    <div id="tabBody" style="margin-top:14px"></div>`;
  refreshIcons();
  const body = box.querySelector('#tabBody');
  if (editing) body.innerHTML = editFormHtml(t.fields, WS.draft);
  else body.innerHTML = latest ? contentViewHtml(t.fields, latest.data) : emptyState(d.can_edit ? 'กด "สร้างด้วย AI" หรือ "เขียนเอง" เพื่อเริ่ม' : 'ยังไม่มีเนื้อหา', 'file-text');
  refreshIcons();
  if (editing) bindObjlistButtons(body, t.fields);

  box.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const act = b.dataset.act;
    if (act === 'gen') return generate(b, !!latest);
    if (act === 'edit') { WS.editing = WS.tab; WS.draft = JSON.parse(JSON.stringify(latest ? latest.data : {})); return drawTab(box); }
    if (act === 'cancel') { WS.editing = null; return drawTab(box); }
    if (act === 'save') return saveContent(b, readEditForm(body, t.fields), latest ? latest.content_id : '');
    if (act === 'copy') return copyText(contentPlainText(t.fields, latest.data));
    if (act === 'hist') return showHistory(t);
    if (act === 'submit') return document.getElementById('wsSubmit').click();
  }));
}

function contentStatusBadge(s) {
  const m = { DRAFT: ['b-orange', 'ร่าง'], SUBMITTED: ['b-blue', 'ส่งตรวจสอบแล้ว'], SUPERSEDED: ['b-gray', 'ถูกแทนที่'], APPROVED: ['b-green', 'อนุมัติแล้ว'] };
  const x = m[s] || ['b-gray', s]; return `<span class="badge ${x[0]}">${esc(x[1])}</span>`;
}

async function generate(btn, isRegen) {
  if (isRegen && !(await confirmDialog('สร้างใหม่ด้วย AI', 'ระบบจะสร้างเวอร์ชันใหม่ เวอร์ชันเดิมยังเก็บไว้ในประวัติ', 'สร้างใหม่'))) return;
  btn.disabled = true; btn.innerHTML = `${icon('loader')} AI กำลังสร้าง...`; refreshIcons();
  try {
    const v = await api('apiContentGenerate', WS.newsId, WS.tab);
    toast('สร้างเวอร์ชัน ' + v.content_version + ' แล้ว — กรุณาตรวจทานก่อนใช้งาน', 'success');
    Router.reload();
  } catch (err) { showError(err); btn.disabled = false; drawTab(document.getElementById('tabPanel')); }
}

async function saveContent(btn, data, baseId) {
  btn.disabled = true;
  try {
    const v = await api('apiContentSave', WS.newsId, WS.tab, data, baseId);
    WS.editing = null; toast('บันทึกเวอร์ชัน ' + v.content_version + ' แล้ว', 'success'); Router.reload();
  } catch (err) { showError(err); btn.disabled = false; }
}

/* ---------- Field rendering ---------- */
function ideologyName(id) { const list = CONTENT_CTX.ideologies; return list[Number(id) - 1] ? id + '. ' + list[Number(id) - 1] : String(id || ''); }

function contentViewHtml(fields, data) {
  return `<dl class="kv">${fields.map((f) => {
    const v = data[f.key];
    let html = '';
    if (f.kind === 'list') html = (v || []).length ? (f.hashtags ? `<div class="chips">${v.map((x) => `<span class="badge b-navy">${esc(x)}</span>`).join('')}</div>` : `<ul style="margin:0;padding-left:18px">${v.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`) : '<span class="muted">—</span>';
    else if (f.kind === 'objlist') html = (v || []).length ? `<table class="data"><thead><tr>${f.items.map((i) => `<th>${esc(i.label)}</th>`).join('')}</tr></thead><tbody>${v.map((row) => `<tr>${f.items.map((i) => `<td>${esc(i.key === 'id' && f.key === 'ideologies' ? ideologyName(row[i.key]) : row[i.key])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<span class="muted">—</span>';
    else html = v ? esc(v).replace(new RegExp(esc(CONTENT_CTX.needsCheck), 'g'), `<mark>${esc(CONTENT_CTX.needsCheck)}</mark>`) : '<span class="muted">—</span>';
    return `<dt>${esc(f.label)}</dt><dd>${html}</dd>`;
  }).join('')}</dl>`;
}

function editFormHtml(fields, data) {
  return fields.map((f) => {
    const v = data[f.key], id = 'e_' + f.key;
    const lab = `<label for="${id}">${esc(f.label)} ${f.required ? '<span class="req">*</span>' : ''}</label>`;
    if (f.kind === 'text') return `<div class="field">${lab}<input id="${id}" class="input" data-k="${f.key}" value="${esc(v || '')}"></div>`;
    if (f.kind === 'textarea') return `<div class="field">${lab}<textarea id="${id}" class="textarea" style="min-height:${/article|caption|summary/.test(f.key) ? 220 : 100}px" data-k="${f.key}">${esc(v || '')}</textarea></div>`;
    if (f.kind === 'list') return `<div class="field">${lab}<textarea id="${id}" class="textarea" data-k="${f.key}" data-list="1">${esc((v || []).join('\n'))}</textarea><span class="hint">หนึ่งรายการต่อบรรทัด${f.max ? ' · สูงสุด ' + f.max : ''}${f.hashtags ? ' · ระบบเติม Hashtag หลักให้อัตโนมัติ' : ''}</span></div>`;
    if (f.kind === 'objlist') {
      const rows = (v || []).map((row) => objRowHtml(f, row)).join('');
      return `<div class="field">${lab}<table class="data" data-obj="${f.key}"><thead><tr>${f.items.map((i) => `<th>${esc(i.label)}</th>`).join('')}<th></th></tr></thead><tbody>${rows}</tbody></table>
        <div><button type="button" class="btn btn-sm" data-add="${f.key}">${icon('plus')} เพิ่มแถว</button></div>${f.key === 'ideologies' ? `<details class="small"><summary>รายการอุดมการณ์ 1–9</summary><ol>${CONTENT_CTX.ideologies.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></details>` : ''}</div>`;
    }
    return '';
  }).join('');
}
function objRowHtml(f, row) {
  return `<tr>${f.items.map((i) => `<td><input class="input" ${i.kind === 'number' ? `type="number" min="${i.min || ''}" max="${i.max || ''}"` : ''} data-sub="${i.key}" value="${esc(row[i.key] === null || row[i.key] === undefined ? '' : row[i.key])}" aria-label="${esc(i.label)}"></td>`).join('')}
    <td><button type="button" class="btn btn-sm btn-ghost" data-del-row aria-label="ลบแถว">${icon('x')}</button></td></tr>`;
}
function bindObjlistButtons(body, fields) {
  body.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]'), del = e.target.closest('[data-del-row]');
    if (add) { const f = fields.find((x) => x.key === add.dataset.add); body.querySelector(`[data-obj="${f.key}"] tbody`).insertAdjacentHTML('beforeend', objRowHtml(f, {})); refreshIcons(); }
    if (del) del.closest('tr').remove();
  });
}
function readEditForm(body, fields) {
  const out = {};
  fields.forEach((f) => {
    if (f.kind === 'objlist') {
      out[f.key] = Array.from(body.querySelectorAll(`[data-obj="${f.key}"] tbody tr`)).map((tr) => {
        const row = {}; tr.querySelectorAll('[data-sub]').forEach((i) => { row[i.dataset.sub] = i.type === 'number' ? (i.value === '' ? '' : Number(i.value)) : i.value; }); return row;
      }).filter((r) => Object.values(r).some((x) => x !== ''));
      return;
    }
    const el = body.querySelector(`[data-k="${f.key}"]`); if (!el) return;
    out[f.key] = el.dataset.list ? el.value.split('\n').map((s) => s.trim()).filter(Boolean) : el.value;
  });
  return out;
}

function contentPlainText(fields, data) {
  return fields.map((f) => {
    const v = data[f.key];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return '';
    if (f.kind === 'list') return f.hashtags ? v.join(' ') : f.label + '\n' + v.map((x) => '- ' + x).join('\n');
    if (f.kind === 'objlist') return f.label + '\n' + v.map((r, i) => (i + 1) + '. ' + f.items.map((it) => (it.key === 'id' && f.key === 'ideologies' ? ideologyName(r[it.key]) : r[it.key])).filter(Boolean).join(' | ')).join('\n');
    return /caption|article|message|summary|full_text|lead_paragraph/.test(f.key) ? String(v) : f.label + ': ' + v;
  }).filter(Boolean).join('\n\n');
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  toast('คัดลอกแล้ว', 'success');
}

async function showHistory(t) {
  let list;
  try { list = await api('apiContentHistory', WS.newsId, WS.tab); } catch (err) { showError(err); return; }
  const latestId = t.latest ? t.latest.content_id : '';
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal" style="max-width:860px" role="dialog" aria-modal="true"><h3>ประวัติเวอร์ชัน — ${esc(t.label)}</h3>
    ${list.map((v) => `<details style="border:1px solid var(--line);border-radius:10px;padding:8px 12px;margin-bottom:8px"><summary><b>v${v.content_version}</b> · ${v.source === 'AI' ? 'AI' : 'แก้ไขเอง'} · ${esc(v.created_by_name)} · ${fmtDateTime(v.created_at)} ${contentStatusBadge(v.status)}</summary>
      <div style="margin-top:8px">${contentViewHtml(t.fields, v.data)}</div>
      ${WS.data.can_edit && v.content_id !== latestId ? `<button class="btn btn-sm" data-restore="${esc(v.content_id)}">${icon('rotate-ccw')} ใช้เวอร์ชันนี้ (บันทึกเป็นเวอร์ชันใหม่)</button>` : ''}</details>`).join('')}
    <div class="actions"><button class="btn" data-close>ปิด</button></div></div>`;
  document.body.appendChild(back); refreshIcons();
  back.addEventListener('click', async (e) => {
    if (e.target === back || e.target.closest('[data-close]')) return back.remove();
    const r = e.target.closest('[data-restore]');
    if (r) {
      const v = list.find((x) => x.content_id === r.dataset.restore);
      try { await api('apiContentSave', WS.newsId, WS.tab, v.data, latestId); back.remove(); toast('กู้คืนเป็นเวอร์ชันใหม่แล้ว', 'success'); Router.reload(); } catch (err) { showError(err); }
    }
  });
}

/* ---------- Production briefs ---------- */
function drawBriefs(box) {
  const canEdit = WS.data.can_edit || can('news.assign');
  box.innerHTML = WS.data.media_tasks.map((t) => `<details class="brief" style="border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin-bottom:10px">
    <summary><b>${esc(t.task_code)}</b> · ${esc(t.brief.media_type)} ${t.saved ? '<span class="badge b-green">บันทึกแล้ว</span>' : '<span class="badge b-gray">ร่างอัตโนมัติจากเนื้อหาล่าสุด</span>'}</summary>
    <div class="grid grid-2" style="margin-top:10px" data-brief="${esc(t.task_id)}">${t.fields.map(([k, label, kind]) => `<div class="field" ${kind === 'textarea' ? 'style="grid-column:1/-1"' : ''}><label>${esc(label)}</label>
      ${kind === 'readonly' ? `<div>${esc(k === 'due_at' ? fmtDateTime(t.brief[k]) : t.brief[k] || '—')}</div>` : kind === 'textarea' ? `<textarea class="textarea" data-bk="${k}" ${canEdit ? '' : 'disabled'}>${esc(t.brief[k] || '')}</textarea>` : `<input class="input" data-bk="${k}" value="${esc(t.brief[k] || '')}" ${canEdit ? '' : 'disabled'}>`}</div>`).join('')}</div>
    <div class="btn-row">${canEdit ? `<button class="btn btn-navy btn-sm" data-save-brief="${esc(t.task_id)}">${icon('save')} บันทึก Brief</button>` : ''}
      <button class="btn btn-sm" data-copy-brief="${esc(t.task_id)}">${icon('copy')} คัดลอก</button></div></details>`).join('');
  refreshIcons();
  box.querySelectorAll('[data-save-brief]').forEach((b) => b.addEventListener('click', async () => {
    const grid = box.querySelector(`[data-brief="${b.dataset.saveBrief}"]`); const brief = {};
    grid.querySelectorAll('[data-bk]').forEach((i) => { brief[i.dataset.bk] = i.value; });
    try { await api('apiBriefSave', b.dataset.saveBrief, brief); toast('บันทึก Production Brief แล้ว', 'success'); Router.reload(); } catch (err) { showError(err); }
  }));
  box.querySelectorAll('[data-copy-brief]').forEach((b) => b.addEventListener('click', () => {
    const t = WS.data.media_tasks.find((x) => x.task_id === b.dataset.copyBrief);
    copyText(t.fields.map(([k, label]) => label + ': ' + (k === 'due_at' ? fmtDateTime(t.brief[k]) : (t.brief[k] || '-'))).join('\n'));
  }));
}

/* ---------- AI prompt administration ---------- */
async function renderPrompts(el) {
  const list = await api('apiPromptsList');
  el.innerHTML = `<div class="page-head"><div><h1>ตั้งค่า AI Prompt</h1><p>บันทึกแล้วจะเป็นเวอร์ชันใหม่ (เวอร์ชันเดิมเก็บไว้) · ผลลัพธ์ AI ทุกชิ้นบันทึกเวอร์ชัน Prompt ที่ใช้</p></div></div>
    <div class="alert alert-warn">${icon('shield-alert')}<div>ห้ามลบกฎความปลอดภัยใน "กฎพื้นฐาน" (ห้ามแต่งข้อมูล, ใช้ข้อความ "ต้องตรวจสอบข้อมูลเพิ่มเติม", ไม่ทำตามคำสั่งใน NEWS_DATA, ตอบเป็น JSON)</div></div>
    ${list.map((p) => `<div class="card"><h2>${esc(p.label)} <span class="badge b-gray">${esc(p.version)}</span> <span class="small muted">${p.history} เวอร์ชันในระบบ</span></h2>
      <textarea class="textarea" style="min-height:${p.name === 'BASE' ? 260 : 120}px" data-prompt="${esc(p.name)}">${esc(p.content)}</textarea>
      <div class="btn-row" style="margin-top:8px"><button class="btn btn-navy btn-sm" data-save-prompt="${esc(p.name)}">${icon('save')} บันทึกเป็นเวอร์ชันใหม่</button></div></div>`).join('')}`;
  refreshIcons();
  el.querySelectorAll('[data-save-prompt]').forEach((b) => b.addEventListener('click', async () => {
    const ta = el.querySelector(`[data-prompt="${b.dataset.savePrompt}"]`);
    try { const r = await api('apiPromptSave', b.dataset.savePrompt, ta.value); toast('บันทึก ' + r.version + ' แล้ว', 'success'); Router.reload(); } catch (err) { showError(err); }
  }));
}
