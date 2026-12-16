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
- The "apply to N similar" count in the edit sheet is an estimate (search on the normalised merchant text); the authoritative number is `updated_similar` in the PATCH response (`apply_similar` + `create_rule`).
- The list never holds more than the pages the user loaded; totals come from the server (`total`, `sum`).
- Charts follow the dataviz guidance: categorical hues in fixed order (never cycled; the 7th series is gray Other), values printed on every bar, 2 px surface gap between stacked segments, rounded data ends anchored to the baseline, tap/hover/focus readout, table view for accessibility and for the low-contrast hues.


## Implementation notes (backend, 2026-12-16)

Only deviations from, and additions to, the contract above. Code: `src/lib/txn-*.ts`, routes under `src/app/api/wallet/{transactions,labels,rules,analysis}`.

**Agent scopes.** Routes call plain `requireUser()`; the `wallet:read` / `wallet:write` scopes and "delete as an agent is queued as a proposal"
(docs/21) are added after the agent-access merge.

**Rules.** Evaluated in `priority DESC, id ASC` order. `category` = the first matching rule that *sets* one (a matching rule with only labels does not
block a later rule's category), `excluded` = 1 when any matching rule sets it (rules never un-exclude), `labels` = union of all matches. A pattern
is normalised with `normalizeDescription`; a pattern that normalises to nothing (digits only, noise only) is rejected (400) because it would match
everything. At import an explicit row category other than `other` beats a rule's category (rule labels/exclusion still apply); a rule beats auto-detection.
`POST /api/wallet/rules/apply` only touches `reviewed=0` rows, never marks them reviewed, replaces the stored category with the rule's, and is capped at
20,000 rows per call (`truncated:true`, run again). `set_labels` in a rule body accepts label ids (must be the caller's, else 404) and/or names (created).

**Import** (`POST /api/wallet/transactions/import`). Strict validation first (400 with `Row N: ...`), then routing. `card` matches: `1234` / `xxxx1234` last 4
(exactly one card), else nickname, else display name, case-insensitive. Zero or several matches => `unmatched` (reason says which); such rows use
`default_card_id` when given. Dedupe hash is the docs/10 hash; the n-th-occurrence counter runs per card, so single-card hashes equal the per-card
route's and both paths skip each other's rows. A repeated `external_id` inside one request is kept once. Over 50,000 stored rows => 413 and nothing is stored.
Response: `{ok, dry_run, total, added, skipped, unmatched_count, unmatched:[{row,merchant,card,reason}] (<=200), by_card:[{user_card_id,name,added}], rules_applied,
labels_created:[names that are/would be new], preview:[{row,posted_on,merchant,amount,user_card_id,card_name,category,excluded,labels,duplicate,rule_ids}] (first 20)}`.
Dry run writes nothing, not even labels. Real run: labels created first (idempotent), then one atomic `db.batch` for rows and links.

**PATCH one** (`/api/wallet/transactions/[txnId]`). Additions: body may carry `reviewed` (0/1, e.g. to confirm `other`), `apply_similar` (copy category/excluded/labels
to every other row with the same normalised merchant as the row after this edit, setting `reviewed=1` when a category is copied) and `create_rule` (stores an *exact* rule
for the normalised merchant from the category/excluded/labels in the body; an existing exact rule with that pattern is updated instead). Both need at least one of
category/excluded/labels in the same request. Response: `{ok, transaction: TxnView, similar: n, similar_ids: number[] (<=500), updated_similar?: n, rule_id?: id}`.
`reviewed=1` is set only when the category *changes* (or `reviewed` is sent), not on every edit. Unknown body fields are ignored. Also added `GET` and `DELETE` on the same path.
`merchant_id` is recomputed from the merchant text and kept only when the matched merchant agrees with the category.

**List** (`GET /api/wallet/transactions`). `excluded` defaults to `all`. Extra `dir=asc|desc`. `label` = id, name (case-insensitive) or `none`; an unknown or foreign
label/card id => 404. `TxnView` = `{id, user_card_id, card_name, last4, posted_on, merchant, amount, category, merchant_id, note, source, external_id, created_at, excluded 0|1, reviewed 0|1, labels:[{id,name,color}]}`;
response also `{total, sum (signed net of the whole filter, cents), page, pageSize}`. The per-card `GET /api/wallet/[id]/transactions` rows gained `excluded` and `reviewed`.

**Bulk.** Any id that is not the caller's => 404 for the whole request and nothing changes. `delete:true` cannot be combined with other actions. Setting a category marks rows reviewed.
Response `{ok, updated, deleted}`. Label names resolve case-insensitively (Unicode-aware); unknown names in `add_labels` are created, unknown names in `remove_labels` are ignored.

**Labels.** `GET` returns `{labels:[{id,name,color,count,created_at}]}` (`count` = transactions using it). Name: trimmed, whitespace collapsed, 1-40 chars, no control characters; duplicate (case-insensitive) => 409; 50 per user.
`color`: empty, `#rgb`/`#rrggbb` or a short palette word (`[a-z][a-z0-9-]{0,19}`).

**Export.** `GET /api/wallet/transactions/export?format=csv` streams the CSV in pages of 2,000 rows (UTF-8 BOM, CRLF); only the text columns are guarded (`' ` prefix for `= + - @ TAB CR`), so a refund stays `-12.30`.
`GET /api/wallet/export?format=json` adds `labels`, `rules` and, per transaction, `labels` (names), `excluded`, `reviewed`; transactions are limited to the 50,000-row storage cap.

**Analysis** (`GET /api/wallet/analysis?from&to&card&label&excluded=0|all`). Deviation: the numbers are computed in JS (`txn-analysis.ts`, pure) over at most 20,000 rows loaded with one indexed query
(newest first), not as SQL aggregates, because rewards, recurring and anomaly detection need row level data and the engine. When the range holds more rows the response says so:
`rows_analysed`, `rows_in_range`, `truncated:true` (everything is then computed on the most recent 20,000 rows). 20,000 rows analyse in about 0.2-0.4 s locally.
Range: default = the current month and the 11 before it, up to today; `to` without `from` => 12 calendar months ending at `to`; at most 24 months (400 otherwise); `excluded=1` is not allowed.
Shape (the UI types come from `src/lib/txn-analysis.ts`, type `Analysis`):
`range{from,to,months}`, `rows_analysed`, `rows_in_range`, `truncated`, `totals{spend,refunds,net,txn_count,purchase_count,avg_per_month,est_rewards,realised_rate,missed,potential}`,
`monthly[{month,spend,rewards_est}]` (continuous, zero filled), `monthly_by_category{categories[],months[{month,spend:{cat:amount}}]}` (top 6 categories except `other`, plus one `other` bucket that also takes every remaining category),
`by_category|by_card|by_label[{key,name,spend,count,pct}]` (keys: category id, user_card_id, label id; unlabelled spend is `key:"none"`, `name:"No label"`; a purchase with several labels counts once per label),
`top_merchants[{merchant (normalised), name (latest raw text), spend,count,avg,last}]` (15), `recurring[{merchant,name,cadence,cadence_days,avg_amount,count,last,next_expected,annual_cost,confidence}]`,
`cap_usage[{user_card_id,card,benefit_id,category,merchant_place,rate,reward_type,cap_text,per,window_start,window_end,cap,used,remaining,pct,text}]`,
`weekday[{weekday 0=Sunday,name,spend,count}]`, `size_buckets[{key,label,count,spend}]` (<10, 10-50, 50-200, >=200; lower bound inclusive), `anomalies[{kind:"large"|"duplicate",txn_id,posted_on,merchant,amount,user_card_id,detail,median?,other_txn_id?}]`,
`fees_vs_rewards[{user_card_id,card,annual_fee,rewards_in_range,rewards_annual,credits_used_annual,ratio,verdict}]`, `missed_top[...]` (15 largest missed rewards, same fields as docs/10 insights), `review_queue` (count over all time, unaffected by filters).
Definitions: *spend* = amounts > 0, *refunds* = sum of |amounts < 0|, *net* = spend - refunds, `missed` = sum over every purchase where the best ACTIVE card pays at least $0.25 more (docs/10), `realised_rate` = est_rewards / spend.
*Recurring*: >= 3 charges (one per day) of one normalised merchant within an amount cluster (all within 110 % of the cluster's smallest charge) whose median gap is within +-20 % of 7/14/30/90/365 days;
at least 80 % of the gaps must be 1, 2 or 3 cadences long (a skipped charge is tolerated) and at least two gaps exactly one cadence. `annual_cost` = avg x 365 / cadence days.
*Anomalies*: `large` = purchase >= $100 and >= 3x the merchant's median (merchant needs >= 3 charges); `duplicate` = same card, same normalised merchant and same amount within 3 days (reported on the later row).
*Cap usage*: for each ACTIVE card, each benefit with a parseable cap (`annualCap`, not a rotating/top-category offer): spend in the CURRENT calendar month / quarter / year (up to today, excluded rows ignored, independent of the range and of the card/label filters) for which that benefit was the best benefit of the purchase; "billing cycle" is approximated by the calendar month.
*fees_vs_rewards*: cards with an effective fee > 0; rewards and used credits (offers with `used=1`, `used_on` inside the range or empty) annualised by 365 / days in range.

**Cleanup.** Deleting a card, one transaction, all of a card's transactions, a wallet (`DELETE /api/wallet`) or a user (admin delete) also removes the label links; wallet and user deletion also remove labels and rules.

**File parsers** (`txn-ofx.ts`, `txn-qif.ts`, client-safe, return `{ok, error?, rows: ImportRow[], skipped, reasons, ...}`): OFX takes the calendar date stated in `DTPOSTED` (time zone ignored), `NAME` (else `MEMO`) as merchant and `MEMO` as note,
`FITID` as `external_id`, last 4 of `ACCTID` as `card`; signs are negated (money out is negative in OFX) unless the file's debit-typed lines are mostly positive (`sign: "auto"|"flip"|"keep"`). QIF `T` is negated by default; ambiguous `a/b/yy` dates are
read month-first unless a component > 12 shows day-first (`dateOrder`). Both cap rows at 50,000 and the file at 5 MB; the OFX tokenizer is linear (no backtracking regexes, no DOM parser, no eval).

**Tests** (not in the repo, in `~/Documents/tmp/khagna/`): `txn_unit.ts` (207 checks), `txn_it.py` (365 checks against a local server and a private SQLite copy), `txn_admin_unit.ts`.
