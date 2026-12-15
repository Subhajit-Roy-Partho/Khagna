// Maps noisy card-statement descriptions ("FRYS FOOD 0123 TEMPE AZ", "UBER *TRIP",
// "AMZN Mktp US*2K4") onto the matching engine's categories and merchants.
// Pure and client-safe (no Node APIs).
//
// Order of decisions:
//  1. normalise the text (lower-case, drop digits/store numbers, state codes, POS noise)
//  2. longest whole-word (or long-token prefix) hit on MERCHANTS names + aliases + EXTRAS
//  3. keyword fallbacks per category (returns that category's generic merchant)
//  4. default: category "other", merchant_id ""
import { MERCHANTS, genericFor, type CategoryId } from "./card-match";

export type Categorized = { category: CategoryId; merchant_id: string };

const US_STATES = new Set(
  "al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc".split(" "),
);
const NOISE = new Set([
  "pos", "debit", "purchase", "checkcard", "check", "card", "recurring", "sq", "tst", "pp", "dd", "www", "http", "https",
  "us", "usa", "pmt", "payment", "ach", "visa", "mc", "inc", "llc", "co", "corp", "the",
]);

/** Lower-case, strip punctuation, store numbers, POS noise and a trailing state code. */
export function normalizeDescription(text: string): string {
  let t = String(text || "").toLowerCase();
  t = t.replace(/['’`]/g, ""); // fry's -> frys
  t = t.replace(/7\s*-?\s*eleven/g, "seven eleven");
  t = t.replace(/[^a-z0-9]+/g, " ");
  const toks = t.split(" ").filter(Boolean).filter((w) => !/\d/.test(w));
  // drop a trailing state code ("tempe az") but only when something precedes it
  while (toks.length > 1 && US_STATES.has(toks[toks.length - 1])) toks.pop();
  return toks.filter((w) => !NOISE.has(w)).join(" ");
}

// Aliases in card-match.ts that collide with unrelated statement text
// ("american" = American Express, "mint" = mint.com, "subway" = the sandwich shop ...).
const IGNORE = new Set([
  "american", "united", "delta", "tj", "mint", "retail", "store", "mall", "general", "delivery", "water", "electric",
  "train", "internet", "cable", "utilities", "subway", "everything else", "grocery store", "supermarket", "restaurant",
  "takeout", "movies", "tickets", "flights", "hotels", "airfare", "airline", "enterprise", "phone plan", "ace hardware",
]);

// Extra statement spellings -> merchant id (merchant must exist in MERCHANTS)
const EXTRAS: [string, string][] = [
  ["amzn", "amazon-fresh"], ["amazon mktp", "amazon-fresh"], ["amazon prime", "amazon-fresh"], ["amazon", "amazon-fresh"],
  ["frys food", "frys"], ["fry s", "frys"], ["wm supercenter", "walmart"], ["wal mart", "walmart"], ["wmt", "walmart"],
  ["wholefds", "whole-foods"], ["whole fds", "whole-foods"], ["samsclub", "sams"], ["sams club", "sams"],
  ["trader joe", "trader-joes"], ["sprouts", "sprouts"], ["costco whse", "costco"], ["costco gas", "costco"],
  ["safeway", "safeway"], ["albertsons", "safeway"], ["bashas", "grocery-any"], ["food city", "grocery-any"],
  ["subway", "fast-food"], ["chick fil a", "fast-food"], ["in n out", "fast-food"], ["jack in the box", "fast-food"], ["sonic drive in", "fast-food"],
  ["panda express", "fast-food"], ["popeyes", "fast-food"], ["kfc", "fast-food"], ["panera", "fast-food"], ["five guys", "fast-food"],
  ["culvers", "fast-food"], ["arbys", "fast-food"], ["dominos", "fast-food"], ["papa johns", "fast-food"], ["little caesars", "fast-food"],
  ["blue bottle", "coffee"], ["peets", "coffee"], ["dutch bros", "coffee"], ["caribou", "coffee"], ["tim hortons", "coffee"],
  ["door dash", "food-delivery"], ["postmates", "food-delivery"], ["ubereats", "food-delivery"], ["uber eats", "food-delivery"],
  ["southwest gas", "utilities-any"], ["srp", "utilities-any"], ["aps", "utilities-any"], ["pge", "utilities-any"], ["con edison", "utilities-any"],
  ["comcast", "utilities-any"], ["xfinity", "utilities-any"], ["cox", "utilities-any"], ["spectrum", "utilities-any"], ["centurylink", "utilities-any"],
  ["mint mobile", "phone"], ["metro by t mobile", "phone"], ["cricket wireless", "phone"], ["visible", "phone"], ["verizon", "phone"], ["tmobile", "phone"],
  ["seven eleven", "fuel-any"], ["circle k", "fuel-any"], ["quiktrip", "fuel-any"], ["racetrac", "fuel-any"], ["speedway", "fuel-any"],
  ["sunoco", "fuel-any"], ["valero", "fuel-any"], ["arco", "fuel-any"], ["bp", "fuel-any"], ["mobil", "fuel-any"], ["texaco", "fuel-any"],
  ["marathon petro", "fuel-any"], ["caseys", "fuel-any"], ["wawa", "fuel-any"], ["sheetz", "fuel-any"], ["chargepoint", "fuel-any"],
  ["tesla supercharger", "fuel-any"], ["evgo", "fuel-any"], ["electrify america", "fuel-any"],
  ["delta air", "delta"], ["delta airlines", "delta"], ["united air", "united"], ["united airlines", "united"],
  ["american air", "american"], ["american airlines", "american"],
  ["southwest air", "travel-any"], ["southwest", "travel-any"], ["jetblue", "travel-any"], ["alaska air", "travel-any"], ["spirit air", "travel-any"],
  ["frontier air", "travel-any"], ["expedia", "portal"], ["booking com", "portal"], ["hotels com", "portal"], ["airbnb", "travel-any"], ["vrbo", "travel-any"],
  ["hyatt", "travel-any"], ["holiday inn", "travel-any"], ["marriott", "marriott"], ["courtyard", "marriott"], ["hampton inn", "hilton"], ["doubletree", "hilton"],
  ["national car", "rental"], ["budget rent", "rental"], ["turo", "rental"],
  ["hbo", "streaming"], ["peacock", "streaming"], ["paramount", "streaming"], ["youtube", "streaming"], ["apple tv", "streaming"], ["audible", "streaming"],
  ["prime video", "streaming"], ["crunchyroll", "streaming"], ["apple com bill", "online-any"], ["google play", "online-any"], ["steam", "online-any"],
  ["disneyland", "entertainment-any"], ["disney world", "entertainment-any"], ["walt disney", "entertainment-any"],
  ["ticketmaster", "entertainment-any"], ["stubhub", "entertainment-any"], ["fandango", "entertainment-any"], ["regal", "entertainment-any"],
  ["cinemark", "entertainment-any"], ["live nation", "entertainment-any"], ["amc theatres", "entertainment-any"],
  ["uber trip", "transit-any"], ["lyft", "transit-any"], ["amtrak", "transit-any"], ["metro", "transit-any"], ["transit", "transit-any"],
  ["parking", "transit-any"], ["toll", "transit-any"], ["tolls", "transit-any"], ["taxi", "transit-any"], ["bird", "transit-any"], ["lime", "transit-any"],
  ["target", "target"], ["best buy", "electronics"], ["apple store", "electronics"], ["home depot", "home-improvement"], ["lowes", "home-improvement"],
  ["walgreens", "drugstore"], ["cvs", "drugstore"], ["rite aid", "drugstore"], ["pharmacy", "drugstore"], ["paypal", "paypal"],
  ["etsy", "online-any"], ["ebay", "online-any"], ["wayfair", "furniture"], ["ikea", "furniture"], ["tjmaxx", "department"], ["tj maxx", "department"],
  ["marshalls", "department"], ["ross dress", "department"], ["dicks sporting", "sporting"], ["rei", "sporting"],
];

type Entry = { toks: string[]; id: string };

function build(): Entry[] {
  const out: Entry[] = [];
  const seen = new Set<string>();
  const byId = new Map(MERCHANTS.map((m) => [m.id, m]));
  const add = (alias: string, id: string, trusted = false) => {
    const norm = normalizeDescription(alias);
    if (!norm || (!trusted && IGNORE.has(norm)) || !byId.has(id)) return;
    const key = `${norm}|${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ toks: norm.split(" "), id });
  };
  for (const m of MERCHANTS) {
    for (const a of m.aliases ?? []) add(a, m.id);
    if (!m.generic && !/^(any|booked)\b/i.test(m.name) && !m.name.includes("&")) {
      const base = m.name.replace(/\([^)]*\)/g, " ");
      for (const part of base.split("/")) {
        const norm = normalizeDescription(part);
        if (norm && norm.split(" ").length <= 3) add(part, m.id);
      }
    }
  }
  // deliberately after aliases so explicit statement spellings win ties
  for (const [a, id] of EXTRAS) add(a, id, true);
  return out;
}

let ENTRIES: Entry[] | null = null;

/** Single tokens of >=5 letters may match as a prefix ("starbucksstore", "walmartcom"). */
function tokenHit(have: string, want: string, last: boolean): boolean {
  if (have === want) return true;
  return last && want.length >= 5 && have.startsWith(want);
}

function matchMerchant(toks: string[]): Entry | null {
  ENTRIES ??= build();
  let best: Entry | null = null;
  let bestScore = 0;
  for (const e of ENTRIES) {
    const n = e.toks.length;
    for (let i = 0; i + n <= toks.length; i++) {
      let ok = true;
      for (let k = 0; k < n; k++) {
        if (!tokenHit(toks[i + k], e.toks[k], k === n - 1)) { ok = false; break; }
      }
      if (ok) {
        // delivery apps win ties against the restaurant they relay ("DOORDASH*CHIPOTLE")
        const score = n * 100 + e.toks.join("").length + (e.id === "food-delivery" ? 50 : 0);
        if (score > bestScore) { best = e; bestScore = score; }
        break;
      }
    }
  }
  return best;
}

const KEYWORDS: [RegExp, CategoryId, string?][] = [
  [/\b(verizon|t mobile|tmobile|comcast|xfinity|spectrum|internet|wireless|utility|utilities|electric|power co|water dept|sewer)\b/, "utilities"],
  [/\b(uber|lyft|metro|transit|tolls?|parking|taxi|cab|amtrak|train|bus|rideshare)\b/, "transit"],
  [/\b(netflix|spotify|hulu|disney|streaming|subscription)\b/, "online", "streaming"],
  [/\b(cinema|amc|ticketmaster|theater|theatre|movie|movies|concert|stubhub|museum|zoo|bowling|arcade)\b/, "entertainment"],
  [/\b(airlines?|airways|air lines|airfare|flight|hotel|motel|resort|inn|suites|lodge|airbnb|marriott|hilton|hyatt|delta air\w*|united air\w*)\b/, "travel"],
  [/\b(gas|fuel|shell|chevron|exxon|petro|petroleum|oil|ev charg\w*|charging)\b/, "fuel"],
  [/\b(pharmacy|cvs|walgreens|drug|drugs|rx)\b/, "pharmacy"],
  [/\b(coffee|cafe|espresso|roasters|roastery)\b/, "dining", "coffee"],
  [/\b(restaurant|grill|pizza|pizzeria|bar|bistro|diner|kitchen|bbq|sushi|taqueria|tacos?|burgers?|bakery|brewery|brewing|pub|tavern|steakhouse|deli|ramen|noodles?|wings|eatery|cantina|thai|kebab|donuts?|bagels?)\b/, "dining"],
  [/\b(grocery|grocer|supermarket|food mart|market)\b/, "grocery"],
];

export function categorizeMerchant(text: string): Categorized {
  const norm = normalizeDescription(text);
  if (!norm) return { category: "other", merchant_id: "" };
  const toks = norm.split(" ");
  const hit = matchMerchant(toks);
  if (hit) {
    const m = MERCHANTS.find((x) => x.id === hit.id)!;
    return { category: m.category, merchant_id: m.id };
  }
  // bare "united" / "delta" = an airline ticket line, but "united health" is not
  if (toks.length === 1 && (toks[0] === "united" || toks[0] === "delta")) {
    return { category: "travel", merchant_id: toks[0] };
  }
  for (const [re, cat, mid] of KEYWORDS) {
    if (re.test(norm)) return { category: cat, merchant_id: mid ?? genericFor(cat).id };
  }
  return { category: "other", merchant_id: "" };
}
