# 04 — API reference

Base URL locally `http://localhost:3000`, production `https://khagna.vercel.app`.
All responses are JSON with an `ok` boolean. `POST /api/init` also seeds demo data
when tables are empty.

## Pages

| Page | Path | Description |
|---|---|---|
| Home | `/` | 3D hero, features, how-it-works |
| Compare | `/stores` | search + radius/city + map + unit converter + thumbnails + click-to-correct |
| Basket | `/basket` | multi-item cheapest + least-travel plans |
| Cards | `/cards` | category/place search → ranked cards, owned filter, add card |
| Card detail | `/cards/[id]` | DB-generated page: benefits, owned toggle, add benefit |
| Sign in | `/signin` | GitHub / Google / email+password + registration |
| Dashboard | `/dashboard` | comments/flags, add store, on-demand crawl, review queues |

> 🔒 Reads are public. All `POST`s below (except auth) return **401 unless signed in**.

## `GET /api/items` — item-first search
```
?q=basmati&city=Tempe&lat=33.42&lng=-111.93&radiusKm=10&unit=kg&online=include
```
- `q` matches `name_en + name_bn + name_alt + category` (all tokens must match).
- `online`: `include` (default) | `only` | `exclude`.
- Online stores (`lat=0`) always pass the radius filter.
- Returns `results: [{ item, options: [...cheapest-first], displayUnit }]`.
- Each option carries `distanceKm`, `pricePerKg`, `image_url`, `source`.

## `GET/POST /api/stores`
- `GET ?city=` → `{ stores }`. `POST {name, city, address, lat, lng, phone, is_online, image_url}`.

## `GET/POST /api/prices`
- `GET ?item_id=&store_id=` → recent rows (newest first, limit 200).
- `POST {item_id, store_id, price, unit, quality?, stock_level?, is_online?, comment?}`
  → `{ ok, queued }`. `queued=true` means a fresh scrape won and your edit is pending review.

## `GET /api/cards`
- `GET ?category=grocery&place=airlines&q=` → ranked `{ results }`.
- `GET ?id=12` → `{ card, benefits }` (powers `/cards/[id]`).
- `POST` (auth) — new card `{name, bank?, …, benefits?[]}` → `{ ok, id }`,
  or add one benefit `{card_id, benefit: {…}}` → `{ ok }`.
- `PATCH` (admin) also accepts `signup_expires` (`YYYY-MM-DD`, or `""` to fall back to the assumed date, see 18).

## Extra benefits and suggestions (docs/19)
All JSON `{ok:true,...}` / `{ok:false,error}`; `Cache-Control: private, no-store`. Validation failures are `400`, signed out `401`,
not admin `403`, unknown target `404`, rate limit `429`. Text is stripped of HTML/control characters; titles <= 120, descriptions and
activation steps <= 600, messages <= 1000, `url` must be `https://` (<= 300, no credentials, no IP/localhost), dates `YYYY-MM-DD`.
- `GET /api/extras?card_id=&bank=&mine=1&include_expired=1&merchant=` (public): `{extras}` soonest expiry first (expired last).
  Each extra has `days_left`, `state` (active | expiring <= 14 days | expired), `flags`, `badge`, `card_name`, `card_bank`,
  `mine_state` when signed in, and with `mine=1` (session needed, else 401) `for_wallet_cards` (ids of your wallet cards it applies to).
  `card_id=X` returns that card's extras plus the bank-wide extras of its bank; `bank=X` returns bank-wide ones plus those of its cards.
- `POST /api/extras` (signed in): `{card_id | bank, title, kind, expires_on, merchant?, description?, reward_rate?, reward_type?,
  activation_required?, activation_steps?, url?}` -> `{extra}`. Community: unverified, expiry must not be past, 10 per user per 24 h.
  Admin: verified, source admin, past expiry allowed (back-fill).
- `PUT /api/extras/[id]/state` `{activated?: boolean, hidden?: boolean}` -> `{state}` (`activated_on` = today when turned on).
- `POST /api/suggestions` `{target_type, target_id?, kind, message, proposed?}` -> `{suggestion, flags, flagged, created}`;
  `GET /api/suggestions?target_type=&target_id=` (public) -> `{counts, flagged, mine?}`. 20 new suggestions per user per 24 h.
  `proposed` (object or JSON text, <= 500 chars) may only hold `expires_on`, `title`, `description`, `reward_rate`, `url`.
- Admin routes: see 09-admin.md.

## Auth endpoints
- NextAuth: `/api/auth/*` (GitHub + Google OAuth, credentials).
- `POST /api/auth/register {name, email, password}` → creates a bcrypt-hashed
  password account (open registration, 8+ char passwords).

## `GET/POST /api/comments`
- `GET` → `{ ok, signedIn, comments (100), corrections (100) }` newest first. The corrections log (with submitters' names) is returned only to signed-in users; anonymous callers get `corrections: []` and `signedIn: false`.
- `POST {text, tag?, store_id?, item_id?}` (sign-in required).

## `POST /api/upload`
Multipart `file` → aggressively compressed Cloudinary URL (`q_auto:low, f_auto`,
800px cap). Used for store/item/user photos — *not* for scraped product shots
(those are hotlinked, see crawler guide).

## `POST /api/crawl` · `GET /api/crawl`
- `POST {retailers?, queries?, limit? (≤12), dryRun?, seedOnly?}` → runs the Tempe
  grocery pipeline server-side (`maxDuration: 300`, `force-dynamic`).
  ```bash
  curl -X POST https://khagna.vercel.app/api/crawl \
    -H 'Content-Type: application/json' \
    -d '{"retailers":["frys"],"queries":["milk","eggs"],"limit":5}'
  ```
- `GET /api/crawl?run=1[&retailers=frys&queries=milk,eggs&limit=5]` → trigger a run
  via GET (what Vercel cron uses; defaults to 8 staples to fit serverless timeouts).
- `GET` (no params) → `{ runs (50 latest), coverage }` where coverage lists Tempe/Mesa/Chandler
  stores with scraped-price counts + last scrape time.

## `POST /api/scrape` (legacy generic endpoint)
`{"runAll": true}` or explicit `{targets: [{item_id, store_id, url, cssSelector}]}`.
Predates the grocery crawler; kept for the dashboard "run scraper" button and cron
compatibility. The grocery pipeline (`/api/crawl`) is the maintained path.

## `GET/POST /api/init`
Creates schema (+migrations) and seeds demo stores/items/cards when empty.
Hit once after first deploy; harmless to repeat.

## Agent access (docs/21, docs/22)
Bearer tokens (`Authorization: Bearer khg_...`) work **only** on the routes listed in `docs/22-agent-guide.md` (`GET /api/agent/spec` is the
machine-readable list); every other route answers 403 to a token. Session-only management endpoints:

| Route | What |
|---|---|
| `GET /api/account/agents` | the caller's tokens (never the secret/hash), `pending` proposal count, last 20 agent audit rows |
| `POST /api/account/agents` `{name, scopes[], mode?, days?}` | create (max 5 active); the response has `secret` once |
| `DELETE /api/account/agents/[id]` | revoke; its pending proposals expire |
| `GET /api/account/agent-proposals?status=pending` | approval inbox |
| `POST /api/account/agent-proposals/[id]` `{decision:"approve"\|"reject"}` | decide; approval replays the stored request through the real route (`status` approved / failed, `result`) |
| `GET /api/agent/spec` | public JSON description of the agent API |

Page: `/settings/agents` (Settings → Agent access).
