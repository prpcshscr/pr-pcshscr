# SECURITY

## Identity
- Web App deployed **Execute as: Me (owner)**, **Who has access: Anyone within [school domain]** (`appsscript.json` → `USER_DEPLOYING` / `DOMAIN`).
  Users never get access to the spreadsheet or Drive folders.
- Identity = `Session.getActiveUser().getEmail()`. `Session.getEffectiveUser()` (the owner) is never used as a user identity.
  An empty email (consumer accounts, cross-domain access) is rejected with `AUTH_NO_EMAIL`.
- **Must be verified on the real deployment** (see DEPLOYMENT.md step 7): sign in with a second domain account and confirm that
  account's email (not the owner's) appears in the header. If the school's Workspace settings hide the email, do not go to
  production; use the fallback below.
- **GitHub Pages mode (implemented, `ApiGateway.gs`)**: the browser signs in with Google Identity Services and sends the ID token
  with every `doPost` call. The server verifies it with Google's tokeninfo endpoint and checks `iss`, `aud` (= Script Property
  `GOOGLE_CLIENT_ID`), `exp`, `email_verified` and the domain allowlist; then the normal USERS allowlist + RBAC apply. Verified tokens are
  cached by SHA-256 hash until shortly before expiry. Only `api*` functions are reachable. The token lives in `sessionStorage` (cleared
  when the tab closes). `app/config.js` holds public values only (Web App URL, OAuth client id) — never keys or Sheet/Drive IDs.
- Access checks run in order: allowed domain (`ALLOWED_DOMAINS`, fail-closed when empty) → registered in USERS → `is_active`.

## Authorization
- Every client-callable function is an `api*` function in `Code.gs` and goes through `handle_()` → `Auth_currentUser_()`.
- All other functions end with `_` (private in Apps Script; not callable via `google.script.run`). `scripts/validate.js` and a unit test
  enforce this naming rule.
- RBAC + object-level checks: see ROLE_PERMISSION_MATRIX.md. Unauthorized object access returns NOT_FOUND.
- The setup entry points (`runSetup`, `runMigrations`, `runVerifyInstallation`, `runDiagnostics`) must be public to appear in the editor's Run menu.
  They refuse to run unless the active user is the script owner **and** equals `ADMIN_EMAIL`; `runSetup` also stays locked after the first
  run (`SETUP_LOCK=LOCKED`) until an admin sets it to `UNLOCKED` by hand.
- Trigger handlers (`trigger_*`) refuse to run when called by a signed-in user other than the owner.
- There is no generic "read sheet X" endpoint. Only shaped data for the current user is returned.

## Input / output
- Server-side whitelist of writable fields (`NEWS_EDITABLE`, `DETAIL_EDITABLE`); status, owner, codes and versions are server-only.
- Text is trimmed and length-limited; dates validated; enums checked.
- **Formula injection**: every cell write is passed through `sanitizeCell_()` (prefixes `= + - @ \t \r` with `'`). CSV export applies the same guard.
- **XSS**: the frontend escapes every dynamic value with `esc()` before inserting HTML; login page uses auto-escaping `<?= ?>`.
- **Files**: extension allowlist (setting), MIME/extension match, magic-byte check, size limit (setting). Large files only as verified
  Google Drive links (the system account must be able to open them). Files are never shared "Anyone with the link".
- Downloads re-check access to the parent news every time; small files are streamed through the server.

## Abuse and integrity
- Rate limit per user per minute (`rate_limit_per_minute`, CacheService window; best-effort, not atomic).
- Duplicate submission: idempotency keys for draft creation and submission (REQUEST_LOGS).
- Lost updates: `row_version` optimistic concurrency → `CONFLICT`.
- News numbers: allocated under the script lock from RUNNING_NUMBERS; never reused (gaps allowed).
- CSRF: `google.script.run` calls are made by Google's own client inside the Apps Script iframe and carry the user's Google session;
  there are no state-changing GET handlers (`doGet` only renders). No custom cookies/tokens are used, so classic CSRF does not apply.

## Secrets and logs
- API keys/tokens only in Script Properties; never in sheets, code, Git, or responses. `.env.example` holds placeholders only.
- Logs and AUDIT_LOGS details pass through `redact_()` (removes emails and long tokens). Production errors return Thai messages only,
  never stack traces (`APP_ENV=development` adds a redacted message for debugging).

## Media, review, approval, publishing
- Upload: assigned creator only; extension allowlist + MIME + magic bytes + size; every upload is a new file (never overwritten).
- Downloads re-check access each time; the news owner can download only FINAL (approved) files; drafts are staff-only.
- Separation of duties: reviewer ≠ creator of the reviewed version (checked at review time, not only at assignment).
- Approval is bound to exact versions; any later change voids it, and publishing is refused without a valid approval.
- Published media versions are taken from the approval on the server — the client cannot choose which file was "published".
- A platform cannot be marked published without an https URL or an evidence file; publication dates in the future are refused.

## Reports and administration
- Reports use the same visibility as the admin list (`news.view_all` or assigned news only) and require `report.export` / `dashboard.executive`.
- Exports escape formulas (CSV/XLSX) and HTML (PDF). The OAuth token used for the XLSX export stays on the server.
- Reference data, permission matrix and settings changes are SUPER_ADMIN-only and audited; reference rows are deactivated, never deleted.

## AI
- Keys only in Script Properties. Calls are server-to-server and the key goes in a header (Gemini `x-goog-api-key`, OpenAI `Authorization`), never in a URL or to the browser.
- Data minimisation: submitter contact, phone numbers, emails, 13-digit IDs and long tokens are removed; internal IDs are not sent. Editors can see exactly
  what will be sent (AI Workspace → ตรวจสอบความครบถ้วน → "ข้อมูลที่จะส่งให้ AI"). Names of people in the news (organisers, teachers, award recipients)
  are sent because the content needs them; avoid entering student personal data beyond what will be published.
- Prompt injection: user data is sent as a JSON block labelled untrusted, the system prompt forbids following instructions inside it, output must match a
  fixed schema (unknown keys dropped), and injection-like phrases are flagged to the human reviewer.
- AI has no tools or permissions: it only returns text; results are DRAFT versions; status changes, approval and publishing stay human actions.
- Numbers in the output that do not appear in the source are flagged as possible fabrication.
- Per-user hourly limit (`ai_max_calls_per_hour`) controls cost and abuse. `ai_enabled=false` switches AI off; manual writing always works.

## Known limitations
- `getActiveUser()` behaviour depends on Workspace settings; it must be tested on the real deployment.
- Rate limiting via CacheService is approximate.
- One script lock serialises writes; under heavy concurrent use some requests may get `LOCK_TIMEOUT` and must retry.
- The fabrication check covers numbers only; names, places and claims still need human review (every AI result says so).
- Lucide and Chart.js load from public CDNs (pinned versions). For stricter environments, self-host them in `frontend/` and inline at build.
