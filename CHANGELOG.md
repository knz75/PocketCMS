# Changelog

Short list of what each version added. Details (in Russian): [docs/manual.ru.md](docs/manual.ru.md).

- **1.17.6** - Page editor: "Discard changes" for unsaved edits, and the admin asks before leaving a page with unsaved
  changes (another page, another section, closing the tab). History: "View" shows an old version in the live preview,
  on desktop or phone, before "Restore this".
- **1.17.5** - Install code: on a server the installer first asks for a one-time code that the CMS prints to the log
  (or `INSTALL_CODE`), so whoever opens a fresh site first cannot become its owner. Not needed with `npm run dev`.
  README and AGENTS.md: the code is a snapshot, update dependencies before deploying.
- **1.17.4** - Card grids pick 3 or 4 columns so the last row is as full as possible (6 cards: 3 + 3, not 4 + 2).
  Demo: a Galatrial championship page (teams, sponsor poster, rules, entry form with statuses).
- **1.17.3** - If the visitor's browser language exists on the site, a small banner offers it ("This page is
  available in English → Switch"), written in that language. No forced redirect, as Google recommends;
  the choice is remembered.
- **1.17.2** - Uploads show what is happening: file name, size, a progress bar with percent, then what the server
  is doing ("Checking the backup…"). Restoring a backup no longer looks frozen.
- **1.17.1** - The demo copy has a view-only account (safe to publish) and an owner account; view-only users
  now see live previews.
- **1.17** - AI for any page: describe a page and get it built from sections, or ask to change the current one;
  AI keeps only pictures and sounds already on the page and never saves by itself. Several products at once:
  paste a price list or an Excel table, check names and prices, add them all.
- **1.16.2** - Audio section: a big play button or a player, MP3/M4A/OGG/WAV uploaded like images and streamed
  with Range requests; the demo can now call mission control.
- **1.16.1** - Catalog products can be translated too (name, description, specifications); a few admin labels
  that stayed in Russian are fixed; demo site Orbit Cycles in `examples/demo`.
- **1.16** - Sites in several languages (`/pl/...`, switcher, hreflang, translation by hand or AI);
  admin and installer in Polish; admin language picked from the browser.
- **1.15.1** - Security fixes: per-block file access, atomic rate limits kept in the database,
  trusted proxies, upload size counted on real bytes.
- **1.15** - Scheduler (publish and unpublish at a set time) and revisions with rollback.
- **1.14** - File fields, attachments for the AI (screenshots, PDF, Excel, Word, ZIP), rule actions,
  incoming e-mail (IMAP) and webhooks.
- **1.13** - Standard packaging for any host: Docker, Render blueprint, Node.js archive; server checks in the installer.
- **1.12** - Moving a site to your own Linux server over SSH, checked on a real cloud server.
- **1.11** - Payments checked on real Stripe.
- **1.10** - Checked against real services (Gemini, a Telegram bot) and fixed what came up.
- **1.9** - Capabilities registry: one list of what the CMS can and cannot do, shared with the AI.
- **1.8** - Reliability and security hardening.
- **1.7** - Admin in Russian and English.
- **1.6** - Site languages and currencies.
- **1.5** - Contact buttons and messages to clients.
- **1.4** - Look and usability: themes, fonts, page sections, live preview.
- **1.3** - Payments: PayPal, bank transfer / BLIK, Stripe.
- **1.2** - Backups, CSV export and import, reminders, moving to a server.
- **1.1** - Notifications (Telegram, e-mail) by rules.
- **1.0** - "Tell me how you work": the AI designs a set of blocks; visitor forms.
- **0.9** - Relations and statuses between records.
- **0.8** - Block builder with AI.
- **0.7** - Uploadable blocks (`block.json`), no code executed.
- **0.6** - Site built from blocks: themes, pages, products, catalog.
- **0.2-0.5** - Installer in the browser, own users and sessions, AI connection (Gemini in one click).
