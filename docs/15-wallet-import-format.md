# 15 — Wallet import / export file format

A user can describe the cards they hold, with their offers, credits, reward-category picks and
sign-up bonus, in one **YAML or JSON file** and load it on `/wallet` (button **Import**). The file is
meant to be produced by the user's *own* AI agent or script from the user's *own* logged-in issuer
pages. The user reviews a preview (nothing is written), chooses what to do with items that already
exist, and applies. The same format is what `GET /api/wallet/export?format=yaml` writes, so an
export can be edited and imported again.

Code: `src/lib/wallet-import.ts` (parse, plan, apply, export), `src/lib/wallet-import-template.ts`
(example + agent prompt text), `src/app/api/wallet/import/route.ts`,
`src/app/api/wallet/import/template/route.ts`, `src/components/wallet/ImportSheet.tsx`.
Examples: `docs/examples/wallet-import.example.yaml` and `.json` (identical content).

## What is never accepted

Khagna stores **the last 4 digits only**. The importer rejects, with an error naming the card/offer
and field:

- any field named like a secret: `cvv`, `cvc`, `cid`, `security_code`, `pin`, `password`, `passcode`,
  `ssn` / `social_security`, `tax_id`, `card_number`, `number`, `pan`, `account_number`, `routing_number`,
  `iban`, `username`, `login`, `token`, `secret`, `otp`, `api_key`, card `expiry` / `expiration`
  (at the top of the file, on a card, in `custom`, `signup_bonus`, an offer or a benefit);
- any text value that looks like a full card number (13-19 digits, spaces or dashes allowed), in any
  field, including `notes`, `title`, `nickname`;
- a `last4` that is not 1-4 digits (`last4` must be quoted: `"0123"`; an unquoted `0123` also keeps its zero).

Other unknown fields are ignored with a warning (the value is never echoed back).

## Limits

File up to 512 KB, at most 100 cards per file and per wallet (existing + new), 200 offers and 50
benefits per card, nesting depth 12. Anchors and aliases (`&a`, `*a`), custom tags, multiple YAML
documents and duplicate keys are rejected. YAML is read with the JSON schema: only text, numbers,
`true`/`false`, `null`, lists and maps; dates are plain `"YYYY-MM-DD"` strings.

## Structure

```yaml
khagna_wallet: 1          # required: format version
cards:                    # required: 1..100 entries
  - <card>
```

Optional top-level keys `exported_at`, `generated_by`, `generated_at`, `note`, `source`, `description`
are ignored. `null` always means "not given" (same as leaving the key out).

### Card

Exactly one of `card` or `custom`:

| Key | Meaning |
|---|---|
| `card: {bank, name}` | Catalog card. Matching is tolerant: case, punctuation, (R)(TM), "Credit Card"/"Visa Signature" suffixes, bank in the name, bank aliases (`JPMorgan Chase` = `Chase`, `Amex` = `American Express`, `Capital One`, `US Bank` = `U.S. Bank`, `BofA`...). Never a guess: if two catalog cards fit the result is an `ambiguous` error listing them; if none fits the error lists the closest and suggests `custom`. `bank` may be omitted when the name is unique. |
| `custom: {name, bank, annual_fee, benefits: [...]}` | A card that is not in the catalog. `name` required (max 80). |

Card fields (all optional, same rules as `POST /api/wallet`, see `docs/08-wallet-api.md`):
`holder_type` (`primary` `authorized_user` `joint_holder` `additional_card` `employee`), `primary_holder`,
`nickname`, `last4`, `annual_fee_override` (0-5000, `null` = catalog fee), `fee_month` (1-12),
`opened_on`, `credit_limit`, `statement_day`, `due_day`, `balance`, `balance_as_of`,
`status` (`active` `closed` `frozen`), `notes` (max 1000). Dates are `YYYY-MM-DD` and must be real
calendar dates. Numbers may be written `"$1,500"`.

Card kind and terms (optional; the defaults are the existing behaviour):

| Key | Rule |
|---|---|
| `card_kind` | `credit` (default), `charge`, `debit`, `prepaid`, `secured`, `store`. Debit and prepaid cards have no statement, due day, credit limit, APR or autopay: those keys are ignored for them and hidden in the app. |
| `is_business` | `true`/`false` |
| `virtual_card` | `true`/`false` (a virtual card number) |
| `mobile_wallets` | list or comma list of `apple`, `google`, `samsung`, `paypal` |
| `apr` | purchase APR, percent 0..100 |
| `promo_apr` | promo APR, percent 0..100 |
| `promo_apr_ends` | `YYYY-MM-DD`; a reminder "0% / promo APR ends" is shown from 30 days before to 30 days after |
| `autopay` | `none` (default), `minimum`, `statement`, `full`. With `statement` or `full` the payment reminder reads "Autopay on - check funds." |
| `foreign_fee_pct` | foreign transaction fee, percent 0..10 |
| `closed_on` | `YYYY-MM-DD`, not before `opened_on` |
| `annual_fee_day` | 1..31, the day within `fee_month` the fee posts (clamped to the month length). Without it the reminder is for the start of the month. |

Utilisation (balance / credit limit) is shown on the card overview, with a text warning at 30% and 90%. It is not shown for debit or prepaid cards, or when there is no credit limit (charge cards).

`signup_bonus` (optional map; maps to the card columns `bonus_text`, `bonus_reward`,
`bonus_target_spend`, `bonus_deadline`, `bonus_spent`, `bonus_done`, `bonus_skipped`):

| Key | Column | Rule |
|---|---|---|
| `text` | `bonus_text` | max 160 |
| `reward` | `bonus_reward` | max 80, e.g. `"$200"`, `"60,000 points"` |
| `target_spend` | `bonus_target_spend` | 0..1,000,000 |
| `deadline` | `bonus_deadline` | `YYYY-MM-DD` |
| `spent` | `bonus_spent` | 0..10,000,000; leave out to let Khagna compute it from transactions |
| `done` | `bonus_done` | `true`/`false` |
| `skipped` | `bonus_skipped` | `true`/`false` (the holder is not pursuing this bonus; hidden from highlights and deadlines) |

A file without `signup_bonus` never clears an existing bonus, even with "replace".

`choices: {<slot_key>: [<option id or label>, ...]}` - the categories the holder picked or activated
on cards with a pick-list (Freedom Flex `rotating`, Cash+ `choose_5` / `choose_2`, Customized Cash
`choice_3`, Custom Cash `top_category`, ...). Each pick is an option id (`grocery`) or its label,
case-insensitive. A slot may also be `{picks: [...], valid_to: "YYYY-MM-DD"}`. Unknown slot, unknown
option, or more picks than allowed is an error on that slot only. Custom cards have no pick-lists
(use `benefits`).

`benefits: [{category, place, rate, reward_type, cap, description, valid_to}]` - custom reward rules
(`category` one of grocery dining fuel travel online pharmacy shopping utilities transit
entertainment other; `place` one of `any`, `supermarkets`, `grocery`, `wholesale`, `online`,
`airlines`, `target`, `whole foods`, `kroger`, `streaming`, `fastfood`, `home`, `department`,
`electronics`, `clothing`, `sporting`, `furniture`, `phone`; `rate` 0-100; `reward_type`
`cashback` `points` `miles`; `description` required, max 200). A few friendly category words
(`groceries`, `restaurants`, `gas`) are mapped.

`offers: [...]` - one entry per offer, statement credit or perk:

| Key | Rule |
|---|---|
| `title` | required, max 120 |
| `kind` | `credit` `offer` `perk` (the app's `OFFER_KINDS`). `statement_credit` maps to credit; `percent`, `points`, `miles`, `cashback`, `discount`, `bonus` map to `offer` (for percent/points/miles the unit is appended to `notes`); `benefit` maps to `perk` |
| `amount` | number 0-100,000 (a percentage for a percent offer) |
| `cadence` | `once` `monthly` `quarterly` `semiannual` `annual` (`yearly`, `semi-annual` accepted) |
| `merchant` | max 80, empty for card-wide credits |
| `expires_on` | `YYYY-MM-DD` |
| `activation_required`, `activated` | `true`/`false` (`yes`/`no` accepted); `activated: true` implies `activation_required` |
| `activated_on` | `YYYY-MM-DD` |
| `used`, `used_on` | `true`/`false` and date |
| `notes` | max 500; the AI-agent prompt asks for `Source: <site> > <page>` here |
| `share` | default `false` (opt-in): `true` submits the terms of an offer on a **catalog** card anonymously to the community list after a successful import (never `notes`, never identity). Left out or `false` keeps it private. Expired offers are not shared. |
| `source` | `manual` or `import` (default `import`); `community` is stored as `import`. Never changes an existing offer. |

## How items are matched and applied

**Wallet card match.** A file card matches an existing wallet card of the same catalog card (or the
same custom name + bank) by `last4`; with no `last4` it matches the only such card (or the one with
the same `holder_type`); several candidates without `last4` is an error asking for `last4`. A wallet
card with a blank `last4` is adopted when the file brings a `last4`. Two entries of one file for the
same card must have different `last4`.

**Offer match / de-duplication** key: `(card, lower(title), lower(merchant), expires_on)`. Duplicates
inside the file are skipped.

**Conflict policy** (`on_conflict`):

| | existing card fields | existing offers / custom benefits / picks | new items |
|---|---|---|---|
| `skip` (default) | untouched | untouched | added |
| `merge` | fields given in the file overwrite | fields given in the file overwrite; picks of a listed slot are replaced | added |
| `replace` | all importable fields are set (omitted = default; `last4` and `signup_bonus` are kept when omitted) | offers created by an earlier import and custom benefits that the file leaves out are **deleted** (only if the card lists `offers` / `benefits`); manual and community offers are never deleted | added |

Every item gets a status: `create`, `update`, `skip` or `error`, with messages naming the position
(`cards[2].offers[0].expires_on: Expiry must be YYYY-MM-DD.`). A card with an error is not imported at
all; an offer / benefit / pick with an error is skipped and the rest of the card is imported, but only
after the user ticks "skip items with errors" (API: `skip_errors: true`).

Apply is **one `db.batch` transaction** scoped to the caller's email: any failure rolls back everything.
The wallet cap (100) is checked while planning and the plan is rebuilt from the file at apply time.
Community submission runs after the commit and can never fail or roll back the import.

## API

| Method + path | Body / query | Returns |
|---|---|---|
| `POST /api/wallet/import` | `{content, format?: "yaml"\|"json"\|"auto", mode: "preview"\|"apply", on_conflict?: "skip"\|"merge"\|"replace", skip_errors?: boolean}` (body max ~1 MB) | preview: `{ok, format, plan}`; apply: `{ok, applied, counts, cards[], deleted, community, plan}`; with errors and no `skip_errors`: 400 with `plan` |
| `GET /api/wallet/import/template` | `?download=1`, `?format=json`, `?kind=prompt` | example YAML / JSON / agent prompt (no sign-in needed) |
| `GET /api/wallet/export?format=yaml` | | the wallet in this format (re-imports with all items `skip`) |

## AI agent prompt (ready to paste)

Also served by `GET /api/wallet/import/template?kind=prompt` and copied by the "Copy AI agent prompt"
button of the Import sheet.

```text
You are helping me export information about MY OWN credit cards from MY OWN logged-in card issuer websites into one YAML file that I will upload to Khagna. I am logged in and I am watching. Work only in the pages I open for you.

GOAL
Produce a single YAML document in the "khagna_wallet" format below. It lists my cards and, for each card, the offers, credits, rewards categories and perks that are currently available, with their activation status and expiry.

WHAT TO COLLECT (only this)
- Which card it is: bank and the card product name exactly as the issuer writes it (for example bank "Chase", name "Freedom Flex"). If the card is not a mainstream product, use a "custom" card instead.
- last4: the last 4 digits of the card number, only if the page shows them. Never anything longer.
- holder_type if the page shows it (primary, authorized_user, joint_holder, additional_card, employee).
- Offers, statement credits and perks: title, kind, amount, cadence (once, monthly, quarterly, semiannual, annual), merchant, expires_on, whether activation is required and whether I have already activated it (and the date), whether I have already used it.
- A sign-up (welcome) bonus, only if the card's page shows one that I am still working toward: its text as shown, the reward (for example "$200" or "60,000 points"), the spend target, the deadline (YYYY-MM-DD) and, only if the page shows it, how much I have spent so far. Put them in a "signup_bonus" map on that card; leave the map out when the page shows no sign-up bonus.
- Reward categories that I must choose or activate (rotating 5% categories, a chosen 3% category, and similar): list the categories that are active for me now.
- Do NOT collect balances, transactions, statements, payment due amounts or credit limits unless I explicitly ask you to in this chat.

HARD RULES
1. NEVER write a full card number, CVV/CVC, expiry date of the card, PIN, password, security answer, SSN, bank account or routing number, username or any login detail. Not in any field, not in notes, not in a comment. If you see one, leave it out. The importer rejects such files.
2. Do not invent or guess anything. If a value is not on the page, leave the key out (or write null). Do not copy values between offers.
3. Dates are ISO: YYYY-MM-DD, in quotes. If the page says "expires 1/31" and gives no year, ask me for the year instead of guessing.
4. Mark activation explicitly for every offer that needs it: activation_required: true and activated: true or false. If the page does not say whether I activated it, set activated: false and say so in notes.
5. In "notes" of each offer write where you found it, as "Source: <site> > <page/section>", plus any terms I should know in a few words (maximum spend, minimum spend, maximum reward, excluded merchants). Never put personal or account details in notes.
6. amount is a number without a currency sign. For a percentage offer use the percentage and say "percent offer" in notes; for points or miles use the number of points/miles and say so in notes; kind is then offer. Use kind credit for statement credits and kind perk for non-monetary perks.
7. Use plain ASCII quotes. Put last4 in quotes ("0123"). Use true/false for flags.
8. Output ONLY the YAML, in one code block, nothing before or after it. Keep every card in the same file.

FORMAT
khagna_wallet: 1
cards:
  - card: { bank: "<issuer>", name: "<card product name>" }      # or: custom: { name: "...", bank: "...", annual_fee: 0 }
    last4: "<4 digits>"                                           # optional
    holder_type: primary                                          # optional
    nickname: "<optional>"
    signup_bonus:                                                 # optional: only if the page shows a sign-up bonus
      text: "<bonus text as shown>"
      reward: "<reward, e.g. $200 or 60,000 points>"
      target_spend: 500                                           # number, no currency sign
      deadline: "YYYY-MM-DD"
      spent: 120                                                  # only if the page shows my progress
      done: false
    choices:                                                      # optional: categories I picked/activated
      <slot_key>: ["<option id or label>", "..."]                 # only if the card has choosable categories
    offers:
      - title: "<offer title as shown>"
        kind: offer                                               # credit | offer | perk
        amount: 10
        cadence: once                                             # once | monthly | quarterly | semiannual | annual
        merchant: "<merchant, if the offer is merchant specific>"
        expires_on: "YYYY-MM-DD"
        activation_required: true
        activated: false
        activated_on: "YYYY-MM-DD"                                # only if activated and the date is shown
        used: false
        notes: "Source: <site> > <section>. <short terms>"

When you are done, tell me in one sentence how many cards and offers you found and which pages you could not read. I will review the file before I upload it.
```

## Example

`docs/examples/wallet-import.example.yaml` (JSON twin: `wallet-import.example.json`):

```yaml
# Khagna wallet file, format 1.
# Save as wallet.yaml and upload or paste it on the Wallet page (Import).
# Only offers, rewards, activation and expiry belong here. NEVER put full card numbers, CVV,
# passwords, SSN or account numbers in this file: they are rejected. last4 = the last 4 digits only.
# Dates are YYYY-MM-DD. Leave a value out (or null) when it is unknown. Do not invent data.
khagna_wallet: 1
generated_by: "my AI agent"            # free text, ignored
cards:
  # 1) A catalog card (matched by bank + name; "Chase Sapphire Preferred" and "JPMorgan Chase" also work).
  - card: { bank: "Chase", name: "Freedom Flex" }
    last4: "1234"                      # quote it: unquoted 0123 is read as a number in some tools
    holder_type: primary               # primary | authorized_user | joint_holder | additional_card | employee
    nickname: "Everyday card"
    opened_on: "2023-04-12"
    status: active                     # active | closed | frozen
    signup_bonus:                      # optional: only if the issuer page shows a sign-up bonus for this card
      text: "Earn $200 after you spend $500 in the first 3 months"
      reward: "$200"
      target_spend: 500
      deadline: "2027-02-28"
      spent: 120                       # optional, only if the page shows your progress
      done: false
    choices:                           # the categories you picked / activated (option id or label)
      rotating: ["grocery", "Gas stations & EV charging", "dining", "streaming"]
    offers:
      - title: "Chase Offer: 10% back at Example Restaurant"
        kind: offer                    # credit | offer | perk
        amount: 10                     # dollars (or the percentage for a percent offer; see notes)
        cadence: once                  # once | monthly | quarterly | semiannual | annual
        merchant: "Example Restaurant"
        expires_on: "2027-01-31"
        activation_required: true
        activated: true
        activated_on: "2026-12-10"
        notes: "Source: Chase app > Offers > Dining. Percent offer, max $20 back."
        share: true                    # false = do not share this offer anonymously with the community list

  # 2) The same kind of card held as an authorized user, with a monthly credit.
  - card: { bank: "American Express", name: "Gold Card" }
    last4: "5678"
    holder_type: authorized_user
    primary_holder: "A. Example"
    annual_fee_override: 0
    offers:
      - title: "Monthly dining credit"
        kind: credit
        amount: 10
        cadence: monthly
        expires_on: "2027-12-31"
        activation_required: true
        activated: false
        used: false
        notes: "Source: Amex > Benefits > Credits. Enrollment required."

  # 3) U.S. Bank Cash+ with the two 5% categories and the 2% category you chose this quarter.
  - card: { bank: "U.S. Bank", name: "Cash+ Visa Signature" }
    choices:
      choose_5: { picks: ["Fast food", "utilities"], valid_to: "2027-03-31" }
      choose_2: ["grocery"]

  # 4) A card that is not in the catalog: a custom card with its own benefits.
  - custom:
      name: "Example Credit Union Visa"
      bank: "Example Credit Union"
      annual_fee: 0
    last4: "9012"
    credit_limit: 8000
    statement_day: 15
    due_day: 10
    benefits:
      - { category: grocery, place: supermarkets, rate: 3, reward_type: cashback, cap: "$1,500 per quarter", description: "3% at supermarkets" }
      - { category: other, place: any, rate: 1, reward_type: cashback, description: "1% on everything else" }
    offers:
      - { title: "Welcome statement credit", kind: credit, amount: 50, cadence: once, expires_on: "2027-06-30", notes: "Source: credit union online banking > Rewards" }
```
