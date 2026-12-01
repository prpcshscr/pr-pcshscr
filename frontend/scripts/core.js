/* core.js — API wrapper, escaping, formatting, UI primitives, router. No data is stored in localStorage. */
'use strict';

const App = { boot: null, lookups: null, routes: [], current: null };

/** True when the app is hosted outside Apps Script (GitHub Pages) and talks to the Web App JSON API. */
function isPagesMode() { return !!(window.PR_CONFIG && window.PR_CONFIG.apiUrl); }

/**
 * Google sign-in for GitHub Pages mode (Google Identity Services). The ID token is kept in sessionStorage
 * only (cleared when the tab closes) and verified by the server on every request; it is never trusted here.
 */
const PRAuth = {
  KEY: 'pr_idt',
  token() {
    try {
      const raw = JSON.parse(sessionStorage.getItem(this.KEY) || 'null');
      return raw && raw.exp * 1000 > Date.now() + 60000 ? raw.token : null;
    } catch (e) { return null; }
  },
  set(token) {
    let exp = 0;
    try { exp = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp; } catch (e) { exp = Math.floor(Date.now() / 1000) + 3000; }
    sessionStorage.setItem(this.KEY, JSON.stringify({ token, exp }));
  },
  clear() { sessionStorage.removeItem(this.KEY); },
  signOut() {
    this.clear();
    if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    location.hash = ''; location.reload();
  },
  /** Full-screen sign-in. onSignedIn() runs after a credential is received. */
  showLogin(message, onSignedIn) {
    const cfg = window.PR_CONFIG || {};
    let box = document.getElementById('prLogin');
    if (!box) { box = document.createElement('div'); box.id = 'prLogin'; document.body.appendChild(box); }
    box.className = 'login-overlay';
    box.innerHTML = `<div class="card login-card"><div class="brand-title" style="font-size:28px;color:var(--navy)">PR-<span style="color:var(--orange)">PCSHSCR</span></div>
      <p style="margin:4px 0 0;font-weight:600">Smart Public Relations Management System</p>
      <p class="muted" style="margin:4px 0 20px">โรงเรียนวิทยาศาสตร์จุฬาภรณราชวิทยาลัย เชียงราย</p>
      ${message ? `<div class="alert alert-warn" role="alert">${esc(message)}</div>` : ''}
      ${cfg.googleClientId ? '<div id="gsiButton" style="display:flex;justify-content:center;min-height:44px"></div>'
        : '<div class="alert alert-error">ผู้ดูแลระบบยังไม่ได้ตั้งค่า Google Client ID (app/config.js)</div>'}
      <p class="small muted" style="margin-top:16px">เข้าสู่ระบบด้วยบัญชี Google ของโรงเรียนที่ได้รับอนุญาตเท่านั้น</p></div>`;
    if (!cfg.googleClientId) return;
    const init = () => {
      if (!(window.google && google.accounts && google.accounts.id)) { setTimeout(init, 200); return; }
      google.accounts.id.initialize({
        client_id: cfg.googleClientId,
        auto_select: true,
        hd: cfg.hostedDomain || undefined,
        callback: (resp) => { PRAuth.set(resp.credential); box.remove(); onSignedIn(); }
      });
      google.accounts.id.renderButton(document.getElementById('gsiButton'), { theme: 'filled_blue', size: 'large', text: 'signin_with', locale: 'th' });
      google.accounts.id.prompt();
    };
    init();
  }
};

/** Pages mode transport: POST to the Apps Script Web App (text/plain → no CORS preflight). */
async function apiFetch(name, args) {
  const token = PRAuth.token();
  if (!token) throw { code: 'AUTH_TOKEN', message: 'กรุณาเข้าสู่ระบบด้วยบัญชี Google อีกครั้ง' };
  let res;
  try {
    res = await fetch(window.PR_CONFIG.apiUrl, { method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn: name, args, idToken: token }) });
  } catch (e) { throw { code: 'NETWORK', message: 'การเชื่อมต่อขัดข้อง กรุณาลองใหม่' }; }
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (data && data.ok) return data.data;
  const err = (data && data.error) || { code: 'INTERNAL', message: 'เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง (ตรวจสอบการ Deploy Web App)' };
  if (err.code === 'AUTH_TOKEN') { PRAuth.clear(); PRAuth.showLogin(err.message, () => location.reload()); }
  throw err;
}

/** Promise wrapper around google.script.run (or the JSON API in Pages mode). Server returns {ok, data} | {ok:false, error}. */
function api(name, ...args) {
  if (isPagesMode()) return apiFetch(name, args);
  return new Promise((resolve, reject) => {
    if (!window.google || !google.script) { reject({ code: 'OFFLINE', message: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้' }); return; }
    google.script.run
      .withSuccessHandler((res) => {
        if (res && res.ok) resolve(res.data);
        else reject((res && res.error) || { code: 'INTERNAL', message: 'เกิดข้อผิดพลาด' });
      })
      .withFailureHandler((err) => reject({ code: 'NETWORK', message: 'การเชื่อมต่อขัดข้อง กรุณาลองใหม่', details: String(err && err.message || '') }))
      [name](...args);
  });
}

/** HTML-escape every dynamic value before inserting into markup (XSS prevention). */
function esc(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function uuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15); return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

const TZ = 'Asia/Bangkok';
function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso); if (isNaN(d)) return '-';
  return d.toLocaleDateString('th-TH', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso); if (isNaN(d)) return '-';
  return d.toLocaleString('th-TH', { timeZone: TZ, day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}
/** ISO -> 'YYYY-MM-DD' in Bangkok for <input type=date>. */
function toDateInput(iso) {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 7 * 3600000);
  return isNaN(d) ? '' : d.toISOString().substring(0, 10);
}
function toDateTimeInput(iso) {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 7 * 3600000);
  return isNaN(d) ? '' : d.toISOString().substring(0, 16);
}
/** 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm' (Bangkok) -> ISO UTC. */
function fromLocalInput(v) {
  if (!v) return '';
  const s = v.length === 10 ? v + 'T00:00:00+07:00' : v + ':00+07:00';
  const d = new Date(s); return isNaN(d) ? '' : d.toISOString();
}

const STATUS_COLOR = {
  DRAFT: 'b-gray', SUBMITTED: 'b-blue', RECEIVED: 'b-blue', NEED_INFO: 'b-orange', ASSIGNED: 'b-blue',
  CONTENT_PROCESSING: 'b-blue', CONTENT_REVIEW: 'b-blue', CONTENT_REVISION: 'b-orange', CONTENT_APPROVED: 'b-blue',
  MEDIA_PRODUCTION: 'b-yellow', MEDIA_REVIEW: 'b-yellow', MEDIA_REVISION: 'b-orange', PENDING_APPROVAL: 'b-navy',
  APPROVED: 'b-green', SCHEDULED: 'b-green', PARTIALLY_PUBLISHED: 'b-green', PUBLISHED: 'b-green', COMPLETED: 'b-green',
  REJECTED: 'b-red', CANCELLED: 'b-gray'
};
const PRIORITY_COLOR = { CRITICAL: 'b-red', HIGH: 'b-orange', NORMAL: 'b-blue', LOW: 'b-gray' };
const SLA_BADGE = { OVERDUE: ['b-red', 'เกินกำหนด'], DUE_SOON: ['b-orange', 'ใกล้ครบกำหนด'], PAUSED: ['b-gray', 'พักการนับ SLA'] };

function statusBadge(code, label) {
  const name = label || (App.lookups ? (App.lookups.statuses.find((s) => s.id === code) || {}).name : code);
  return `<span class="badge ${STATUS_COLOR[code] || 'b-gray'}">${esc(name || code)}</span>`;
}
function priorityBadge(code) {
  const p = App.lookups && App.lookups.priorities.find((x) => x.id === code);
  return code ? `<span class="badge ${PRIORITY_COLOR[code] || 'b-gray'}">${esc(p ? p.name : code)}</span>` : '';
}
function slaBadge(state) {
  const b = SLA_BADGE[state]; return b ? `<span class="badge ${b[0]}">${b[1]}</span>` : '';
}
function icon(name, cls) { return `<i data-lucide="${esc(name)}" class="${esc(cls || '')}"></i>`; }
function refreshIcons() { if (window.lucide) lucide.createIcons(); }

/* ---------- Toast / modal ---------- */
function toast(message, type) {
  let wrap = document.querySelector('.toast-wrap');
  if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; wrap.setAttribute('aria-live', 'polite'); document.body.appendChild(wrap); }
  const el = document.createElement('div');
  el.className = 'toast ' + (type || '');
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `${icon(type === 'error' ? 'alert-circle' : type === 'success' ? 'check-circle-2' : 'info')}<div>${esc(message)}</div>`;
  wrap.appendChild(el); refreshIcons();
  setTimeout(() => el.remove(), type === 'error' ? 7000 : 4000);
}
function showError(err) {
  const msg = (err && err.message) || 'เกิดข้อผิดพลาด';
  toast(msg, 'error');
  if (err && err.code === 'CONFLICT') setTimeout(() => Router.reload(), 800);
}

/**
 * Modal dialog. opts: { title, body (html), okText, cancelText, danger, onOk: async (root) => bool|void }
 * Returns a promise resolved with true (ok) / false (cancel).
 */
function modal(opts) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mtitle">
      <h3 id="mtitle">${esc(opts.title || '')}</h3>
      <div class="mbody">${opts.body || ''}</div>
      <div class="actions">
        ${opts.cancelText === false ? '' : `<button class="btn" data-act="cancel">${esc(opts.cancelText || 'ยกเลิก')}</button>`}
        <button class="btn ${opts.danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${esc(opts.okText || 'ตกลง')}</button>
      </div></div>`;
    document.body.appendChild(back); refreshIcons();
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]');
      if (e.target === back) return close(false);
      if (!act) return;
      if (act.dataset.act === 'cancel') return close(false);
      if (opts.onOk) {
        act.disabled = true;
        try { const r = await opts.onOk(back); if (r === false) { act.disabled = false; return; } }
        catch (err) { showError(err); act.disabled = false; return; }
      }
      close(true);
    });
    const first = back.querySelector('input, textarea, select, [data-act="ok"]'); if (first) first.focus();
  });
}
function confirmDialog(title, text, okText, danger) {
  return modal({ title, body: `<p>${esc(text)}</p>`, okText: okText || 'ยืนยัน', danger });
}
/** Ask for a remark (required when `required`). Resolves to string or null. */
function promptRemark(title, label, required) {
  let value = null;
  return modal({
    title, okText: 'ยืนยัน',
    body: `<div class="field"><label for="rmk">${esc(label || 'หมายเหตุ')} ${required ? '<span class="req">*</span>' : ''}</label>
      <textarea id="rmk" class="textarea" maxlength="2000"></textarea></div>`,
    onOk: (root) => {
      const v = root.querySelector('#rmk').value.trim();
      if (required && !v) { root.querySelector('#rmk').classList.add('invalid'); toast('กรุณาระบุเหตุผล', 'error'); return false; }
      value = v; return true;
    }
  }).then((ok) => (ok ? value : null));
}

function skeleton(lines) { return Array.from({ length: lines || 4 }, () => '<div class="skeleton"></div>').join(''); }
function emptyState(text, iconName) { return `<div class="empty">${icon(iconName || 'inbox')}<div>${esc(text)}</div></div>`; }
function errorState(err) {
  return `<div class="alert alert-error">${icon('alert-triangle')}<div>${esc((err && err.message) || 'ไม่สามารถโหลดข้อมูลได้')}
    <div><button class="btn btn-sm" onclick="Router.reload()">ลองใหม่</button></div></div></div>`;
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

function downloadText(fileName, mime, content) {
  const blob = new Blob([content], { type: mime + ';charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function downloadBase64(fileName, mime, b64) {
  const bin = atob(b64); const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([arr], { type: mime })); a.download = fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function can(perm) { return App.boot && App.boot.permissions.indexOf(perm) >= 0; }
function hasRole(r) { return App.boot && App.boot.user.roles.indexOf(r) >= 0; }

/* ---------- Pagination helper ---------- */
function pagerHtml(page) {
  return `<div class="pager"><div>ทั้งหมด ${page.total} รายการ · หน้า ${page.page}/${page.totalPages}</div>
    <div class="btn-row"><button class="btn btn-sm" data-page="${page.page - 1}" ${page.page <= 1 ? 'disabled' : ''}>${icon('chevron-left')} ก่อนหน้า</button>
    <button class="btn btn-sm" data-page="${page.page + 1}" ${page.page >= page.totalPages ? 'disabled' : ''}>ถัดไป ${icon('chevron-right')}</button></div></div>`;
}

/* ---------- Router (hash based) ---------- */
const Router = {
  add(pattern, title, render, opts) { App.routes.push(Object.assign({ pattern, title, render }, opts || {})); },
  go(hash) { if (location.hash === hash) this.reload(); else location.hash = hash; },
  reload() { this.resolve(); },
  async resolve() {
    const hash = location.hash || (App.boot && App.boot.is_staff && can('dashboard.admin') ? '#/admin' : '#/home');
    for (const r of App.routes) {
      const m = hash.match(r.pattern);
      if (!m) continue;
      if (r.perm && !r.perm.some((p) => can(p))) { renderForbidden(); return; }
      App.current = r;
      setActiveNav(hash);
      document.getElementById('crumb').innerHTML = `${esc(App.boot.app.name)} / <b>${esc(r.title)}</b>`;
      const el = document.getElementById('view');
      el.innerHTML = skeleton(6);
      window.scrollTo(0, 0);
      document.querySelector('.sidebar').classList.remove('open');
      try { await r.render(el, m.slice(1)); } catch (err) { el.innerHTML = errorState(err); }
      refreshIcons();
      return;
    }
    document.getElementById('view').innerHTML = emptyState('ไม่พบหน้าที่ต้องการ', 'search-x'); refreshIcons();
  }
};
function renderForbidden() { document.getElementById('view').innerHTML = `<div class="alert alert-error">${icon('lock')} คุณไม่มีสิทธิ์เข้าถึงหน้านี้</div>`; refreshIcons(); }
function setActiveNav(hash) {
  document.querySelectorAll('.nav a').forEach((a) => {
    const h = a.getAttribute('href');
    a.classList.toggle('active', hash === h || (h !== '#/home' && h !== '#/admin' && hash.indexOf(h) === 0));
  });
}
