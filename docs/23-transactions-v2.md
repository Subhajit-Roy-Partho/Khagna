# 23 · Transactions v2: upload, label, analyse

Contract written 2026-12-16 (owner request: "user may upload their transactions, label them and have analysis on them").
Builds on docs/10 (per-card CSV import, categories, monthly insights). What exists today: manual add, CSV import per card,
auto category, delete, monthly insights (spend by category/card, estimated rewards, missed rewards).
What is missing and added here: **edit**, **labels**, **rules**, **bulk actions**, a **wallet-wide transactions page**,
more **upload formats** (OFX/QFX, QIF, files that contain several cards), and a real **analysis** view.

## Data model (additive)

```
card_transactions + excluded INTEGER DEFAULT 0      -- 1 = ignore in analysis (transfers, card payments, reimbursed)
                  + reviewed INTEGER DEFAULT 0      -- 1 = the user confirmed the category (review queue shows reviewed=0 AND category='other')
txn_labels   (id PK, user_email, name TEXT ≤ 40, color TEXT DEFAULT '', created_at, UNIQUE(user_email, name COLLATE NOCASE))   -- ≤ 50 per user
txn_label_links (txn_id INTEGER, label_id INTEGER, PRIMARY KEY(txn_id, label_id), index(label_id))
txn_rules    (id PK, user_email, pattern TEXT ≤ 80, match TEXT 'contains'|'exact', set_category TEXT DEFAULT '', set_labels TEXT DEFAULT '[]' (JSON label ids),
              set_excluded INTEGER DEFAULT 0, priority INTEGER DEFAULT 0, created_at)   -- ≤ 200 per user
```

Rule semantics: case-insensitive on the normalised merchant text (`normalizeDescription`); `exact` compares the whole normalised text.
First matching rule by `priority DESC, id ASC` decides category/excluded; labels from ALL matching rules are added.
Rules apply (a) at import/creation time before auto-categorisation (a rule beats `categorizeMerchant`), (b) on demand to existing rows.
A user's explicit edit always wins over rules for that row (`reviewed=1` rows are never changed by "apply rules").

## API (all session auth; `wallet:read` / `wallet:write` scopes for agents, docs/21; every query scoped by the user's email)

| Route | Notes |
|---|---|
| `GET /api/wallet/transactions` | wallet-wide list. Query: `from`, `to` (YYYY-MM-DD), `card` (user_card_id), `category`, `label` (id or name), `q` (merchant/note), `min`, `max`, `excluded=0\|1\|all`, `review=1` (uncategorised & unreviewed), `sort` (date\|amount), `page`, `pageSize` ≤ 200. Returns rows with `labels: {id,name,color}[]`, `card_name`, plus `total`, `sum`. |
| `PATCH /api/wallet/transactions/[txnId]` | edit `posted_on`, `merchant`, `amount`, `category`, `note`, `excluded`, `labels: string[]` (names; unknown names are created). Sets `reviewed=1` when category changes. Response may include `similar: n` = other rows with the same normalised merchant, for the "apply to all similar" prompt. |
| `POST /api/wallet/transactions/bulk` | `{ ids: number[] (≤ 500), set?: {category?, excluded?}, add_labels?: string[], remove_labels?: string[], delete?: boolean }`. Atomic (`db.batch`). Delete as an agent is queued as a proposal (docs/21). |
| `GET/POST /api/wallet/labels`, `PATCH/DELETE /api/wallet/labels/[id]` | CRUD + usage counts. Deleting a label removes its links, never the transactions. |
| `GET/POST /api/wallet/rules`, `PATCH/DELETE /api/wallet/rules/[id]`, `POST /api/wallet/rules/apply` | `apply` body `{ rule_id? , dry_run? }` returns how many rows would change / changed. |
| `POST /api/wallet/transactions/import` | wallet-wide import of normalised rows `{ rows: [{posted_on, merchant, amount, category?, note?, labels?: string[], card?: string, external_id?}], default_card_id?: number, dry_run?: boolean }`. `card` = last4 or nickname or display name matched against the wallet; unmatched rows use `default_card_id` or are reported in `unmatched` (never guessed). ≤ 1000 rows/request, same dedupe hash as docs/10. Used by file upload and by agents. |
| `GET /api/wallet/transactions/export?format=csv` | respects the same filters as GET; columns date, card, merchant, amount, category, labels (`;`-joined), note, excluded. CSV cells starting with `= + - @` are prefixed with `'` (formula-injection guard). |
| `GET /api/wallet/analysis` | see below. |
| existing `/api/wallet/[id]/transactions` | unchanged (backwards compatible); its POST also applies rules. |

## Upload formats (parsed in the browser; only normalised rows are sent, nothing is stored from the file itself)

Existing: CSV (issuer presets). Add, in `src/lib/txn-ofx.ts` and `src/lib/txn-qif.ts` (pure, unit-tested):
- **OFX / QFX** (SGML 1.x and XML 2.x): `STMTTRN` blocks → `DTPOSTED` (YYYYMMDD[HHMMSS[.XXX][tz]]), `TRNAMT` (signed; credit-card statements: purchases negative → flip), `NAME`/`MEMO` → merchant, `FITID` → `external_id`, `ACCTID` last 4 → `card`. Reject files > 5 MB; strip any `<SIGNONMSGSRQV1>`/credentials blocks before anything is kept.
- **QIF**: `D` date (many formats), `T` amount, `P` payee, `M` memo, `^` record end.
- **CSV with a card column** (Amex "Card Member"/"Account #", Capital One "Card No."): offer "route rows to cards by last 4".
- **Paste**: textarea accepting copied statement rows (tab or comma separated) for quick entry.
- **YAML/JSON** `transactions:` list for AI agents, same row shape as the import endpoint (documented in docs/15 and docs/22).
UI: one "Upload" sheet on the wallet-wide transactions page: file or paste → detected format → preview table (first 20 rows, counts, duplicates, unmatched cards, what the rules would label) → confirm. Dry-run uses the same endpoint with `dry_run:true`.

## Analysis (`GET /api/wallet/analysis?from&to&card&label&excluded=0`)

Default range last 12 months; ≤ 24 months; excluded rows are ignored. Response (all numbers dollars rounded to cents; compute server-side, SQL aggregates, no row streaming to the client):

- `totals`: spend, refunds, net, txn_count, avg_per_month, est_rewards (engine), realised_rate (%), missed (best-card difference, as in insights), potential (est_rewards + missed).
- `monthly`: `[{month, spend, rewards_est}]` (continuous months, zero-filled) and `monthly_by_category` (top 6 categories + other).
- `by_category`, `by_card`, `by_label` (`[{key, spend, count, pct}]`), `top_merchants` (normalised merchant, spend, count, avg, last seen; top 15).
- `recurring`: merchants with ≥ 3 charges at 7/14/30/90/365-day spacing (±20 %) and amounts within 10 % → `{merchant, cadence, avg_amount, last, next_expected, annual_cost}` ("subscriptions"). Labelled as detected, not certain.
- `cap_usage`: for the user's cards whose best benefit has a parseable cap (`annualCap`) the spend so far in the current cap window vs cap (e.g. "5% grocery $1,500/quarter: $1,120 used").
- `weekday`: spend by weekday; `size_buckets`: <$10, $10–50, $50–200, $200+ (count and sum).
- `anomalies`: charges ≥ 3× the merchant's median and ≥ $100; same merchant+amount twice within 3 days ("possible duplicate").
- `fees_vs_rewards`: per card with a fee: annual fee, rewards earned est. in range (annualised), credits used (user offers marked used), verdict text "earning X× its fee".
- `review_queue`: count of unreviewed `other` rows.
Each insight list is capped (≤ 50 rows) and every figure shows how it is derived in a tooltip/"How is this calculated" line (no black boxes). Rewards stay estimates (same limits as docs/10).

## UI

- **`/wallet/transactions`** (wallet-wide): filter bar (date range chips: This month / Last month / 3 mo / 12 mo / custom; card; category; label; search; amount range; "Needs review"), grouped list like the per-card panel, row tap → edit sheet (merchant, date, amount, category, labels chips with create-on-type, note, "exclude from analysis", "apply to N similar → create rule" checkbox), multi-select mode with bulk bar (category, add/remove label, exclude, delete with confirm), Upload sheet, Export CSV, Labels manager and Rules manager sheets. Virtualised or paged (page size 50, "Load more"): must stay smooth with 10k rows. 44 px targets, keyboard accessible, mobile first.
- **`/wallet/analysis`**: range chips and card/label filters at the top; KPI tiles (spend, rewards est., realised rate, missed); monthly spend line/bar chart with category stack; category donut or bars; top merchants; labels breakdown; subscriptions list ("$X/year"); cap meters; anomalies; fee vs rewards cards. Charts are hand-written inline SVG (no new chart dependency), colour-blind safe palette, text alternative table behind a "Table view" toggle, tooltips on tap. Use the guidance in the `dataviz` skill if the agent can load it.
- Links: wallet home → "Transactions" and "Analysis" cards; per-card panel gets "Open in all transactions".
- Empty states teach: "Upload a statement or paste rows to see where your money goes".

## Privacy and safety

Only normalised rows are stored (date, merchant text, amount, category, note, labels). No account numbers beyond the last four digits used to route rows, never full card numbers, never credentials. 50,000-row cap per user stays. Everything is scoped by email; label/rule/transaction ids from the URL are always verified to belong to the caller. Account deletion (docs/20) must delete labels, links and rules too. Export is a user right: `GET /api/wallet/export` includes transactions, labels and rules.

## UI implementation notes (added with the UI)

- Routes: `/wallet/transactions` and `/wallet/analysis`; components in `src/components/transactions/` (see docs/11 for the list). Wallet home links to both; the per-card Transactions tab links to `/wallet/transactions?card=<id>&range=all`.
- Parsing stays in the browser (`parse-upload.ts` wraps `txn-csv`, `txn-ofx`, `txn-qif`, js-yaml/JSON); only normalised `ImportRow`s are posted, in chunks of 500 (dry run: 1000).
- The "apply to N similar" count in the edit sheet is an estimate (search on the normalised merchant text); the authoritative number is what `POST /api/wallet/rules/apply` reports after the rule is created.
- The list never holds more than the pages the user loaded; totals come from the server (`total`, `sum`).
- Charts follow the dataviz guidance: categorical hues in fixed order (never cycled; the 7th series is gray Other), values printed on every bar, 2 px surface gap between stacked segments, rounded data ends anchored to the baseline, tap/hover/focus readout, table view for accessibility and for the low-contrast hues.

