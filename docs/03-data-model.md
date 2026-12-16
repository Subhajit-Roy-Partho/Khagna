# 03 — Data model (Turso / SQLite)

## Entity diagram (text)

```
stores 1───∞ prices ∞───1 items
  │                    │
  │                    └── image_url (first scraped photo, or upload)
  ├── lat/lng/city (radius + distance)
  └── is_online (online-only sellers)

cards 1───∞ card_benefits

prices.source = 'scraped'  → wins over 'manual' (see rule below)
prices.image_url           → retailer product photo (hotlink)
prices.note                → provenance: "Fry's (Kroger) · best of 5 · <title> · <url>"

corrections                → queued manual edits blocked by a fresh scrape
comments                   → user flags (low_stock, bad_product, …)
crawl_runs                 → one row per retailer × query attempt (incl. blocked/empty)
```

## Tables

### stores
| col | type | notes |
|---|---|---|
| id | INTEGER PK | |
| name | TEXT | e.g. "Fry's Marketplace – Baseline & McClintock" |
| city | TEXT | Tempe / Mesa / Chandler / … (radius + coverage queries) |
| address | TEXT | unique anchor used by the seeder |
| lat / lng | REAL | verified via Nominatim; `0,0` = online-only |
| phone | TEXT | |
| is_online | INTEGER 0/1 | online sellers bypass the radius filter |
| image_url | TEXT | store photo (upload) |

### items
One row per product concept, matched case-insensitively on `name_en` by the crawler.
`name_bn` / `name_alt` carry Bengali + nicknames for multilingual search.
`base_unit` is `kg` (weighable) or `piece`.

### prices (the heart of the app)
| col | notes |
|---|---|
| item_id, store_id | FKs; crawler anchors one row per item × store with `is_online=1` |
| price, unit | quoted price + normalized unit (`kg/g/lb/oz/piece`) |
| quality | 1–5 ★ (manual) / 4 default (scraped) |
| stock_level | `in_stock/low_stock/out_of_stock/bad_product` → UI badges |
| is_online | distinguishes shelf vs online offer at the same store |
| source | **`manual` or `scraped`** — drives ranking + edit rules |
| note | provenance incl. retailer product URL |
| image_url | retailer product photo (added by migration on old DBs) |

### cards / card_benefits
Card + one row per perk: `category` (grocery/dining/travel/fuel/…),
`merchant_place` (`any` matches everything), `reward_rate`, `reward_type`
(cashback/miles/points), `cap`, `description`.

### card_extras / user_extra_state / suggestions (docs/19)
- `card_extras`: extra benefits (shopping portals, extensions, activation perks). Exactly one of `card_id` (one card) or `bank`
  (every card of that bank; stored with the catalog's spelling, matched case-insensitively). `expires_on` is NOT NULL and always a
  valid `YYYY-MM-DD`. `status` active | removed (soft remove, nothing is deleted), `verified` 0/1, `source` admin | community,
  `created_by` = reporter HMAC or `'admin'` (never returned by any API). Indexes on card_id, bank, (status, expires_on).
- `user_extra_state`: one row per (user_id, extra_id): `activated`, `activated_on`, `hidden`. `user_id` is `users.id`.
- `suggestions`: change / wrong / expired / remove / other reports on an extra, benefit, sign-up bonus (`signup` = a catalog card),
  community offer, card or nothing (`other`). `reporter_hash` is the same HMAC as community offers (`src/lib/reporter.ts`) and is
  never returned, not even to admins. `UNIQUE(target_type, target_id, kind, reporter_hash)`: one vote per person per target and kind
  (for `other` the target_id is NULL and the dedupe is done in code). `status` open | accepted | rejected | applied.
- `user_cards.bonus_deadline_assumed` (0/1): the server filled `bonus_deadline` with a guess (docs/18).
- DDL lives in `EXTRAS_SCHEMA` in `src/lib/db.ts`; it is part of the CREATE schema and also re-run by `migrate()` (all `IF NOT EXISTS`).

### Transactions v2 (docs/23)
- `card_transactions` gained `excluded` (1 = ignored by the analysis) and `reviewed` (1 = the user confirmed the category; the review
  queue is `reviewed=0 AND category='other'`). Both `INTEGER DEFAULT 0`, added by `migrate()` on older databases.
- `txn_labels (id, user_email, name<=40, color, created_at, UNIQUE(user_email, name COLLATE NOCASE))`, at most 50 per user.
- `txn_label_links (txn_id, label_id, PRIMARY KEY(txn_id, label_id))`, index on `label_id`. No foreign keys: code deletes links with their
  transaction or label (card delete, wallet delete, bulk delete, admin user delete).
- `txn_rules (id, user_email, pattern<=80, match contains|exact, set_category, set_labels JSON [label ids], set_excluded, priority, created_at)`,
  at most 200 per user. Label ids that no longer exist are dropped when rules are read.
- DDL lives in `TXN_SCHEMA` in `src/lib/db.ts` (CREATE schema and `migrate()`, all `IF NOT EXISTS`); index `idx_txn_user_review` is created by `migrate()`.

### corrections
`price_id, item_id, store_id, old_price, new_price, comment, status(pending/…)`.
Written by `POST /api/prices` when a fresh scrape blocks a direct overwrite.

### comments
`store_id?, item_id?, text, tag(info/low_stock/out_of_stock/bad_product/good_deal/price_wrong)`.

### crawl_runs
`retailer, query, status(ok/blocked/error/empty), items_found, prices_upserted,
started_at, finished_at, error, sample_url`. This is the crawler's audit trail —
see the crawler guide for what each status means.

## The scraped-beats-manual rule (enforced in `POST /api/prices`)

```
if existing.source == 'scraped' and age(updated_at) < 7 days:
    → INSERT INTO corrections (…, status='pending')   # queued, no overwrite
else:
    → UPDATE/INSERT prices … source='manual'
```

The crawler itself always overwrites (`source='scraped'`), regardless of age.

## Agent access tables (docs/21)
`agent_tokens` (sha256 token hash, scopes, mode, expiry, revocation), `agent_hits` (per-token per-minute counters), `agent_proposals` (approval queue)
and `suggestions.via_agent`. Defined in `AGENT_SCHEMA` / `migrate()` in `src/lib/db.ts`.
