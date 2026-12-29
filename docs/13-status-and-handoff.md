# 13 — Status & handoff (2026-12-15)

## Done (in git)

- **UI**: new design system, restyled pages, mobile-first shell, PWA (see 12).
- **Card finder** (`/cards`): store combobox, category tiles, spend input, ranking by rate or yearly value,
  wallet-aware ("your pick", holder badges, add to wallet). Engine: `src/lib/card-match.ts`
  (per-program point values, caps, conditional/rotating benefits excluded unless chosen).
- **Wallet** (`/wallet`, `/wallet/[id]`): primary / authorized user / joint / additional card / employee holders,
  annual-fee override ($0 additional members), choice-category slots (U.S. Bank Cash+, BofA Customized Cash,
  Freedom Flex, Discover it, Citi Custom Cash), custom cards and custom benefits, offers, manual + CSV
  transactions, insights, JSON/CSV export, delete-all. Docs: 08, 10, 11. No full card numbers are accepted
  (only `last4`; PAN-like text is rejected).
- **Admin** (`/admin`, `/api/admin/**`): users, catalog, crawl, audit log; catalog writes (`POST/PATCH /api/cards`,
  seeding, crawl/scrape POST) are now admin-only. Doc: 09.
- **Fixes**: `initDb()` memoized (was ~15 DDL round trips per request); OAuth users now get a `users` row;
  catalog write permission hole closed; Fry's crawl timeouts debugged (see 05); catalog contacts/fees verified (07).

## Not done / needs a decision

1. **Live bank integration** (balances, transactions, offers). This needs an aggregator (Plaid / Finicity / MX)
   with API keys and compliance steps. Implemented instead: manual entry, CSV import, insights.
2. **New catalog cards** not yet added: U.S. Bank Altitude Connect, Robinhood Gold Card, Chase Freedom Student,
   Frontier Airlines World Mastercard, Bilt, Apple Card, U.S. Bank Cash+ (research lane output was not merged).
3. **PayPal 5% groceries**: the PayPal *Cashback* Mastercard has no selectable category; the monthly 5% category
   is on the PayPal *Debit* Mastercard. Model it as a custom card with a custom 5% grocery benefit.
4. **Production database** (Turso): nothing has been written yet. Still to do, in this order:
   1. Open any page/API once so `initDb()` runs the additive migration (adds `users.role` and the wallet tables).
   2. Confirm exactly one user, then `UPDATE users SET role='admin' WHERE email='<your email>'`.
   3. Sign in, open `/admin`, run **Seed USA catalog** (inserts missing cards, backfills only blank contact fields).
   4. Add your cards in `/wallet` (Amex Platinum / Gold as *additional card* with fee override `0`; Freedom Flex
      rotating picks; PayPal custom benefit). Decide whether "Discover" means *it Cash Back*.
   5. Optionally remove the three demo cards (HDFC / Emirates NBD / "Chase Grocery Rewards") in the admin Catalog tab.
5. **Tests**: no automated integration test for the wallet/admin APIs against a running server; the agents tested the
   libs and handlers against scratch SQLite copies. Browser QA of `/wallet`, `/admin`, `/cards` at 375 px is outstanding.
6. Small tap targets remain on `/stores` (+/− buttons, a few links); a few files still use `★/✓` glyphs and framer-motion.
7. Done: `GET /api/crawl?run=1` needs `Authorization: Bearer $CRON_SECRET` or an admin session. **Set `CRON_SECRET`
   in Vercel** (and redeploy); without it the weekly cron gets 401/403 and only an admin can run it.
8. Done: `signin` honours `callbackUrl` for same-origin paths only (`src/lib/safe-redirect.ts`).
9. Rotate the Turbo token and any Vercel token pasted into `.env.local` if they were shared anywhere.

## Verified vs. not

- `tsc --noEmit` clean; `eslint` clean on the new code; `next build --webpack` succeeds (all routes compile).
- Turbopack build fails only when `.next` is a symlink (see 12).
- Rendered/browser-tested earlier: home, stores, basket, dashboard, settings, signin and the PWA install/offline path.
  **Not rendered**: `/wallet`, `/wallet/[id]`, `/admin` and the finder's wallet mode.
