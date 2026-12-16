# 20 · What users still need: wave 2 plan

Written 2026-12-16 after the extras / suggestions work (docs/19). Ordered by value for a card holder.
"Done" means pure logic exists and is unit-tested; screens and routes follow once wave 1 is merged
(they touch `wallet-client.tsx`, `finder.tsx` and `cards/[id]/client.tsx`, which wave 1 is still editing).

| # | Feature | Why a user needs it | State |
|---|---|---|---|
| 1 | **Coming up** (deadlines hub) | Sign-up bonuses, offers, extras, annual fees and payment dates are scattered; missing one costs real money. One sorted list, urgency colours, calendar export (.ics, reminder 3 days before), nav badge for urgent items. | logic done: `src/lib/deadlines.ts`, `src/lib/ics.ts` (18 unit checks) |
| 2 | **Cheat sheet** ("which card at the register") | The finder answers "best card for X" with all 54 cards; at a till you want *my* cards only, instantly, offline. Per category plus popular stores, runner-up, printable, cached for offline. | logic done: `src/lib/cheatsheet.ts` |
| 3 | **Applications / 5-24 tracker** | Chase commonly declines applicants with 5+ personal cards opened in 24 months. Computed from `opened_on`; says when the count drops under 5. Labelled "rule of thumb, not issuer policy". | logic done: `src/lib/issuer-rules.ts` |
| 4 | **Account safety**: change password, delete account and all data | Privacy basics we do not have yet (checked 2026-12-16: no delete, no change-password). Delete asks for the password, removes wallet, transactions, offers, extras state, suggestions; the sole admin cannot delete themselves. Password reset by e-mail needs a mail provider: out of scope until the owner picks one. | planned |
| 5 | **Annual-fee review** | "Is this card still worth it?" per card: rewards earned (from transactions) + credits used vs the fee, shown 60 days before the fee posts, with keep / downgrade / cancel notes. | planned |
| 6 | **Compare cards** | Pick 2-3 cards, see rates by category, fee, sign-up bonus, extras side by side (`/cards/compare?ids=`). | planned |
| 7 | **Basket to card** | The grocery basket optimiser knows the total; suggest the best grocery card from the wallet at checkout. | planned |
| 8 | **Push reminders** | Real push (VAPID + service worker) for urgent deadlines; needs keys and a scheduled job (Vercel cron). | planned, needs owner decision on keys |
| 9 | **Onboarding checklist** | New users: add cards → import file → set fee months and due days → pick categories. Progress ring on the wallet page. | planned |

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

## Safety rules for this wave
Read-only for catalog data; account deletion is the only destructive route and requires the current password.
