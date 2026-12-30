# 07 — USA credit-card catalog

Researched **2026-09-27** from issuer pages (Amex, Capital One, Chase, Citi,
Wells Fargo, U.S. Bank, Discover, Venmo, PayPal) + Forbes Advisor / CNBC
Select / Bankrate / CNN Underscored / Money.com / NerdWallet roundups.

## Coverage (54 cards)

| Card | Bank | Fee | Grocery earn |
|---|---|---|---|
| Blue Cash Preferred | Amex | $95 ($0 yr 1) | 6% US supermarkets, up to $6k/yr |
| Blue Cash Everyday | Amex | $0 | 3% US supermarkets / online retail / gas, $6k each |
| Gold Card | Amex | $325 | 4x MR at US supermarkets, up to $25k/yr |
| Savor Cash Rewards | Capital One | $0 | 3% grocery (excl. superstores) + dining/entertainment |
| Sapphire Preferred | Chase | $95 | 3x UR on online groceries (excl. Target/Walmart/clubs) |
| Custom Cash | Citi | $0 | 5% in top category (grocery eligible), $500/mo |
| Strata Premier | Citi | $95 | 3x ThankYou at supermarkets |
| Strata | Citi | $0 | 3x ThankYou at supermarkets |
| Double Cash | Citi | $0 | 2% flat (1% + 1%) |
| Freedom Flex | Chase | $0 | 5% rotating quarters (groceries recur), $1.5k/qtr |
| Freedom Unlimited | Chase | $0 | 1.5% flat, 3% dining/drugstores |
| it Cash Back | Discover | $0 | 5% rotating quarters, $1.5k/qtr, yr-1 match |
| Customized Cash Rewards | BofA | $0 | 3% choice category + 2% grocery/wholesale, $2.5k/qtr |
| Active Cash | Wells Fargo | $0 | 2% flat |
| Prime Visa | Chase | $0 + Prime | 5% Whole Foods/Amazon |
| Costco Anywhere Visa | Citi | $0 + membership | 2% Costco, 4% gas ($7k), 3% dining |
| Circle Card | Target | $0 | 5% off Target |
| Sam's Club Mastercard | Synchrony | $0 + membership | 5% gas ($6k), 3% dining, 1% club |
| Family Rewards Mastercard | U.S. Bank (Kroger family) | $0 | up to 5% at Kroger/Fry's/King Soopers/Ralphs… |
| Venture X / Venture / VentureOne | Capital One | $395 / $95 / $0 | 2x–10x miles, portal bonuses |
| Sapphire Reserve | Chase | $795 | 8x portal, 4x flights/hotels direct, 3x dining + $300 travel credit |
| Platinum Card | Amex | $895 | 5x flights + prepaid hotels |
| Hilton Surpass / Hilton Honors | Amex | $150 / $0 | 6x / 5x groceries + dining + gas |
| Delta Gold / Blue | Amex | $150 ($0 yr 1) / $0 | 2x supermarkets + dining |
| Bonvoy Boundless / Explorer | Chase | $95 | 3x / 2x grocery, dining, travel |
| Autograph / Journey / One Key | Wells Fargo | $0 / $95 / $0 | 3x dining-travel-gas / 5x hotels / 3x grocery |
| Altitude Go | U.S. Bank | $0 | 4x dining, 2x grocery/gas/streaming |
| EveryDay | Amex | $0 | 2x supermarkets + 20% bonus months |
| it Miles / it Chrome | Discover | $0 | 1.5x matched yr 1 / 2% gas + dining |
| Venmo Visa / PayPal MC | Synchrony | $0 | 3%/2%/1% auto / 3% PayPal + 1.5% |
| MileUp / AT&T Points Plus | Citi | $0 | 2x grocery incl. delivery |
| Travel Rewards | BofA | $0 | 1.5x everything |
| Fidelity Rewards Visa | Elan | $0 | 2% into Fidelity |
| Quicksilver | Capital One | $0 | 1.5% everything |

Key gotcha encoded in the data: Amex-style "supermarkets" rates **exclude**
Walmart, Target and warehouse clubs — `merchant_place: "supermarkets"` vs
`"grocery"`/`"wholesale"` keeps the /cards matcher honest.

## Issuer contact fields

`cards` has `customer_care`, `fraud_number`, `bank_website` (migrated
additively — old DBs pick them up on boot). Seed data fills `bank_website`
for major issuers; **phone numbers are intentionally blank** — they change and
a wrong number is worse than none. Users add them per-card from the card
dashboard (card detail page → Edit card details), which also supports card
image upload (Cloudinary) and PATCH updates via `PATCH /api/cards`.

## Seeding

Easiest: sign in, open `/dashboard`, press **💳 Seed USA cards** (runs the
upsert on the server, which already has the DB keys). Or from a machine with
the Turso keys in env:

```bash
npm run seed:usa-cards -- --dry-run   # preview, writes nothing
npm run seed:usa-cards                # upsert into Turso (needs tursoURL/tursoAPIkey)
```

Idempotent: matches cards by `(name, bank)`, adds only missing benefits.
Re-running after a catalog refresh is safe. Verify at `/cards?category=grocery`.

## Refreshing

Rates change — re-check issuer pages (only `apply_url`s in the catalog were
directly confirmed; others intentionally left blank, don't guess them) and bump
`USA_CARDS_REFRESHED` in `src/lib/usa-cards.ts`. Direct scraping of issuer
sites is not used: they are bot-walled (same lesson as the grocery crawler —
see `docs/05-crawler-guide.md`), so this catalog is curated from issuer pages +
reputable roundups instead of scraped HTML.


## Verification pass — 2026-12-15

- `customer_care` / `fraud_number` were filled **only** where the number was read off an issuer-domain page
  and re-checked by `scripts/verify-card-contacts.py` (fetches the cited URL and requires the number to
  appear). Verified: Amex, Capital One, Chase (service + credit-card fraud), Citi, Discover (service),
  Bank of America, Wells Fargo, U.S. Bank, Fidelity Rewards Visa, Target Circle, Venmo.
  **Not verifiable** (issuer page blocks automated fetches): Sam's Club Mastercard, PayPal Cashback
  Mastercard — left blank on purpose; a wrong phone number is worse than none.
- 38 `apply_url` values were filled from issuer pages and all returned HTTP 200 (PayPal returned 403 to
  bots and was not added).
- Fee drift fixed: Chase Explorer (United) is $150 ($0 first year), not $95.
- Known drift **not yet merged** (research files kept in the scratch dir, not in git): several earn-rate
  changes (e.g. Sapphire Preferred 3x gas/EV, 2x other travel; Citi Strata 5x Citi Travel portal), Citi
  Custom Cash closed to new applicants since 2026-05-28, Costco Anywhere 5% Costco gas / 4% other gas,
  Venmo card split by approval date (before/after 2026-09-24). Re-verify against issuer pages and update
  `src/lib/usa-cards.ts` before relying on those rows.
- `PayPal Cashback Mastercard` has **no** user-selectable categories (3% PayPal checkout, 1.5% other).
  The "choose a monthly 5% category (fuel, groceries…)" feature belongs to the **PayPal Debit Mastercard**
  (5% back as points on up to $1,000/month in the chosen category).
- Choice-category cards with slots in `src/lib/card-options.ts`: Chase Freedom Flex, Discover it Cash
  Back, Citi Custom Cash (generic lists), U.S. Bank Cash+ (two 5% picks of 12 + one 2% pick, sourced),
  Bank of America Customized Cash (one 3% pick of 6, sourced). Cash+ is not yet a catalog card; add it
  before it can be picked from the finder.

## Added 2026-12-30

18 cards read from issuer pages (Chase, American Express, Capital One, Discover, U.S. Bank, Bank of America, Wells Fargo). `rating: 0` means not rated. Left out because the pages did not show the rates or fee: Delta SkyMiles Platinum and Reserve, Citi Strata Elite, Citi / AAdvantage Platinum Select, Amex Green, U.S. Bank Altitude Reserve.
