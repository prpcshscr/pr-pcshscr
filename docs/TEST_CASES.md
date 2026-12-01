# TEST CASES & RESULTS

## How tests run
- `tests/helpers/gas-mocks.js` — in-memory fakes of SpreadsheetApp, DriveApp, PropertiesService, CacheService, LockService, Session,
  ScriptApp, MailApp, Utilities. Tests run the **real** `src/*.gs` code against them.
- `npm test` → `tests/run-node.js` (Node 18+).
- `tests/run-browser.html` — same tests in a browser (serve the project root over HTTP, open the page).
- `tests/ui-harness.html` — renders the real frontend against the real backend code with test fixtures (`tests/fixtures/ui-seed.js`),
  switching between test users. Local development only; contains fictional test data.

## Results (run 2026-12-01)
Node.js was **not installed** on the development machine, so `npm test` was **not run**. The identical suite was run with
`tests/run-browser.html` in Chromium (V8): **43 / 43 passed**. A probe confirmed failing assertions are reported.

UI smoke test (tests/ui-harness.html, desktop + 375px mobile), no console errors:
- USER: dashboard counts; 5-step form with auto-save; 5W1H score on review; certification; submit → `PR-2570-00003`; no duplicate drafts; My News list (mobile card layout).
- PR_COORDINATOR: dashboard cards + charts; inbox; receive (media sub-tasks M01/M02 created); assign content editor (workload shown); confirm ASSIGNED; timeline; Kanban counts; invalid drag (SUBMITTED → รออนุมัติ) refused and card returned; calendar events.
- SUPER_ADMIN: users, settings, audit pages; News Inbox correctly forbidden (no `news.receive`).

`scripts/build.js` and `scripts/validate.js` were **not executed** (need Node). The browser UI harness performs the same include-inlining as build.js.

## Automated cases
| # | Area | Case | Result |
|---|---|---|---|
| 1–16 | Unit | fiscal/academic year (BE, Bangkok), news codes, formula sanitising, log redaction, 5W1H rules (advance/post/award/online), completeness 100%, date consistency, magic bytes, Drive URL, SLA working minutes / weekends / holidays / early start, pagination clamp | pass |
| 17 | Setup | idempotent re-run: no duplicate roles/users/triggers; verify OK | pass |
| 18 | Setup | `runSetup` refuses non-owner; locked after first run | pass |
| 19 | Auth | reject empty email, other domain, unregistered, suspended | pass |
| 20 | Auth | API returns Thai error envelope, no stack trace | pass |
| 21 | Draft | same idempotency key → one record | pass |
| 22 | Security | client cannot set status/owner/code | pass |
| 23 | Submit | sequential unique codes; retry with same key returns same code; one history row | pass |
| 24 | Submit | Drive folder created and renamed to code; coordinator notified; history fields complete; SLA due set | pass |
| 25 | Submit | rejected without certifications | pass |
| 26 | Security | USER cannot read/edit another user's news by ID; cannot list admin | pass |
| 27 | Security | USER cannot change status, assign, view admin dashboard, manage users | pass |
| 28 | Workflow | cannot skip SUBMITTED → APPROVED/PUBLISHED | pass |
| 29 | Workflow | NEED_INFO requires remark; owner edits + resubmits; code unchanged | pass |
| 30 | Workflow | owner cannot edit after submission | pass |
| 31 | Workflow | ASSIGNED needs editor; content path; editor holding REVIEWER role cannot approve own content | pass |
| 32 | SoD | editor cannot also be assigned reviewer | pass |
| 33 | Approval | no approval record → cannot approve; SUPER_ADMIN cannot approve; REJECTED with reason | pass |
| 34 | Publishing | cannot mark PUBLISHED until every requested platform has a recorded URL | pass |
| 35 | Approval | change after approval invalidates approval → CONTENT_REVISION by SYSTEM | pass |
| 36 | Concurrency | stale row_version → CONFLICT | pass |
| 37 | Injection | formula text stored literally | pass |
| 38 | Export | CSV requires permission; formulas prefixed | pass |
| 39 | Upload | wrong extension, spoofed PNG rejected; valid PNG stored; other user cannot download | pass |
| 40 | Notifications | own only; mark all read | pass |
| 41 | Rate limit | over limit → RATE_LIMIT | pass |
| 42 | Queue | dedupe; retry with backoff; FAILED after max attempts | pass |
| 43 | API surface | only api*/doGet/run*/trigger_* are public | pass |

## Phase 4 — AI Content Assistant (run 2026-12-01, browser runner: full suite **61 / 61 passed**)
The AI provider is a fake `UrlFetchApp` (tests/helpers/gas-mocks.js); no real Gemini/OpenAI call was made.

| # | Case | Result |
|---|---|---|
| 44 | AI off by default → NOT_CONFIGURED, no external call; manual writing works | pass |
| 45 | Missing AI_MODEL reported; no hard-coded model | pass |
| 46 | Gemini request: key in header (not URL), called outside the lock, no phone/email/contact sent, data marked untrusted, JSON response mode | pass |
| 47 | Result saved as DRAFT with model, prompt version, input version; news status and row unchanged; audited | pass |
| 48 | Invalid JSON / missing required fields → error, nothing stored | pass |
| 49 | Normalisation: ≤2 objectives, ≤3 ideologies, unknown keys dropped, ```json fences, required hashtags | pass |
| 50 | Numbers not in the source flagged; injection-like source text flagged | pass |
| 51 | Only the assigned content editor generates/edits; USER cannot open the workspace; reviewer read-only; 12 tabs | pass |
| 52 | Versions: new row per save, old draft SUPERSEDED, stale base → CONFLICT, history order | pass |
| 53 | Submit for review needs FULL_CONTENT; drafts → SUBMITTED; editing locked during review | pass |
| 54 | Content edit after approval invalidates the approval → CONTENT_REVISION | pass |
| 55 | 429 retried then success; 400 not retried | pass |
| 56 | OpenAI adapter: Bearer auth, json_object, configured model | pass |
| 57 | Per-user hourly AI limit | pass |
| 58 | Prompt admin: new active version, used by next generation (`v1+v2`) | pass |
| 59 | Content larger than a cell stored in Drive `03_CONTENT` and read back | pass |
| 60 | Production brief: defaults from saved content, read-only fields protected, permissions | pass |
| 61 | Migration 002 seeds prompts once; new columns present | pass |

UI smoke test (tests/ui-harness.html with a clearly labelled fake AI): editor opens AI Workspace (12 tabs) → generates Key Message
(version, model, prompt version and warnings shown) → edits and saves v2 → history shows v2/v1 with restore → generates รายละเอียดข่าว
(required hashtags present) → Production Briefs pre-filled with the saved Key Message → ส่งตรวจสอบ → status กำลังตรวจสอบเนื้อหา and
workspace becomes read-only. SUPER_ADMIN edits the LINE prompt → v2. No UI errors.

## Phase 5 — media, review, approval, publishing (run 2026-12-01, browser runner: full suite **74 / 74 passed**)
| # | Case | Result |
|---|---|---|
| 62 | Happy path: approve (bound to content + media versions) → final copied as `…_M01_BANNER_FINAL.png` → schedule → URL publish (PARTIALLY_PUBLISHED) → evidence publish (PUBLISHED) → metrics → COMPLETED → owner library + download | pass |
| 63 | Versions V01/V02 kept, never overwritten, naming convention | pass |
| 64 | Upload only by the assigned creator, only in production/revision; last submission moves news to MEDIA_REVIEW | pass |
| 65 | Checklist: all 13 items required, FAIL/NA need reason, unknown results rejected | pass |
| 66 | Content review FAIL → CONTENT_REVISION with listed items; editor cannot review; content-only news can be proposed | pass |
| 67 | Media FAIL → MEDIA_REVISION → V02 → review again; old version cannot be reviewed | pass |
| 68 | Creator cannot review own version (assignment refused, and refused at review time) | pass |
| 69 | Approval: SUPER_ADMIN cannot approve; reason required; CHANGES_MEDIA path; unreviewed media blocks approval; REJECT blocks publishing | pass |
| 70 | New media upload after approval voids the approval and blocks publishing | pass |
| 71 | Swapping the current version voids the approval (no publishing of a different file) | pass |
| 72 | Publishing validation: non-requested platform, http URL, no URL/evidence, future date, non-publisher | pass |
| 73 | Owner downloads finals only; drafts staff-only | pass |
| 74 | Migration 003 backfills media codes; COPY_FINALS repair job registered | pass |

UI smoke test (tests/ui-harness.html): creator uploads V01 and submits → reviewer fills checklist (incomplete form refused; one FAIL) →
news to "กำลังแก้ไขสื่อ" → creator sees feedback, uploads V02, submits → reviewer passes and proposes → approver sees details, review
results, content and media preview, approves → publisher copies caption, records 2 platforms (PARTIALLY_PUBLISHED → PUBLISHED) →
owner sees the final file and links on the news page and in คลังผลงาน. No UI errors.

## Phase 6 — reports & administration (run 2026-12-01, browser runner: full suite **82 / 82 passed**)
| # | Case | Result |
|---|---|---|
| 75 | Report figures from real records: counts, revisions, latest metrics snapshot, versions, survey, per person, top reach, AAR failed-checklist reasons | pass |
| 76 | Filters give an empty report with nulls (no invented data); executive report has its own sections; USER forbidden; daily granularity | pass |
| 77 | CSV export: all sections, BOM, formula guard, saved to 03_EXPORTS/Monthly, audited; invalid format refused | pass |
| 78 | XLSX export: one sheet per section, server-side token, temp spreadsheet trashed, saved to Annual; token never returned | pass |
| 79 | PDF export: HTML escaped, saved | pass |
| 80 | Reference data: create/update/deactivate, validation (code, https, enum, duplicates), JSON keys preserved, inactive hidden from form, SLA row used | pass |
| 81 | Permission matrix: change takes effect; SUPER_ADMIN admin rights locked; non-admin forbidden | pass |
| 82 | Backups: listed with verification status; retention trims old files | pass |

One defect was found and fixed while writing these tests: the AAR "reasons for revision" used the generic status remark; it now
counts the failed checklist items. UI smoke test: dashboard filters (incl. academic year, assignee), reports page for PR and AAR,
CSV/PDF download, reference-data create, holiday editor, permission matrix (2 locked boxes), backup list. No UI errors.

## Phase 7 — local verification (run 2026-12-01)

### Node.js (now installed, v26.14.0)
- `npm run validate` → OK (syntax of every .gs file, public-function allowlist, secret scan)
- `npm test` → **85 / 85 passed** in Node (same suite also passes in the browser runner)
- `npm run build` → 33 files in `dist/` (31 .gs + appsscript.json + index.html + login.html), no unresolved includes

### Performance (tests/perf/volume.js, in-memory — algorithmic cost only, excludes Google Sheets I/O)
| Operation | 3,000 news before | 3,000 news after | 10,000 news after |
|---|---|---|---|
| Full PR report | 89,700 ms | 558 ms | 1,998 ms |
| Report filtered by assignee | 22,477 ms | 422 ms | 1,464 ms |
| Media library page | 10,308 ms | 175 ms | 625 ms |
| Admin dashboard | 203 ms | 188 ms | 582 ms |
| Admin list / Kanban / My news | ≤ 57 ms | ≤ 60 ms | ≤ 216 ms |
Fix: per-column indexes (`Db_columnIndex_`) used by `Repo_findById_` / `Repo_where_`, and media-library links computed only for the current page.
Real Sheets read times must be measured on the deployment with Diagnostics.

### Diagnostics (new)
`runDiagnostics` (editor) / Settings → "ตรวจสอบระบบ" (web): 13 checks. Tests 83–85: healthy install passes all checks with temp files trashed and no
secrets/emails in the output; missing backup, FAILED jobs and empty `getActiveUser()` are reported; indexes stay correct after writes.

### Responsive + XSS crawl (tests/ui-crawl.js in tests/ui-harness.html)
28 pages × 8 roles × 3 widths (1280 / 768 / 375 px) = 84 page views, with hostile HTML/JS seeded in title, short title, description,
organizer, teacher list, comment and NEED_INFO remark.
- First run: **every page overflowed horizontally at 375 px** (home page by 233 px). Causes: grid items could not shrink below long
  content; the top bar had too many fixed-width items; 5W1H score bars had a fixed minimum width. Fixed in `app.css`.
- Final run: **84 / 84 pages without overflow, error state or empty page; 0 injected scripts executed**; hostile strings are shown as
  literal text and create no elements.
- The crawl also triggered the per-user rate limit (60 requests/min) — expected behaviour; the crawl lifts the limit for its own run only.

## GitHub Pages mode (run 2026-12-01)
- `npm test` → **92 / 92 passed** (7 new gateway tests): valid token → correct user and roles; missing / garbled / Google-rejected / wrong
  audience / wrong issuer / expired / unverified-email tokens → AUTH_TOKEN; non-school domain → AUTH_DOMAIN; unregistered → AUTH_NOT_REGISTERED;
  only `api*` reachable (setup, triggers, private functions, `eval`, `constructor` → NOT_FOUND); another user cannot read my news; token cache
  keyed by hash; missing GOOGLE_CLIENT_ID → NOT_CONFIGURED; HTML Service mode unaffected.
- `tests/pages-harness.html` (real `app/index.html` → fetch → real `doPost` → in-memory Sheets/Drive, simulated Google sign-in):
  sign-in screen shown before any data call; teacher signs in → dashboard; draft → photo upload → submit `PR-2570-00005`; repeated submit returns
  the same code; teacher blocked from admin API; coordinator receives the news and sees it in the inbox; unregistered and Gmail accounts get
  the right message on the sign-in screen; an expired token sends the user back to sign-in and clears the stored token.
- Not tested: real Google sign-in and tokeninfo, CORS behaviour of the real `/exec` endpoint from github.io — requires the OAuth client and deployment (DEPLOYMENT.md 7.1).

## Not yet tested (needs a real Apps Script deployment or later phases)
- `Session.getActiveUser()` returning the visitor's email on the school's real Workspace deployment (DEPLOYMENT.md §7) — **must be done before production**.
- Real Sheets/Drive quotas, Shared Drive folders, execution-time limits, real concurrent users and LockService contention.
- Email sending through MailApp; time-driven triggers firing.
- Backup copy + restore drill on a test project.
- XSS in a real browser with hostile input across every page (escaping is applied everywhere; covered by code review, not an automated test).
- **A real Gemini/OpenAI call** (needs an API key and a model name): response format, Thai output quality, latency within
  the Apps Script time limit, and the provider's safety filtering.
- XLSX export through the real `docs.google.com/.../export?format=xlsx` endpoint and PDF rendering of Thai fonts by Apps Script.
- Real Drive behaviour for media: thumbnails (`getThumbnail`), `makeCopy` of finals into Shared Drives, large uploads near the
  HTML Service payload limit, and Drive links shared from other accounts.
