// Card matching engine for the /cards finder.
//
// Given a place the user is about to pay (a merchant or just a category) this
// decides which catalogued benefits apply there and ranks every card.
//
// Catalog conventions it understands (see src/lib/usa-cards.ts):
//  - merchant_place "supermarkets" = standalone supermarkets only (NOT Walmart,
//    Target or warehouse clubs); "grocery" = broader grocery; "wholesale" = clubs;
//    "online"; "airlines"; "whole foods"; "target"; "kroger"; "any" = everywhere.
//  - category "other" (or "every purchase" wording) = flat base rate that applies
//    to everything.
//  - the free-text description/cap carry the rest of the eligibility rules
//    (brand-only perks, portal-only bookings, streaming-only, rotating/top
//    category). Those are interpreted below with deliberately conservative regexes.
//
// Points and miles are converted to an "effective cash-back %" with a rough
// cents-per-point value per loyalty program (see pointValueCents) so a Hilton
// "6x" is not mistaken for 6%. Valuations are approximations and are stated in
// the UI. Reward rates always come from the database, never from here.

export type CategoryId =
  | "grocery" | "dining" | "fuel" | "travel" | "online" | "pharmacy"
  | "shopping" | "utilities" | "transit" | "entertainment" | "other";

export const CATEGORIES: { id: CategoryId; label: string; hint: string }[] = [
  { id: "grocery", label: "Groceries", hint: "Supermarkets, clubs, delivery" },
  { id: "dining", label: "Dining", hint: "Restaurants, coffee, delivery" },
  { id: "fuel", label: "Gas & EV", hint: "Gas stations, charging" },
  { id: "travel", label: "Travel", hint: "Flights, hotels, rentals" },
  { id: "online", label: "Online", hint: "Shopping, streaming, wallets" },
  { id: "pharmacy", label: "Drugstore", hint: "CVS, Walgreens" },
  { id: "shopping", label: "Shopping", hint: "Retail, electronics, home" },
  { id: "utilities", label: "Bills & phone", hint: "Phone, internet, utilities" },
  { id: "transit", label: "Transit", hint: "Rideshare, trains, tolls" },
  { id: "entertainment", label: "Entertainment", hint: "Movies, events" },
  { id: "other", label: "Everything else", hint: "Any other purchase" },
];

export type Merchant = {
  id: string;
  name: string;
  category: CategoryId;
  /** extra categories this merchant also counts as */
  alsoCategories?: CategoryId[];
  /** tags matched against benefit merchant_place + description keywords */
  tags: string[];
  /** brand keys matched against brand-only perks (Costco, Delta, Hilton …) */
  brands?: string[];
  aliases?: string[];
  /** shown when a merchant is commonly excluded from bonus categories */
  note?: string;
  /** the "no specific store" option of a category */
  generic?: boolean;
};

export const MERCHANTS: Merchant[] = [
  // ---- grocery
  { id: "grocery-any", name: "Any supermarket", category: "grocery", tags: ["grocery", "supermarkets"], generic: true, aliases: ["supermarket", "grocery store"] },
  { id: "frys", name: "Fry's Food (Kroger)", category: "grocery", tags: ["grocery", "supermarkets", "kroger"], brands: ["kroger"], aliases: ["frys", "kroger", "king soopers", "ralphs", "fred meyer", "smiths", "harris teeter", "qfc"] },
  { id: "safeway", name: "Safeway / Albertsons", category: "grocery", tags: ["grocery", "supermarkets"], aliases: ["albertsons", "vons", "jewel osco", "acme", "safeway"] },
  { id: "whole-foods", name: "Whole Foods Market", category: "grocery", tags: ["grocery", "supermarkets", "whole foods"], brands: ["wholefoods"], aliases: ["whole foods", "wfm"] },
  { id: "trader-joes", name: "Trader Joe's", category: "grocery", tags: ["grocery", "supermarkets"], aliases: ["trader joes", "tj"] },
  { id: "sprouts", name: "Sprouts Farmers Market", category: "grocery", tags: ["grocery", "supermarkets"] },
  { id: "aldi", name: "ALDI", category: "grocery", tags: ["grocery", "supermarkets"] },
  { id: "publix", name: "Publix", category: "grocery", tags: ["grocery", "supermarkets"] },
  { id: "walmart", name: "Walmart", category: "grocery", tags: ["grocery"], brands: ["walmart"], note: "Superstore: most supermarket bonuses exclude Walmart.", aliases: ["walmart supercenter", "wal-mart"] },
  { id: "target", name: "Target", category: "grocery", tags: ["grocery", "target"], brands: ["target"], note: "Superstore: most supermarket bonuses exclude Target.", aliases: ["target circle"] },
  { id: "costco", name: "Costco", category: "grocery", tags: ["wholesale"], brands: ["costco"], note: "Warehouse club: usually excluded from supermarket bonuses.", aliases: ["costco wholesale"] },
  { id: "sams", name: "Sam's Club", category: "grocery", tags: ["wholesale"], brands: ["sams"], note: "Warehouse club: usually excluded from supermarket bonuses.", aliases: ["sams club", "sam's"] },
  { id: "instacart", name: "Instacart / grocery delivery", category: "grocery", tags: ["grocery", "online", "delivery"], aliases: ["instacart", "delivery", "shipt"] },
  { id: "amazon-fresh", name: "Amazon", category: "online", alsoCategories: ["grocery"], tags: ["online", "whole foods"], brands: ["amazon"], aliases: ["amazon fresh", "amazon prime", "amazon.com"] },
  // ---- dining
  { id: "dining-any", name: "Any restaurant", category: "dining", tags: ["restaurant"], generic: true, aliases: ["restaurant", "takeout"] },
  { id: "fast-food", name: "Fast food", category: "dining", tags: ["restaurant", "fastfood"], aliases: ["mcdonalds", "mcdonald's", "chipotle", "taco bell", "burger king", "wendys"] },
  { id: "coffee", name: "Coffee shop", category: "dining", tags: ["restaurant", "coffee"], aliases: ["starbucks", "dunkin", "cafe"] },
  { id: "food-delivery", name: "Food delivery app", category: "dining", alsoCategories: ["online"], tags: ["restaurant", "delivery"], aliases: ["doordash", "uber eats", "grubhub"] },
  // ---- fuel
  { id: "fuel-any", name: "Any gas station / EV charger", category: "fuel", tags: ["gas"], generic: true, aliases: ["gas", "ev charging", "shell", "chevron", "exxon"] },
  // ---- travel
  { id: "travel-any", name: "Flights & hotels (booked direct)", category: "travel", tags: ["flight", "hotel", "airlines"], generic: true, aliases: ["flights", "hotels", "airfare", "airline"] },
  { id: "portal", name: "Booked via the card's travel portal", category: "travel", tags: ["flight", "hotel", "rental", "airlines", "portal"], aliases: ["chase travel", "capital one travel", "amex travel"] },
  { id: "rental", name: "Rental car", category: "travel", tags: ["rental"], aliases: ["hertz", "avis", "enterprise"] },
  { id: "delta", name: "Delta Air Lines", category: "travel", tags: ["flight", "airlines", "delta"], aliases: ["delta"] },
  { id: "united", name: "United Airlines", category: "travel", tags: ["flight", "airlines", "united"], aliases: ["united"] },
  { id: "american", name: "American Airlines", category: "travel", tags: ["flight", "airlines", "american"], aliases: ["american", "aadvantage"] },
  { id: "hilton", name: "Hilton hotels", category: "travel", tags: ["hotel", "airlines", "hilton"], aliases: ["hilton"] },
  { id: "marriott", name: "Marriott hotels", category: "travel", tags: ["hotel", "airlines", "marriott"], aliases: ["marriott", "bonvoy"] },
  // ---- online
  { id: "online-any", name: "Online shopping", category: "online", tags: ["online"], generic: true, aliases: ["ebay", "etsy", "best buy online", "retail"] },
  { id: "streaming", name: "Streaming & phone plan", category: "online", alsoCategories: ["entertainment"], tags: ["online", "streaming"], aliases: ["netflix", "spotify", "hulu", "disney", "phone plan"] },
  { id: "paypal", name: "PayPal checkout", category: "online", tags: ["online"], brands: ["paypal"], aliases: ["paypal"] },
  // ---- shopping
  { id: "shopping-any", name: "Any retail store", category: "shopping", tags: ["retail"], generic: true, aliases: ["retail", "mall", "store"] },
  { id: "home-improvement", name: "Home improvement", category: "shopping", tags: ["retail", "home"], aliases: ["home depot", "lowes", "lowe's", "ace hardware"] },
  { id: "department", name: "Department store", category: "shopping", tags: ["retail", "department"], aliases: ["macys", "macy's", "kohls", "nordstrom"] },
  { id: "electronics", name: "Electronics store", category: "shopping", tags: ["retail", "electronics"], aliases: ["best buy", "apple store"] },
  { id: "clothing", name: "Clothing store", category: "shopping", tags: ["retail", "clothing"], aliases: ["gap", "old navy", "nike"] },
  { id: "sporting", name: "Sporting goods", category: "shopping", tags: ["retail", "sporting"], aliases: ["dicks", "dick's", "rei"] },
  { id: "furniture", name: "Furniture store", category: "shopping", tags: ["retail", "furniture"], aliases: ["ikea", "ashley"] },
  // ---- utilities
  { id: "utilities-any", name: "Phone, internet & utilities", category: "utilities", tags: ["utilities"], generic: true, aliases: ["utilities", "internet", "cable", "electric", "water"] },
  { id: "phone", name: "Cell phone provider", category: "utilities", tags: ["utilities", "phone"], aliases: ["verizon", "t-mobile", "att", "at&t", "mint"] },
  // ---- transit
  { id: "transit-any", name: "Rideshare & transit", category: "transit", tags: ["transit"], generic: true, aliases: ["uber", "lyft", "train", "subway", "toll", "parking", "taxi"] },
  // ---- entertainment
  { id: "entertainment-any", name: "Movies & events", category: "entertainment", tags: ["entertainment"], generic: true, aliases: ["movies", "cinema", "concert", "tickets", "amc"] },
  // ---- pharmacy
  { id: "drugstore", name: "Drugstore", category: "pharmacy", tags: ["drugstore"], generic: true, aliases: ["cvs", "walgreens", "pharmacy", "rite aid"] },
  // ---- other
  { id: "other-any", name: "Any other purchase", category: "other", tags: [], generic: true, aliases: ["everything else", "general"] },
];

export function merchantsFor(cat: CategoryId): Merchant[] {
  return MERCHANTS.filter((m) => m.category === cat);
}

export function merchantById(id: string | null | undefined): Merchant | undefined {
  return MERCHANTS.find((m) => m.id === id);
}

export function genericFor(cat: CategoryId): Merchant {
  return MERCHANTS.find((m) => m.category === cat && m.generic) ?? MERCHANTS[0];
}

export function searchMerchants(q: string, limit = 8): Merchant[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const scored: { m: Merchant; score: number }[] = [];
  for (const m of MERCHANTS) {
    if (m.generic && m.category !== "other") {
      // generic entries are reachable through their category tile
    }
    const hay = [m.name.toLowerCase(), ...(m.aliases ?? []).map((a) => a.toLowerCase())];
    let score = -1;
    for (const h of hay) {
      if (h === s) score = Math.max(score, 100);
      else if (h.startsWith(s)) score = Math.max(score, 80);
      else if (h.split(/[\s/()'-]+/).some((w) => w.startsWith(s))) score = Math.max(score, 60);
      else if (h.includes(s)) score = Math.max(score, 40);
    }
    if (score >= 0) scored.push({ m, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.m);
}

// ---------------------------------------------------------------------------
// Benefit evaluation
// ---------------------------------------------------------------------------

export type BenefitRow = {
  id: number;
  card_id: number;
  category: string;
  merchant_place: string;
  reward_rate: number;
  reward_type: string;
  cap: string;
  description: string;
};

export type CardRow = {
  id: number;
  name: string;
  bank: string;
  image_url: string;
  annual_fee: number;
  rating: number;
  apply_url: string;
  customer_care: string;
  fraud_number: string;
  bank_website: string;
  /** current welcome offer (optional: only catalog rows that have one) */
  signup_text?: string;
  signup_amount?: number | null;
  signup_type?: string; // points | miles | cash | credit
  signup_spend?: number | null; // spend required, USD (0 = none)
  signup_days?: number | null; // window to reach it
  signup_expires?: string; // offer end date YYYY-MM-DD or ""
  signup_conditions?: string;
  signup_source?: string;
  signup_checked?: string; // date the offer was last verified
};

export type CardWithBenefits = { card: CardRow; benefits: BenefitRow[] };

const ANY_PLACES = new Set(["", "any", "anywhere", "everywhere"]);

const RE = {
  everyPurchase: /\bevery purchase\b|\ball (other )?purchases\b|\beverything\b/i,
  conditional: /rotating|top (eligible |spend |spending )?category|your choice category|choice category|top category|activation pending/i,
  delta: /\bdelta\b/i,
  united: /\bunited\b/i,
  hilton: /hilton/i,
  marriott: /marriott/i,
  american: /american airlines/i,
  flight: /flight|airline/i,
  hotel: /hotel|resort|vacation rental/i,
  rentalCar: /rental car/i,
  portal: /chase travel|capital one travel|amex travel|travel portal|travel center|\bportal\b/i,
  // offers for a named merchant list or partner programme: not a rate for the generic category
  // the rate needs a paid membership on top of the card
  membership: /requires [\w ]*membership/i,
  restricted: /select merchants|partner (restaurants|merchants|retailers)/i,
  direct: /direct/i,
  streaming: /streaming|phone plan/i,
  drugstore: /drugstore|pharmac/i,
  // rent / mortgage rewards only apply to housing payments: never a rate for everyday purchases
  housing: /\b(rent|mortgage)\b/i,
};

const RETAIL_BRANDS: [RegExp, string[]][] = [
  [/costco/i, ["costco"]],
  [/sam'?s club/i, ["sams"]],
  [/\btarget\b/i, ["target"]],
  [/whole foods|amazon/i, ["wholefoods", "amazon"]],
  [/kroger/i, ["kroger"]],
  [/paypal/i, ["paypal"]],
  [/walmart/i, ["walmart"]],
  [/\blyft\b/i, ["lyft"]],
  [/frontier/i, ["frontier"]],
];

export type BenefitMatch = {
  benefit: BenefitRow;
  /** flat base rate that applies everywhere */
  baseline: boolean;
  /** only if the offer happens to cover this category (rotating / top category) */
  conditional: boolean;
  /** human-readable eligibility notes */
  notes: string[];
};

function extraCategories(desc: string, cat: string): Set<string> {
  const cats = new Set<string>([cat]);
  if (/restaurant|dining/i.test(desc)) cats.add("dining");
  if (/gas station|\bgas\b|ev charging/i.test(desc)) cats.add("fuel");
  if (/\btravel\b|flights?|hotels?/i.test(desc)) cats.add("travel");
  if (RE.drugstore.test(desc)) cats.add("pharmacy");
  if (/streaming/i.test(desc)) cats.add("online");
  if (/\btransit\b/i.test(desc)) cats.add("transit");
  return cats;
}

/** Does `b` apply when paying at merchant `m`? Returns null when it does not. */
export function matchBenefit(b: BenefitRow, m: Merchant): BenefitMatch | null {
  const desc = String(b.description || "");
  const text = `${desc} ${b.cap || ""}`;
  const cat = String(b.category || "other").toLowerCase();
  const place = String(b.merchant_place || "any").toLowerCase().trim();
  const notes: string[] = [];

  if (RE.housing.test(desc)) return null;
  // "3% at select merchants" / "up to 6x at partner restaurants" is not a generic rate (even on a category: other row)
  if (RE.restricted.test(text)) return null;

  const baseline = cat === "other" || RE.everyPurchase.test(desc);
  // a "category: other" row that is really a choice / rotating bonus is conditional, not a flat rate
  if (baseline) {
    const cond = RE.conditional.test(desc) || RE.membership.test(text);
    if (RE.membership.test(text)) notes.push("Needs a paid membership");
    return { benefit: b, baseline: true, conditional: cond, notes };
  }

  const conditional = RE.conditional.test(desc) || RE.membership.test(text);

  const cats = extraCategories(desc, cat);
  const merchantCats = new Set<string>([m.category, ...(m.alsoCategories ?? [])]);
  let catOk = [...cats].some((c) => merchantCats.has(c));
  if (!catOk && RE.drugstore.test(desc) && m.tags.includes("drugstore")) catOk = true;
  if (!catOk) return null;

  const has = (t: string) => m.tags.includes(t);
  const brandIs = (k: string) => (m.brands ?? []).includes(k);

  // specific merchant_place must be one of the merchant's tags
  if (!ANY_PLACES.has(place) && !has(place)) return null;

  // retail brand-only perks (description only: the cap text carries exclusions)
  for (const [re, keys] of RETAIL_BRANDS) {
    if (re.test(desc) && !keys.some(brandIs)) return null;
  }

  // streaming-only perks
  if (RE.streaming.test(desc) && !has("streaming")) return null;

  // travel-specific eligibility
  if (cats.has("travel") && merchantCats.has("travel")) {
    if (RE.delta.test(desc)) {
      if (!has("delta")) return null;
    } else if (RE.united.test(desc)) {
      if (!has("united") && !has("hotel")) return null;
    } else if (RE.hilton.test(desc)) {
      if (!has("hilton")) return null;
    } else if (RE.marriott.test(desc)) {
      if (!has("marriott")) return null;
    } else if (RE.american.test(desc)) {
      if (!has("american")) return null;
    } else {
      const needs: string[] = [];
      if (RE.flight.test(desc)) needs.push("flight");
      if (RE.hotel.test(desc)) needs.push("hotel");
      if (RE.rentalCar.test(desc)) needs.push("rental");
      if (needs.length && !needs.some(has)) return null;
    }
    if (RE.portal.test(text) && !RE.direct.test(text) && !has("portal")) return null;
    if (has("portal") && !RE.portal.test(text)) {
      // the portal merchant only earns portal rates, not the direct-booking ones
      if (RE.direct.test(text) || place === "airlines") return null;
    }
  }

  if (conditional) notes.push(RE.membership.test(text) ? "Needs a paid membership" : /activation pending/i.test(desc) ? "Activate this quarter's categories first" : "Only if this is your top or rotating category");
  return { benefit: b, baseline: false, conditional, notes };
}

// ---------------------------------------------------------------------------
// Value maths
// ---------------------------------------------------------------------------

const CAP_RE = /\$\s?([\d,]+(?:\.\d+)?)\s*(?:\/|per\s+|each\s+|a\s+)\s*(yr|year|qtr|quarter|mo|month|billing cycle|cycle)/i;

const CAP_IN_RE = /\$\s?([\d,]+(?:\.\d+)?)\s+(?:in|on)\s+[a-z ]{0,40}?\b(?:each|per|every)\s+(year|quarter|month|billing cycle)/i;

/** Annual spend limit parsed from a cap string like "up to $1,500/qtr". null = none stated. */
export function annualCap(capText: string): number | null {
  // a membership price like "requires Gold membership ($50/yr)" is a cost, not a spend limit
  const cap = (capText || "").replace(/membership\s*\(\s*\$[\d,.]+\s*(?:\/|per\s+)\s*\w+\s*\)/gi, "");
  const m = CAP_RE.exec(cap) ?? CAP_IN_RE.exec(cap);
  if (!m) return null;
  const amount = Number(m[1].replace(/,/g, ""));
  if (!isFinite(amount)) return null;
  const unit = m[2].toLowerCase();
  const mult = unit.startsWith("y") ? 1 : unit.startsWith("q") ? 4 : 12;
  return amount * mult;
}

/** Approximate value of one point/mile in cents. Cash back is always 1. */
export function pointValueCents(card: CardRow, rewardType: string): number {
  if (rewardType === "cashback") return 1;
  const t = `${card.name} ${card.bank}`.toLowerCase();
  if (/hilton/.test(t)) return 0.5;
  if (/marriott|bonvoy/.test(t)) return 0.7;
  if (/delta/.test(t)) return 1.1;
  if (/united|explorer/.test(t)) return 1.2;
  if (/aadvantage|american airlines|mileup/.test(t)) return 1.2;
  return 1;
}

export type Ranked = {
  card: CardRow;
  best: BenefitMatch;
  /** other applicable non-baseline offers, best first */
  others: BenefitMatch[];
  /** headline rate as printed by the issuer (6 for "6x" or "6%") */
  rate: number;
  /** rate converted to an effective cash-back % */
  effRate: number;
  rewardType: string;
  /** estimated yearly reward at the given spend */
  yearlyReward: number;
  /** reward minus annual fee */
  netValue: number;
  /** a better-paying offer exists but needs conditions the user switched off */
  hiddenConditional: BenefitMatch | null;
};

export type SortMode = "rate" | "value";

function baseEffRateOf(card: CardRow, benefits: BenefitRow[]): number {
  let r = 0;
  for (const b of benefits) {
    if (RE.housing.test(String(b.description || "")) || isConditionalBenefit(b)) continue;
    if (String(b.category).toLowerCase() === "other" || RE.everyPurchase.test(String(b.description || ""))) {
      r = Math.max(r, (Number(b.reward_rate) || 0) * pointValueCents(card, String(b.reward_type)));
    }
  }
  return r;
}

export function rankCards(
  all: CardWithBenefits[],
  merchant: Merchant,
  opts: { monthlySpend: number; includeConditional: boolean; sort: SortMode; includeFee?: boolean }
): Ranked[] {
  const annual = Math.max(0, opts.monthlySpend) * 12;
  const out: Ranked[] = [];
  for (const { card, benefits } of all) {
    const matches: BenefitMatch[] = [];
    for (const b of benefits) {
      const m = matchBenefit(b, merchant);
      if (m) matches.push(m);
    }
    const usable = matches.filter((m) => opts.includeConditional || !m.conditional);
    const hiddenCond = matches.filter((m) => m.conditional && !opts.includeConditional);
    const eff = (m: BenefitMatch) => (Number(m.benefit.reward_rate) || 0) * pointValueCents(card, String(m.benefit.reward_type));
    const byRate = (a: BenefitMatch, b: BenefitMatch) => eff(b) - eff(a) || Number(a.conditional) - Number(b.conditional);
    usable.sort(byRate);
    const best = usable[0];
    if (!best) continue;
    const rate = Number(best.benefit.reward_rate) || 0;
    const effRate = eff(best);
    const cap = annualCap(best.benefit.cap);
    // after a cap is used up the card falls back to its flat rate (or 1%)
    const baseEff = Math.min(baseEffRateOf(card, benefits) || 1, effRate);
    // a dated bonus cycle (synthetic row, id <= -1_000_000) lasts one quarter: about a quarter of the year's spend
    const isCycle = Number(best.benefit.id) <= -1_000_000;
    const eligible = isCycle ? annual / 4 : annual;
    const capped = cap == null ? eligible : Math.min(eligible, isCycle ? cap / 4 : cap);
    const yearlyReward = (capped * effRate) / 100 + ((annual - capped) * baseEff) / 100;
    const fee = Number(card.annual_fee) || 0;
    const hidden = hiddenCond.sort(byRate)[0];
    out.push({
      card,
      best,
      others: usable.slice(1).filter((m) => !m.baseline),
      rate,
      effRate,
      rewardType: String(best.benefit.reward_type || "cashback"),
      yearlyReward,
      netValue: yearlyReward - fee,
      hiddenConditional: hidden && eff(hidden) > effRate ? hidden : null,
    });
  }
  out.sort((a, b) => {
    if (opts.sort === "value") return b.netValue - a.netValue || b.effRate - a.effRate;
    return b.effRate - a.effRate || b.netValue - a.netValue || Number(a.card.annual_fee) - Number(b.card.annual_fee);
  });
  return out;
}

export function formatRate(rate: number, type: string): string {
  const n = Number.isInteger(rate) ? String(rate) : rate.toFixed(1).replace(/\.0$/, "");
  return type === "cashback" ? `${n}%` : `${n}x`;
}

export function rewardLabel(type: string): string {
  return type === "cashback" ? "cash back" : type === "miles" ? "miles" : "points";
}

export function money(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
}

// ---------------------------------------------------------------------------
// Single-purchase reward maths (used by wallet insights and transactions)
// ---------------------------------------------------------------------------

export function isConditionalBenefit(b: BenefitRow): boolean {
  return RE.conditional.test(String(b.description || "")) || RE.membership.test(`${b.description || ""} ${b.cap || ""}`);
}

export type PurchaseReward = {
  /** effective cash-back % earned (points valued per pointValueCents) */
  effRate: number;
  /** printed rate, e.g. 5 for "5x" */
  rate: number;
  rewardType: string;
  /** dollars of value earned on `amount` (caps ignored) */
  reward: number;
  /** benefit that produced the rate, null when the card has no applicable benefit */
  benefit: BenefitMatch | null;
};

/**
 * What `card` earns for spending `amount` at `merchant`. Conditional
 * (rotating / top-category) catalog offers are ignored unless the caller passes
 * them as confirmed benefits (wallet picks arrive without that wording).
 */
export function rewardForPurchase(c: CardWithBenefits, merchant: Merchant, amount: number): PurchaseReward {
  let best: BenefitMatch | null = null;
  let bestEff = 0;
  for (const b of c.benefits) {
    const m = matchBenefit(b, merchant);
    if (!m || m.conditional) continue;
    const eff = (Number(b.reward_rate) || 0) * pointValueCents(c.card, String(b.reward_type));
    if (eff > bestEff) { best = m; bestEff = eff; }
  }
  const rate = best ? Number(best.benefit.reward_rate) || 0 : 0;
  return {
    effRate: bestEff,
    rate,
    rewardType: best ? String(best.benefit.reward_type) : "cashback",
    reward: (Math.max(0, amount) * bestEff) / 100,
    benefit: best,
  };
}
