// Bonus-category CYCLES: the dated calendar of rotating / announced 5% categories
// (Chase Freedom Flex, Discover it Cash Back ...) and the periods a holder's own
// pick belongs to (PayPal's monthly 5% category, Cash+ quarterly picks ...).
//
// Two kinds of history are kept so cycles can be compared year over year:
//  - `card_cycles`         shared catalog calendar, same for every holder (admin / seed managed)
//  - `user_choice_history` what one holder picked in each period (private to them)
//
// This file is pure (no I/O, client-safe): period maths, the synthetic benefit rows the
// ranking engine uses for the live cycle, and the year-over-year comparison.
import type { BenefitRow, CategoryId } from "./card-match";

export type PeriodKind = "quarter" | "month";

export type CycleCategory = {
  /** issuer wording, e.g. "Grocery stores (excl. Walmart & Target)" */
  label: string;
  /** engine category the label maps to */
  category: CategoryId;
  /** merchant tag used by the matcher ("any" = whole category) */
  place: string;
  /** exclusions / fine print */
  notes?: string;
};

export type CardCycle = {
  id: number;
  card_id: number;
  slot_key: string;
  period_kind: PeriodKind;
  year: number;
  /** 1-4 for a quarter, 1-12 for a month */
  period: number;
  starts_on: string;
  ends_on: string;
  rate: number;
  reward_type: string;
  /** free text; start with "$1,500/qtr" style so the engine can read the cap */
  cap: string;
  activation_required: number; // 0 | 1
  activate_by: string; // YYYY-MM-DD or ""
  categories: CycleCategory[];
  /** announced = published but not started / not double-checked, confirmed = verified against the issuer */
  status: "announced" | "confirmed";
  confidence: string; // official | secondary | single | conflict
  source_url: string;
  source_quote: string;
  updated_at: string;
};

/** One saved pick of a holder (private to them). */
export type ChoiceHistoryEntry = {
  id: number;
  user_card_id: number;
  slot_key: string;
  period_kind: PeriodKind;
  year: number;
  period: number;
  label: string; // "Jan 2027"
  picks: string[]; // option ids
  labels: string[]; // option labels at the time
  rate: number;
  saved_at: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m = 1-12

/** First and last day (YYYY-MM-DD) of a quarter (period 1-4) or month (period 1-12). */
export function periodBounds(kind: PeriodKind, year: number, period: number): { starts: string; ends: string } {
  if (kind === "quarter") {
    const m1 = (period - 1) * 3 + 1;
    const m3 = m1 + 2;
    return { starts: `${year}-${pad(m1)}-01`, ends: `${year}-${pad(m3)}-${pad(lastDay(year, m3))}` };
  }
  return { starts: `${year}-${pad(period)}-01`, ends: `${year}-${pad(period)}-${pad(lastDay(year, period))}` };
}

export function validPeriod(kind: PeriodKind, period: number): boolean {
  return Number.isInteger(period) && period >= 1 && period <= (kind === "quarter" ? 4 : 12);
}

export function periodLabel(kind: PeriodKind, year: number, period: number): string {
  return kind === "quarter" ? `Q${period} ${year}` : `${MONTHS[period - 1] ?? "?"} ${year}`;
}

/** The period of `kind` that contains the ISO date. */
export function periodOf(kind: PeriodKind, iso: string): { year: number; period: number } {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return { year: y, period: kind === "quarter" ? Math.floor((m - 1) / 3) + 1 : m };
}

export function cycleLabel(c: Pick<CardCycle, "period_kind" | "year" | "period">): string {
  return periodLabel(c.period_kind, c.year, c.period);
}

/** The cycle whose dates contain `today` (the most recently started one if several overlap). */
export function cycleAt(cycles: CardCycle[], today: string, slotKey?: string): CardCycle | null {
  const hit = cycles.filter((c) => (!slotKey || c.slot_key === slotKey) && c.starts_on <= today && today <= c.ends_on);
  return hit.sort((a, b) => b.starts_on.localeCompare(a.starts_on))[0] ?? null;
}

/** The next cycle that has not started yet, if the issuer already announced it. */
export function cycleAfter(cycles: CardCycle[], today: string, slotKey?: string): CardCycle | null {
  const hit = cycles.filter((c) => (!slotKey || c.slot_key === slotKey) && c.starts_on > today);
  return hit.sort((a, b) => a.starts_on.localeCompare(b.starts_on))[0] ?? null;
}

/** "5%" / "5x" text used in descriptions; the wording around it deliberately avoids the words the
 *  matcher treats as "conditional" (rotating / choice / top category): a live cycle is a CONFIRMED rate. */
function rateText(c: CardCycle): string {
  return `${c.rate}${c.reward_type === "cashback" ? "%" : "x"}`;
}

/** Synthetic catalog benefit rows for one cycle (one per category). Negative ids never clash with real rows. */
export function cycleBenefitRows(cardId: number, c: CardCycle, pending = false): BenefitRow[] {
  const when = cycleLabel(c);
  const act = c.activation_required ? (c.activate_by ? `activate by ${c.activate_by}` : "activation required") : "";
  return c.categories.map((cat, i) => ({
    id: -(1_000_000 + c.id * 100 + i),
    card_id: cardId,
    category: cat.category,
    merchant_place: cat.place || "any",
    reward_rate: c.rate,
    reward_type: c.reward_type,
    cap: [c.cap.trim(), cat.notes, act].filter(Boolean).join("; "),
    // an unactivated cycle pays the base rate only: "activation pending" makes the matcher treat the row as conditional
    description: `${rateText(c)} on ${cat.label} (${when} bonus${pending ? "; activation pending - not counted until you activate" : ""})`,
  }));
}

const GENERIC_ROTATING = /rotating|quarterly categor/i;

/**
 * Catalog benefits + the live cycle. When a cycle covers `today` the generic "rotating
 * categories" rows (a vague, conditional rate) are replaced by the real, dated categories.
 * With no cycle data for today the catalog rows are returned untouched.
 */
export function withCycleBenefits(
  cardId: number,
  benefits: BenefitRow[],
  cycles: CardCycle[],
  today: string,
  /** per-user: is this cycle activated? Omitted (catalog view) = rows are shown as confirmed with the activation note in the cap */
  isActivated?: (cycle: CardCycle) => boolean,
): BenefitRow[] {
  const live = cycles.filter((c) => c.starts_on <= today && today <= c.ends_on && c.categories.length);
  if (!live.length) return benefits;
  const kept = benefits.filter((b) => !GENERIC_ROTATING.test(`${b.description} ${b.cap}`));
  return [...kept, ...live.flatMap((c) => cycleBenefitRows(cardId, c, Boolean(isActivated && c.activation_required && !isActivated(c))))];
}

// ---------------------------------------------------------------------------
// Year-over-year comparison
// ---------------------------------------------------------------------------

export type CycleGridRow = {
  period: number;
  label: string; // "Q1" / "Jan"
  /** keyed by year */
  byYear: Record<number, { cycle: CardCycle; repeatedFromLastYear: string[] } | undefined>;
};

export type CategoryFrequency = {
  key: string; // normalised label
  label: string;
  category: CategoryId;
  count: number;
  /** periods ("Q3 2025") it appeared in, oldest first */
  seen: string[];
};

export type CycleComparison = {
  years: number[]; // oldest first
  rows: CycleGridRow[];
  frequency: CategoryFrequency[];
  /** number of cycles considered */
  total: number;
};

/** Collapse issuer wording to a stable key so "Grocery Stores" and "grocery stores (excl. Walmart)" match. */
export function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(select|eligible|including|incl|excluding|excl|and|the|at|on)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function compareCycles(cycles: CardCycle[], slotKey = "rotating"): CycleComparison {
  const list = cycles.filter((c) => c.slot_key === slotKey).sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  const kind: PeriodKind = list[0]?.period_kind ?? "quarter";
  const years = [...new Set(list.map((c) => c.year))].sort((a, b) => a - b);
  const slots = kind === "quarter" ? [1, 2, 3, 4] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const find = (y: number, p: number) => list.find((c) => c.year === y && c.period === p);

  const rows: CycleGridRow[] = slots.map((p) => {
    const byYear: CycleGridRow["byYear"] = {};
    for (const y of years) {
      const cycle = find(y, p);
      if (!cycle) continue;
      const prev = find(y - 1, p);
      const prevKeys = new Set((prev?.categories ?? []).map((c) => normalizeLabel(c.label)));
      byYear[y] = { cycle, repeatedFromLastYear: cycle.categories.filter((c) => prevKeys.has(normalizeLabel(c.label))).map((c) => c.label) };
    }
    return { period: p, label: kind === "quarter" ? `Q${p}` : MONTHS[p - 1], byYear };
  });

  const freq = new Map<string, CategoryFrequency>();
  for (const c of list) {
    const seenThis = new Set<string>();
    for (const cat of c.categories) {
      const key = normalizeLabel(cat.label);
      if (!key || seenThis.has(key)) continue;
      seenThis.add(key);
      const f = freq.get(key) ?? { key, label: cat.label, category: cat.category, count: 0, seen: [] };
      f.count += 1;
      f.seen.push(cycleLabel(c));
      freq.set(key, f);
    }
  }
  const frequency = [...freq.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { years, rows, frequency, total: list.length };
}

// ---------------------------------------------------------------------------
// Presets used by the admin editor
// ---------------------------------------------------------------------------

export const CYCLE_PRESETS: CycleCategory[] = [
  { label: "Grocery stores", category: "grocery", place: "supermarkets" },
  { label: "Walmart", category: "grocery", place: "grocery" },
  { label: "Target", category: "grocery", place: "target" },
  { label: "Wholesale clubs", category: "grocery", place: "wholesale" },
  { label: "Restaurants", category: "dining", place: "any" },
  { label: "Gas stations", category: "fuel", place: "any" },
  { label: "EV charging", category: "fuel", place: "any" },
  { label: "Amazon.com", category: "online", place: "online" },
  { label: "PayPal", category: "online", place: "online" },
  { label: "Select streaming services", category: "online", place: "streaming" },
  { label: "Online shopping", category: "online", place: "online" },
  { label: "Drugstores", category: "pharmacy", place: "any" },
  { label: "Home improvement stores", category: "shopping", place: "home" },
  { label: "Department stores", category: "shopping", place: "department" },
  { label: "Fitness clubs & gym memberships", category: "entertainment", place: "any" },
  { label: "Live entertainment", category: "entertainment", place: "any" },
  { label: "Movie theaters", category: "entertainment", place: "any" },
  { label: "Chase Travel", category: "travel", place: "portal" },
  { label: "Travel", category: "travel", place: "any" },
  { label: "Public transit & commuting", category: "transit", place: "any" },
  { label: "Utilities", category: "utilities", place: "any" },
];
