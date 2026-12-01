/**
 * ui-seed.js — fictional TEST fixtures for the local UI harness only. No real people or student data.
 * Never loaded by the deployed web app.
 */
function seedUiFixtures() {
  freshSystem();
  var people = [
    ['teacher@school.ac.th', 'ครูทดสอบ หนึ่ง', [], 'ครู (USER)'],
    ['coord@school.ac.th', 'เจ้าหน้าที่ประสานงาน ทดสอบ', ['PR_COORDINATOR'], 'ฝ่ายประสานงาน'],
    ['editor@school.ac.th', 'ผู้เขียนข่าว ทดสอบ', ['CONTENT_EDITOR'], 'ฝ่ายคิดรายละเอียดข่าว'],
    ['reviewer@school.ac.th', 'ผู้ตรวจสอบ ทดสอบ', ['REVIEWER'], 'ฝ่ายตรวจสอบ'],
    ['approver@school.ac.th', 'ผู้อนุมัติ ทดสอบ', ['APPROVER'], 'ผู้อนุมัติ'],
    ['creator@school.ac.th', 'ผู้ผลิตสื่อ ทดสอบ', ['MEDIA_CREATOR'], 'ฝ่ายผลิตสื่อ'],
    ['publisher@school.ac.th', 'ผู้เผยแพร่ ทดสอบ', ['PUBLISHER'], 'ฝ่ายเผยแพร่']
  ];
  people.forEach(function (p) { createUser(p[0], p[1], p[2]); });
  // Two submitted test items so lists, board and dashboard have something to show.
  var u = as('teacher@school.ac.th');
  var plat = Repo_all_('PLATFORMS').slice(0, 2).map(function (p) { return p.platform_id; });
  var media = Repo_all_('MEDIA_TYPES').slice(1, 3).map(function (m) { return { media_type_id: m.media_type_id }; });
  var d1 = News_saveDraft_(u, validDraft({ platforms: plat, media: media }));
  News_submit_(as('teacher@school.ac.th'), d1.news_id, d1.row_version, Utilities.getUuid());
  var p2 = validDraft(); p2.request.title = 'การแข่งขันโครงงานวิทยาศาสตร์ (ข้อมูลทดสอบ)'; p2.request.category_id = categoryId('AWARD');
  var d2 = News_saveDraft_(as('teacher@school.ac.th'), p2);
  News_submit_(as('teacher@school.ac.th'), d2.news_id, d2.row_version, Utilities.getUuid());
  News_transition_(as('coord@school.ac.th'), d2.news_id, 'NEED_INFO', 'กรุณาระบุชื่อผู้ได้รับรางวัลและแนบเกียรติบัตร');
  // Third item: in CONTENT_PROCESSING with the editor assigned, for the AI Workspace.
  var p3 = validDraft({ media: media, platforms: plat }); p3.request.title = 'อบรมเชิงปฏิบัติการปัญญาประดิษฐ์ (ข้อมูลทดสอบ)';
  var d3 = News_saveDraft_(as('teacher@school.ac.th'), p3);
  News_submit_(as('teacher@school.ac.th'), d3.news_id, d3.row_version, Utilities.getUuid());
  News_transition_(as('coord@school.ac.th'), d3.news_id, 'RECEIVED', '');
  var editorId = Repo_first_('USERS', { email: 'editor@school.ac.th' }).user_id;
  var reviewerId = Repo_first_('USERS', { email: 'reviewer@school.ac.th' }).user_id;
  Assignment_assign_(as('coord@school.ac.th'), { news_id: d3.news_id, role: 'CONTENT_EDITOR', assignee_id: editorId });
  Assignment_assign_(as('coord@school.ac.th'), { news_id: d3.news_id, role: 'REVIEWER', assignee_id: reviewerId });
  News_transition_(as('coord@school.ac.th'), d3.news_id, 'ASSIGNED', '');
  News_transition_(as('editor@school.ac.th'), d3.news_id, 'CONTENT_PROCESSING', '');

  // Fourth item: content approved, media in production with a creator and a publisher assigned (Phase 5 screens).
  var p4 = validDraft({ media: [media[0]], platforms: plat }); p4.request.title = 'นิทรรศการโครงงานวิทยาศาสตร์ (ข้อมูลทดสอบ)';
  var d4 = News_saveDraft_(as('teacher@school.ac.th'), p4);
  News_submit_(as('teacher@school.ac.th'), d4.news_id, d4.row_version, Utilities.getUuid());
  News_transition_(as('coord@school.ac.th'), d4.news_id, 'RECEIVED', '');
  var who = function (e) { return Repo_first_('USERS', { email: e }).user_id; };
  var t4 = Repo_first_('MEDIA_TASKS', { news_id: d4.news_id });
  Assignment_assign_(as('coord@school.ac.th'), { news_id: d4.news_id, role: 'CONTENT_EDITOR', assignee_id: editorId });
  Assignment_assign_(as('coord@school.ac.th'), { news_id: d4.news_id, role: 'REVIEWER', assignee_id: reviewerId });
  Assignment_assign_(as('coord@school.ac.th'), { news_id: d4.news_id, role: 'PUBLISHER', assignee_id: who('publisher@school.ac.th') });
  Assignment_assign_(as('coord@school.ac.th'), { news_id: d4.news_id, role: 'MEDIA_CREATOR', assignee_id: who('creator@school.ac.th'), task_id: t4.task_id });
  News_transition_(as('coord@school.ac.th'), d4.news_id, 'ASSIGNED', '');
  News_transition_(as('editor@school.ac.th'), d4.news_id, 'CONTENT_PROCESSING', '');
  Content_save_(as('editor@school.ac.th'), d4.news_id, 'FULL_CONTENT', { headline: 'นิทรรศการโครงงาน (ทดสอบ)', key_message: 'นักเรียนนำเสนอโครงงาน', lead_paragraph: 'ย่อหน้าเปิดข่าวทดสอบ', hashtags: [] });
  Content_save_(as('editor@school.ac.th'), d4.news_id, 'FACEBOOK', { opening: 'ประโยคเปิดทดสอบ', caption: 'Caption Facebook ทดสอบ', hashtags: [] });
  Content_submitForReview_(as('editor@school.ac.th'), d4.news_id);
  Review_submitContent_(as('reviewer@school.ac.th'), d4.news_id, { checklist: REVIEW_CHECKLIST.map(function (c) { return { code: c[0], result: 'PASS' }; }) });
  News_transition_(as('coord@school.ac.th'), d4.news_id, 'MEDIA_PRODUCTION', '');

  // FAKE AI provider (local harness only): answers with schema-shaped placeholder text, never a real API.
  MOCK.props.AI_PROVIDER = 'gemini'; MOCK.props.AI_MODEL = 'fake-local-model'; MOCK.props.GEMINI_API_KEY = 'not-a-real-key';
  Settings_update_(as(OWNER), 'ai_enabled', 'true');
  MOCK.fetchHandler = function (req) {
    var sys = req.payload.systemInstruction.parts[0].text;
    var type = Object.keys(CONTENT_TYPES).filter(function (t) { return sys.indexOf('งาน: ' + CONTENT_TYPES[t].label + '\n') >= 0; })[0];
    var o = {};
    CONTENT_TYPES[type].fields.forEach(function (f) {
      if (f.kind === 'list') { o[f.key] = []; for (var i = 0; i < Math.max(f.min || 2, 2) && i < (f.max || 5); i++) o[f.key].push('[AI จำลอง] ' + f.label + ' ' + (i + 1)); }
      else if (f.kind === 'objlist') { var it = {}; f.items.forEach(function (x) { it[x.key] = x.kind === 'number' ? 3 : '[AI จำลอง] ' + x.label; }); o[f.key] = [it]; }
      else o[f.key] = '[AI จำลอง] ' + f.label + (f.key === 'details' ? ' — ' + NEEDS_CHECK : '');
    });
    return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] } };
  };
  return people.map(function (p) { return { email: p[0], label: p[3] }; }).concat([{ email: OWNER, label: 'SUPER_ADMIN' }]);
}
