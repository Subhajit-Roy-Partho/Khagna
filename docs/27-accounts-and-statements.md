# 27 · Card statements and bank accounts

Khagna keeps full card statement history and the user's bank (checking, savings, CD, money market) accounts with
their statements and transactions. UI: `/wallet/accounts`, `/wallet/accounts/[id]`, and the **Statements** section of
`/wallet/[id]`.

## Privacy rules (enforced by the server)

* Last four digits only (`last4`, 1 to 4 digits). There is no column for a full card, account or routing number.
* A body containing `account_number`, `routing_number`, `card_number`, `iban`, `cvv`, `pin` or `ssn` is refused (400).
* Short text (`bank`, `name`, `notes`) with 7 or more digits in a row (spaces and dashes included, ISO dates excepted) is refused.
* Transaction `description` is **redacted** instead: every such run becomes `****1234`. `external_id` is only stored hashed.

## Tables (`ACCOUNTS_SCHEMA` in `src/lib/db.ts`)

`card_statements` (unique `user_card_id, period_end`), `bank_accounts`, `account_statements` (unique
`account_id, period_end`), `account_transactions` (unique `account_id, dedupe_key`), and `user_cards.apr`
(purchase APR, percent; settable with `PATCH /api/wallet/[id] {"apr":24.99}` and in the YAML import).
All are removed by account deletion, "delete all wallet data" and deleting the parent card / account.

## Conventions

* Auth: signed-in session, or an agent token (`wallet:read` / `wallet:write`; DELETE is always a proposal, docs/21).
* Success `{ "ok": true, ... }`; failure `{ "ok": false, "error": "..." }` with 400 (validation), 401/403, 404 (not found
  **or not yours**), 413 (body over 500 KB). Queued agent writes answer 202 (bodies over 50 KB cannot be queued).
* Dates `YYYY-MM-DD` (real dates). Money is a number in dollars; percentages are numbers (24.99). Unknown keys are ignored.

## Card statements: `/api/wallet/[id]/statements`

`[id]` = wallet card id from `GET /api/wallet`.

### GET

```json
{"ok":true,"statements":[{"id":3,"user_card_id":12,"period_start":"2026-10-16","period_end":"2026-11-15",
 "due_date":"2026-12-10","statement_balance":842.17,"minimum_payment":35,"previous_balance":400,
 "payments_credits":400,"purchases":842.17,"fees":0,"interest":0,"credit_limit":8000,"available_credit":7157.83,
 "purchase_apr":24.99,"cash_apr":29.99,"rewards_earned":16.84,"rewards_balance":120.5,"source":"ai","notes":"",
 "created_at":"...","updated_at":"..."}]}
```

Newest first. Unknown numbers are `null`.

### POST (insert or update by `period_end`)

Only `period_end` is required. Numbers: `statement_balance, minimum_payment, previous_balance, payments_credits,
purchases, fees, interest, credit_limit, available_credit, purchase_apr, cash_apr, rewards_earned, rewards_balance`
(money within ±100,000,000, APR 0 to 100). Text: `period_start`, `due_date`, `notes` (≤ 1000),
`source` = `manual` (default) | `ai` | `import` | `csv` | `ofx` | `qif` | `pdf` | `agent` | `restore`.

```json
{"period_end":"2026-11-15","due_date":"2026-12-10","statement_balance":842.17,"minimum_payment":35,
 "credit_limit":8000,"purchase_apr":24.99,"source":"ai"}
```

Response: `{"ok":true,"id":3,"created":true,"card_updated":true}`.

* Posting the same `period_end` again updates that row. Omitted or blank fields **keep** their stored value;
  `"replace": true` overwrites every field (omitted ones become null / "").
* Unless `"update_card": false`, the **latest** statement also refreshes the card: `balance` / `balance_as_of` (only
  forward in time), `credit_limit`, `apr`; `statement_day` and `due_day` are filled only when empty.

### DELETE `?statement_id=3`

`{"ok":true,"deleted":1}`

## Bank accounts: `/api/wallet/accounts`

### GET

```json
{"ok":true,"accounts":[{"id":1,"bank":"Example Bank","name":"Everyday","type":"checking","last4":"0123",
 "holder_type":"primary","apy":null,"balance":1500.25,"balance_as_of":"2026-11-30","monthly_fee":0,
 "min_balance":null,"status":"active","notes":"","created_at":"...","updated_at":"...",
 "statements_count":2,"transactions_count":41}],
 "summary":{"accounts":1,"open":1,"total_balance":1500.25}}
```

### POST

`bank` and `name` required (≤ 80). `type` = `checking` (default) | `savings` | `cd` | `money_market` | `other`;
`holder_type` = `primary` (default) | `authorized_user` | `joint_holder` | `additional_card` | `employee`;
`status` = `active` (default) | `frozen` | `closed`; optional `last4, apy, balance, balance_as_of, monthly_fee,
min_balance, notes`. Response `{"ok":true,"id":1}`. At most 50 accounts. POST always creates: to avoid duplicates,
GET first and match on bank, name, type and last4.

### `/api/wallet/accounts/[id]`

* GET → `{"ok":true,"account":{...same fields as in the list}}`
* PATCH any subset of the POST fields (`null` / `""` clears an optional one) → `{"ok":true}`
* DELETE → `{"ok":true}` (statements and transactions go with it)

## Bank statements: `/api/wallet/accounts/[id]/statements`

GET → `{"ok":true,"statements":[{"id":1,"account_id":1,"period_start":"2026-11-01","period_end":"2026-11-30",
"opening_balance":1000,"closing_balance":1500.25,"deposits":2000,"withdrawals":1499.75,"fees":0,
"interest_earned":0.4,"apy":0.5,"source":"ai","notes":"","created_at":"...","updated_at":"..."}]}`

POST: `period_end` required; `period_start, notes, source`; numbers `opening_balance, closing_balance, deposits,
withdrawals, fees, interest_earned, apy`. Same upsert and `replace` rules as card statements. Unless
`"update_account": false`, the latest statement refreshes the account's `balance` / `balance_as_of` and `apy`.
Response `{"ok":true,"id":1,"created":true,"account_updated":true}`.

DELETE `?statement_id=1` → `{"ok":true,"deleted":1}`

## Bank transactions: `/api/wallet/accounts/[id]/transactions`

GET `?from=&to=&q=&limit=(1-500, default 100)&offset=` → newest first:

```json
{"ok":true,"total":41,"transactions":[{"id":9,"account_id":1,"date":"2026-11-03","description":"PAYROLL ACME",
 "amount":2000,"category":"income","kind":"deposit","balance_after":3000,"dedupe_key":"h:...","source":"ai","created_at":"..."}]}
```

POST, up to **500** rows, all validated before anything is written (one bad row fails the request, `Row N: ...`):

```json
{"source":"ai","transactions":[
 {"date":"2026-11-03","description":"PAYROLL ACME","amount":2000,"category":"income","kind":"deposit","balance_after":3000},
 {"date":"2026-11-04","description":"KROGER #123","amount":-54.2,"external_id":"bank-ref-1"}]}
```

Response `{"ok":true,"total":2,"added":2,"skipped":0}`.

* `amount`: **money in positive, money out negative**, never zero. (Card transactions use the opposite sign.)
* `category` (optional; guessed from the description): `grocery, dining, fuel, travel, online, pharmacy, shopping,
  utilities, transit, entertainment, income, transfer, housing, fees, other`.
* `kind` (optional; from the sign): `deposit, withdrawal, transfer, payment, debit_card, check, atm, fee, interest, other`.
* Duplicates are skipped. The key is `external_id` when given, else date + amount + description + the n-th such row
  **within the request**, so keep identical same-day rows in one request. `"dedupe": false` inserts regardless (manual
  entry). A `dedupe_key` from an export is honoured (restore).

DELETE `?txn_id=9` → `{"ok":true,"deleted":1}`; `?all=1` removes every transaction of the account.

## Reuse from server code (importers)

`src/lib/accounts-store.ts` (checks ownership itself; `null` = not yours; throws `ValidationError`):
`createAccount(email, body)`, `updateAccount(email, id, body)`, `listAccounts(email)`, `getAccount`,
`upsertCardStatement(email, userCardId, body)`, `upsertAccountStatement(email, accountId, body)`,
`insertAccountTransactions(email, accountId, rows, {source, dedupe})`, the matching `list*` / `delete*`, and
`exportAccountData(email)`. Pure validators (client-safe): `src/lib/accounts-validate.ts` (`parseBankAccount`,
`parseCardStatement`, `parseAccountStatement`, `parseAccountTxn`). Constants and types: `src/lib/accounts-types.ts`.

## Export and backup

`GET /api/wallet/export?format=json` adds `card_statements`, `accounts`, `account_statements` and
`account_transactions` (CSV and YAML stay cards-only, plus `apr`). Restore (`src/lib/backup/restore-accounts.ts`,
docs/26) adds what is missing and never overwrites. Card statements are matched to cards by last4 or display name.
