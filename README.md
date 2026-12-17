# PocketCMS

A self-hosted CMS for small businesses where the site is built from blocks, and new blocks are
plain JSON descriptions that an optional AI can write from one sentence.

"Repairs: client, car, stages accepted → waiting for parts → done, a booking form on the site" becomes
a section in the admin, pages on the site and a form for visitors. The core never runs generated code:
it only reads a description and checks it the same way it checks a file you upload yourself.

English · [Русский](README.ru.md) · MIT license

![Orbit Cycles, the demo site](docs/images/site.png)

## Try it in a minute

```bash
git clone https://github.com/knz75/PocketCMS.git && cd PocketCMS
npm install
npm run dev
```

Open http://localhost:3000. The installer starts. Pick **Built-in database**: an embedded PostgreSQL
([PGlite](https://pglite.dev), WebAssembly) is created in `data/`, nothing else to install.
Seven steps later you have a site and an admin panel. AI is optional and can be skipped.

Docker: `docker compose up -d` (site on port 80, data in a volume).
On a server (Docker, Render, `npm start`) the installer first asks for an **install code**: the CMS prints it to the
server log on start, so a stranger who opens a fresh site first cannot take it over. `npm run dev` skips it.
Hosting (Render, a VPS, any Node.js host): [docs/install.md](docs/install.md) (in Russian for now).
Requirements: Node.js 22+, 512 MB RAM, PostgreSQL 13+ or the built-in database.

## The demo: Orbit Cycles

**Live: [cms-uryi.onrender.com](https://cms-uryi.onrender.com)**, admin at
[/admin](https://cms-uryi.onrender.com/admin) - `demo@orbit-cycles.example` / `pedal-to-the-moon`, view-only.
It is a free instance: the first visit after a quiet spell can take about 50 seconds to wake up.

The screenshots show Orbit Cycles, a made-up shop that sells bicycles for space: a catalog of 12 products,
a test-flight booking form with statuses, an orbital depot page built from records, a galatrial championship
(trials between asteroids) with teams, a sponsor and an entry form, a button that calls mission control (with sound), and the whole site
in English, Polish and Russian. Everything was made in the admin, no code.

To open it on your machine: start the installer, pick **Built-in database**, then **Move it from a copy**
and choose [`examples/demo/orbit-cycles.cmsbackup`](examples/demo). Two accounts:
`demo@orbit-cycles.example` / `pedal-to-the-moon` can look at everything but change nothing (as on a public demo),
`owner@orbit-cycles.example` / `launch-the-rocket` can do everything. Change the owner password if you put it online.

| Page editor with live preview | A record with statuses |
|---|---|
| ![Page editor](docs/images/admin-page.png) | ![Record](docs/images/admin-record.png) |
| **Translations** | **The catalog in Polish** |
| ![Translations](docs/images/admin-translate.png) | ![Catalog in Polish](docs/images/catalog-pl.png) |

## What it does

- **Pages from sections**: hero, text, features, pricing, testimonials, FAQ, gallery, stats, contacts,
  forms, lists of records, audio; live preview while editing;
  themes with colours and fonts.
- **Your own blocks without code**: fields, relations ("repair → client"), statuses, totals ("Debt",
  "Cars in work"), visitor forms with spam protection, public pages. Upload a `block.json`
  ([examples](examples/blocks)) or describe the block in words and the AI drafts it.
- **"Tell me how you work"**: describe the business and the AI proposes a set of related blocks and
  a home page. You review the plan, then one button installs it.
- **Products and catalog**: paste a link to a product in another shop or a supplier's e-mail,
  and the AI fills the card.
- **Rules**: event → action. Notify you (Telegram, e-mail), e-mail the client, change the status,
  let the AI fill fields, call a webhook. Incoming e-mail (IMAP) and webhooks become records.
- **Payments**: Stripe, PayPal, bank transfer / BLIK.
- **Multilingual sites**: `/pl/...`, `/en/...` with a switcher and hreflang; translate by hand or with AI.
- **Admin in English, Polish and Russian**, picked from the browser language.
- **Backups and moving**: one-file backup (`.cmsbackup`) that moves the whole site to a host,
  CSV export/import, revisions with rollback, scheduled publishing.

## AI: optional, bring your own

Everything works by hand without AI. With it, you can describe a page and get it built from sections
(or ask to change one: "add pricing after the banner"), paste a price list and get a product card for each line,
design a set of linked blocks from a story about your work, restyle the site from a screenshot,
and translate the site in one click. AI never saves: it fills the editor, you look at the preview and press Save.

Connect any of:
Gemini (free key), Anthropic, OpenAI, OpenRouter, Groq, DeepSeek, any OpenAI-compatible API,
or a local model (Ollama, LM Studio) so that no data leaves the machine.
The CMS tests the model, picks the strictest output format it handles, encrypts the key,
counts tokens and stops at a monthly limit you set.

## Under the hood

- Next.js 16, React, TypeScript, PostgreSQL via `postgres.js` or embedded PGlite.
- No external services: users and sessions live in your database, files on your disk.
- Blocks are contracts (`core/registry/types.ts`); built-in ones are code in `/blocks`,
  uploaded ones are data (`core/declarative`).
- `core/capabilities.ts` lists what the CMS can and cannot do. The AI reads it, so it does not promise
  features that are not there.
- 286 tests (`npm test`), each test file on its own in-memory PostgreSQL.
- Changing it with an AI assistant? [`AGENTS.md`](AGENTS.md) tells it what the core owns and how to extend
  it instead of rewriting (Cursor, Copilot and Codex read it; Claude Code gets it via `CLAUDE.md`).

A note on the source: admin strings are written in Russian inside `__("…")`, like WordPress gettext,
with English and Polish dictionaries in `core/i18n`. Code comments are in Russian too.

## What it does not do (yet)

No shopping cart or visitor accounts, no SMS, no calendar of free slots. The built-in database works
over a single connection and suits small sites; use your own PostgreSQL for more traffic.

## Status

v1.17.5, a one-person project, developed as time allows. The code is a snapshot of December 2026:
before putting it online, update the dependencies (`npm outdated`, `npm audit`) - or ask your AI assistant to,
it will find [AGENTS.md](AGENTS.md). For changes of your own, work with your AI assistant on the same
basis; issues and feedback are welcome too.
Changes by version: [CHANGELOG.md](CHANGELOG.md). Full manual (Russian): [docs/manual.ru.md](docs/manual.ru.md).

## License

[MIT](LICENSE)
