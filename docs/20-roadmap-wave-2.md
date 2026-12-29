# 20 · What users still need: wave 2 plan

Written 2026-12-16 after the extras / suggestions work (docs/19). Ordered by value for a card holder.
"Done" means pure logic exists and is unit-tested; screens and routes follow once wave 1 is merged
(they touch `wallet-client.tsx`, `finder.tsx` and `cards/[id]/client.tsx`, which wave 1 is still editing).

| # | Feature | Why a user needs it | State |
|---|---|---|---|
| 1 | **Coming up** (deadlines hub) | Sign-up bonuses, offers, extras, annual fees and payment dates are scattered; missing one costs real money. One sorted list, urgency colours, calendar export (.ics, reminder 3 days before), nav badge for urgent items. | **done** (branch feat/w2a): logic `src/lib/deadlines.ts`, `src/lib/ics.ts`; route `GET /api/wallet/deadlines`; panel on `/wallet`, page `/wallet/upcoming`, nav dot |
| 2 | **Cheat sheet** ("which card at the register") | The finder answers "best card for X" with all 54 cards; at a till you want *my* cards only, instantly, offline. Per category plus popular stores, runner-up, printable, cached for offline. | **done**: `/wallet/cheatsheet`, print stylesheet, offline snapshot, PWA shortcut |
| 3 | **Applications / 5-24 tracker** | Chase commonly declines applicants with 5+ personal cards opened in 24 months. Computed from `opened_on`; says when the count drops under 5. Labelled "rule of thumb, not issuer policy". | **done**: 5/24 card on `/wallet/upcoming` plus a link tile on `/wallet` |
| 4 | **Account safety**: change password, delete account and all data | Privacy basics we do not have yet (checked 2026-12-16: no delete, no change-password). Delete asks for the password, removes wallet, transactions, offers, extras state, suggestions; the sole admin cannot delete themselves. Password reset by e-mail needs a mail provider: out of scope until the owner picks one. | planned |
| 5 | **Annual-fee review** | "Is this card still worth it?" per card: rewards earned (from transactions) + credits used vs the fee, shown 60 days before the fee posts, with keep / downgrade / cancel notes. | **done**: `src/lib/fee-review.ts`, `GET /api/wallet/fee-review`, `/wallet/fee-review` |
| 6 | **Compare cards** | Pick 2-3 cards, see rates by category, fee, sign-up bonus, extras side by side (`/cards/compare?ids=`). | **done**: `src/lib/compare.ts`, `src/app/cards/compare/`, finder chips + sticky bar (`src/components/cards/CompareControls.tsx`) |
| 7 | **Basket to card** | The grocery basket optimiser knows the total; suggest the best grocery card from the wallet at checkout. | **done**: `src/lib/pay-with.ts`, `src/components/basket/PayWithCard.tsx` |
| 8 | **Push reminders** | Real push (VAPID + service worker) for urgent deadlines; needs keys and a scheduled job (Vercel cron). | planned, needs owner decision on keys |
| 9 | **Onboarding checklist** | New users: add cards → import file → set fee months and due days → pick categories. Progress ring on the wallet page. | **done**: `src/components/wallet/OnboardingChecklist.tsx` |

## Contracts for the screens (items 1-3)

### Coming up
- `GET /api/wallet/deadlines?horizon=400` (signed-in) → `{ ok, deadlines: Deadline[], counts: {overdue, urgent, soon, later} }`.
  Loads `listWalletCards`, open `user_card_offers` (unused, with `expires_on`) and extras for the wallet (`card_extras`, docs/19).
  Calls `buildDeadlines(cards, {offers, extras, today})` with today in UTC date form.
- `GET /api/wallet/deadlines?format=ics` → `text/calendar; charset=utf-8`, `Content-Disposition: attachment; filename="khagna-deadlines.ics"`,
  `Cache-Control: private, no-store`. Built with `buildIcs`.
- UI: panel at the top of `/wallet` (max 5 items, "See all") and page `/wallet/upcoming` (grouped Overdue / This week / This month / Later,
  each row: icon per kind, title, card, date, "in N days", approx badge, link to the card). "Add to calendar" button downloads the .ics.
  Bottom-nav Wallet icon gets a dot when `counts.urgent + counts.overdue > 0` (fetch once per session, cached 10 min in sessionStorage).

### Cheat sheet
- Page `/wallet/cheatsheet` (client): uses the already-loaded `/api/wallet` cards, `buildCheatSheet(cards, today, includeConditional)`.
  Two sections (Categories, Popular stores), big rate numbers, card name + bank, runner-up line, toggle "Include rotating / choice categories",
  print stylesheet (one page), and `localStorage['khagna:cheatsheet']` snapshot shown when offline ("saved <date>").
  PWA manifest shortcut "Cheat sheet" → `/wallet/cheatsheet`. Add `/wallet/cheatsheet` to the service-worker page cache.

### 5/24
- Card on `/wallet/upcoming` and wallet overview: "Chase 5/24: 3 of 5" with the list of counted cards and their drop-off dates, `unknownDates`
  hint ("N cards have no opening date"). Text: "A community rule of thumb, not published by Chase. Business cards are usually not counted."

### Annual-fee review (item 5, done)
- `GET /api/wallet/fee-review` (session only, `private, no-store`; optional `today` as for deadlines) -> `{ ok, today, reviews, no_fee }`.
  Open cards with an effective fee above $0 (override included) are reviewed; the rest are listed in `no_fee`.
- Value = rewards estimated from purchases in the last 365 days (excluded rows and issuer fees/interest left out, stated spending caps applied) + offers marked used in that time. Activated extras are listed but have no dollar value.
- Verdict from value / fee: keep >= 1.15, borderline >= 0.85, else consider downgrade. "Not enough data" under 5 purchases or 90 days of history, unless used credits alone cover the fee. History between 90 and 330 days is scaled to a year and says so.
- Page `/wallet/fee-review` (linked from Coming up): soonest fee first, "Decide soon" within 60 days of the fee.
- Limits: today's rates and picks are applied to the whole year; cap handling is approximate; no comparison with a no-fee card.

## Safety rules for this wave
Read-only for catalog data; account deletion is the only destructive route and requires the current password.

## Implementation notes (items 1-3, done)
- **Route** `src/app/api/wallet/deadlines/route.ts` + `src/lib/deadlines-server.ts`. Response is `{ ok, today, deadlines, counts }`. Extras the user hid are left out. Items overdue by more than 14 days are dropped (`OVERDUE_GRACE_DAYS`), so an offer that ended a month ago stops nagging. Optional `?today=YYYY-MM-DD` is the caller's own calendar day and is only accepted within one day of UTC (a US evening is already "tomorrow" in UTC); the default is the UTC date.
- **.ics**: `?format=ics`, attachment `khagna-deadlines.ics`, `Cache-Control: private, no-store`. Fixed a bug in `esc()` (semicolons were not escaped, `"\;"` is just `";"` in JS).
- **UI**: `src/components/wallet/Upcoming.tsx` (rows, groups, panel), `Rule524Card.tsx`, `deadlines-client.ts` (fetch, 10 min sessionStorage cache per user, `khagna:deadlines` event so the nav dot follows the wallet screens). The wallet page issues one extra request in parallel with `/api/wallet` (the panel needs offers, which the wallet list does not load).
- **Nav dot**: `NavLinks.tsx`, signed-in only, fetched once per session and cached 10 minutes, silent on failure. Rule: overdue + urgent (within 7 days) greater than 0.
- **Cheat sheet**: client page, cards from `/api/wallet`, both toggle variants are built and saved to `localStorage['khagna:cheatsheet']` (card names and rates only). Offline the page shows the saved sheet with "saved <date>"; next-auth reports "signed out" offline, so the saved copy is shown when `navigator.onLine` is false. Sign out clears the snapshot (`src/lib/local-private.ts`).
- **Service worker** (`public/sw.js`, VERSION v2): the page asks it (`CACHE_PAGE` message) to keep `/wallet/cheatsheet`; a navigation to `/wallet/cheatsheet?source=shortcut` is matched by bare path. No wallet data is ever stored by the worker.
- **Print**: `@media print` in `globals.css`, one Letter page, three columns, chrome hidden.
- **5/24**: closed cards count until they age out (so 6 of 5 is possible); `underOn` is the date the count first reaches 4.
- Tests: `~/Documents/tmp/khagna/w2a_unit.ts`, `w2a_ui.py`, `w2a_cheat.py` (not in the repo).

## Screens built (items 6, 7, 9)

### Compare cards (`/cards/compare?ids=1,2,3`)
- `page.tsx` (server, `searchParams` is a Promise) validates the ids with `parseCompareIds`: whole positive numbers only, duplicates dropped, at most 3; bad pieces and a fourth card are reported in a notice, ids that are not in the catalog are left out. `compare-client.tsx` loads `GET /api/cards` (CDN-cached) and one `GET /api/extras?card_id=` per card shown. Works signed out; no wallet data is used.
- Rows: annual fee (lowest wins), rating (highest wins), best always-on rate in each of the 11 categories (`categoryCell`: `rankCards` on `genericFor(category)` with `includeConditional:false`, rate order, same as the cheat sheet; points shown as printed rate plus "about x% value"), sign-up bonus (`signupInfo`: `hasActiveSignup` / `effectiveSignupExpiry`, requirement, rough dollar value, "date not confirmed" when assumed; highest estimated value wins), live extras (removed and expired are hidden; most extras wins), Apply (https only, `noopener`) and Details.
- Best value is marked with a green cell, a ring AND a "Best / Lowest / Highest" label with a check icon, so colour is never the only signal. Nothing is marked when fewer than two cards have a value or all tie (`bestFlags`).
- Mobile (412 px): a sticky header with one column per card (thumbnail, name, remove button of 44 px). Numeric rows stay in 2 or 3 columns under it (values are short); the long sign-up and extras cells stack per card with the card name as a label (columns from `md`). No horizontal scroll anywhere. Fewer than two valid cards shows a friendly picker (native select, "Add a card to compare"); a load error shows Try again.
- Finder: every catalog card has a **Compare** chip (`aria-pressed`, 44 px on phones); a sticky "Compare (n)" bar sits above the mobile tab bar with Clear and a Compare link (disabled until two are picked, maximum three). The selection lives in `sessionStorage['khagna:compare']` (`src/lib/compare-selection.ts`, external store) so Back from the compare page keeps it; the compare page writes changes back to it.

### Basket "Pay with"
- After a plan is computed `/basket` shows a card under the best plan (`PayWithCard`, total = the plan's item subtotal). Signed in with active wallet cards: `walletToRankable` + `rankCards` on the generic grocery merchant (same engine as the cheat sheet), reward = `rewardForPurchase(card, grocery, total)`, plus the runner-up. Signed out, empty wallet or wallet fetch failure: the best catalog grocery card with "Sign in to use your own cards" (or "Add your cards to your wallet"). Catalog or wallet failures hide the box; the basket flow is never blocked. The estimate ignores spending caps and says so.

### Onboarding checklist (`/wallet`)
- `OnboardingChecklist` is one line in `wallet-client.tsx`, fed with the cards and "my extras" the page already loaded (no new request). Steps: add the first card (opens the add sheet), fee month and due day on active cards (fee month only where the fee is above $0), opening dates, track a sign-up bonus, add an offer or activate an extra, import transactions. "Import transactions" counts as done when a tracked bonus is computed from imported spend, or after the user taps "I already did this" (`khagna:onboardingTxnDone`); the wallet page does not load transaction counts and this keeps it that way.
- Each open step links to the first card that needs it (`/wallet/<id>#settings`, `#overview`, `#offers`, `#transactions`). Progress ring is a `progressbar` ("3 of 6 steps done"). Hidden when all six are done. Dismiss (`khagna:onboardingDismissed`) collapses it to a one-line "Setup checklist 3 of 6 done, Show"; with more than 8 cards a dismissed checklist is not shown at all.
