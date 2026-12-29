# Khagna documentation

Welcome to the Khagna docs. Start here, then go deeper as needed.

| Doc | What it covers |
|---|---|
| [01 — Product overview](01-overview.md) | What Khagna is, who it's for, feature tour |
| [02 — Architecture](02-architecture.md) | Stack, modules, request flows, key design decisions |
| [03 — Data model](03-data-model.md) | Every table, relations, the scraped-beats-manual rule |
| [04 — API reference](04-api-reference.md) | All pages + every API endpoint with examples |
| [05 — Crawler guide](05-crawler-guide.md) | Tempe grocery crawler: retailers, anti-bot reality, LLM role, images, running & scheduling |
| [06 — Deployment & operations](06-deployment.md) | Env vars, Vercel, cron, GitHub Pages preview, CI, runbook |
| [07 — USA credit-card catalog](07-usa-cards.md) | The 44-card catalog, sources, how contacts/fees are verified |
| [08 — Wallet API](08-wallet-api.md) | Per-user cards, holder types, choice categories, offers, export |
| [09 — Admin](09-admin.md) | Admin role, admin panel, API, catalog write lock, audit log |
| [10 — Transactions & insights](10-transactions.md) | Manual/CSV transactions, categorizer, rewards insights |
| [11 — Wallet UI](11-wallet-ui.md) | /wallet screens and components |
| [12 — Design system & PWA](12-design-and-pwa.md) | Tokens, components, mobile rules, installable app, offline |
| [13 — Status & handoff](13-status-and-handoff.md) | What is done, what is not, production runbook, known issues |
| [14 — Community offers](14-community-offers.md) | Shared offers with unverified, reported and conflict badges, moderation |
| [15 — Wallet import format](15-wallet-import-format.md) | YAML/JSON file an AI agent or script can produce |
| [16 — Offers capture guide](16-offers-extraction-guide.md) | Safe ways to capture your offers (read the terms warning) |
| [17 — Data sources](17-data-sources.md) | Plaid, aggregators, issuer APIs, CFPB 1033, export formats, terms |
| [18 — Sign-up bonuses](18-signup-bonuses.md) | Catalog bonuses, tracking, progress |
| [21 — Agent access](21-agent-access.md) | Scoped tokens, approval queue, replay, rate limit, threat model |
| [22 — Agent guide](22-agent-guide.md) | Copy-paste guide for an AI assistant or script (auth, routes, suggestions) |
| [27 — Accounts and statements](27-accounts-and-statements.md) | Card statement history, bank accounts, their routes and JSON contract |
| [28 — Bank export guides](28-bank-export-guides.md) | How users download their own data, bank by bank |
| [29 — Import without typing](29-import.md) | File drop zone, page and screenshot scan, built-in model, agent instructions |

**Fastest paths:**
- *Just want to run it?* → README.md, then `06-deployment.md`.
- *Adding a retailer or fixing a selector?* → `05-crawler-guide.md`.
- *Building a new feature?* → `02-architecture.md` + `03-data-model.md` + `04-api-reference.md`.
