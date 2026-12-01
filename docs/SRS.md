# SRS — Requirements summary, assumptions and delivery status

The full requirement text is the PR-PCSHSCR Master Prompt. This file records how it was interpreted, what is built, and what is open.

## Reference files
`references/รายละเอียดข่าว.docx`, `workflow-01.png`, `workflow-02.png` were **not provided**. The workflow, 5W1H fields and AI rules were
taken from the Master Prompt only. **To confirm with the school** once the files are available:
- exact 5W1H field list and which fields are mandatory per news category;
- the AI Content Assistant rules in รายละเอียดข่าว.docx (Phase 4 is designed against the Master Prompt §10 until then);
- whether the workflow diagrams add steps or roles not in §6.

## Phase 4 decisions
- `references/รายละเอียดข่าว.docx` is still missing; AI rules follow Master Prompt §10. Prompts are editable (AI_PROMPTS) so the school can align them with the document later.
- One AI call per tab, on demand (no bulk "generate all") to keep cost predictable and each result reviewable.
- The completeness tab never calls AI (rule-based score, §10.1).
- Word-count limits are instructions to the model; the server does not count Thai words.
- Approval binding to a content version (§13) is Phase 5; Phase 4 marks the submitted versions as SUBMITTED so Phase 5 can bind to them.

## Phase 5 decisions
- Publishing is manual and recorded (§14); no platform APIs. Offline channels (จอ LED, เสียงตามสาย) are confirmed with an evidence file instead of a URL.
- Media files ≤ `max_upload_mb` go through the server; larger files (video) are versioned as verified Google Drive links.
- The checklist result is computed on the server; the reviewer cannot mark "pass" while an item is FAIL.
- "Compare versions" shows two versions side by side (preview, notes, review feedback); no pixel diff.
- Approvers are not blocked from approving news they edited themselves (not required by the spec); reviewers are.

## Phase 6 decisions
- Report metrics use the latest PUBLICATION_METRICS snapshot per publication (metrics are cumulative), not the sum of snapshots.
- Turnaround and response times are reported in working hours/minutes (same rules as SLA).
- "Reasons for revision" in the AAR are the most frequently failed checklist items from REVIEWS.
- XLSX is produced by exporting a temporary Google Sheet with the script's own OAuth token (server side), then trashing it; PDF is rendered from HTML.
- Every export is also saved to `03_EXPORTS/Monthly` (or `Annual` for the fiscal-year report).
- SUPER_ADMIN always keeps `user.manage` and `settings.manage` (cannot be removed in the matrix) to prevent lock-out.

## Assumptions
1. Deployment: Execute as owner, access limited to the school domain (Master Prompt §24 default).
2. Every registered, active user implicitly has the USER role.
3. Submission requires only general information + activity description + certifications; missing 5W1H details are handled by the
   coordinator through NEED_INFO (so the score is advisory, not a blocker).
4. SLA counts working minutes, Mon–Fri 08:30–16:30 Bangkok, minus admin-defined holidays; "1 working day" = 480 minutes.
   Defaults: CRITICAL 15 min / 4 h, HIGH 30 min / 1 day, NORMAL 2 h / 3 days, LOW 4 h / 5 days (upper bounds of the given ranges).
5. Learning areas (8 national core-curriculum groups + student activities) are seeded; the school's own work groups/departments are not
   known and must be added by the admin.
6. Fiscal year 1 Oct–30 Sep (BE); academic year starts in May (setting).
7. Tailwind CSS: the spec asks for a Tailwind production build. Because Node was not available to run a Tailwind build, the UI uses a
   hand-written design-system stylesheet (`frontend/styles/app.css`) with the specified colours, fonts and components. Switching to
   Tailwind later only requires adding the Tailwind CLI to `scripts/build.js`.
8. SweetAlert2 replaced by a small built-in modal/toast system (allowed by §3).

## Delivery status by phase
| Phase | Status |
|---|---|
| 1 Foundation — architecture, schema (34 sheets), workflow + permission matrices, structure, idempotent setup, migrations | **Done** |
| 2 Auth & User Portal — auth, RBAC, dashboard, 5-step form with auto-save, uploads/Drive links, My News, tracking, notifications, survey | **Done** |
| 3 Admin core — admin dashboard (real data + charts + filters), inbox, assignment with workload, Kanban with server-checked drag & drop, status management, SLA (working hours, holidays, pause/resume, overdue/due-soon scan), calendar (month/week/list) | **Done** |
| 4 AI Content Assistant — provider adapter (Gemini/OpenAI), 5W1H validation, analysis, key message, headlines, multi-platform content, production brief, AI workspace (12 tabs), content versions, prompt admin | **Done** (not yet run against a real provider — see TEST_CASES) |
| 5 Media & Approval — media production center, media version control, review center (13-item checklist), approval center (version-bound), publishing center (schedule / URL / evidence / metrics), media library | **Done** |
| 6 Analytics & management — reports (PR, executive, action plan, fiscal year, AAR) with all §20 metrics; CSV/XLSX/PDF/print export saved to 03_EXPORTS; users; role-permission matrix; reference data editors (categories, media types, platforms, departments, SLA, holidays); settings; audit logs; backups list | **Done** (LINE notifications not built — see backlog) |
| 7 Testing & deployment — unit/integration/security tests (85, Node + browser), volume test, responsive + XSS crawl, diagnostics for the real deployment, UAT checklist, deployment guide, manuals, limitations | **Done locally** — the UAT on a real Apps Script deployment (docs/UAT_CHECKLIST.md) needs the school's Google account |

## Open items (backlog)
- LINE Messaging adapter (needs a mapping from users to LINE user IDs — not in the schema).
- School logo display from `school_logo_file_id`.
- Reconciliation job for Drive files without ATTACHMENTS/MEDIA_VERSIONS rows (FINALIZE_FOLDER and COPY_FINALS repairs exist).
- Platform API adapters for publishing (Facebook/YouTube/LINE) — only if the school obtains approved API access.
- Fiscal-year archiving.
