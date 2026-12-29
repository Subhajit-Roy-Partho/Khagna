# 29 · Import without typing

Users drop files, paste a bank page or add a screenshot; the app fills the database after a review step.

## File drop zone (`/wallet/import`)

Linked from `/wallet`, the accounts page, settings and the onboarding checklist. No AI is involved.

1. Drop several CSV, OFX, QFX or QIF files (2 MB each).
2. For each file the server detects the format, card or bank account, and the matching record (last four digits from
   the file name or a card-number column; the bank name breaks a tie). Without a unique match the user chooses, or
   creates the card / account.
3. The preview shows row count, date range, new and already-saved rows.
4. One button imports everything that has a destination. Importing a file twice adds nothing.
5. An analysis follows.

Formats (`src/lib/import/detect.ts`):

| Format | Rule |
|---|---|
| Chase card CSV (`Transaction Date,Post Date,Description,Category,Type,Amount,Memo`) | signs flipped (purchases +); payments stored negative and excluded from spending; Chase's category mapped |
| Chase bank CSV (`Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #`, rows may end in a comma) | signs kept (money in +); Type gives the kind; payroll is income; card payments, Zelle and transfers are transfers; the latest running balance updates the account |
| OFX / QFX / QIF | bank accounts keep the file's signs |
| Other CSV | columns guessed (`src/lib/txn-csv.ts`); the user checks and changes them; optional AI suggestion |

PDF and ZIP files are refused here (PDF goes to the scan page).

## API

`POST /api/wallet/upload` (session, or agent token with `wallet:write`):

```json
{"dry_run": true, "create_missing": false,
 "files": [{"name": "Chase1234_Activity_20261229.csv", "content": "<text>",
            "card_id": 1, "account_id": 2, "create": {"bank": "", "name": "", "type": "checking", "last4": "1234"},
            "kind": "card", "flip": false, "group": "0",
            "mapping": {"date": 0, "description": 1, "amount": 2, "debit": -1, "credit": -1}}]}
```

Only `name` and `content` are needed. `multipart/form-data` works too: `file` (repeatable), `dry_run`, `create_missing`,
`card_id`, `account_id` (not for tokens in propose mode, whose proposals are JSON of at most 50 KB). Up to 10 files and
about 4 MB per request. Each result has `status`: `ready`, `needs_target`, `needs_mapping`, `imported` or `error`.
`create` never makes a second record: an existing one with the same last four digits is used.
`dry_run` never writes, also for tokens in propose mode.

`GET /api/wallet/upload/analysis?cards=1,2&accounts=3` (`wallet:read`): spend by category and month, bank money in and
out (transfers apart), recurring charges, fees and interest, unusually large items, and which owned card would have
earned more for the top five categories. All numbers come from `src/lib/import/analyze.ts`.
`POST /api/wallet/upload/narrate` (session only) lets a model word a short summary from those totals and subscription
names. `POST /api/wallet/upload/columns` (session only) suggests a column mapping from the headers and three rows.

## Built-in model

| env | default | meaning |
|---|---|---|
| `KHAGNA_LLM_API_KEY` | unset | OpenCode Go key; unset = users bring their own key, as before |
| `KHAGNA_LLM_MODEL` | `deepseek-v4.1-flash` | must read images |
| `KHAGNA_LLM_DAILY_PER_USER` | 40 | calls per user per UTC day |
| `KHAGNA_LLM_DAILY_GLOBAL` | 1000 | calls per day for everyone |

The key is read only on the server (`src/lib/ai/server-llm.ts`), is never sent to the browser, and provider error text
is not passed on. Counts live in `llm_usage` (email, day, n; `*` is the global row) and are removed with the account.
They hold no user content, so they are not in exports or backups. A failed call still counts. The in-memory rate
limit of docs/25 (20 per 10 minutes) applies too.

## Scan a page or screenshot (`/wallet/ai-import`)

* Input: pasted page text, a saved HTML or text file, screenshots, photos, PDF statements.
* Card and account numbers (7 or more digits) are cut to the last four in the browser and again on the server
  (`src/lib/redact.ts`) before text reaches a model. **Pictures cannot be redacted**; the consent text says so.
* One answer may hold several cards and bank accounts (`src/lib/ai/scan.ts`). The user reviews and edits each.
* Saving (`POST /api/wallet/scan`, session only) matches by bank and last four, creates when the user says so, and uses
  the docs/27 store functions. A card statement is stored only when a closing date was read.
* Available credit, rewards points and autopay have no columns on the card: they go into one `Scanned <date>: ...` line
  of the card's notes (available credit and rewards also into the statement when there is one).
* "This device only" keeps one document per account in the device vault, as before.
* **Send to Khagna**: select-all instructions and a bookmarklet the user runs in their own browser; it copies the page's
  visible text with long numbers masked and sends nothing.
* **Scan to fill** on the add / edit card and account forms fills the fields for review.

Khagna never asks for bank passwords and never signs in to a bank.

## Agents

`/llms.txt` and `/api/agent/instructions` (public) explain tokens, routes, signs and the never-send rules.
The route list stays in `/api/agent/spec`.
