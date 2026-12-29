# 27 · QA round, fix list and investments (2026-12-28)

Tested against a throwaway local database as a regular user and as admin, plus a code review and a card-date audit.
Status: **fixed** = changed on `feature/qa-investments`; **open** = not done.

## Bugs, most serious first

| # | Bug | Status |
|---|---|---|
| 1 | Restoring a backup duplicated every hand-typed transaction | fixed |
| 2 | Restore lost "excluded" and "reviewed", so card payments came back as spending | fixed |
| 3 | Anyone, signed out, could add catalog items; uploads needed no sign-in | fixed |
| 4 | Refunds were ignored in sign-up bonus spend; old purchases counted when no opening date was set | fixed |
| 5 | Payment-due reminders vanished for frozen cards and closed cards that still owe money | fixed |
| 6 | Impossible dates such as 30 February were accepted and written to calendar files | fixed |
| 7 | Annual-fee reminder jumped a year when checked during the fee month | fixed |
| 8 | "Today" was the UTC date, so picks and bonuses could expire a day early | partly: only the category-choice request sends the caller's date; other screens use a lenient fallback |
| 9 | Negative, empty or huge store prices were accepted; bad input caused 500 errors showing database text | fixed |
| 10 | The crawler's cron URL could be called by anyone | fixed; set `CRON_SECRET` in production for full protection |
| 11 | Deleting a catalog card left orphaned cycles, extras and offers | fixed |
| 12 | Wallet erase left choice history and activations behind | fixed |
| 13 | Unsafe `javascript:` links could be saved on a card | fixed |
| 14 | Anonymous visitors could read the price-correction log | fixed |
| 15 | Yearly category picks were labelled as a quarter; category "other" was overwritten | fixed |
| 16 | Unreadable import rows were counted but not shown; editing an amount could silently flip charge/refund | fixed: skipped rows are listed with the reason (OFX, QIF and JSON show the transaction number, not the line); amounts are entered as Purchase or Refund with a positive number |
| 17 | No rate limit or e-mail verification on sign-up | open: belongs at the hosting layer or needs a mail provider |
| 18 | Any signed-in user can add stores and overwrite hand-entered prices | open: this is how the app is designed to be used; admins can now delete |
| 19 | Comment author names are visible to signed-out visitors | open |
| 20 | Two plain CSV imports split across requests can merge identical rows | open |
| 21 | No way to add a transaction from the all-transactions page | fixed |
| 22 | Add-card Save was greyed out with no reason given | fixed |

## Added

- **Investments** (`/wallet/investments`): holdings, buys, sells, dividends, fees; recurring plans with a
  "due to record" list; gain, money-weighted annual return (shown after 90 days), allocation, 12-month
  activity and a what-if projection. Values are typed by the holder; no market data is fetched.
- **Card options**: kind (credit, charge, debit, prepaid, secured, store), business, virtual, phone wallets,
  APR, promo APR and end date, autopay, foreign transaction fee, closed date, annual fee day,
  utilisation warning.
- **Admin Content tab**: delete stores, items and comments; view corrections.

## Features still most needed

1. Reminders that reach the holder (e-mail or push). Needs a mail provider or VAPID keys: owner decision.
2. Statement closing date and grace period, to say "pay by" and "buy after" dates.
3. Annual-fee review: rewards earned and credits used against the fee.
4. Card anniversary and renewing credits.
5. Choosing next quarter's category early; real activation deadlines in the seeded cycles.
6. A stored time zone per user (finishes bug 8).
7. Buy-now-pay-later plans.
8. Investments: include them in export and backup (**they are not in either today**), CSV import of
   brokerage history, several currencies, optional price lookup.
9. Undo after delete.

## Deploying

Schema changes are additive and run on first request (`initDb`): three investment tables and new
`user_cards` columns. Account deletion removes investment rows; "delete all wallet data" does not.
