# 24. Bonus-category cycles (rotating and pick-your-own 5%)

Cards such as Chase Freedom Flex and Discover it change their 5% categories every quarter; others (PayPal Debit,
U.S. Bank Cash+, Bank of America Customized Cash, Citi Strata) let the holder pick. This feature stores **every cycle**
so next year's categories can be compared with this year's.

## Two kinds of history

| Table | Scope | Holds |
|---|---|---|
| `card_cycles` | shared catalog calendar, same for every holder | one row per card, slot, year and period: rate, cap, activation rule, the categories (JSON), status, confidence, source URL and quote |
| `user_choice_history` | one holder, private | which option they picked in each month / quarter, kept after the pick expires |
| `user_cycle_activations` | one holder, private | "I activated this quarter's categories" (stops the reminder) |

Unique key of `card_cycles`: `(card_id, slot_key, year, period)`. `period` is 1-4 for a quarter, 1-12 for a month.

## What the live cycle does

* `withCycleBenefits()` (src/lib/cycles.ts) replaces the vague "rotating quarterly categories" catalog row with one
  **confirmed** benefit per category of the cycle that covers today. It is applied in `GET /api/cards` (finder, compare)
  and in `listWalletCards()` (wallet). No cycle on file for today = the generic row stays.
* Categories carry an engine `category` and a `place` tag. A tag no merchant has (`charity`, `fitness`, `wallet`, `ebay`, ...)
  keeps the category visible in the calendar without ever matching a purchase. **Never use category `other`** for a
  cycle category: the engine treats `other` as a flat everyday rate.
* Walmart is a brand-only perk (`RETAIL_BRANDS`), so a "5% at Walmart" quarter matches Walmart only.

## Reminders ("Coming up")

* `activate`: the live (or next, starting within 21 days) cycle needs activation and the holder has not marked it. If the
  issuer's activate-by date already passed, the reminder moves to the quarter end and says purchases before activation
  earn the base rate.
* `pick`: a monthly / quarterly pick slot has nothing chosen for this period (cards with a default, such as BofA, set
  `remind: false` in `card-options.ts`).

## API

* `GET /api/cycles?card_id=` public, cached 2 min: all cycles, live, next and the year-over-year comparison.
* `GET /api/cycles` live and next cycle of every card with a calendar.
* `PUT /api/wallet/[id]/activation {cycle_id, activated}` (agent scope `wallet:write`).
* `GET /api/wallet/[id]/choices` pick history (agent scope `wallet:read`). `PUT .../choices` now also files the pick
  in the history and defaults `valid_to` to the end of the month / quarter.
* Admin: `GET/POST /api/admin/cycles`, `PATCH/DELETE /api/admin/cycles/[id]`; UI: Admin > Cycles.

## Data and sources

`src/lib/card-cycles-data.ts` (researched 2026-12-27): Chase Freedom Flex 2021 Q3 to 2027 Q2 and Discover it Cash Back
2022 Q1 to 2027 Q1. Chase rows come from issuer press releases ("official"). Discover's own calendar page is dynamic, so
its 2022 to 2026 quarters are "secondary" (two agreeing independent trackers) and the UI marks them **reported**.
2027 Q2 for Chase is a categories-only preview (status `announced`, cap assumed). The seed (`npm run seed:usa-cards`, or
the admin "Seed USA cards" button) only adds missing quarters; it never overwrites an admin edit.

## Adding next quarter

Admin > Cycles > Add cycle: choose the card, year, quarter, tap preset categories (or add a custom one), set the activate-by
date, paste the source URL. It goes live for everyone immediately and the previous quarter stays in the comparison.

## Corrections made while researching (2026-12-27)

* PayPal Debit Mastercard: the official 5% options are Restaurants, Apparel, Groceries, Fuel and Rideshare & public
  transit. "Online shopping" and "Drugstores" were wrong. It must be re-confirmed every month in the PayPal app; 5% is
  paid as PayPal points (100 points = $1) up to $1,000 a month.
* Citi Custom Cash is closed to new applicants (since 2026-05-28); its top category is automatic, not chosen.
* Citi Strata: choose one 3X category each quarter (fitness, streaming, live entertainment, salons, pet supply).
* Bank of America Customized Cash: 6% in the choice category during the first year; grocery and wholesale clubs earn 2%.
