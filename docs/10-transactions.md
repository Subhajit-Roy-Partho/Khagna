# 10 — Transactions and insights

Per-card transaction history plus a monthly insights view. Contract: `docs/08-wallet-api.md`.
Transactions v2 (wallet-wide list, labels, rules, bulk actions, OFX/QIF, analysis) builds on this page: see `docs/23-transactions-v2.md`.
Code: `src/lib/txn-categorize.ts`, `txn-csv.ts`, `txn-store.ts` (row validation), `txn-import.ts` (insert + routing + dedupe), `txn-insights.ts`;
v2: `txn-ofx.ts`, `txn-qif.ts`, `txn-rules.ts`, `txn-rules-store.ts`, `txn-labels-store.ts`, `txn-edit.ts`, `txn-filters.ts`, `txn-analysis.ts`, `txn-analysis-server.ts`, `txn-export.ts`;
routes `src/app/api/wallet/[id]/transactions` and `src/app/api/wallet/insights`;
UI `src/components/wallet/TransactionsPanel.tsx` and `InsightsPanel.tsx`.

## Adding transactions

* **Manual**: date, merchant, amount (purchase positive, refund negative), optional category and note.
  Identical manual entries are all kept (two coffees on one day are legitimate).
* **CSV import** (parsed in the browser; only the normalised rows are sent, in chunks of 500):

| Issuer | Recognised by headers | Sign in file |
|---|---|---|
| Chase | Transaction Date, Post Date, Description, Category, Type, Amount | purchases negative (flipped on import) |
| American Express | Date, Description, Card Member / Account #, Amount | purchases positive |
| Capital One | Transaction Date, Posted Date, Card No., Description, Category, Debit, Credit | debit = purchase, credit = payment/refund |
| Citi | Status, Date, Description, Debit, Credit | same as above |
| Discover | Trans. Date, Post Date, Description, Amount, Category | purchases positive |
| Bank of America / Wells Fargo | header-less files, or any Date / Description (Payee) / Amount | guessed: if most amounts are negative, negatives are purchases |

  Anything else with Date, Description and Amount columns works as "Generic". The mapping and the
  sign convention can be corrected in the import preview before confirming. Dates accepted:
  `MM/DD/YYYY`, `M/D/YY`, `YYYY-MM-DD`, `Dec 3, 2026` (quote such dates in the CSV, they contain a comma).
  Amounts accept `$`, thousands commas, `(12.30)` and trailing minus. Unreadable rows are counted and skipped.

## Categories and duplicates

* Each merchant text is normalised (store numbers, state codes, `POS`/`DEBIT`/`*` noise removed) and matched
  against the engine's merchants (longest whole-word hit wins), then keyword rules
  (restaurant, gas, airline, pharmacy, phone/cable, rideshare, streaming, cinema ...), else `other`.
  An explicit category from the user is kept; auto-detection runs when it is missing or `other`.
* The user's rules (docs/23) run first: a rule's category beats auto-detection (an explicit category other than `other` in the row
  still wins), its labels are attached and its exclusion applied. Then the engine matching above fills what is left.
* CSV rows without an `external_id` get `sha1(date | amount | merchant | n-th occurrence in the batch)` (the n-th occurrence is
  counted per card in the wallet-wide import; for a single card the hash is identical to the per-card route, so the two paths dedupe each other).
  Re-importing an overlapping export therefore skips rows that are already stored ("skipped" in the result).
  Caveat: if the same merchant/amount/day appears a different number of times in two exports, the extra
  occurrence is treated as new.

## How rewards are estimated

For each purchase (amount > 0) the engine's `rewardForPurchase` finds the best matching benefit on the card
(catalog benefits, the user's picked categories and custom benefits), converts points to dollars with the
approximate cents-per-point table in `card-match.ts`, and multiplies by the amount.

* **Estimated earned**: the reward on the card actually used. Refunds and payments earn nothing and are not netted.
* **Missed rewards**: the same purchase evaluated on every ACTIVE card in the wallet; shown when the best card
  would have paid at least $0.25 more. Top 15 per month.
* Limits of the estimate: spending caps, rotating/top-category offers, portal-only bookings, statement credits and
  welcome bonuses are not modelled; merchant detection is a best guess from the statement text.

## Wallet-wide import (v2)

`POST /api/wallet/transactions/import` takes normalised rows with an optional `card` (last 4 digits, `xxxx1234`, nickname or display
name, case-insensitive). The reference must match exactly one card; zero or several matches are reported in `unmatched` (never guessed) and
those rows use `default_card_id` when given, else are skipped. `dry_run:true` returns the same report (counts, per-card tally, new labels,
the first 20 rows with their category / labels / duplicate flag) and writes nothing, not even labels.
OFX/QFX (`FITID` becomes `external_id`) and QIF files are parsed in the browser by `txn-ofx.ts` / `txn-qif.ts`: size limit 5 MB,
credentials blocks skipped unread, only the last 4 digits of an account id kept, OFX/QIF amounts (money out negative) negated so
purchases are positive.

## Limits and security

* At most 1000 rows per POST (the UI sends 500), 1.5 MB body, 200 characters per merchant/note, 50,000 stored
  transactions per user (also enforced by the wallet-wide import, 413), 5 MB statement file in the UI, at most 20,000 rows read for
  one analysis or one "apply rules" run (the response says `truncated`). Every query is scoped by the signed-in user's email and the
  card is verified with `getUserCard` first (404 otherwise).

## Privacy

Only rows the user adds or imports are stored (date, merchant text, amount, category, optional note). No card
numbers, CVV, PIN or bank logins are ever requested; the CSV file itself is not uploaded. Transactions can be
deleted one by one or all at once per card (`DELETE ...?txn_id=` / `?all=1`), and deleting a card deletes its
transactions.
