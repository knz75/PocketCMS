# Working on PocketCMS (for AI coding assistants)

PocketCMS is a small, finished core plus extension points. **Extend it, do not rewrite it.**
The usual right answer is a new block or a new registered item, not a change to the core.
Read this before proposing anything.

## What the core owns (leave it alone unless the task is about it)

- `core/auth`, `app/api/_lib.ts` - sessions, roles (`admin`, `editor`, `viewer`), guards
  (`guardAdmin`, `guardBlock`, `guardStaff`). Viewers may only call actions in `READ_ACTIONS`.
- `core/db`, `core/migrations` - PostgreSQL or built-in PGlite. Schema changes are new numbered SQL files
  (`NNN_name.sql`); never edit an applied migration.
- `core/declarative` - JSON blocks: spec (`spec.ts`), validation, records, admin, site pages, public forms.
- `core/sections` - page sections: `SECTION_TYPES`, `cleanSections` (all page content goes through it), `HREF`.
- `core/backup`, `core/secrets`, `core/validator` - one-file backups, encrypted keys, Ajv validation.
- `core/llm` - `structured()` for every AI call, any provider or none.

## How to extend, from cheapest to most expensive

1. **A JSON block** (no code): fields, statuses, a public form, a site page, relations.
   Format and samples: `examples/blocks/` (`README.md`, `*.block.json`); schema: `core/declarative/spec.ts`.
   Upload in the admin or `POST /api/blocks/upload`. Niche needs (salon, repairs, events) belong here, not in the core.
2. **A registered item**: a data source `registerSource()` (`core/automation/sources.ts`),
   a background job `registerJob()` / `every()` (`core/scheduler`).
3. **A section type**: add to `SECTION_TYPES`, render it in `blocks/pages/ui/page.tsx`, style it in
   `blocks/theme/themes.ts`, add a field editor in `blocks/pages/sections-editor.tsx` if needed.
4. **A code block**: `blocks/<id>/` with `manifest.json`, `server/index.ts` exporting `{ master, apply, actions }`
   and screens in `ui/`. `scripts/gen-blocks.mjs` wires it up. Every file directly in `ui/` is treated
   as a screen: put helper components in `ui/lib/` or outside `ui/`. See `blocks/products`.

## Rules the project keeps on purpose

- **AI fills the editor, a person saves.** AI output goes into a draft, passes the same validation as
  manual input and is never written to the database by itself.
- **Stay general.** No niche or demo-specific code in the core; no per-host code (Render, Vercel...):
  standard packaging plus docs. No MCP server and no new external services unless the user asks.
- **Short UI text.** Statuses of 2-3 words, errors next to the control, every upload or long action
  shows progress.
- **Translations.** Admin text uses `__()` with dictionaries `core/i18n/en.ts` and `pl.ts`;
  site text uses `core/site/i18n.ts` (14 languages, keep `{placeholders}` identical). Do not import
  admin dictionaries into public site client code.
- **Keep each file's line endings** (some files are CRLF, most are LF).

## Before deploying

- The repository is a snapshot (December 2026). Update dependencies first (`npm outdated`, `npm audit fix`),
  then run the checks below. Read the Next.js note at the end of this file before upgrading Next.js.
- A fresh production install is locked by an install code printed to the server log
  (`core/system/install-code.ts`, or set `INSTALL_CODE`). Tell the user where to find it; never disable the check.

## Checks

- `npm test` - vitest; each test file gets its own in-memory PostgreSQL (`tests/db.ts`).
  AI is mocked with `vi.mock("@/core/llm")`; tests never call a real provider.
- `npm run typecheck`, `npm run build`.
- Add a test next to the closest existing one in `tests/` for any behaviour you change.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
