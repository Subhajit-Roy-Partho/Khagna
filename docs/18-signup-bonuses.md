# 18 — Sign-up bonuses

Two layers: what a card offers right now (catalog), and what you are tracking on a card you opened (wallet).

## Catalog (shared)

`cards.signup_*`: `signup_text`, `signup_amount`, `signup_type` (points | miles | cash | credit), `signup_spend` (USD target,
0 = none), `signup_days` (window), `signup_expires`, `signup_conditions`, `signup_source` (issuer URL), `signup_checked`
(date verified). Set from `src/lib/usa-cards.ts` (`signup: {...}`) by the seeder, refreshed on every seed.

**Verification rule:** a bonus is stored only if a script (`scripts/verify-signup-bonuses.py`) fetched the
issuer page itself and found both the bonus amount and the spend target near each other in the raw page text. As of
2026-12-15, 23 of 54 cards pass. Not stored (unreadable or conflicting issuer pages): all American Express cards, Bank of
America, Citi Strata / Strata Premier / Double Cash / AAdvantage MileUp / AT&T Points Plus, Chase Prime Visa and Marriott
Boundless, Discover it Chrome / Miles (match offers, no fixed amount), Sam's Club, PayPal, Venmo. Blank means "not
verified", not "no bonus". Offers change often: re-check the issuer page before applying.

## Wallet (yours)

`user_cards.bonus_text`, `bonus_reward`, `bonus_target_spend`, `bonus_deadline` (YYYY-MM-DD), `bonus_spent` (null = computed from
your transactions since `opened_on`), `bonus_done`. `src/lib/signup-bonus.ts` turns them into progress: spent, remaining,
percent, days left, dollars per day / per month still needed, status (active | done | expired | upcoming). If you only
set `opened_on` and the catalog has a bonus with a target and window, the target and deadline come from the catalog.
API: the normal card fields on `POST /api/wallet` and `PATCH /api/wallet/[id]`; `GET` returns `bonus` on each card.

## Expiry: we assume bonuses end (docs/19)

- `DEFAULT_ASSUMED_DAYS = 90` (`src/lib/signup-bonus.ts`).
- Catalog: `effectiveSignupExpiry(card)` -> `{date, assumed}`: `signup_expires` when set, else `signup_checked` (or today) + 90 days with
  `assumed = true`; no bonus text = no date. `hasActiveSignup` uses it, so a bonus last checked more than 90 days ago with no published
  end date stops being highlighted ("Offer may have ended, check with the issuer"). Admins can set the real date (`PATCH /api/cards
  {id, signup_expires}` or an accepted suggestion). The seeder never blanks a stored `signup_expires` when the catalog entry has none.
- Wallet: `bonus_deadline` is never blank while a bonus is tracked; the server fills `opened_on + signup_days` (or today + 90 days) and
  sets `bonus_deadline_assumed = 1`. `bonusProgress` returns `deadlineAssumed`; rows saved before this change without a date get an
  assumed date (added date + 90 days) at read time. The UI asks the holder to pick the real date ("We assume bonuses expire").

## UI

Finder: cards with an active catalog bonus are highlighted (badge, border, offer line, filter). Wallet: progress bar and
deadline warning on each tile and in the summary. Card page: bonus panel with edit and "track this bonus".

## Not pursuing (2026-12-16)

A holder can mark a sign-up bonus **Not pursuing** (wallet card -> Overview -> Sign-up bonus, button "Not pursuing"; "Pursue it again" reverses it).
- Column `user_cards.bonus_skipped` (0/1), `PATCH /api/wallet/[id] { bonus_skipped: true }`, also agent-writable (`wallet:write`).
- `bonusProgress` returns `status: "skipped"` (a bonus already received stays `done`); the entered target, reward and progress are kept.
- Skipped bonuses are left out of "Coming up" (`buildDeadlines`), the wallet tile, the finder highlight and the finder "Sign-up bonus" count for that card.
- Import/export: `signup_bonus.skipped: true` in the YAML/JSON file (docs/15).
- Catalog-level: this is per wallet card. A card you do not own has no per-user switch (nothing is stored for guests).
