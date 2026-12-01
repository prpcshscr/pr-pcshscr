# AI prompts

The prompts that the system actually sends are stored in the **AI_PROMPTS** sheet (one active version per name).
Default texts live in `src/Prompts.gs` (`DEFAULT_PROMPTS`) and are seeded as `v1` by migration `002_ai_content`.
SUPER_ADMIN edits them in the web app (เมนู "AI Prompt"); each save creates a new version and every AI result records
the prompt versions it used (`AI_CONTENTS.prompt_version`, e.g. `v1+v2` = BASE v1 + task prompt v2).

The files in this folder document the design of each prompt group. They are not loaded at runtime.

- [news-analysis.md](news-analysis.md) — BASE rules, ANALYSIS, KEY_MESSAGE, HEADLINES
- [content-generation.md](content-generation.md) — FULL_CONTENT
- [platform-caption.md](platform-caption.md) — BANNER, NEWSLETTER, FACEBOOK, LINE, WEBSITE, TIKTOK, SHOT_LIST
