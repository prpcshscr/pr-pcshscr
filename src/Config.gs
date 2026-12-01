/**
 * Config.gs — static configuration: schema, roles, statuses, defaults.
 * Secrets are NEVER stored here; they live in Script Properties.
 */

var APP = {
  NAME: 'PR-PCSHSCR',
  FULL_NAME: 'Smart Public Relations Management System',
  SCHOOL_NAME_TH: 'โรงเรียนวิทยาศาสตร์จุฬาภรณราชวิทยาลัย เชียงราย',
  DB_NAME: 'PR-PCSHSCR_DATABASE',
  ROOT_FOLDER_NAME: 'PR-PCSHSCR',
  TIMEZONE: 'Asia/Bangkok',
  SCHEMA_VERSION: 3,
  CELL_CHAR_LIMIT: 45000 // Google Sheets hard limit is 50,000; keep a margin
};

/** Script Property keys (values are set by the administrator). */
var PROP = {
  SPREADSHEET_ID: 'SPREADSHEET_ID',
  ROOT_FOLDER_ID: 'ROOT_FOLDER_ID',
  ADMIN_EMAIL: 'ADMIN_EMAIL',
  ALLOWED_DOMAINS: 'ALLOWED_DOMAINS',
  AI_PROVIDER: 'AI_PROVIDER',
  AI_MODEL: 'AI_MODEL',
  GEMINI_API_KEY: 'GEMINI_API_KEY',
  OPENAI_API_KEY: 'OPENAI_API_KEY',
  LINE_CHANNEL_ACCESS_TOKEN: 'LINE_CHANNEL_ACCESS_TOKEN',
  APP_NAME: 'APP_NAME',
  APP_ENV: 'APP_ENV',
  SCHEMA_VERSION: 'SCHEMA_VERSION',
  TIMEZONE: 'TIMEZONE',
  SETUP_LOCK: 'SETUP_LOCK',
  GOOGLE_CLIENT_ID: 'GOOGLE_CLIENT_ID',
  FOLDER_IDS: 'FOLDER_IDS_JSON'
};

/** Database schema: sheet name -> ordered headers. Single source of truth. */
var SCHEMA = {
  USERS: ['user_id', 'email', 'full_name', 'department_id', 'position', 'phone', 'avatar_url', 'is_active', 'created_at', 'updated_at', 'last_login_at', 'row_version'],
  ROLES: ['role_id', 'role_code', 'role_name', 'description', 'is_active'],
  USER_ROLES: ['id', 'user_id', 'role_id', 'assigned_by', 'assigned_at'],
  PERMISSIONS: ['permission_id', 'permission_code', 'description'],
  ROLE_PERMISSIONS: ['id', 'role_id', 'permission_id'],
  DEPARTMENTS: ['department_id', 'department_code', 'department_name', 'department_type', 'is_active', 'created_at'],
  NEWS_REQUESTS: ['news_id', 'news_code', 'owner_id', 'department_id', 'category_id', 'title', 'short_title', 'news_type', 'coordinator_name', 'contact', 'event_start_at', 'event_end_at', 'requested_publish_at', 'priority_requested', 'priority_confirmed', 'status', 'completeness_score', 'fiscal_year', 'academic_year', 'drive_folder_id', 'submitted_at', 'received_at', 'due_at', 'completed_at', 'row_version', 'created_at', 'updated_at', 'is_deleted', 'idempotency_key', 'certified_accuracy', 'certified_rights'],
  NEWS_DETAILS: ['detail_id', 'news_id', 'organizer', 'chairman', 'key_persons_json', 'responsible_teachers_json', 'target_group', 'grade_levels', 'participant_count', 'external_organizations', 'verifier', 'activity_description', 'sub_activities', 'achievements', 'awards', 'statistics', 'venue', 'building', 'province', 'country', 'event_mode', 'online_url', 'background', 'objectives', 'skills', 'benefits', 'activity_process', 'outcomes', 'future_application', 'updated_at', 'event_start_time', 'event_end_time', 'award_announced_at', 'competition_name', 'award_recipients', 'award_evidence', 'school_or_org', 'key_topics', 'media_target_group', 'media_ratio', 'media_key_message', 'media_notes', 'media_needed_at', 'learning_area', 'row_version'],
  NEWS_CATEGORIES: ['category_id', 'category_name', 'description', 'required_fields_json', 'is_active'],
  MEDIA_TYPES: ['media_type_id', 'media_type_name', 'default_ratio', 'default_sla_hours', 'is_active', 'media_type_code'],
  PLATFORMS: ['platform_id', 'platform_name', 'platform_url', 'is_active'],
  NEWS_MEDIA_REQUESTS: ['id', 'news_id', 'media_type_id', 'required_ratio', 'instructions', 'due_at'],
  NEWS_PLATFORM_REQUESTS: ['id', 'news_id', 'platform_id', 'requested_publish_at', 'status'],
  ASSIGNMENTS: ['assignment_id', 'news_id', 'task_id', 'assignee_id', 'assigned_role', 'assigned_by', 'assigned_at', 'due_at', 'status', 'completed_at', 'row_version'],
  MEDIA_TASKS: ['task_id', 'news_id', 'media_type_id', 'task_code', 'assignee_id', 'status', 'production_brief', 'due_at', 'current_version_id', 'created_at', 'updated_at', 'row_version'],
  AI_CONTENTS: ['content_id', 'news_id', 'content_version', 'content_type', 'key_message', 'headline_options_json', 'content_text', 'model', 'prompt_version', 'input_version', 'created_by', 'created_at', 'updated_at', 'status', 'content_file_id', 'source', 'warnings_json', 'prompt_id'],
  ATTACHMENTS: ['attachment_id', 'news_id', 'task_id', 'file_id', 'folder_id', 'file_name', 'mime_type', 'file_size', 'asset_type', 'description', 'is_primary', 'uploaded_by', 'uploaded_at', 'is_deleted', 'external_url', 'row_version'],
  MEDIA_VERSIONS: ['version_id', 'news_id', 'task_id', 'version_number', 'file_id', 'file_name', 'created_by', 'created_at', 'review_status', 'approval_status', 'is_final', 'mime_type', 'file_size', 'note', 'external_url', 'final_file_id'],
  REVIEWS: ['review_id', 'news_id', 'task_id', 'content_version_id', 'media_version_id', 'reviewer_id', 'checklist_json', 'result', 'remark', 'reviewed_at', 'review_type', 'feedback_file_id'],
  APPROVALS: ['approval_id', 'news_id', 'content_version_id', 'approved_media_versions_json', 'approver_id', 'result', 'remark', 'approved_at', 'is_valid'],
  PUBLICATIONS: ['publication_id', 'news_id', 'platform_id', 'approval_id', 'media_version_ids_json', 'scheduled_at', 'published_at', 'published_by', 'publication_url', 'evidence_file_id', 'status', 'remark'],
  PUBLICATION_METRICS: ['metric_id', 'publication_id', 'recorded_at', 'reach', 'impressions', 'views', 'reactions', 'comments', 'shares', 'engagements', 'recorded_by'],
  COMMENTS: ['comment_id', 'news_id', 'task_id', 'author_id', 'comment_text', 'visibility', 'created_at', 'updated_at', 'is_deleted'],
  STATUS_HISTORY: ['history_id', 'news_id', 'task_id', 'previous_status', 'new_status', 'actor_id', 'actor_role', 'remark', 'timestamp', 'request_id', 'version'],
  NOTIFICATIONS: ['notification_id', 'recipient_id', 'news_id', 'notification_type', 'title', 'message', 'is_read', 'created_at', 'read_at'],
  SATISFACTION_SURVEYS: ['survey_id', 'news_id', 'user_id', 'speed_score', 'accuracy_score', 'media_quality_score', 'coordination_score', 'overall_score', 'suggestion', 'created_at'],
  SLA_SETTINGS: ['sla_id', 'priority_code', 'media_type_id', 'response_minutes', 'completion_minutes', 'working_hours_only', 'is_active'],
  AI_PROMPTS: ['prompt_id', 'prompt_name', 'prompt_version', 'prompt_content', 'prompt_file_id', 'is_active', 'created_by', 'created_at'],
  SYSTEM_SETTINGS: ['setting_key', 'setting_value', 'setting_type', 'description', 'updated_by', 'updated_at'],
  AUDIT_LOGS: ['log_id', 'actor_id', 'action', 'entity_type', 'entity_id', 'request_id', 'old_version', 'new_version', 'sanitized_detail', 'timestamp', 'result'],
  RUNNING_NUMBERS: ['counter_key', 'fiscal_year', 'current_number', 'updated_at'],
  JOB_QUEUE: ['job_id', 'job_type', 'entity_id', 'payload_json', 'status', 'attempts', 'next_run_at', 'lease_until', 'last_error', 'created_at', 'updated_at', 'dedupe_key'],
  REQUEST_LOGS: ['request_id', 'idempotency_key', 'actor_id', 'operation', 'entity_id', 'status', 'result_reference', 'created_at', 'updated_at'],
  SCHEMA_MIGRATIONS: ['migration_id', 'schema_version', 'description', 'executed_at', 'executed_by', 'result']
};

/** Primary key column of each sheet. */
var PK = {
  USERS: 'user_id', ROLES: 'role_id', USER_ROLES: 'id', PERMISSIONS: 'permission_id', ROLE_PERMISSIONS: 'id',
  DEPARTMENTS: 'department_id', NEWS_REQUESTS: 'news_id', NEWS_DETAILS: 'detail_id', NEWS_CATEGORIES: 'category_id',
  MEDIA_TYPES: 'media_type_id', PLATFORMS: 'platform_id', NEWS_MEDIA_REQUESTS: 'id', NEWS_PLATFORM_REQUESTS: 'id',
  ASSIGNMENTS: 'assignment_id', MEDIA_TASKS: 'task_id', AI_CONTENTS: 'content_id', ATTACHMENTS: 'attachment_id',
  MEDIA_VERSIONS: 'version_id', REVIEWS: 'review_id', APPROVALS: 'approval_id', PUBLICATIONS: 'publication_id',
  PUBLICATION_METRICS: 'metric_id', COMMENTS: 'comment_id', STATUS_HISTORY: 'history_id', NOTIFICATIONS: 'notification_id',
  SATISFACTION_SURVEYS: 'survey_id', SLA_SETTINGS: 'sla_id', AI_PROMPTS: 'prompt_id', SYSTEM_SETTINGS: 'setting_key',
  AUDIT_LOGS: 'log_id', RUNNING_NUMBERS: 'counter_key', JOB_QUEUE: 'job_id', REQUEST_LOGS: 'request_id',
  SCHEMA_MIGRATIONS: 'migration_id'
};

var ROLE = {
  USER: 'USER',
  PR_COORDINATOR: 'PR_COORDINATOR',
  CONTENT_EDITOR: 'CONTENT_EDITOR',
  MEDIA_CREATOR: 'MEDIA_CREATOR',
  REVIEWER: 'REVIEWER',
  APPROVER: 'APPROVER',
  PUBLISHER: 'PUBLISHER',
  SUPER_ADMIN: 'SUPER_ADMIN'
};

var ROLE_NAMES_TH = {
  USER: 'ครูและบุคลากร',
  PR_COORDINATOR: 'ฝ่ายประสานงาน',
  CONTENT_EDITOR: 'ฝ่ายคิดรายละเอียดข่าว',
  MEDIA_CREATOR: 'ฝ่ายผลิตสื่อ',
  REVIEWER: 'ฝ่ายตรวจสอบ',
  APPROVER: 'ผู้อนุมัติ',
  PUBLISHER: 'ฝ่ายเผยแพร่',
  SUPER_ADMIN: 'ผู้ดูแลระบบสูงสุด'
};

var STATUS = {
  DRAFT: 'DRAFT', SUBMITTED: 'SUBMITTED', RECEIVED: 'RECEIVED', NEED_INFO: 'NEED_INFO', ASSIGNED: 'ASSIGNED',
  CONTENT_PROCESSING: 'CONTENT_PROCESSING', CONTENT_REVIEW: 'CONTENT_REVIEW', CONTENT_REVISION: 'CONTENT_REVISION',
  CONTENT_APPROVED: 'CONTENT_APPROVED', MEDIA_PRODUCTION: 'MEDIA_PRODUCTION', MEDIA_REVIEW: 'MEDIA_REVIEW',
  MEDIA_REVISION: 'MEDIA_REVISION', PENDING_APPROVAL: 'PENDING_APPROVAL', APPROVED: 'APPROVED', SCHEDULED: 'SCHEDULED',
  PARTIALLY_PUBLISHED: 'PARTIALLY_PUBLISHED', PUBLISHED: 'PUBLISHED', COMPLETED: 'COMPLETED', REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED'
};

var STATUS_TH = {
  DRAFT: 'แบบร่าง', SUBMITTED: 'ส่งข่าวแล้ว', RECEIVED: 'รับเรื่องแล้ว', NEED_INFO: 'รอข้อมูลเพิ่มเติม',
  ASSIGNED: 'มอบหมายงานแล้ว', CONTENT_PROCESSING: 'กำลังจัดทำรายละเอียดข่าว', CONTENT_REVIEW: 'กำลังตรวจสอบเนื้อหา',
  CONTENT_REVISION: 'กำลังแก้ไขเนื้อหา', CONTENT_APPROVED: 'เนื้อหาผ่านการตรวจสอบ', MEDIA_PRODUCTION: 'กำลังผลิตสื่อ',
  MEDIA_REVIEW: 'กำลังตรวจสอบสื่อ', MEDIA_REVISION: 'กำลังแก้ไขสื่อ', PENDING_APPROVAL: 'รออนุมัติ',
  APPROVED: 'อนุมัติแล้ว', SCHEDULED: 'รอเผยแพร่', PARTIALLY_PUBLISHED: 'เผยแพร่บางช่องทาง', PUBLISHED: 'เผยแพร่แล้ว',
  COMPLETED: 'ดำเนินการเสร็จสิ้น', REJECTED: 'ไม่ได้รับอนุมัติ', CANCELLED: 'ยกเลิกงาน'
};

var PRIORITY = { CRITICAL: 'CRITICAL', HIGH: 'HIGH', NORMAL: 'NORMAL', LOW: 'LOW' };
var PRIORITY_TH = { CRITICAL: 'เร่งด่วนพิเศษ', HIGH: 'เร่งด่วน', NORMAL: 'ปกติ', LOW: 'ทั่วไป' };

/** Default SLA (minutes). Working day = 8 working hours = 480 minutes. Admin can override in SLA_SETTINGS. */
var DEFAULT_SLA = [
  { priority_code: 'CRITICAL', response_minutes: 15, completion_minutes: 240 },
  { priority_code: 'HIGH', response_minutes: 30, completion_minutes: 480 },
  { priority_code: 'NORMAL', response_minutes: 120, completion_minutes: 1440 },
  { priority_code: 'LOW', response_minutes: 240, completion_minutes: 2400 }
];

/** Permission codes. Mapped to roles in Authorization.gs (ROLE_PERMISSION_MAP). */
var PERM = {
  NEWS_CREATE: 'news.create',
  NEWS_VIEW_OWN: 'news.view_own',
  NEWS_VIEW_ALL: 'news.view_all',
  NEWS_VIEW_ASSIGNED: 'news.view_assigned',
  NEWS_RECEIVE: 'news.receive',
  NEWS_REQUEST_INFO: 'news.request_info',
  NEWS_ASSIGN: 'news.assign',
  NEWS_SET_PRIORITY: 'news.set_priority',
  NEWS_CLOSE: 'news.close',
  NEWS_CANCEL_ANY: 'news.cancel_any',
  CONTENT_EDIT: 'content.edit',
  CONTENT_AI: 'content.ai',
  MEDIA_UPLOAD: 'media.upload',
  REVIEW_PERFORM: 'review.perform',
  APPROVAL_DECIDE: 'approval.decide',
  PUBLISH_RECORD: 'publish.record',
  DASHBOARD_ADMIN: 'dashboard.admin',
  DASHBOARD_EXECUTIVE: 'dashboard.executive',
  REPORT_EXPORT: 'report.export',
  USER_MANAGE: 'user.manage',
  SETTINGS_MANAGE: 'settings.manage',
  AUDIT_VIEW: 'audit.view',
  BACKUP_RUN: 'backup.run'
};

/** News categories (10.2). `kind` controls dynamic required fields in Validation.gs. */
var DEFAULT_CATEGORIES = [
  { code: 'ACADEMIC', name: 'ข่าวกิจกรรมวิชาการ', kind: 'EVENT' },
  { code: 'AWARD', name: 'ข่าวผลงานหรือรางวัล', kind: 'AWARD' },
  { code: 'RESEARCH', name: 'ข่าวการวิจัยและนวัตกรรม', kind: 'EVENT' },
  { code: 'STAFF_DEV', name: 'ข่าวพัฒนาครูและบุคลากร', kind: 'EVENT' },
  { code: 'MORAL', name: 'ข่าวคุณธรรมและจิตอาสา', kind: 'EVENT' },
  { code: 'SPORT', name: 'ข่าวกีฬาและสุขภาพ', kind: 'EVENT' },
  { code: 'CULTURE', name: 'ข่าวศิลปวัฒนธรรม', kind: 'EVENT' },
  { code: 'ENV', name: 'ข่าวสิ่งแวดล้อม', kind: 'EVENT' },
  { code: 'COOP', name: 'ข่าวความร่วมมือ', kind: 'EVENT' },
  { code: 'INTL', name: 'ข่าวกิจกรรมนานาชาติ', kind: 'EVENT' },
  { code: 'ADMISSION', name: 'ข่าวรับสมัคร', kind: 'ANNOUNCEMENT' },
  { code: 'ANNOUNCE', name: 'ข่าวประกาศสำคัญ', kind: 'ANNOUNCEMENT' },
  { code: 'IMAGE', name: 'ข่าวเชิงภาพลักษณ์', kind: 'EVENT' },
  { code: 'EXTERNAL', name: 'ข่าวสำหรับสื่อภายนอก', kind: 'EVENT' }
];

/** News timing type: advance news does not require outcomes. */
var NEWS_TYPE = { ADVANCE: 'ADVANCE', POST_EVENT: 'POST_EVENT' };

var DEFAULT_MEDIA_TYPES = [
  ['NEWSLETTER', 'จดหมายข่าว', 'A4', 24], ['BANNER', 'Banner', '16:9', 24], ['POSTER', 'Poster', 'A3', 48],
  ['INFOGRAPHIC', 'Infographic', '4:5', 48], ['VDO', 'VDO', '16:9', 120], ['VTR', 'VTR', '16:9', 168],
  ['SHORT_VIDEO', 'TikTok / Reels', '9:16', 72], ['EVENT_SIGN', 'ป้ายกิจกรรม', 'custom', 48],
  ['BACKDROP', 'Backdrop', 'custom', 72], ['ANNOUNCEMENT', 'ข่าวประกาศ', 'A4', 24], ['OTHER', 'สื่ออื่น ๆ', 'custom', 48]
];

/** Review Checklist (§12). Each item: PASS | FAIL | NA; FAIL and NA require a note. */
var REVIEW_CHECKLIST = [
  ['PERSON_NAMES', 'ชื่อบุคคลและตำแหน่งถูกต้อง'], ['ACTIVITY_NAME', 'ชื่อกิจกรรมถูกต้อง'], ['ORG_NAME', 'ชื่อหน่วยงานถูกต้อง'],
  ['DATE_TIME_PLACE', 'วัน เวลา และสถานที่ถูกต้อง'], ['NUMBERS_AWARDS', 'ตัวเลข รางวัล และผลงานตรงกับหลักฐาน'],
  ['LANGUAGE', 'ภาษาไทยและภาษาอังกฤษถูกต้อง'], ['IMAGE_TEXT', 'ภาพและข้อความเหมาะสม'], ['PRIVACY_RIGHTS', 'ข้อมูลส่วนบุคคลและสิทธิ์การใช้ภาพ'],
  ['BRAND_CI', 'โลโก้ สี และอัตลักษณ์โรงเรียน'], ['QR_LINKS', 'QR Code และลิงก์'], ['SIZE_RATIO', 'ขนาดและอัตราส่วนสื่อ'],
  ['KEY_MESSAGE', 'ความสอดคล้องกับ Key Message'], ['VERSION', 'ความถูกต้องของเวอร์ชัน']
];

var MEDIA_TASK_STATUS_TH = {
  PENDING: 'รอมอบหมาย', ASSIGNED: 'มอบหมายแล้ว', IN_PROGRESS: 'กำลังผลิต', SUBMITTED: 'ส่งตรวจสอบแล้ว',
  REVISION: 'ต้องแก้ไข', PASSED: 'ผ่านการตรวจสอบ', FINAL: 'อนุมัติแล้ว (Final)'
};

var DEFAULT_PLATFORMS = [
  ['WEBSITE', 'Website'], ['FACEBOOK', 'Facebook'], ['LINE', 'LINE'], ['TIKTOK', 'TikTok'], ['YOUTUBE', 'YouTube'],
  ['LED', 'จอ LED'], ['PA', 'เสียงตามสาย'], ['PRESS', 'สื่อมวลชน'], ['EXTERNAL_ORG', 'หน่วยงานภายนอก']
];

var DEFAULT_SETTINGS = [
  ['max_upload_mb', '10', 'number', 'ขนาดไฟล์สูงสุดที่อัปโหลดผ่านระบบ (MB)'],
  ['allowed_extensions', 'jpg,jpeg,png,webp,pdf,docx,xlsx,pptx,mp4', 'string', 'นามสกุลไฟล์ที่อนุญาต'],
  ['working_hours_start', '08:30', 'string', 'เวลาเริ่มทำการ'],
  ['working_hours_end', '16:30', 'string', 'เวลาสิ้นสุดทำการ'],
  ['working_days', '1,2,3,4,5', 'string', 'วันทำการ (1=จันทร์ ... 7=อาทิตย์)'],
  ['holidays_json', '[]', 'json', 'วันหยุดที่ผู้ดูแลกำหนด รูปแบบ ["2026-12-05", ...]'],
  ['academic_year_start_month', '5', 'number', 'เดือนเริ่มปีการศึกษา (1-12)'],
  ['due_soon_minutes', '240', 'number', 'แจ้งเตือนใกล้ครบกำหนดก่อน (นาที)'],
  ['ai_enabled', 'false', 'boolean', 'เปิดใช้งาน AI Content Assistant'],
  ['ai_max_calls_per_hour', '30', 'number', 'จำนวนครั้งที่เรียก AI ได้ต่อผู้ใช้ต่อชั่วโมง'],
  ['email_notifications_enabled', 'false', 'boolean', 'ส่งอีเมลแจ้งเตือนเพิ่มเติม'],
  ['school_logo_file_id', '', 'string', 'File ID ของโลโก้โรงเรียนใน Google Drive (โรงเรียนจัดเตรียม)'],
  ['rate_limit_per_minute', '60', 'number', 'จำนวนคำขอสูงสุดต่อผู้ใช้ต่อนาที'],
  ['backup_retention_count', '30', 'number', 'จำนวนไฟล์สำรองที่เก็บไว้']
];

var DRIVE_STRUCTURE = {
  '00_SYSTEM': ['References', 'AI_Prompts', 'CI_Guidelines', 'Templates'],
  '01_NEWS': ['DRAFTS'],
  '02_MEDIA_LIBRARY': [],
  '03_EXPORTS': ['Monthly', 'Annual'],
  '04_BACKUPS': ['Database', 'Metadata'],
  '05_ARCHIVE': []
};

var NEWS_SUBFOLDERS = ['01_ORIGINAL', '02_DOCUMENTS', '03_CONTENT', '04_PRODUCTION', '05_REVIEW', '06_APPROVED', '07_PUBLICATION', '08_REPORTS'];

var ALLOWED_MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  mp4: 'video/mp4'
};
