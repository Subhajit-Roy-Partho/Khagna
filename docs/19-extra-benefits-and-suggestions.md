# 19 · Extra benefits, suggestions and sign-up bonus expiry

Status: contract written 2026-12-16 (implementation follows this document exactly).

## Goals (user request, 2026-12-16)

1. **Extra benefits** section: things like Capital One Shopping, shopping portals, browser extensions,
   "activate for this merchant to unlock more cash back" perks. Every extra benefit **must have an expiry date**.
2. Users can **suggest a change, flag something wrong, or suggest removal of expired stuff** (extras, benefit rows,
   community offers, sign-up bonuses). Admins review these.
3. **Sign-up bonus expiry**: the user can pick the expiry date. **By default we assume a bonus expires**
   (never "no expiry").

## Rules that apply everywhere

- Dates are `YYYY-MM-DD` strings (same helpers as `wallet-validate.ts` `dateStr`).
- Default assumed lifetime for anything with no known end date: `DEFAULT_ASSUMED_DAYS = 90` (exported from
  `src/lib/signup-bonus.ts`, used by both signup logic and extras forms as the prefilled date).
- Signed-in required for every write (suggestions, adding extras, activation state). Reads of extras are public.
- Spam control: reporter identity = existing HMAC reporter hash from `src/lib/community-offers.ts`
  (never store raw user id in a public-facing table); 20 suggestions/user/24h, 10 new extras/user/24h.
- Text limits: title ≤ 120, description ≤ 600, message ≤ 1000, url must be `https://` ≤ 300 chars.
- No secrets in logs; admin routes use the existing admin guard in `src/lib/admin-server.ts` + audit log.

## Data model (additive migrations in `src/lib/db.ts`, also in the CREATE schema)

```
card_extras
  id INTEGER PK AUTOINCREMENT
  card_id INTEGER            -- NULL when bank-wide
  bank TEXT DEFAULT ''       -- set (and card_id NULL) = applies to every card of that bank; exactly one of card_id / bank
  title TEXT NOT NULL
  kind TEXT DEFAULT 'other'  -- shopping_portal | browser_extension | activation | category_boost | perk | other
  merchant TEXT DEFAULT ''   -- optional store this boost is for ('' = general)
  description TEXT DEFAULT ''
  reward_rate REAL DEFAULT 0 -- extra % or x on top (0 = n/a)
  reward_type TEXT DEFAULT 'cashback'  -- cashback | points | miles
  activation_required INTEGER DEFAULT 0
  activation_steps TEXT DEFAULT ''
  url TEXT DEFAULT ''
  expires_on TEXT NOT NULL   -- REQUIRED, server rejects blank / unparsable; past dates allowed only for admin back-fill (stored as expired)
  status TEXT DEFAULT 'active'   -- active | removed
  verified INTEGER DEFAULT 0     -- 1 only when an admin created/verified it
  source TEXT DEFAULT 'community'  -- admin | community
  created_by TEXT DEFAULT ''     -- reporter hash (community) or 'admin'
  created_at TEXT DEFAULT (datetime('now'))
  updated_at TEXT DEFAULT (datetime('now'))
  index (card_id), index (bank), index (status, expires_on)

user_extra_state            -- a signed-in user's own activation state for an extra
  id PK; user_id INTEGER NOT NULL; extra_id INTEGER NOT NULL
  activated INTEGER DEFAULT 0; activated_on TEXT DEFAULT ''; hidden INTEGER DEFAULT 0
  updated_at TEXT DEFAULT (datetime('now')); UNIQUE(user_id, extra_id)

suggestions
  id PK
  target_type TEXT NOT NULL   -- extra | benefit | signup | offer | card | other
  target_id INTEGER           -- card_extras.id / card_benefits.id / cards.id (signup, card) / community_offers.id
  card_id INTEGER             -- the card it concerns (denormalised for the admin list); may be NULL
  kind TEXT NOT NULL          -- change | wrong | expired | remove | other
  message TEXT NOT NULL
  proposed TEXT DEFAULT ''    -- optional JSON text, e.g. {"expires_on":"2027-01-31"} (validated, ≤ 500 chars)
  reporter_hash TEXT NOT NULL
  status TEXT DEFAULT 'open'  -- open | accepted | rejected | applied
  admin_note TEXT DEFAULT ''
  created_at TEXT DEFAULT (datetime('now')); resolved_at TEXT DEFAULT ''
  UNIQUE(target_type, target_id, kind, reporter_hash)   -- one vote per user per target+kind (a repeat updates the message)
  index (status), index (target_type, target_id)

user_cards  + bonus_deadline_assumed INTEGER DEFAULT 0
cards       (signup_expires already exists) + signup_expires_assumed is NOT stored; computed (see below)
```

## Sign-up bonus expiry (pure logic in `src/lib/signup-bonus.ts`)

- `DEFAULT_ASSUMED_DAYS = 90`.
- `effectiveSignupExpiry(card)` → `{ date: string, assumed: boolean }`:
  `signup_expires` if set (assumed=false); else `addDays(signup_checked || today, DEFAULT_ASSUMED_DAYS)` (assumed=true);
  returns `{date:'', assumed:false}` when the card has no sign-up bonus text.
- `hasActiveSignup(card)` uses the effective expiry (so a catalog bonus last checked > 90 days ago with no
  published end date stops being highlighted). Expired ones show "Offer may have ended — check with the issuer".
- User wallet bonus: `bonus_deadline` is **never left blank** when a bonus exists. Server (`wallet-validate`/PATCH/POST/import):
  if a bonus is set and `bonus_deadline` is blank → set it to `opened_on + signup_days` when both known, else
  `today + DEFAULT_ASSUMED_DAYS`, and set `bonus_deadline_assumed = 1`. If the user supplies a date → assumed = 0.
  `UserCard` type gets `bonus_deadline_assumed: boolean`.
- UI: a date input labelled "Bonus ends on" with the assumed date prefilled and the helper text
  "We assume bonuses expire. Pick the real date from your offer terms." plus quick buttons (+30 d, +60 d, +90 d, 3 months after opening).

## Extras: expiry handling

- Public listing excludes `status='removed'` and expired (`expires_on < today`) unless `include_expired=1` (admin UI / "show expired").
- Response computes `days_left` and `state`: `active` | `expiring` (≤ 14 days) | `expired`.
- Badges: `verified` (admin), `unverified` (community), `reported` when ≥ 2 distinct open `expired|wrong|remove`
  suggestions target it (shows "N users flagged this").
- Nothing is auto-deleted. Admin accepts a suggestion → can `apply` (see below).

## API (all JSON `{ ok: true, ... }` / `{ ok: false, error }`, Next 16 route handlers: `params` is a Promise)

| Method + path | Who | Body / query | Returns |
|---|---|---|---|
| `GET /api/extras` | public | `card_id?`, `bank?`, `mine=1` (signed-in: extras for wallet cards, by card_id or bank), `include_expired=1`, `merchant?` | `{extras: Extra[]}` ; sorted soonest expiry first; each Extra has `days_left`, `state`, `flags` (count), `mine_state?: {activated, activated_on, hidden}` when signed in |
| `POST /api/extras` | signed-in | `{card_id? \| bank?, title, kind, merchant?, description?, reward_rate?, reward_type?, activation_required?, activation_steps?, url?, expires_on}` | `{extra}` — community: `verified=0`; admin: `verified=1, source=admin`. Past `expires_on` rejected for non-admin. |
| `PATCH /api/admin/extras/[id]` | admin | any field above, plus `status`, `verified` | `{extra}` (audit logged) |
| `DELETE /api/admin/extras/[id]` | admin | — | soft remove (`status='removed'`) |
| `GET /api/admin/extras` | admin | `status?`, `q?`, `include_expired=1`, paging `page`,`pageSize` | `{extras, total}` |
| `PUT /api/extras/[id]/state` | signed-in | `{activated?: boolean, hidden?: boolean}` | `{state}` (sets `activated_on` = today when turning on) |
| `POST /api/suggestions` | signed-in | `{target_type, target_id?, kind, message, proposed?}` ; validates target exists and derives `card_id` | `{suggestion, flags}` ; repeat on same (target,kind) updates the message |
| `GET /api/suggestions` | public | `target_type`, `target_id` | `{counts: {change, wrong, expired, remove, other}, mine?: kinds[]}` (no messages, no hashes) |
| `GET /api/admin/suggestions` | admin | `status=open\|accepted\|rejected\|applied\|all`, `target_type?`, `q?`, paging | `{suggestions (with target summary text, reporter count), total}`; grouped by (target_type,target_id,kind) with `reports` count and the list of messages |
| `PATCH /api/admin/suggestions/[id]` | admin | `{status, admin_note?, apply?: boolean}` | `{suggestion}`; with `apply:true` and status accepted: `extra`+(expired/remove) → extra `status='removed'`; `extra`+change with `proposed.expires_on` → updates expiry; `signup`+(expired/remove) → clears `cards.signup_*` text fields to blank; `signup`+change with `proposed.expires_on` → sets `cards.signup_expires`; `offer`+(expired/remove) → `community_offers.status='removed'` (check the existing status vocabulary in `community-offers.ts` and use its removal path); other combos: status only (admin edits manually). Resolves all open suggestions with the same (target,kind) together. Audit logged. |
| `GET /api/wallet` | (existing) | unchanged except `bonus_deadline_assumed` per card | |

## UI

- **Card page `/cards/[id]`**: new "Extra benefits" section (cards: title, kind icon/label, merchant, `+x%` pill,
  expiry date + "N days left" / "Expired", Activate steps, link, badge verified/unverified/reported) and an
  "Add an extra benefit" sheet (expiry date input REQUIRED, prefilled today+90 d). Each extra, the sign-up bonus block,
  each benefit row and each community offer get a small **"Suggest a change / flag"** action opening the shared
  `SuggestSheet` (kind radio: Wrong info · Expired · Please remove · Change · Other; message; optional new expiry date).
  After sending: "Thanks — N people flagged this".
- **Wallet**: new "Extra benefits" tab/section listing extras for the cards in the wallet (soonest expiry first),
  Activate toggle with `activated_on`, hide toggle, expiring-soon amber badge, expired items collapsed under "Expired".
- **Finder `/cards`**: a rows gets an "Extras" pill when the card has ≥ 1 active extra; expanding shows them
  (read-only, link to the card page). Data from `GET /api/extras` fetched once (cached).
- **Admin panel**: "Suggestions" tab (open queue grouped by target, accept / reject / apply, admin note) and
  "Extras" tab (list incl. expired filter, add/edit/verify/remove).
- Mobile first: 44 px tap targets, sheets (not modals) like `Sheet.tsx`, same design tokens as the rest of the app.

## Out of scope

Auto-scraping extras; seeding extras whose terms we have not verified (the catalog ships with **no** seeded extras —
admins/users add them with an expiry); changing the community-offers logic.

## Implementation notes (backend, 2026-12-16)

Everything above is implemented. Code: `src/lib/extras.ts`, `src/lib/suggestions.ts`, `src/lib/extras-types.ts` (shared types and
constants for the UI), `src/lib/reporter.ts` (reporter hash, text/date/URL checks and JSON helpers shared with community offers; the
hash and `cleanText` are still importable from `community-offers.ts`), routes under `src/app/api/extras`, `src/app/api/suggestions`,
`src/app/api/admin/extras`, `src/app/api/admin/suggestions`. Deviations and additions to the contract:

- **Extra payload** also carries `card_name`, `card_bank`, `badge`, `created_at`, `updated_at`, `status`, and with `mine=1` `for_wallet_cards`
  (user_cards ids it applies to; one entry per extra, not one per card). `badge` precedence: `reported` (>= 2 distinct open flags) beats
  `verified`, which beats `unverified`; `verified`/`flags` are still returned separately. `mine=1` considers wallet cards that are not closed.
  Without a session `mine=1` answers 401. `created_by` is never returned (not even to admins).
- **Listing order**: soonest expiry first, but expired rows (only with `include_expired=1`) come last. `card_id=X` also returns the bank-wide
  extras of X's bank; `bank=X` returns bank-wide ones plus those of the bank's cards. `bank` on create must match a catalog bank
  (case-insensitive) and is stored with the catalog spelling; an unknown card or bank is a 400. `expires_on` must be within 5 years for everyone.
- **Suggestions**: `POST` returns `{suggestion, flags, flagged, created}` where `flags` = open distinct reporters per kind and `flagged`
  = distinct people with any open suggestion on the target (use it for "N people flagged this"). `GET` returns `{counts, flagged, mine?}`.
  A repeat while open updates message/proposed; after a rejection it re-opens (counts toward the daily limit); accepted/applied stay as they are.
  `target_type: "other"` has no target (a given target_id is ignored). Unknown / removed targets are 404. `proposed` accepts only
  `expires_on`, `title`, `description`, `reward_rate`, `url`.
- **Admin list** groups by (target_type, target_id, kind): `id` is the newest open suggestion of the group (PATCH that id), `status` is `open` if
  any is open, up to 50 messages per group, `target_summary`, `target_exists`, `card_name`. No reporter identities at all.
- **Admin PATCH**: `status` is open | accepted | rejected; `applied` is only set by `apply:true`. `apply` on a combination without an automatic
  action leaves the status `accepted` and returns `applied: null`. A target that no longer exists makes apply a 409. Offer removal uses the
  community status `hidden` (`adminModerate`), which is the reversible removal path.
- **Seeder**: the catalog sign-up block is still refreshed on every seed, except `signup_expires`, which is only written when the catalog
  entry has one. Known gap: an admin "signup removed" apply blanks the stored bonus, but the next seed restores it for cards whose catalog
  entry still has a bonus (edit `usa-cards.ts` to remove it for good).
- **Wallet bonus deadline**: rows saved before this change that have a bonus but no date are not rewritten; `bonusProgress` gives them an
  assumed date (added date + 90 days) at read time and `deadlineAssumed = true`. Export (yaml) omits an assumed deadline.
- `migrate()` re-runs the (idempotent) `EXTRAS_SCHEMA` statements in addition to the CREATE schema, one extra round trip on boot.
- Tests: `~/Documents/tmp/khagna/extras_it.py` (API integration against a local file DB) and `signup_unit.ts` (pure functions).

## UI implementation notes (2026-12-16)

Shared components: `src/components/extras/` (`ExtraCard`, `ExtrasSection`, `AddExtraSheet`, `SuggestSheet`, `SuggestButton`, `WalletExtras`, `types.ts`, `extra-utils.tsx`); `src/components/wallet/BonusEndsField.tsx`. Admin tabs: `src/app/admin/suggestions-tab.tsx`, `extras-tab.tsx`. See `docs/11-wallet-ui.md` for the screen-by-screen description.

- Expiry state is recomputed in the browser from `expires_on` (14 days = "Expiring soon"), so a cached response cannot show a stale "N days left".
- `SuggestButton` (`targetType`, `targetId`, `label`) is placed on extras, the sign-up block (`signup`, id = card id), benefit rows (`benefit`) and community offers (`offer`, inside `CommunityOffers`, which is now also shown read-only on `/cards/[id]`). A new expiry date is sent as `proposed: { expires_on }` for extras, sign-up bonuses and offers when the kind is Change or Expired. The success text uses `flagged` (distinct people).
- The wallet bonus date: while the shown date is still the assumed one the client omits `bonus_deadline`, because the server treats any sent date as "typed" and would clear `bonus_deadline_assumed`. A picked date (quick button or input) is sent and clears the flag.
- Wallet extras use the `for_wallet_cards` field to name the wallet cards an extra applies to. Finder: one `GET /api/extras` after the cards render; a card or bank match gives the "Extras" pill.
- Sheets (not modals) are used for add and suggest; the admin confirm dialogs keep the existing admin `ConfirmDialog`.
- Known limits: the wallet "Extra benefits" is a section below the card list (not a separate tab); the activate switch only appears for extras that require activation.

## Agent additions (docs/21)
`kind` also accepts `add`; `proposed` (now up to 2000 characters) also accepts `add_benefit`, `add_offer` and `set`, and suggestions carry `via_agent`. See docs/21 and docs/09.
