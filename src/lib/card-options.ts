// Cards whose bonus categories are chosen (or activated) by the cardholder.
// A "slot" describes one pick-list (e.g. Cash+ "two 5% categories"). Saving a
// choice turns the picked options into `user_card_benefits` rows (kind='choice')
// so the card finder treats them as CONFIRMED rewards instead of "conditional".
//
// Option lists change over time: they are starting points, every slot allows a
// custom entry, and the UI tells users to confirm with their issuer.
import type { CategoryId } from "./card-match";
import type { UserBenefit } from "./wallet-types";

export type ChoiceOption = {
  id: string;
  label: string;
  category: CategoryId;
  /** merchant tag the benefit applies to ("any" = whole category) */
  place: string;
  note?: string;
};

export type ChoiceSlot = {
  key: string;
  label: string;
  help: string;
  /** how many options the holder may select */
  picks: number;
  rate: number;
  reward_type: "cashback" | "points" | "miles";
  period: "ongoing" | "quarterly" | "monthly" | "billing_cycle" | "annual";
  cap: string;
  /** holder must activate the category with the issuer first */
  activation: boolean;
  options: ChoiceOption[];
  /** false = the card has a default when nothing is picked, so no "choose your category" reminder (default true) */
  remind?: boolean;
};

// Generic list used for rotating / top-category cards.
export const ROTATING_OPTIONS: ChoiceOption[] = [
  { id: "grocery", label: "Grocery stores & supermarkets", category: "grocery", place: "supermarkets" },
  { id: "walmart-target", label: "Walmart / Target (superstores)", category: "grocery", place: "grocery" },
  { id: "wholesale", label: "Wholesale clubs (Costco, Sam's)", category: "grocery", place: "wholesale" },
  { id: "dining", label: "Restaurants", category: "dining", place: "any" },
  { id: "fuel", label: "Gas stations & EV charging", category: "fuel", place: "any" },
  { id: "online", label: "Online shopping / Amazon", category: "online", place: "online" },
  { id: "streaming", label: "Streaming services", category: "online", place: "streaming" },
  { id: "pharmacy", label: "Drugstores", category: "pharmacy", place: "any" },
  { id: "transit", label: "Transit & rideshare", category: "transit", place: "any" },
  { id: "home", label: "Home improvement", category: "shopping", place: "home" },
  { id: "travel", label: "Travel (flights & hotels)", category: "travel", place: "any" },
  { id: "fitness", label: "Fitness clubs & gym memberships", category: "entertainment", place: "any" },
  { id: "live", label: "Live entertainment", category: "entertainment", place: "any" },
];

const SLOTS: Record<string, ChoiceSlot[]> = {
  "chase|freedom flex": [
    {
      key: "rotating", label: "This quarter's 5% categories", picks: 4,
      help: "Chase announces new categories each quarter and you must activate them. Tick the ones that are active now.",
      rate: 5, reward_type: "cashback", period: "quarterly", cap: "up to $1,500 in combined purchases each quarter, then 1%", activation: true,
      options: ROTATING_OPTIONS,
    },
  ],
  "discover|it cash back": [
    {
      key: "rotating", label: "This quarter's 5% categories", picks: 4,
      help: "Discover announces new categories each quarter and you must activate them. Tick the ones that are active now.",
      rate: 5, reward_type: "cashback", period: "quarterly", cap: "up to the quarterly maximum when activated, then 1%", activation: true,
      options: ROTATING_OPTIONS,
    },
  ],
  // Source: U.S. Bank Cash+ page (researched 2026-12-15). Holder picks each quarter in the app.
  "u.s. bank|cash+ visa signature": [
    {
      key: "choose_5", label: "Your two 5% categories", picks: 2,
      help: "In the U.S. Bank app (Rewards > Choose Your Categories) pick AND activate two 5% categories every quarter. Selecting opens about 45 days before the quarter; if you do not choose, the quarter earns 1% everywhere.",
      rate: 5, reward_type: "cashback", period: "quarterly", cap: "first $2,000 combined per quarter, then 1%", activation: true,
      options: [
        { id: "fastfood", label: "Fast food", category: "dining", place: "fastfood" },
        { id: "utilities", label: "Home utilities", category: "utilities", place: "any" },
        { id: "streaming", label: "TV, internet & streaming", category: "online", place: "streaming" },
        { id: "department", label: "Department stores", category: "shopping", place: "department" },
        { id: "phone", label: "Cell phone", category: "shopping", place: "phone" },
        { id: "electronics", label: "Electronic stores", category: "shopping", place: "electronics" },
        { id: "sporting", label: "Sporting goods", category: "shopping", place: "sporting" },
        { id: "furniture", label: "Furniture stores", category: "shopping", place: "furniture" },
        { id: "movies", label: "Movie theaters", category: "entertainment", place: "any" },
        { id: "ground", label: "Ground transportation", category: "transit", place: "any" },
        { id: "gyms", label: "Gyms / fitness centers", category: "entertainment", place: "any" },
        { id: "clothing", label: "Select clothing stores", category: "shopping", place: "clothing" },
      ],
    },
    {
      key: "choose_2", label: "Your 2% everyday category", picks: 1,
      help: "Choose one 2% category (no cap). Grocery and gas exclude superstores and wholesale clubs. Everything else earns 1%.",
      rate: 2, reward_type: "cashback", period: "ongoing", cap: "no limit", activation: false,
      options: [
        { id: "grocery", label: "Grocery stores & delivery", category: "grocery", place: "grocery" },
        { id: "dining", label: "Restaurants", category: "dining", place: "any" },
        { id: "fuel", label: "Gas & EV charging", category: "fuel", place: "any" },
      ],
    },
  ],
  // Source: Bank of America Customized Cash Rewards page (researched 2026-12-15).
  "bank of america|customized cash rewards": [
    {
      key: "choice_3", label: "Your 3% choice category", picks: 1,
      help: "Change it once per calendar month in Online Banking or the app. Defaults to gas & EV charging if never set. The first year after opening earns 6% in this category; grocery and wholesale clubs earn 2% automatically.",
      rate: 3, reward_type: "cashback", period: "monthly", cap: "$2,500 per quarter combined with grocery/wholesale, then 1%", activation: false, remind: false,
      options: [
        { id: "fuel", label: "Gas & EV charging", category: "fuel", place: "any" },
        { id: "online", label: "Online shopping", category: "online", place: "online" },
        { id: "dining", label: "Dining", category: "dining", place: "any" },
        { id: "travel", label: "Travel", category: "travel", place: "any" },
        { id: "pharmacy", label: "Drug stores", category: "pharmacy", place: "any" },
        { id: "home", label: "Home improvement & furnishings", category: "shopping", place: "home" },
      ],
    },
  ],
  // Source: PayPal rewards-categories + debit card pages (verified 2026-12-27). A PayPal DEBIT card feature:
  // the category must be chosen AND confirmed again every month (the choice ends with the month).
  "paypal|paypal debit mastercard": [
    {
      key: "monthly_5", label: "Your 5% category this month", picks: 1,
      help: "In the PayPal app: Me > Rewards > Choose your category > Confirm. You must confirm every month, even the same category. 5% back is paid as PayPal points (100 points = $1) on up to $1,000 of spend in it per month.",
      rate: 5, reward_type: "points", period: "monthly", cap: "up to $1,000/mo in the chosen category", activation: true,
      options: [
        { id: "dining", label: "Restaurants", category: "dining", place: "any", note: "Dine-in, fast food, bars; food inside theme parks, stadiums or hotels may not count" },
        { id: "apparel", label: "Apparel", category: "shopping", place: "clothing", note: "Stores that mainly sell clothing; a warehouse club may count it as groceries instead" },
        { id: "grocery", label: "Groceries", category: "grocery", place: "grocery", note: "Grocery stores, supermarkets and wholesale clubs" },
        { id: "fuel", label: "Fuel", category: "fuel", place: "any", note: "Gas stations and EV charging" },
        { id: "transit", label: "Rideshare & public transit", category: "transit", place: "any", note: "Rideshare apps, transit, trains, taxis, buses" },
      ],
    },
  ],
  // Source: bilt.com/card offer terms (researched 2026-12-15). Locked for the calendar year after the first 30 days.
  "bilt|bilt obsidian": [
    {
      key: "choice_3x", label: "Your 3x category", picks: 1,
      help: "Dining by default. Changeable once within 30 days of opening, then locked for the calendar year. Grocery is capped at $25,000 per year.",
      rate: 3, reward_type: "points", period: "annual", cap: "grocery up to $25,000 per calendar year, then 1x", activation: false, remind: false,
      options: [
        { id: "dining", label: "Dining", category: "dining", place: "any" },
        { id: "grocery", label: "Grocery", category: "grocery", place: "supermarkets" },
      ],
    },
  ],
  // Source: Citi Strata Card page (researched 2026-12-27 by an agent; official). Change it once per calendar quarter.
  "citi|strata": [
    {
      key: "choose_3x", label: "Your 3X category", picks: 1,
      help: "Pick one category each quarter in the Citi app (you can change it once per calendar quarter). Supermarkets, gas, EV charging and select transit earn 3X automatically.",
      rate: 3, reward_type: "points", period: "quarterly", cap: "no cap stated", activation: false,
      options: [
        { id: "fitness", label: "Fitness clubs & gyms", category: "entertainment", place: "fitness" },
        { id: "streaming", label: "Select streaming services", category: "online", place: "streaming" },
        { id: "live", label: "Live entertainment", category: "entertainment", place: "any" },
        { id: "salon", label: "Cosmetic stores, barber shops & salons", category: "shopping", place: "spa" },
        { id: "pets", label: "Pet supply stores", category: "shopping", place: "pets" },
      ],
    },
  ],
  "citi|custom cash": [
    {
      key: "top_category", label: "Your top spending category", picks: 1,
      help: "Citi automatically pays 5% on your highest-spend eligible category each billing cycle (you cannot choose it). Tick the one you expect so the finder can count on it. Closed to new applicants since 2026-05-28; existing cardholders keep it.",
      rate: 5, reward_type: "cashback", period: "billing_cycle", cap: "up to $500 per billing cycle, then 1%", activation: false, remind: false,
      options: ROTATING_OPTIONS.filter((o) => ["grocery", "dining", "fuel", "streaming", "pharmacy", "transit", "home", "travel", "fitness", "live"].includes(o.id)),
    },
  ],
};

export function optionsKey(bank: string, name: string): string {
  return `${bank}|${name}`.toLowerCase().trim();
}

export function getCardOptions(bank: string, name: string): ChoiceSlot[] {
  return SLOTS[optionsKey(bank, name)] ?? [];
}

export function registerCardOptions(key: string, slots: ChoiceSlot[]): void {
  SLOTS[key] = slots;
}

export type NewUserBenefit = Omit<UserBenefit, "id" | "user_card_id">;

/** Turn the selected option ids of a slot into benefit rows. Unknown ids are ignored. */
export function choiceToBenefits(slot: ChoiceSlot, pickedIds: string[], validFrom = "", validTo = ""): NewUserBenefit[] {
  const picked = slot.options.filter((o) => pickedIds.includes(o.id)).slice(0, slot.picks);
  return picked.map((o) => ({
    category: o.category,
    merchant_place: o.place,
    reward_rate: slot.rate,
    reward_type: slot.reward_type,
    cap: slot.cap,
    // NB: wording avoids "rotating"/"top category" so the matcher treats it as confirmed
    description: `${slot.rate}${slot.reward_type === "cashback" ? "%" : "x"} on ${o.label} (your pick)`,
    kind: "choice" as const,
    choice_key: `${slot.key}:${o.id}`,
    valid_from: validFrom,
    valid_to: validTo,
  }));
}
