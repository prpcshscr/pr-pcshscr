# ARCHITECTURE — PR-PCSHSCR

Principle: **One Request, One Source of Truth, Multi-Platform Publishing** — one news record (NEWS_REQUESTS + NEWS_DETAILS)
feeds every later step.

```
Browser (HTML Service iframe)                       Google Apps Script (V8, Execute as owner)
+-------------------------------+  google.script.run  +-------------------------------------------+
| index.html (built from        | ---- api*(...) ---> | Code.gs      - the only client-callable API |
|  frontend/: core, user-pages, |                     | ErrorHandler - handle_(): auth, rate limit, |
|  admin-pages, app)            | <-- {ok,data} ----- |                request id, safe errors      |
| hash router, no localStorage  |                     | Auth / Authorization - identity, RBAC, ACL  |
+-------------------------------+                     | Services: News, Workflow, Assignment, SLA,  |
                                                      |  Notification, Queue, Report, User, Backup, |
                                                      |  Drive, Audit, Validation                   |
                                                      | Repository -> Database (Sheets I/O, locks)  |
                                                      +--------------+---------------+--------------+
                                                                     |               |
                                                       Google Sheets (DB)     Google Drive (files)
```

## Layers and files
| Layer | Files |
|---|---|
| Presentation | `frontend/*` → built into `dist/index.html`, `dist/login.html` |
| Entry / routing | `Code.gs` (`doGet`, `api*`). Page routing is hash-based in `frontend/scripts/app.js`, so no server `Router.gs` is needed |
| Authentication | `Auth.gs` |
| Authorization | `Authorization.gs` (RBAC from the ROLE_PERMISSIONS sheet + object-level checks) |
| Application services | `NewsService.gs`, `AssignmentService.gs`, `UserService.gs`, `ReportService.gs` |
| Workflow engine | `WorkflowService.gs` (state machine, guards, side effects) |
| Data access | `Repository.gs`, `Database.gs` |
| File storage | `DriveService.gs` |
| SLA | `SLAService.gs` |
| Notification / queue | `NotificationService.gs`, `QueueService.gs` (time-driven trigger) |
| Audit | `AuditService.gs` |
| Backup | `BackupService.gs` |
| Setup / migrations | `Setup.gs` |
| Validation (5W1H, files) | `Validation.gs` |
| AI service | `AIService.gs` (Gemini/OpenAI adapter, input minimisation, retries, safety checks), `Prompts.gs` (content schemas + default prompts) |
| Content | `ContentService.gs` (AI Workspace, versions, review submission, production briefs, prompt admin) |
| Media production | `MediaService.gs` (tasks, versioned uploads, submit, downloads, thumbnails, final copies, media library) |
| Review | `ReviewService.gs` (13-item checklist, content and media reviews, feedback files) |
| Approval | `ApprovalService.gs` (decisions bound to exact content/media versions) |
| Publishing | `PublishingService.gs` (schedule, record URL/evidence per platform, metrics) |
| Reports | `ReportService.gs` (dashboard, 5 report kinds, CSV/XLSX/PDF export) |
| Administration | `AdminService.gs` (reference data, role-permission matrix, backup list), `UserService.gs` (users, settings) |

## Two ways to serve the frontend
| Mode | Frontend | Transport | Identity |
|---|---|---|---|
| HTML Service | Apps Script `/exec` (doGet) | `google.script.run` | `Session.getActiveUser()` (Workspace domain deployment) |
| GitHub Pages | `app/` on github.io | `fetch` POST → `doPost` (ApiGateway.gs) | Google ID token verified on the server |
Both call the same `api*` functions, so RBAC, workflow, validation and data rules are identical.

## Request lifecycle
1. The client calls `google.script.run.apiX(args)`.
2. `handle_()` assigns a request id → `Auth_currentUser_()` (Session.getActiveUser email → domain allowlist → USERS row → roles)
   → per-user rate limit → service.
3. Services re-check permissions and object access. Writes run inside `withLock_()` (script lock) and re-read data inside the lock.
4. Status changes only happen in `Workflow_apply_()`, which writes STATUS_HISTORY + AUDIT_LOGS and sends notifications.
5. Errors become `{ok:false, error:{code, message (Thai)}}`. No stack traces leave the server.

## AI generation flow
1. `apiContentGenerate(newsId, type)` → permission `content.ai` + assigned CONTENT_EDITOR + status CONTENT_PROCESSING / CONTENT_REVISION
   (APPROVED/SCHEDULED allowed but invalidates the approval) + `ai_enabled` + per-user hourly limit.
2. Facts are built from the news with contacts, phones and emails removed; the saved Key Message/headline is added as CONTEXT.
3. Provider call **outside the lock** (UrlFetchApp, 3 attempts with backoff on 429/5xx).
4. JSON parse → schema normalisation → warnings (numbers not in the source, injection-like input, NEEDS_CHECK markers).
5. Inside the lock: re-check the gate, store a new AI_CONTENTS DRAFT version (model, prompt version, input version). AI never changes status.
6. A human edits/saves (new versions), then "ส่งตรวจสอบ" → CONTENT_REVIEW (requires a FULL_CONTENT version).

## Media → review → approval → publishing
- **Media**: one task per requested media type (`…-M01`). The assigned creator uploads versions (never overwritten, named
  `PR-2570-00001_M01_BANNER_V01.png`) and submits; when every task is SUBMITTED/PASSED the news moves to MEDIA_REVIEW.
- **Review**: the assigned reviewer fills the 13-item checklist; the server derives the result. Media FAIL → task REVISION; when no task
  waits for review and any failed, the news goes to MEDIA_REVISION. A creator can never review their own version.
- **Approval**: APPROVE stores the FULL_CONTENT version id and each task's version id. `Approval_currentValid_` re-checks that these are still
  current, so any later content/media change voids the approval. Finals are copied to `06_APPROVED` outside the lock (repair job `COPY_FINALS`).
- **Publishing**: only the assigned publisher, only with a valid approval, only requested platforms; media versions come from the approval.
  A platform is "published" only with an https URL or an evidence file. News status follows: SCHEDULED → PARTIALLY_PUBLISHED → PUBLISHED.
  No platform API is called; integrations would be separate adapters.

## Load order (important)
Apps Script evaluates files in push order and some files read `Config.gs` constants when they load.
`.clasp.json` must keep `"filePushOrder": ["dist/Config.gs","dist/Utils.gs","dist/ErrorHandler.gs"]` (see `.clasp.json.example`).
The test runners load files in the same order.

## Design trade-offs (Google Sheets is not a SQL database)
- Each table is read once per execution; lookups use per-column indexes built lazily on that read (`Db_columnIndex_`) and dropped on write.
  Volume test: 10,000 news (~210k rows) → full report ~2 s of compute (excluding Sheets I/O). Archive old fiscal years beyond ~5,000 news.
- One script lock serialises writes. Simple and safe at school scale; slow work (email) goes to the queue.
- No transactions: idempotency keys (REQUEST_LOGS), `row_version` and repair jobs (`FINALIZE_FOLDER`) compensate.
