/* app.js — bootstrap, navigation (role-aware), route table. */
'use strict';

function navLink(href, ic, label, extra) { return `<a href="${href}">${icon(ic)}<span>${label}</span>${extra || ''}</a>`; }

function buildNav() {
  const unread = `<span class="badge-count unread-count" style="${App.boot.unread ? '' : 'display:none'}">${App.boot.unread}</span>`;
  let html = `<div class="nav-section">ผู้ส่งข่าว</div>
    ${navLink('#/home', 'layout-dashboard', 'หน้าหลักของฉัน')}
    ${navLink('#/news/new', 'plus-circle', 'ส่งข่าวใหม่')}
    ${navLink('#/my-news', 'newspaper', 'ข่าวของฉัน')}
    ${navLink('#/notifications', 'bell', 'การแจ้งเตือน', unread)}
    ${navLink('#/library', 'images', 'คลังผลงาน')}`;
  if (App.boot.is_staff) {
    html += `<div class="nav-section">งานประชาสัมพันธ์</div>`;
    if (can('dashboard.admin') || can('dashboard.executive')) html += navLink('#/admin', 'bar-chart-3', 'Dashboard');
    if (can('report.export') || can('dashboard.executive')) html += navLink('#/reports', 'file-bar-chart', 'รายงาน');
    if (can('news.receive')) html += navLink('#/admin/inbox', 'inbox', 'News Inbox');
    html += navLink('#/admin/news', 'list', 'ข่าวทั้งหมด / งานของฉัน');
    html += navLink('#/admin/board', 'kanban-square', 'Task Board');
    html += navLink('#/admin/calendar', 'calendar-days', 'PR Calendar');
    if (can('media.upload') || can('news.view_all')) html += navLink('#/media', 'clapperboard', 'งานผลิตสื่อ');
    if (can('review.perform')) html += navLink('#/review', 'search-check', 'Review Center');
    if (can('approval.decide')) html += navLink('#/approval', 'stamp', 'Approval Center');
    if (can('publish.record')) html += navLink('#/publish', 'megaphone', 'Publishing Center');
  }
  if (can('user.manage') || can('settings.manage') || can('audit.view')) {
    html += `<div class="nav-section">ผู้ดูแลระบบ</div>`;
    if (can('user.manage')) html += navLink('#/admin/users', 'users', 'ผู้ใช้งาน');
    if (can('user.manage')) html += navLink('#/admin/permissions', 'shield-check', 'บทบาทและสิทธิ์');
    if (can('settings.manage')) html += navLink('#/admin/reference', 'database', 'ข้อมูลอ้างอิง');
    if (can('settings.manage')) html += navLink('#/admin/settings', 'settings', 'ตั้งค่าระบบ');
    if (can('settings.manage')) html += navLink('#/admin/prompts', 'sparkles', 'AI Prompt');
    if (can('audit.view')) html += navLink('#/admin/audit', 'scroll-text', 'Audit Logs');
  }
  document.getElementById('nav').innerHTML = html;
}

function registerRoutes() {
  const STAFF = ['news.view_all', 'news.view_assigned'];
  Router.add(/^#\/home$/, 'หน้าหลักของฉัน', renderHome);
  Router.add(/^#\/news\/new$/, 'ส่งข่าวประชาสัมพันธ์ใหม่', (el) => renderNewsForm(el, []), { perm: ['news.create'] });
  Router.add(/^#\/news\/edit\/([\w-]+)$/, 'แก้ไขข่าว', renderNewsForm, { perm: ['news.create'] });
  Router.add(/^#\/news\/([\w-]+)\/content$/, 'AI Workspace', renderWorkspace, { perm: STAFF });
  Router.add(/^#\/news\/([\w-]+)$/, 'รายละเอียดข่าว', renderNewsDetail);
  Router.add(/^#\/my-news(\?.*)?$/, 'ข่าวของฉัน', renderMyNews);
  Router.add(/^#\/notifications$/, 'การแจ้งเตือน', renderNotifications);
  Router.add(/^#\/admin$/, 'Dashboard', renderAdminDashboard, { perm: ['dashboard.admin', 'dashboard.executive'] });
  Router.add(/^#\/admin\/inbox$/, 'News Inbox', (el) => renderInbox(el, [], 'inbox'), { perm: ['news.receive'] });
  Router.add(/^#\/admin\/news$/, 'ข่าวทั้งหมด', (el) => renderInbox(el, [], 'all'), { perm: STAFF });
  Router.add(/^#\/admin\/board$/, 'Task Board', renderBoard, { perm: STAFF });
  Router.add(/^#\/admin\/calendar$/, 'PR Calendar', renderCalendar, { perm: STAFF });
  Router.add(/^#\/admin\/users$/, 'ผู้ใช้งาน', renderUsers, { perm: ['user.manage'] });
  Router.add(/^#\/admin\/settings$/, 'ตั้งค่าระบบ', renderSettings, { perm: ['settings.manage'] });
  Router.add(/^#\/admin\/audit$/, 'Audit Logs', renderAudit, { perm: ['audit.view'] });
  Router.add(/^#\/admin\/prompts$/, 'AI Prompt', renderPrompts, { perm: ['settings.manage'] });
  Router.add(/^#\/media$/, 'งานผลิตสื่อ', renderMediaTasks, { perm: ['media.upload', 'news.view_all'] });
  Router.add(/^#\/media\/task\/([\w-]+)$/, 'งานผลิตสื่อ', renderMediaTask, { perm: STAFF });
  Router.add(/^#\/review$/, 'Review Center', renderReviewQueue, { perm: ['review.perform'] });
  Router.add(/^#\/review\/([\w-]+)$/, 'ตรวจสอบ', renderReview, { perm: STAFF });
  Router.add(/^#\/approval$/, 'Approval Center', renderApprovalQueue, { perm: ['approval.decide'] });
  Router.add(/^#\/approval\/([\w-]+)$/, 'พิจารณาอนุมัติ', renderApproval, { perm: STAFF });
  Router.add(/^#\/publish$/, 'Publishing Center', renderPublishQueue, { perm: ['publish.record'] });
  Router.add(/^#\/publish\/([\w-]+)$/, 'เผยแพร่', renderPublish, { perm: STAFF });
  Router.add(/^#\/library$/, 'คลังผลงาน', renderLibrary);
  Router.add(/^#\/reports$/, 'รายงาน', renderReports, { perm: ['report.export', 'dashboard.executive'] });
  Router.add(/^#\/admin\/reference(\?.*)?$/, 'ข้อมูลอ้างอิง', renderRefData, { perm: ['settings.manage'] });
  Router.add(/^#\/admin\/permissions$/, 'บทบาทและสิทธิ์', renderPermissions, { perm: ['user.manage'] });
}

let started = false;
async function start() {
  if (started) return;
  // GitHub Pages mode: sign in with Google first (the server verifies the token on every call).
  if (isPagesMode() && !PRAuth.token()) { PRAuth.showLogin('', start); return; }
  try {
    const boot = await api('apiBootstrap');
    const lookups = await api('apiLookups');
    App.boot = boot; App.lookups = lookups;
  } catch (err) {
    if (isPagesMode() && /^AUTH_/.test(err.code || '')) {
      PRAuth.clear();
      PRAuth.showLogin(err.code === 'AUTH_TOKEN' ? '' : err.message + ' — กรุณาเลือกบัญชีของโรงเรียน', start);
      return;
    }
    document.getElementById('view').innerHTML = errorState(err); refreshIcons(); return;
  }
  started = true;
  if (isPagesMode()) {
    const chip = document.querySelector('.user-chip');
    const out = document.createElement('button');
    out.className = 'btn btn-sm btn-ghost'; out.title = 'ออกจากระบบ'; out.setAttribute('aria-label', 'ออกจากระบบ');
    out.innerHTML = icon('log-out'); out.addEventListener('click', () => PRAuth.signOut());
    chip.appendChild(out);
  }
  const u = App.boot.user;
  document.getElementById('userName').textContent = u.full_name || u.email;
  document.getElementById('userRole').textContent = u.roles_th.filter((r, i) => u.roles[i] !== 'USER').join(', ') || 'ครูและบุคลากร';
  document.getElementById('avatar').textContent = (u.full_name || u.email || '?').trim().charAt(0);
  if (App.boot.app.env !== 'production') document.getElementById('envBadge').textContent = App.boot.app.env.toUpperCase();
  buildNav(); registerRoutes();
  document.querySelector('.menu-btn').addEventListener('click', () => document.querySelector('.sidebar').classList.toggle('open'));
  window.addEventListener('hashchange', () => Router.resolve());
  window.addEventListener('beforeunload', (e) => { if ((F && F.dirty) || wsDirty()) { e.preventDefault(); e.returnValue = ''; } });
  // Poll unread count every 2 minutes while the tab is visible.
  setInterval(async () => {
    if (document.hidden) return;
    try { const p = await api('apiListNotifications', { page: 1, pageSize: 1, unreadOnly: true }); updateUnread(0, p.unread); } catch (e) { /* ignore */ }
  }, 120000);
  Router.resolve();
}

document.addEventListener('DOMContentLoaded', start);
