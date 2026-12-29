// Investments and recurring investments: pure, client-safe logic (no DB, no DOM).
//
// Money model, per holding:
//   buy       money the holder put in
//   sell      money taken out
//   dividend  income paid out to the holder (record a reinvested dividend as a dividend AND a buy)
//   fee       a cost paid on top
//   gain      = value + sells + dividends - buys - fees
// Nothing here fetches market prices: `value` is what the holder last typed, dated `value_as_of`.

export const INVEST_KINDS = ["stock", "etf", "mutual_fund", "bond", "retirement", "crypto", "cash", "real_estate", "other"] as const;
export type InvestKind = (typeof INVEST_KINDS)[number];
export const KIND_LABELS: Record<InvestKind, string> = {
  stock: "Stocks", etf: "ETFs", mutual_fund: "Mutual funds", bond: "Bonds", retirement: "Retirement (401k / IRA)",
  crypto: "Crypto", cash: "Savings / CDs", real_estate: "Real estate", other: "Other",
};
export const FLOW_TYPES = ["buy", "sell", "dividend", "fee"] as const;
export type FlowType = (typeof FLOW_TYPES)[number];
export const FREQUENCIES = ["weekly", "biweekly", "monthly", "quarterly", "yearly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export type Holding = { id: number; name: string; kind: InvestKind; account: string; symbol: string; value: number | null; value_as_of: string };
export type Flow = { id: number; investment_id: number; date: string; type: FlowType; amount: number; note: string; plan_id: number | null; plan_date: string };
export type Plan = { id: number; investment_id: number; amount: number; frequency: Frequency; start_date: string; end_date: string; active: boolean };

/** Annualised returns over very short spans are noise, so none is shown below this. */
export const MIN_RETURN_DAYS = 90;
const DAY = 86_400_000;

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}
const toMs = (s: string) => Date.parse(`${s}T00:00:00Z`);
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY);
const cents = (n: number) => Math.round(n * 100) / 100;

/** The k-th date of a schedule (k = 0 is the start). Month steps keep the start day, clamped to the month's length. */
export function occurrence(start: string, frequency: Frequency, k: number): string {
  if (frequency === "weekly" || frequency === "biweekly") {
    return new Date(toMs(start) + k * (frequency === "weekly" ? 7 : 14) * DAY).toISOString().slice(0, 10);
  }
  const step = frequency === "monthly" ? 1 : frequency === "quarterly" ? 3 : 12;
  const [y, m, d] = start.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + k * step, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

/** Schedule dates from `from` to `to`, both inclusive, respecting the plan's end date. */
export function planDates(plan: Plan, from: string, to: string, max = 1000): string[] {
  const out: string[] = [];
  const stop = plan.end_date && plan.end_date < to ? plan.end_date : to;
  for (let k = 0; k < 6000 && out.length < max; k++) {
    const d = occurrence(plan.start_date, plan.frequency, k);
    if (d > stop) break;
    if (d >= from) out.push(d);
  }
  return out;
}

/** Past or today's scheduled dates that have no recorded flow. The app never records money by itself. */
export function dueDates(plan: Plan, flows: Flow[], today: string): string[] {
  if (!plan.active) return [];
  const done = new Set(flows.filter((f) => f.plan_id === plan.id).map((f) => f.plan_date));
  return planDates(plan, plan.start_date, today).filter((d) => !done.has(d));
}

export function nextDate(plan: Plan, today: string): string | null {
  if (!plan.active) return null;
  for (let k = 0; k < 6000; k++) {
    const d = occurrence(plan.start_date, plan.frequency, k);
    if (plan.end_date && d > plan.end_date) return null;
    if (d > today) return d;
  }
  return null;
}

const PER_YEAR: Record<Frequency, number> = { weekly: 52, biweekly: 26, monthly: 12, quarterly: 4, yearly: 1 };

/** Average monthly amount of the plans that are still running on `today`. */
export function monthlyCommitment(plans: Plan[], today: string): number {
  return cents(plans.filter((p) => p.active && (!p.end_date || p.end_date >= today)).reduce((s, p) => s + (p.amount * PER_YEAR[p.frequency]) / 12, 0));
}

export type DatedAmount = { date: string; amount: number };

/**
 * Money-weighted annual return (XIRR): the rate r with sum(amount / (1+r)^(days/365)) = 0.
 * Negative = money in, positive = money out or current value. null when undefined.
 */
export function xirr(items: DatedAmount[]): number | null {
  if (!items.some((i) => i.amount < 0) || !items.some((i) => i.amount > 0)) return null;
  const t0 = items.reduce((m, i) => (i.date < m ? i.date : m), items[0].date);
  const npv = (r: number) => items.reduce((s, i) => s + i.amount / Math.pow(1 + r, daysBetween(t0, i.date) / 365), 0);
  let lo = -0.9999, hi = 100;
  let flo = npv(lo);
  if (!Number.isFinite(flo) || flo * npv(hi) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const f = npv(mid);
    if (f * flo > 0) { lo = mid; flo = f; } else hi = mid;
  }
  return (lo + hi) / 2;
}

export type Position = {
  invested: number; withdrawn: number; dividends: number; fees: number;
  /** null until the holder enters a value */
  value: number | null;
  /** true when buys or sells after value_as_of were added on top of the typed value */
  estimated: boolean;
  gain: number | null;
  /** gain / invested */
  gainPct: number | null;
  /** annualised, money-weighted, measured up to value_as_of */
  annualReturn: number | null;
};

export function position(h: Holding, flows: Flow[]): Position {
  const own = flows.filter((f) => f.investment_id === h.id);
  const sum = (list: Flow[], t: FlowType) => list.reduce((s, f) => (f.type === t ? s + f.amount : s), 0);
  const invested = cents(sum(own, "buy")), withdrawn = cents(sum(own, "sell")), dividends = cents(sum(own, "dividend")), fees = cents(sum(own, "fee"));
  const base: Position = { invested, withdrawn, dividends, fees, value: null, estimated: false, gain: null, gainPct: null, annualReturn: null };
  if (h.value === null || !h.value_as_of) return base;

  const later = own.filter((f) => f.date > h.value_as_of);
  const moved = sum(later, "buy") - sum(later, "sell");
  const value = cents(Math.max(0, h.value + moved));
  // without any recorded purchase the cost is unknown, so the whole value must not be called a gain
  const gain = invested > 0 ? cents(value + withdrawn + dividends - invested - fees) : null;

  const upTo = own.filter((f) => f.date <= h.value_as_of);
  let annualReturn: number | null = null;
  const first = upTo.filter((f) => f.type === "buy").reduce((m, f) => (!m || f.date < m ? f.date : m), "");
  if (first && daysBetween(first, h.value_as_of) >= MIN_RETURN_DAYS) {
    annualReturn = xirr([
      ...upTo.map((f) => ({ date: f.date, amount: f.type === "buy" || f.type === "fee" ? -f.amount : f.amount })),
      { date: h.value_as_of, amount: h.value },
    ]);
  }
  return { ...base, value, estimated: later.some((f) => f.type === "buy" || f.type === "sell"), gain, gainPct: gain === null ? null : gain / invested, annualReturn };
}

export type Portfolio = {
  /** sum over holdings that have a value */
  value: number; gain: number; gainPct: number | null;
  invested: number; withdrawn: number; dividends: number; fees: number;
  /** holdings left out of value and gain because no value was entered */
  unvalued: number;
  /** valued holdings with no recorded purchase: counted in value, left out of gain */
  noCost: number;
  allocation: { kind: InvestKind; value: number; share: number }[];
};

export function portfolio(holdings: Holding[], flows: Flow[]): Portfolio {
  const p: Portfolio = { value: 0, gain: 0, gainPct: null, invested: 0, withdrawn: 0, dividends: 0, fees: 0, unvalued: 0, noCost: 0, allocation: [] };
  const byKind = new Map<InvestKind, number>();
  let valuedInvested = 0;
  for (const h of holdings) {
    const x = position(h, flows);
    p.invested += x.invested; p.withdrawn += x.withdrawn; p.dividends += x.dividends; p.fees += x.fees;
    if (x.value === null) { p.unvalued++; continue; }
    p.value += x.value;
    if (x.gain === null) p.noCost++;
    else { p.gain += x.gain; valuedInvested += x.invested; }
    byKind.set(h.kind, (byKind.get(h.kind) ?? 0) + x.value);
  }
  p.gainPct = valuedInvested > 0 ? p.gain / valuedInvested : null;
  for (const k of ["value", "gain", "invested", "withdrawn", "dividends", "fees"] as const) p[k] = cents(p[k]);
  p.allocation = [...byKind].filter(([, v]) => v > 0).map(([kind, v]) => ({ kind, value: cents(v), share: p.value > 0 ? v / p.value : 0 })).sort((a, b) => b.value - a.value);
  return p;
}

/** Buys and sells per calendar month ("YYYY-MM"), for the `months` months ending with today's. */
export function monthlyFlows(flows: Flow[], today: string, months = 12): { month: string; bought: number; sold: number }[] {
  const [y, m] = today.split("-").map(Number);
  const out = Array.from({ length: months }, (_, i) => ({ month: new Date(Date.UTC(y, m - 1 - (months - 1 - i), 1)).toISOString().slice(0, 7), bought: 0, sold: 0 }));
  const at = new Map(out.map((o) => [o.month, o]));
  for (const f of flows) {
    const o = at.get(f.date.slice(0, 7));
    if (!o || f.date > today) continue;
    if (f.type === "buy") o.bought = cents(o.bought + f.amount);
    if (f.type === "sell") o.sold = cents(o.sold + f.amount);
  }
  return out;
}

/**
 * What-if only. Value after each year starting at `start`, adding `monthly` at the end of every month,
 * growing at an effective annual rate the holder chooses. Not a forecast.
 */
export function projection(start: number, monthly: number, annualRate: number, years: number): { year: number; contributed: number; value: number }[] {
  const r = Math.pow(1 + annualRate, 1 / 12) - 1;
  let v = start, paid = start;
  const out = [{ year: 0, contributed: cents(paid), value: cents(v) }];
  for (let y = 1; y <= years; y++) {
    for (let i = 0; i < 12; i++) { v = v * (1 + r) + monthly; paid += monthly; }
    out.push({ year: y, contributed: cents(paid), value: cents(v) });
  }
  return out;
}
