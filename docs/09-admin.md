# Admin panel

`/admin` is the maintenance console for the shared data (users, card catalog, crawls). Entry point: **Admin** in the account menu, shown only to admins.

## Roles

`users.role` is `'user'` (default) or `'admin'`. The role is checked in the **database on every request** (`requireAdmin()` in `src/lib/require-user.ts`), not only in the cached JWT, so a demotion applies immediately. The session also carries `session.user.role` (refreshed at most every 5 minutes) which only decides whether the menu entry is shown.

Grant the first admin with SQL (Turso shell or any libsql client), then manage the rest in the Users tab:

```sql
UPDATE users SET role='admin' WHERE email='you@example.com';   -- emails are lower-case
```

Rules enforced in the SQL itself (race-safe): the last remaining admin can be neither demoted nor deleted, and you cannot delete your own account.

## Panel tabs

| Tab | What it does |
| --- | --- |
| Overview | user, wallet, catalog, price counts; catalog completeness bars; crawl health of the last 50 runs; rows per table |
| Users | search, make/remove admin (confirm), delete (type the email to confirm; also removes their wallet data) |
| Catalog | cards with missing-field badges, Edit (opens `/cards/<id>`), Delete (force option if wallets use the card), Seed USA catalog |
| Crawl | recent `crawl_runs`, Run crawl now |
| Suggestions | open queue of user reports grouped by (target, kind): accept / reject / apply, admin note |
| Extras | extra benefits incl. expired and removed: add, edit, verify, soft remove |
| Content | stores (with their prices), items (with their prices), comments, and the read-only corrections log. Delete store / item / comment behind a confirm dialog |
| Audit log | latest 100 admin actions |

The active tab is kept in the URL hash (`/admin#users`).

## Endpoints

All return `{ ok, ... }`; errors are `401` (signed out), `403` `Admin access required.`, `400`/`404`/`409` with an `error` message.

| Method and path | Purpose |
| --- | --- |
| `GET /api/admin/stats` | counts for the Overview tab |
| `GET /api/admin/users?q=&limit=&offset=` | users with wallet card count and `hasPassword` (limit max 100) |
| `PATCH /api/admin/users` `{email, role}` | change role |
| `DELETE /api/admin/users` `{email}` | delete user + `user_cards`, `user_card_benefits`, `user_card_offers`, `card_transactions` in one transaction |
| `GET /api/admin/cards` | catalog with benefit counts, in-wallet counts, blank fields |
| `DELETE /api/admin/cards` `{id, force?}` | delete a catalog card with its benefits, its bonus-category cycles (and their users' activation rows) and its community offers (with their reports); user choice history and suggestions keep their rows with `card_id` NULL; extras are soft-removed (`status='removed'`). `409` if wallets use it unless `force: true`, which detaches those wallet cards (`card_id` NULL, name/bank/fee copied into `custom_*`). Wallet cards are never deleted |
| `GET /api/admin/content?kind=stores\|items\|prices\|comments\|corrections&q=&store_id=&item_id=&limit=&offset=` | moderation lists; `prices` needs `store_id` or `item_id` to narrow it; `{rows, total}` |
| `DELETE /api/admin/content?kind=store\|item\|comment&id=` | delete a store or item together with its prices and comments (one transaction). Corrections that pointed at it stay in the log with the link set to NULL. Audit action `content.delete.<kind>` |
| `PATCH /api/admin/cards/benefits` `{id, ...fields}` | edit one catalog benefit |
| `DELETE /api/admin/cards/benefits` `{id}` | delete one catalog benefit |
| `GET /api/admin/audit?limit=` | audit log, newest first, max 200 |
| `GET /api/admin/extras?status=active\|removed\|all&q=&include_expired=1&page=&pageSize=` | extras (default: active and not expired); `{extras, total, page, pageSize}` |
| `PATCH /api/admin/extras/[id]` | any extra field plus `status` (active\|removed) and `verified`; may retarget (`card_id` or `bank`); past expiry allowed |
| `DELETE /api/admin/extras/[id]` | soft remove (`status='removed'`) |
| `GET /api/admin/suggestions?status=open\|accepted\|rejected\|applied\|all&target_type=&q=&page=&pageSize=` | suggestion groups with `reports`, `target_summary`, `target_exists`, `messages[]`, `proposed`; no reporter identities |
| `PATCH /api/admin/suggestions/[id]` `{status: open\|accepted\|rejected, admin_note?, apply?}` | decide a suggestion; every open suggestion with the same (target, kind) is resolved together. `apply:true` (with `accepted`) acts: extra + expired/remove -> extra removed; extra + change with `proposed.expires_on` -> new expiry; signup + expired/remove -> clears the card's `signup_*`; signup + change with `proposed.expires_on` -> sets `cards.signup_expires`; offer + expired/remove -> community offer `hidden`. Anything else stays `accepted` (edit by hand). Result `{suggestion, applied, resolved}` (`applied` = action label or null) |
| `PATCH /api/cards` `{id, signup_expires}` | set / clear the catalog sign-up end date (also name, bank, fee, contact fields) |

Shared-catalog writes elsewhere are admin-only too: `POST`/`PATCH /api/cards` (GET stays public), `POST /api/seed-usa-cards`, `POST /api/crawl`, `POST /api/scrape` (and therefore `GET /api/scrape`, which calls the POST logic). The weekly Vercel cron uses `GET /api/crawl?run=1...` and is unchanged.

## Suggestions from agents (docs/21)

Suggestions sent through an agent token carry `via_agent` (the token name) and show a **via agent** badge. Kind `add` (on a catalog `card`)
holds `proposed.add_benefit` and/or `proposed.add_offer`: each addition is its own group; **Apply** inserts a `card_benefits` row and/or an
unverified `community_offers` row (both re-validated at apply time) and marks only that suggestion `applied` (a second apply answers 409).
Kind `change` on a `card` with `proposed.set` (only `annual_fee`, `rating`, `apply_url`, `customer_care`, `bank_website`) updates the catalog card.
Audit actions of agents appear as `agent:<token name>:<METHOD path>` (and `agent-proposal.*`, `agent-token.*`). Agent tokens can never reach `/api/admin/*`
and never carry admin rights (an admin's agent creates unverified community content only).

## Security notes

- Every handler starts with `requireAdmin()`; SQL is parameterised; input is length- and range-bounded.
- Every mutation writes an `audit_log` row (`actor_email`, `action`, `target`, `detail`): `user.role`, `user.delete`, `card.create|update|delete`, `benefit.add|update|delete`, `extra.create|update|remove`, `suggestion.resolve|apply`, `catalog.seed`, `crawl.run`, `scrape.run`, `content.delete.store|item|comment`.
- Delete actions are behind a confirm dialog in the UI; user deletion needs the email typed.
- `GET /api/crawl?run=1` (the cron path) requires `Authorization: Bearer $CRON_SECRET` or an admin session when `CRON_SECRET` is set; without it, runs are limited to one per 6 hours (see docs/06).
- Wallet data is private per user; the panel only shows counts, never card numbers (the app stores last four digits only).
