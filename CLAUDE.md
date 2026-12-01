# CLAUDE.md — PR-PCSHSCR Project Rules

ระบบ PR-PCSHSCR — Smart Public Relations Management System
โรงเรียนวิทยาศาสตร์จุฬาภรณราชวิทยาลัย เชียงราย

This file is the single source of project conventions. Read it before changing code.

## Fixed technology decisions (do not change)
- Backend: Google Apps Script (V8), HTML Service, `google.script.run`.
- Database: Google Sheets only (`PR-PCSHSCR_DATABASE`). No Firebase/Supabase/SQL.
- Files: Google Drive (Folder ID / File ID references). Never store base64 media in Sheets.
- AI: Gemini (default) or OpenAI via `AIService.gs` adapter. Keys only in Script Properties.
- Auth: Google Workspace account, Domain allowlist + `USERS` allowlist + RBAC, all server-side.

## Layout
- `src/` — Apps Script `.gs` files + `appsscript.json`. One responsibility per file.
- `frontend/` — HTML/CSS/JS sources. `scripts/build.js` inlines them into `dist/`.
- `dist/` — the clasp root (`rootDir` in `.clasp.json`). Generated; do not edit by hand.
- `tests/unit` — Node `node:test` tests that load `.gs` files in a VM with mocks (`tests/helpers/gas-loader.js`).
- `docs/` — SRS, architecture, schema, workflow, permissions, security, deployment, manuals.

## Code conventions
- Functions ending in `_` are private (not callable from the client, hidden from the editor Run menu).
- The ONLY client-callable functions are the `api*` functions in `src/Code.gs`. Every one goes through
  `handle_()` (ErrorHandler.gs), which authenticates, rate-limits, assigns a request ID and maps errors.
- Never trust role, email, user ID or status sent by the client. Identity comes from `Auth_currentUser_()`.
- Every status change goes through `Workflow_transition_()` — never write `status` directly elsewhere.
- Sheet columns are found by header name (`Db_` in Database.gs). Never use row numbers as keys.
- Primary keys are UUIDs (`Utilities.getUuid()`); human codes (`PR-2570-00001`) are separate.
- All writes pass through `Db_` which sanitizes formula-like text (`= + - @`) and bumps `row_version`.
- Critical sections use `withLock_()`. Never call AI or UrlFetch while holding a lock.
- Dates are stored as ISO 8601 UTC strings; displayed in Thai Buddhist era, Asia/Bangkok.
- User-facing messages are Thai. Code, sheet names and columns are English snake_case.
- No mock data, fake buttons, or LocalStorage-as-database in production code.
- Do not claim tests passed unless they were actually run; record results in `docs/TEST_CASES.md`.

## Commands
- `npm install` — dev tooling (clasp)
- `npm run build` — build `dist/`
- `npm test` — unit tests (Node 18+)
- `npm run push` — build + `clasp push` (requires `.clasp.json`; never deploy production without approval)
