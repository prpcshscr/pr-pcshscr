/**
 * Validation.gs — server-side 5W1H completeness scoring and input validation.
 * The completeness score is deterministic (rule-based). AI never decides the score.
 */

/**
 * Field rules per 5W1H dimension.
 * when(kind, newsType, data) -> true if the field is required for this news.
 * kind: EVENT | AWARD | ANNOUNCEMENT ; newsType: ADVANCE | POST_EVENT
 */
var W5H1_RULES = {
  WHO: [
    { f: 'organizer', label: 'หน่วยงานผู้จัด' },
    { f: 'responsible_teachers_json', label: 'ครูผู้รับผิดชอบ', type: 'list' },
    { f: 'target_group', label: 'กลุ่มเป้าหมาย' },
    { f: 'participant_count', label: 'จำนวนผู้เข้าร่วม', when: function (k, t) { return t === 'POST_EVENT' && k !== 'ANNOUNCEMENT'; } },
    { f: 'award_recipients', label: 'ผู้ได้รับรางวัล', when: function (k) { return k === 'AWARD'; } },
    { f: 'verifier', label: 'ผู้รับรองความถูกต้องของข้อมูล' }
  ],
  WHAT: [
    { f: 'title', label: 'ชื่อกิจกรรมอย่างเป็นทางการ' },
    { f: 'activity_description', label: 'รายละเอียดกิจกรรม' },
    { f: 'key_topics', label: 'หัวข้อสำคัญ', when: function (k) { return k !== 'AWARD'; } },
    { f: 'competition_name', label: 'ชื่อการแข่งขัน', when: function (k) { return k === 'AWARD'; } },
    { f: 'awards', label: 'รางวัลที่ได้รับ', when: function (k) { return k === 'AWARD'; } },
    { f: 'achievements', label: 'ผลงานหรือความสำเร็จ', when: function (k, t) { return t === 'POST_EVENT' && k === 'EVENT'; } }
  ],
  WHEN: [
    { f: 'event_start_at', label: 'วันที่เริ่มกิจกรรม' },
    { f: 'event_end_at', label: 'วันที่สิ้นสุดกิจกรรม' },
    { f: 'event_start_time', label: 'เวลาเริ่มต้น', when: function (k) { return k !== 'AWARD'; } },
    { f: 'award_announced_at', label: 'วันที่ประกาศผลหรือมอบรางวัล', when: function (k) { return k === 'AWARD'; } }
  ],
  WHERE: [
    { f: 'event_mode', label: 'รูปแบบ On-site / Online / Hybrid' },
    { f: 'venue', label: 'สถานที่', when: function (k, t, d) { return d.event_mode !== 'ONLINE'; } },
    { f: 'province', label: 'จังหวัด', when: function (k, t, d) { return d.event_mode !== 'ONLINE'; } },
    { f: 'online_url', label: 'ลิงก์กิจกรรมออนไลน์', when: function (k, t, d) { return d.event_mode === 'ONLINE' || d.event_mode === 'HYBRID'; } }
  ],
  WHY: [
    { f: 'background', label: 'ที่มาและความสำคัญ', when: function (k) { return k !== 'AWARD'; } },
    { f: 'objectives', label: 'วัตถุประสงค์', when: function (k) { return k !== 'AWARD'; } },
    { f: 'benefits', label: 'ประโยชน์ที่คาดว่าจะได้รับ' }
  ],
  HOW: [
    { f: 'activity_process', label: 'รูปแบบหรือขั้นตอนการดำเนินกิจกรรม', when: function (k) { return k !== 'ANNOUNCEMENT'; } },
    { f: 'outcomes', label: 'ผลลัพธ์ที่เกิดขึ้น', when: function (k, t) { return t === 'POST_EVENT'; } },
    { f: 'award_evidence', label: 'หลักฐานการได้รับรางวัล', when: function (k) { return k === 'AWARD'; } }
  ]
};

function Validation_isFilled_(value, type) {
  if (type === 'list') {
    var arr = parseJson_(value, []);
    return Array.isArray(arr) && arr.filter(function (x) { return x && (x.name || String(x).trim()); }).length > 0;
  }
  return value !== undefined && value !== null && String(value).trim() !== '';
}

/**
 * Compute 5W1H completeness.
 * data: merged NEWS_REQUESTS + NEWS_DETAILS fields. kind: category kind. newsType: ADVANCE | POST_EVENT.
 */
function Validation_completeness_(data, kind, newsType) {
  var k = kind || 'EVENT';
  var t = newsType || 'POST_EVENT';
  var dims = {};
  var totalReq = 0, totalFilled = 0;
  var missing = [];
  Object.keys(W5H1_RULES).forEach(function (dim) {
    var req = 0, filled = 0;
    W5H1_RULES[dim].forEach(function (rule) {
      if (rule.when && !rule.when(k, t, data)) return;
      req++;
      if (Validation_isFilled_(data[rule.f], rule.type)) filled++;
      else missing.push({ dimension: dim, field: rule.f, label: rule.label });
    });
    dims[dim] = req ? Math.round((filled / req) * 100) : 100;
    totalReq += req; totalFilled += filled;
  });
  var score = totalReq ? Math.round((totalFilled / totalReq) * 100) : 100;
  return {
    score: score,
    dimensions: dims,
    missing: missing,
    toConfirm: Validation_toConfirm_(data),
    level: Validation_level_(score),
    suggestions: missing.slice(0, 8).map(function (m) { return 'กรุณาระบุ' + m.label; })
  };
}

function Validation_level_(score) {
  if (score >= 100) return { code: 'COMPLETE', text: 'ข้อมูลครบถ้วน พร้อมจัดทำรายละเอียดข่าว' };
  if (score >= 80) return { code: 'ALMOST', text: 'ข้อมูลเกือบสมบูรณ์ กรุณาตรวจสอบรายการที่ขาด' };
  if (score >= 50) return { code: 'PARTIAL', text: 'จัดทำร่างเบื้องต้นได้ แต่ควรขอข้อมูลเพิ่มเติม' };
  return { code: 'INSUFFICIENT', text: 'ข้อมูลยังไม่เพียงพอสำหรับเขียนข่าว' };
}

/** Consistency checks — values that exist but need human confirmation. */
function Validation_toConfirm_(d) {
  var out = [];
  if (d.event_start_at && d.event_end_at && new Date(d.event_end_at) < new Date(d.event_start_at)) {
    out.push('วันที่สิ้นสุดกิจกรรมอยู่ก่อนวันที่เริ่มกิจกรรม');
  }
  if (d.news_type === 'POST_EVENT' && d.event_start_at && new Date(d.event_start_at) > new Date()) {
    out.push('ข่าวหลังจัดกิจกรรม แต่วันที่เริ่มกิจกรรมยังมาไม่ถึง');
  }
  if (d.participant_count && !/^\d+$/.test(String(d.participant_count).trim())) {
    out.push('จำนวนผู้เข้าร่วมควรเป็นตัวเลข');
  }
  if (d.online_url && !/^https:\/\//i.test(String(d.online_url))) {
    out.push('ลิงก์กิจกรรมออนไลน์ควรขึ้นต้นด้วย https://');
  }
  return out;
}

/** Minimum fields required to submit (step 1 + certifications). Coordinator handles the rest via NEED_INFO. */
var SUBMIT_REQUIRED = [
  ['title', 'ชื่อกิจกรรมอย่างเป็นทางการ'],
  ['category_id', 'ประเภทข่าว'],
  ['news_type', 'ประเภทช่วงเวลาของข่าว'],
  ['contact', 'เบอร์โทรศัพท์หรือช่องทางติดต่อ'],
  ['requested_publish_at', 'วันที่ต้องการเผยแพร่'],
  ['priority_requested', 'ระดับความเร่งด่วน'],
  ['event_start_at', 'วันที่เริ่มกิจกรรม']
];

function Validation_submissionErrors_(news, detail) {
  var errs = [];
  var merged = Validation_merge_(news, detail);
  SUBMIT_REQUIRED.forEach(function (r) { if (!Validation_isFilled_(merged[r[0]])) errs.push(r[1]); });
  if (!Validation_isFilled_(merged.activity_description)) errs.push('รายละเอียดกิจกรรม');
  if (!toBool_(news.certified_accuracy)) errs.push('การรับรองความถูกต้องของข้อมูล');
  if (!toBool_(news.certified_rights)) errs.push('การรับรองสิทธิ์การใช้ภาพและเอกสาร');
  if (news.priority_requested && !PRIORITY[news.priority_requested]) errs.push('ระดับความเร่งด่วนไม่ถูกต้อง');
  return errs;
}

function Validation_merge_(news, detail) {
  var out = {};
  Object.keys(detail || {}).forEach(function (k) { out[k] = detail[k]; });
  Object.keys(news || {}).forEach(function (k) { out[k] = news[k]; });
  return out;
}

/** Validate an uploaded file's name/size/MIME against settings. Returns '' or a Thai error. */
function Validation_file_(name, mimeType, sizeBytes) {
  var ext = fileExtension_(name);
  var allowed = String(Settings_get_('allowed_extensions') || '').split(',').map(function (s) { return s.trim(); });
  if (allowed.indexOf(ext) < 0 || !ALLOWED_MIME[ext]) return 'ไม่รองรับไฟล์ประเภท .' + (ext || '?');
  var expected = ALLOWED_MIME[ext];
  if (mimeType && mimeType !== expected && !(ext === 'jpg' && mimeType === 'image/jpeg')) {
    return 'ชนิดไฟล์ไม่ตรงกับนามสกุล (' + name + ')';
  }
  var maxMb = toNum_(Settings_get_('max_upload_mb'), 10);
  if (sizeBytes > maxMb * 1024 * 1024) return 'ไฟล์มีขนาดเกิน ' + maxMb + ' MB กรุณาใช้ลิงก์ Google Drive แทน';
  return '';
}

/** Check magic bytes for the common types (defence against renamed files). */
function Validation_magicMatches_(ext, bytes) {
  if (!bytes || bytes.length < 12) return false;
  var b = function (i) { return bytes[i] & 0xff; };
  switch (ext) {
    case 'jpg': case 'jpeg': return b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff;
    case 'png': return b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47;
    case 'webp': return b(0) === 0x52 && b(1) === 0x49 && b(8) === 0x57 && b(9) === 0x45;
    case 'pdf': return b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46;
    case 'docx': case 'xlsx': case 'pptx': return b(0) === 0x50 && b(1) === 0x4b;
    case 'mp4': return b(4) === 0x66 && b(5) === 0x74 && b(6) === 0x79 && b(7) === 0x70;
    default: return false;
  }
}

/** Accept only Google Drive links for large files. */
function Validation_driveUrl_(url) {
  var s = String(url || '').trim();
  var m = /^https:\/\/(drive|docs)\.google\.com\/[^\s]*?(?:\/d\/|id=)([A-Za-z0-9_-]{20,})/.exec(s);
  return m ? m[2] : '';
}
