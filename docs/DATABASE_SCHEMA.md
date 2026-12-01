# DATABASE_SCHEMA — PR-PCSHSCR_DATABASE (Google Sheets)

> Source of truth: `SCHEMA` and `PK` in [src/Config.gs](../src/Config.gs). This file is generated from it.
> `setupDatabase_()` creates every sheet and **appends** missing columns (never reorders/deletes), so the
> header order in an existing spreadsheet may differ — the code always locates columns by header name.

## Rules
- Primary keys are UUIDs (`Utilities.getUuid()`); row numbers are never keys. Human codes (`news_code`, `task_code`) are separate.
- All cells are formatted as plain text (`@`). Dates are ISO 8601 UTC strings; booleans are `true`/`false`; JSON columns end in `_json`.
- Every write goes through `Db_` (Database.gs): formula-injection guard, batch `setValues`, per-execution read cache.
- `row_version` (where present) enables optimistic concurrency: updates with a stale version fail with `CONFLICT`.
- Soft delete via `is_deleted` where present. Foreign keys are checked in services (no DB constraints).
- Multi-sheet writes are **not** transactional. Critical sections run under `LockService`; Drive side effects that fail after
  the sheet commit are queued (`JOB_QUEUE`, e.g. `FINALIZE_FOLDER`) for repair.
- No API keys or secrets are ever stored in any sheet (they live in Script Properties).

## Columns added beyond the Master Prompt (and why)
- **MEDIA_TYPES**: `media_type_code`; **MEDIA_VERSIONS**: `mime_type`, `file_size`, `note`, `external_url`, `final_file_id`; **REVIEWS**: `review_type`, `feedback_file_id` (migration 003)
- **USERS**: `row_version`
- **NEWS_REQUESTS**: `idempotency_key`, `certified_accuracy`, `certified_rights`
- **NEWS_DETAILS**: `event_start_time`, `event_end_time`, `award_announced_at`, `competition_name`, `award_recipients`, `award_evidence`, `school_or_org`, `key_topics`, `media_target_group`, `media_ratio`, `media_key_message`, `media_notes`, `media_needed_at`, `learning_area`, `row_version`
- **ASSIGNMENTS**: `row_version`
- **MEDIA_TASKS**: `row_version`
- **AI_CONTENTS**: `content_file_id`, `source`, `warnings_json`, `prompt_id` (migration 002)
- **ATTACHMENTS**: `external_url`, `row_version`
- **APPROVALS**: `is_valid`
- **STATUS_HISTORY**: `request_id`, `version`
- **JOB_QUEUE**: `dedupe_key`

Reasons: `row_version` for concurrency on frequently edited tables; `idempotency_key` to stop duplicate drafts from auto-save;
`certified_*` to persist the submitter's declarations; extra `NEWS_DETAILS` columns hold 5W1H/media fields the form collects
that had no column in the spec; `is_valid` lets an approval be invalidated when content/media change after approval;
`request_id`/`version` on STATUS_HISTORY are required by §7; `dedupe_key` prevents duplicate queued jobs;
`external_url` stores verified Google Drive links; `content_file_id` holds AI output too large for a cell.

## Migrations
- `001_initial_schema` — initial sheets.
- `002_ai_content` — adds AI_CONTENTS columns, seeds default AI_PROMPTS (v1), adds setting `ai_max_calls_per_hour`.
- (Phase 6 needs no schema change.)
- `003_media_review_publish` — MEDIA_VERSIONS file metadata (`mime_type`, `file_size`, `note`, `external_url`, `final_file_id`), REVIEWS `review_type`, `feedback_file_id`, MEDIA_TYPES `media_type_code` (backfilled; used in file names).

## Sheets
### USERS
PK: `user_id` · 12 columns

`user_id`, `email`, `full_name`, `department_id`, `position`, `phone`, `avatar_url`, `is_active`, `created_at`, `updated_at`, `last_login_at`, `row_version`

### ROLES
PK: `role_id` · 5 columns

`role_id`, `role_code`, `role_name`, `description`, `is_active`

### USER_ROLES
PK: `id` · 5 columns

`id`, `user_id`, `role_id`, `assigned_by`, `assigned_at`

### PERMISSIONS
PK: `permission_id` · 3 columns

`permission_id`, `permission_code`, `description`

### ROLE_PERMISSIONS
PK: `id` · 3 columns

`id`, `role_id`, `permission_id`

### DEPARTMENTS
PK: `department_id` · 6 columns

`department_id`, `department_code`, `department_name`, `department_type`, `is_active`, `created_at`

### NEWS_REQUESTS
PK: `news_id` · 31 columns

`news_id`, `news_code`, `owner_id`, `department_id`, `category_id`, `title`, `short_title`, `news_type`, `coordinator_name`, `contact`, `event_start_at`, `event_end_at`, `requested_publish_at`, `priority_requested`, `priority_confirmed`, `status`, `completeness_score`, `fiscal_year`, `academic_year`, `drive_folder_id`, `submitted_at`, `received_at`, `due_at`, `completed_at`, `row_version`, `created_at`, `updated_at`, `is_deleted`, `idempotency_key`, `certified_accuracy`, `certified_rights`

### NEWS_DETAILS
PK: `detail_id` · 45 columns

`detail_id`, `news_id`, `organizer`, `chairman`, `key_persons_json`, `responsible_teachers_json`, `target_group`, `grade_levels`, `participant_count`, `external_organizations`, `verifier`, `activity_description`, `sub_activities`, `achievements`, `awards`, `statistics`, `venue`, `building`, `province`, `country`, `event_mode`, `online_url`, `background`, `objectives`, `skills`, `benefits`, `activity_process`, `outcomes`, `future_application`, `updated_at`, `event_start_time`, `event_end_time`, `award_announced_at`, `competition_name`, `award_recipients`, `award_evidence`, `school_or_org`, `key_topics`, `media_target_group`, `media_ratio`, `media_key_message`, `media_notes`, `media_needed_at`, `learning_area`, `row_version`

### NEWS_CATEGORIES
PK: `category_id` · 5 columns

`category_id`, `category_name`, `description`, `required_fields_json`, `is_active`

### MEDIA_TYPES
PK: `media_type_id` · 6 columns

`media_type_id`, `media_type_name`, `default_ratio`, `default_sla_hours`, `is_active`, `media_type_code`

### PLATFORMS
PK: `platform_id` · 4 columns

`platform_id`, `platform_name`, `platform_url`, `is_active`

### NEWS_MEDIA_REQUESTS
PK: `id` · 6 columns

`id`, `news_id`, `media_type_id`, `required_ratio`, `instructions`, `due_at`

### NEWS_PLATFORM_REQUESTS
PK: `id` · 5 columns

`id`, `news_id`, `platform_id`, `requested_publish_at`, `status`

### ASSIGNMENTS
PK: `assignment_id` · 11 columns

`assignment_id`, `news_id`, `task_id`, `assignee_id`, `assigned_role`, `assigned_by`, `assigned_at`, `due_at`, `status`, `completed_at`, `row_version`

### MEDIA_TASKS
PK: `task_id` · 12 columns

`task_id`, `news_id`, `media_type_id`, `task_code`, `assignee_id`, `status`, `production_brief`, `due_at`, `current_version_id`, `created_at`, `updated_at`, `row_version`

### AI_CONTENTS
PK: `content_id` · 18 columns

`content_id`, `news_id`, `content_version`, `content_type`, `key_message`, `headline_options_json`, `content_text`, `model`, `prompt_version`, `input_version`, `created_by`, `created_at`, `updated_at`, `status`, `content_file_id`, `source`, `warnings_json`, `prompt_id`

`content_type`: ANALYSIS, KEY_MESSAGE, HEADLINES, FULL_CONTENT, BANNER, NEWSLETTER, FACEBOOK, LINE, WEBSITE, TIKTOK, SHOT_LIST. `content_text` = JSON of the type's fields (schema in src/Prompts.gs). `status`: DRAFT, SUPERSEDED, SUBMITTED. `source`: AI or MANUAL. `model` = provider:model. `prompt_version` = BASE version + task version. `input_version` = NEWS_REQUESTS.row_version.NEWS_DETAILS.row_version used as input. If the JSON exceeds a cell it is stored as a .json file in the news folder `03_CONTENT` and `content_file_id` is set.

### ATTACHMENTS
PK: `attachment_id` · 16 columns

`attachment_id`, `news_id`, `task_id`, `file_id`, `folder_id`, `file_name`, `mime_type`, `file_size`, `asset_type`, `description`, `is_primary`, `uploaded_by`, `uploaded_at`, `is_deleted`, `external_url`, `row_version`

### MEDIA_VERSIONS
PK: `version_id` · 16 columns

`version_id`, `news_id`, `task_id`, `version_number`, `file_id`, `file_name`, `created_by`, `created_at`, `review_status`, `approval_status`, `is_final`, `mime_type`, `file_size`, `note`, `external_url`, `final_file_id`

`review_status`: DRAFT (uploaded, not submitted) → PENDING → PASSED / FAILED. `approval_status`: APPROVED when bound to a valid approval. `final_file_id` = copy in `06_APPROVED` named `…_FINAL.ext`. Files are never overwritten: each upload is a new row and a new Drive file.

### REVIEWS
PK: `review_id` · 12 columns

`review_id`, `news_id`, `task_id`, `content_version_id`, `media_version_id`, `reviewer_id`, `checklist_json`, `result`, `remark`, `reviewed_at`, `review_type`, `feedback_file_id`

`checklist_json` = 13 items `{code,label,result: PASS|FAIL|NA, note}`; `result` is derived on the server (any FAIL → FAIL). `review_type`: CONTENT | MEDIA.

### APPROVALS
PK: `approval_id` · 9 columns

`approval_id`, `news_id`, `content_version_id`, `approved_media_versions_json`, `approver_id`, `result`, `remark`, `approved_at`, `is_valid`

### PUBLICATIONS
PK: `publication_id` · 12 columns

`publication_id`, `news_id`, `platform_id`, `approval_id`, `media_version_ids_json`, `scheduled_at`, `published_at`, `published_by`, `publication_url`, `evidence_file_id`, `status`, `remark`

### PUBLICATION_METRICS
PK: `metric_id` · 11 columns

`metric_id`, `publication_id`, `recorded_at`, `reach`, `impressions`, `views`, `reactions`, `comments`, `shares`, `engagements`, `recorded_by`

### COMMENTS
PK: `comment_id` · 9 columns

`comment_id`, `news_id`, `task_id`, `author_id`, `comment_text`, `visibility`, `created_at`, `updated_at`, `is_deleted`

### STATUS_HISTORY
PK: `history_id` · 11 columns

`history_id`, `news_id`, `task_id`, `previous_status`, `new_status`, `actor_id`, `actor_role`, `remark`, `timestamp`, `request_id`, `version`

### NOTIFICATIONS
PK: `notification_id` · 9 columns

`notification_id`, `recipient_id`, `news_id`, `notification_type`, `title`, `message`, `is_read`, `created_at`, `read_at`

### SATISFACTION_SURVEYS
PK: `survey_id` · 10 columns

`survey_id`, `news_id`, `user_id`, `speed_score`, `accuracy_score`, `media_quality_score`, `coordination_score`, `overall_score`, `suggestion`, `created_at`

### SLA_SETTINGS
PK: `sla_id` · 7 columns

`sla_id`, `priority_code`, `media_type_id`, `response_minutes`, `completion_minutes`, `working_hours_only`, `is_active`

### AI_PROMPTS
PK: `prompt_id` · 8 columns

`prompt_id`, `prompt_name`, `prompt_version`, `prompt_content`, `prompt_file_id`, `is_active`, `created_by`, `created_at`

### SYSTEM_SETTINGS
PK: `setting_key` · 6 columns

`setting_key`, `setting_value`, `setting_type`, `description`, `updated_by`, `updated_at`

### AUDIT_LOGS
PK: `log_id` · 11 columns

`log_id`, `actor_id`, `action`, `entity_type`, `entity_id`, `request_id`, `old_version`, `new_version`, `sanitized_detail`, `timestamp`, `result`

### RUNNING_NUMBERS
PK: `counter_key` · 4 columns

`counter_key`, `fiscal_year`, `current_number`, `updated_at`

### JOB_QUEUE
PK: `job_id` · 12 columns

`job_id`, `job_type`, `entity_id`, `payload_json`, `status`, `attempts`, `next_run_at`, `lease_until`, `last_error`, `created_at`, `updated_at`, `dedupe_key`

### REQUEST_LOGS
PK: `request_id` · 9 columns

`request_id`, `idempotency_key`, `actor_id`, `operation`, `entity_id`, `status`, `result_reference`, `created_at`, `updated_at`

### SCHEMA_MIGRATIONS
PK: `migration_id` · 6 columns

`migration_id`, `schema_version`, `description`, `executed_at`, `executed_by`, `result`

