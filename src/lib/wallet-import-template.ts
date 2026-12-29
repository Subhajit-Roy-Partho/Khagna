// Text served by GET /api/wallet/import/template: the example file and the AI-agent prompt.
// docs/15-wallet-import-format.md and docs/examples/wallet-import.example.{yaml,json} are generated from
// these constants (see the docs); a test parses and plans the example so it can never drift.
import { load, JSON_SCHEMA } from "js-yaml";

export const WALLET_TEMPLATE_YAML = `# Khagna wallet file, format 1.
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
    card_kind: credit          # credit | charge | debit | prepaid | secured | store
    apr: 24.99
    promo_apr: 0
    promo_apr_ends: "2027-06-30"
    autopay: statement         # none | minimum | statement | full
    foreign_fee_pct: 3
    mobile_wallets: [apple, google]   # apple | google | samsung | paypal
    benefits:
      - { category: grocery, place: supermarkets, rate: 3, reward_type: cashback, cap: "$1,500 per quarter", description: "3% at supermarkets" }
      - { category: other, place: any, rate: 1, reward_type: cashback, description: "1% on everything else" }
    offers:
      - { title: "Welcome statement credit", kind: credit, amount: 50, cadence: once, expires_on: "2027-06-30", notes: "Source: credit union online banking > Rewards" }
`;

/** JSON twin of the example (generated from the YAML so the two never differ). */
export function walletTemplateJson(): string {
  return JSON.stringify(load(WALLET_TEMPLATE_YAML, { schema: JSON_SCHEMA, maxAliases: 0 }), null, 2) + "\n";
}

export const WALLET_AGENT_PROMPT = `You are helping me export information about MY OWN credit cards from MY OWN logged-in card issuer websites into one YAML file that I will upload to Khagna. I am logged in and I am watching. Work only in the pages I open for you.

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

When you are done, tell me in one sentence how many cards and offers you found and which pages you could not read. I will review the file before I upload it.`;
