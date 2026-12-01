/**
 * ui-crawl.js — automated UI check run inside tests/ui-harness.html (local only).
 * 1. Seeds hostile (XSS) content through the real services.
 * 2. Opens every page as each role at the given widths.
 * 3. Reports: horizontal overflow, error states, empty pages, and whether any injected script ran (parent.__xss).
 * Usage (browser console on ui-harness.html):  await runUiCrawl([1280, 768, 375])
 */
/* eslint-disable no-unused-vars */
async function runUiCrawl(widths) {
  const until = async (cond) => { for (let i = 0; i < 400000; i++) { const v = cond(); if (v) return v; await new Promise((r) => nextTick(r)); } throw new Error('timeout'); };
  // The crawl is faster than a human; lift the per-minute limit for this local run only.
  Settings_update_(as(OWNER), 'rate_limit_per_minute', '100000');

  const X = '<img src=x onerror="parent.__xss=(parent.__xss||0)+1">';
  const p = validDraft();
  p.request.title = X + 'หัวข้อทดสอบ XSS';
  p.request.short_title = '<svg onload="parent.__xss=1">';
  p.detail.activity_description = '<script>parent.__xss=1<\/script>' + X;
  p.detail.organizer = '"><img src=x onerror=parent.__xss=1>';
  p.detail.responsible_teachers_json = [{ name: X, position: '<b onmouseover=parent.__xss=1>x</b>' }];
  const d = News_saveDraft_(as('teacher@school.ac.th'), p);
  const r = News_submit_(as('teacher@school.ac.th'), d.news_id, d.row_version, Utilities.getUuid());
  News_transition_(as('coord@school.ac.th'), r.news_id, 'RECEIVED', '');
  News_addComment_(as('coord@school.ac.th'), r.news_id, X + ' ความคิดเห็น', 'PUBLIC');
  News_transition_(as('coord@school.ac.th'), r.news_id, 'NEED_INFO', X + ' ขอข้อมูล');
  const nid = r.news_id;
  const task = Repo_all_('MEDIA_TASKS').find((t) => t.assignee_id) || Repo_all_('MEDIA_TASKS')[0];
  const n4 = Repo_all_('NEWS_REQUESTS').find((n) => /00004/.test(n.news_code));
  const processing = Repo_all_('NEWS_REQUESTS').find((n) => n.status === 'CONTENT_PROCESSING');
  const plan = {
    'teacher@school.ac.th': ['#/home', '#/news/new', '#/my-news', '#/news/' + nid, '#/news/edit/' + nid, '#/notifications', '#/library'],
    'coord@school.ac.th': ['#/admin', '#/admin/inbox', '#/admin/news', '#/news/' + nid, '#/admin/board', '#/admin/calendar', '#/reports', '#/media'],
    'editor@school.ac.th': ['#/news/' + processing.news_id + '/content'],
    'creator@school.ac.th': ['#/media', '#/media/task/' + task.task_id],
    'reviewer@school.ac.th': ['#/review', '#/review/' + n4.news_id],
    'approver@school.ac.th': ['#/approval'],
    'publisher@school.ac.th': ['#/publish'],
    'owner@school.ac.th': ['#/admin/users', '#/admin/permissions', '#/admin/reference?t=SLA_SETTINGS', '#/admin/settings', '#/admin/prompts', '#/admin/audit']
  };
  const sel = document.getElementById('who'), frame = document.getElementById('app');
  window.__xss = 0;
  const results = [];
  for (const width of widths) {
    frame.style.width = width + 'px';
    for (const who of Object.keys(plan)) {
      try { frame.contentWindow.__stale = true; } catch (e) { /* first load */ }
      sel.value = who; sel.onchange();
      const w = await until(() => {
        const cw = frame.contentWindow;
        if (!cw || cw.__stale || !cw.document) return null;
        const nav = cw.document.getElementById('nav'), un = cw.document.getElementById('userName');
        return nav && nav.children.length && un && un.textContent ? cw : null;
      });
      for (const route of plan[who]) {
        w.location.hash = route;
        await w.eval('Router.resolve()');
        for (let i = 0; i < 60; i++) await new Promise((res) => nextTick(res));
        const doc = w.document, err = doc.querySelector('#view .alert-error');
        const offenders = [];
        doc.querySelectorAll('#view *, .topbar *').forEach((el) => {
          const b = el.getBoundingClientRect();
          if (b.right > w.innerWidth + 1 && b.width > 0 && !el.closest('.table-wrap, .kanban, .tabs, .stepper')) offenders.push(el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0]);
        });
        results.push({ width, who: who.split('@')[0], route: route.replace(/[0-9a-f-]{36}/, ':id'),
          overflow: doc.documentElement.scrollWidth - w.innerWidth, offenders: offenders.slice(0, 3),
          error: err ? err.innerText.slice(0, 80) : '', textLength: doc.getElementById('view').innerText.length });
      }
    }
  }
  frame.style.width = '';
  return {
    pages: results.length,
    xss_executed: window.__xss || 0,
    problems: results.filter((x) => x.overflow > 1 || x.error || x.textLength < 30),
    results
  };
}
