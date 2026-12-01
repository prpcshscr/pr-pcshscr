# PR-PCSHSCR — Smart Public Relations Management System

ระบบบริหารจัดการข่าวประชาสัมพันธ์ โรงเรียนวิทยาศาสตร์จุฬาภรณราชวิทยาลัย เชียงราย

Google Apps Script web app · Google Sheets database · Google Drive storage · Thai UI · Buddhist-era dates · Asia/Bangkok.

## Status
Phases 1–6 are implemented: foundation, auth + user portal, admin core workflow, AI Content Assistant, media production /
review / approval / publishing / media library, and reports & system management. Phase 7 local testing is done; the remaining step is the
UAT on a real Apps Script deployment with the school's account — see [docs/UAT_CHECKLIST.md](docs/UAT_CHECKLIST.md). See [docs/SRS.md](docs/SRS.md) for the full status and backlog.

## Quick start
```powershell
npm install
```
```powershell
npm test
```
```powershell
npm run build
```
GitHub Pages frontend with real Google Sheets/Drive data: see DEPLOYMENT.md §7.1.
Then follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) (Thai): Script Properties → `runSetup` → deploy → **verify identity on the real deployment**.

Volume test: `node tests/perf/volume.js 10000`. Without Node, open `tests/run-browser.html` (tests) or `tests/ui-harness.html` (UI with test data) through any static server at the
project root, e.g. `python -m http.server 8765`.

## Layout
| Path | Contents |
|---|---|
| `src/` | Apps Script backend (one service per file), `appsscript.json` |
| `frontend/` | HTML, CSS and JS sources (inlined into `dist/` by `scripts/build.js`) |
| `dist/` | clasp root (generated) |
| `tests/` | mocks, runners, unit/service tests, UI harness |
| `prompts/` | design notes for the AI prompts (runtime prompts live in the AI_PROMPTS sheet) |
| `docs/` | SRS, architecture, schema, workflow, permissions, security, deployment, manuals, test results |
| `references/` | school reference files (not provided yet) |

## Documentation
[ARCHITECTURE](docs/ARCHITECTURE.md) · [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) · [WORKFLOW](docs/WORKFLOW.md) ·
[ROLE_PERMISSION_MATRIX](docs/ROLE_PERMISSION_MATRIX.md) · [SECURITY](docs/SECURITY.md) · [DEPLOYMENT](docs/DEPLOYMENT.md) ·
[USER_MANUAL](docs/USER_MANUAL.md) · [ADMIN_MANUAL](docs/ADMIN_MANUAL.md) · [TEST_CASES](docs/TEST_CASES.md) ·
[UAT_CHECKLIST](docs/UAT_CHECKLIST.md) · [LIMITATIONS](docs/LIMITATIONS.md)

Project rules for contributors and AI assistants: [CLAUDE.md](CLAUDE.md).
