// Transaction analysis (docs/23). Pure functions over row arrays (no DB, no Node APIs) so every piece is unit-testable.
// Conventions: purchases are amount > 0, refunds/payments amount < 0. Rewards are ESTIMATES with the limits of docs/10.
import { CATEGORIES, annualCap, genericFor, isConditionalBenefit, merchantById, rewardForPurchase, type CardWithBenefits, type CategoryId } from "./card-match";
import { normalizeDescription } from "./txn-categorize";

export type AnRow = {
  id: number;
  user_card_id: number;
  posted_on: string; // YYYY-MM-DD
  merchant: string;
  amount: number;
  category: string;
  merchant_id: string;
  labels: number[]; // label ids
};

export type AnCard = {
  user_card_id: number;
  name: string;
  /** effective annual fee in dollars */
  fee: number;
  active: boolean;
  rank: CardWithBenefits;
};

export type AnOffer = { user_card_id: number; amount: number; used: number; used_on: string };

export const MISSED_MIN = 0.25;
export const MISSED_TOP = 15;
export const LIST_CAP = 50;

export const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------- dates

export const dayNum = (d: string) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000);
export const fromDayNum = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Continuous list of YYYY-MM from `from` to `to` inclusive. */
export function monthsBetween(from: string, to: string): string[] {
  let y = +from.slice(0, 4), m = +from.slice(5, 7);
  const ey = +to.slice(0, 4), em = +to.slice(5, 7);
  const out: string[] = [];
  while ((y < ey || (y === ey && m <= em)) && out.length < 600) {
    out.push(`${y}-${pad2(m)}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** Default analysis range: the current month and the 11 before it (12 calendar months), up to today. */
export function defaultRange(today: string): { from: string; to: string } {
  let y = +today.slice(0, 4), m = +today.slice(5, 7) - 11;
  while (m < 1) { m += 12; y--; }
  return { from: `${y}-${pad2(m)}-01`, to: today };
}

export function weekdayOf(d: string): number {
  return new Date(`${d}T00:00:00Z`).getUTCDay(); // 0 = Sunday
}

// ---------------------------------------------------------------- merchants

/** Grouping key for a merchant: the normalised statement text, falling back to the lower-cased letters/digits. */
export function merchantKey(merchant: string): string {
  const n = normalizeDescription(merchant);
  return n || String(merchant || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() || "unknown";
}

// ---------------------------------------------------------------- rewards

export type MissedItem = { txn_id: number; posted_on: string; merchant: string; amount: number; used_card: string; used_rate: number; best_card: string; best_rate: number; missed: number };
export type RewardEstimate = {
  /** per input row, aligned by index: estimated reward in dollars on the card used (0 for refunds) */
  used: number[];
  /** per input row: dollars a better active card would have paid in addition (0 when < MISSED_MIN) */
  missed: number[];
  top: MissedItem[];
};

export function estimateRewards(rows: AnRow[], cards: AnCard[]): RewardEstimate {
  const byId = new Map(cards.map((c) => [c.user_card_id, c]));
  const active = cards.filter((c) => c.active);
  const cache = new Map<string, { usedEff: number; best: { name: string; eff: number } | null }>();
  const used: number[] = new Array(rows.length).fill(0);
  const missed: number[] = new Array(rows.length).fill(0);
  const items: MissedItem[] = [];
  rows.forEach((t, i) => {
    if (!(t.amount > 0)) return;
    const key = `${t.user_card_id}|${t.merchant_id}|${t.category}`;
    let c = cache.get(key);
    if (!c) {
      const cat = (CATEGORIES.some((x) => x.id === t.category) ? t.category : "other") as CategoryId;
      const merchant = merchantById(t.merchant_id) ?? genericFor(cat);
      const own = byId.get(t.user_card_id);
      const usedEff = own ? rewardForPurchase(own.rank, merchant, 100).effRate : 0;
      let best: { name: string; eff: number } | null = null;
      for (const a of active) {
        const eff = rewardForPurchase(a.rank, merchant, 100).effRate;
        if (!best || eff > best.eff) best = { name: a.name, eff };
      }
      c = { usedEff, best };
      cache.set(key, c);
    }
    used[i] = (t.amount * c.usedEff) / 100;
    if (c.best) {
      const diff = (t.amount * (c.best.eff - c.usedEff)) / 100;
      if (diff >= MISSED_MIN) {
        missed[i] = diff;
        items.push({
          txn_id: t.id, posted_on: t.posted_on, merchant: t.merchant, amount: r2(t.amount),
          used_card: byId.get(t.user_card_id)?.name ?? "Unknown card", used_rate: r2(c.usedEff),
          best_card: c.best.name, best_rate: r2(c.best.eff), missed: r2(diff),
        });
      }
    }
  });
  items.sort((a, b) => b.missed - a.missed || a.txn_id - b.txn_id);
  return { used, missed, top: items.slice(0, MISSED_TOP) };
}

// ---------------------------------------------------------------- basic aggregates

export type KeyedSpend = { key: string; name: string; spend: number; count: number; pct: number };

function finishKeyed(m: Map<string, { name: string; spend: number; count: number }>, total: number, cap = LIST_CAP): KeyedSpend[] {
  return [...m]
    .map(([key, v]) => ({ key, name: v.name, spend: r2(v.spend), count: v.count, pct: total > 0 ? r1((v.spend / total) * 100) : 0 }))
    .sort((a, b) => b.spend - a.spend || (a.key < b.key ? -1 : 1))
    .slice(0, cap);
}

export function spendByCategory(rows: AnRow[]): KeyedSpend[] {
  const total = rows.reduce((s, r) => (r.amount > 0 ? s + r.amount : s), 0);
  const m = new Map<string, { name: string; spend: number; count: number }>();
  for (const r of rows) {
    if (!(r.amount > 0)) continue;
    const cat = CATEGORIES.some((x) => x.id === r.category) ? r.category : "other";
    const e = m.get(cat) ?? { name: CATEGORIES.find((x) => x.id === cat)?.label ?? cat, spend: 0, count: 0 };
    e.spend += r.amount; e.count++;
    m.set(cat, e);
  }
  return finishKeyed(m, total);
}

export function spendByCard(rows: AnRow[], cards: AnCard[]): KeyedSpend[] {
  const total = rows.reduce((s, r) => (r.amount > 0 ? s + r.amount : s), 0);
  const names = new Map(cards.map((c) => [c.user_card_id, c.name]));
  const m = new Map<string, { name: string; spend: number; count: number }>();
  for (const r of rows) {
    if (!(r.amount > 0)) continue;
    const k = String(r.user_card_id);
    const e = m.get(k) ?? { name: names.get(r.user_card_id) ?? "Unknown card", spend: 0, count: 0 };
    e.spend += r.amount; e.count++;
    m.set(k, e);
  }
  return finishKeyed(m, total);
}

/** A purchase with several labels counts once for each of them (so the shares can add up to more than 100 %). Unlabelled spend is key "none". */
export function spendByLabel(rows: AnRow[], labels: { id: number; name: string }[]): KeyedSpend[] {
  const total = rows.reduce((s, r) => (r.amount > 0 ? s + r.amount : s), 0);
  const names = new Map(labels.map((l) => [l.id, l.name]));
  const m = new Map<string, { name: string; spend: number; count: number }>();
  const add = (k: string, name: string, amt: number) => {
    const e = m.get(k) ?? { name, spend: 0, count: 0 };
    e.spend += amt; e.count++;
    m.set(k, e);
  };
  for (const r of rows) {
    if (!(r.amount > 0)) continue;
    const known = r.labels.filter((id) => names.has(id));
    if (!known.length) add("none", "No label", r.amount);
    else for (const id of known) add(String(id), names.get(id)!, r.amount);
  }
  return finishKeyed(m, total);
}

export type MonthPoint = { month: string; spend: number; rewards_est: number };

/** Continuous months from..to, zero-filled. `used` is the per-row estimate aligned with `rows`. */
export function monthlySeries(rows: AnRow[], used: number[], from: string, to: string): MonthPoint[] {
  const months = monthsBetween(from, to);
  const idx = new Map(months.map((m, i) => [m, i]));
  const spend = new Array(months.length).fill(0);
  const rew = new Array(months.length).fill(0);
  rows.forEach((r, i) => {
    if (!(r.amount > 0)) return;
    const k = idx.get(r.posted_on.slice(0, 7));
    if (k === undefined) return;
    spend[k] += r.amount;
    rew[k] += used[i] ?? 0;
  });
  return months.map((month, i) => ({ month, spend: r2(spend[i]), rewards_est: r2(rew[i]) }));
}

export type MonthlyByCategory = { categories: string[]; months: { month: string; spend: Record<string, number> }[] };

/** Top `n` categories by spend (never counting "other" itself) plus one "other" bucket that also takes every remaining category. */
export function monthlyByCategory(rows: AnRow[], from: string, to: string, n = 6): MonthlyByCategory {
  const months = monthsBetween(from, to);
  const tot = new Map<string, number>();
  for (const r of rows) if (r.amount > 0) tot.set(r.category, (tot.get(r.category) ?? 0) + r.amount);
  const top = [...tot].filter(([c]) => c !== "other").sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([c]) => c);
  const topSet = new Set(top);
  const categories = [...top, "other"];
  const grid = new Map<string, Record<string, number>>(months.map((m) => [m, Object.fromEntries(categories.map((c) => [c, 0]))]));
  for (const r of rows) {
    if (!(r.amount > 0)) continue;
    const g = grid.get(r.posted_on.slice(0, 7));
    if (!g) continue;
    g[topSet.has(r.category) ? r.category : "other"] += r.amount;
  }
  return { categories, months: months.map((month) => ({ month, spend: Object.fromEntries(categories.map((c) => [c, r2(grid.get(month)![c])])) })) };
}

export type MerchantStat = { merchant: string; name: string; spend: number; count: number; avg: number; last: string };

export function topMerchants(rows: AnRow[], n = 15): MerchantStat[] {
  const m = new Map<string, { name: string; spend: number; count: number; last: string }>();
  for (const r of rows) {
    if (!(r.amount > 0)) continue;
    const k = merchantKey(r.merchant);
    const e = m.get(k) ?? { name: r.merchant, spend: 0, count: 0, last: "" };
    e.spend += r.amount; e.count++;
    if (r.posted_on >= e.last) { e.last = r.posted_on; e.name = r.merchant; }
    m.set(k, e);
  }
  return [...m]
    .map(([merchant, v]) => ({ merchant, name: v.name, spend: r2(v.spend), count: v.count, avg: r2(v.spend / v.count), last: v.last }))
    .sort((a, b) => b.spend - a.spend || (a.merchant < b.merchant ? -1 : 1))
    .slice(0, n);
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function spendByWeekday(rows: AnRow[]): { weekday: number; name: string; spend: number; count: number }[] {
  const spend = new Array(7).fill(0), count = new Array(7).fill(0);
  for (const r of rows) {
    if (!(r.amount > 0)) continue;
    const d = weekdayOf(r.posted_on);
    spend[d] += r.amount; count[d]++;
  }
  return WEEKDAYS.map((name, weekday) => ({ weekday, name, spend: r2(spend[weekday]), count: count[weekday] }));
}

export const SIZE_BUCKETS: { key: string; label: string; min: number; max: number }[] = [
  { key: "lt10", label: "Under $10", min: 0, max: 10 },
  { key: "10_50", label: "$10 to $50", min: 10, max: 50 },
  { key: "50_200", label: "$50 to $200", min: 50, max: 200 },
  { key: "gte200", label: "$200 and over", min: 200, max: Infinity },
];

/** Purchases only; lower bound inclusive, upper bound exclusive. */
export function sizeBuckets(rows: AnRow[]): { key: string; label: string; count: number; spend: number }[] {
  const out = SIZE_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: 0, spend: 0 }));
  for (const r of rows) {
    if (!(r.amount > 0)) continue;
    const i = SIZE_BUCKETS.findIndex((b) => r.amount >= b.min && r.amount < b.max);
    if (i >= 0) { out[i].count++; out[i].spend += r.amount; }
  }
  return out.map((b) => ({ ...b, spend: r2(b.spend) }));
}

// ---------------------------------------------------------------- recurring (subscriptions)

export type Recurring = {
  merchant: string;
  name: string;
  cadence: "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly";
  cadence_days: number;
  avg_amount: number;
  count: number;
  last: string;
  next_expected: string;
  annual_cost: number;
  /** share of the gaps between charges that fit the cadence (0..1) */
  confidence: number;
};

const CADENCES: { days: number; name: Recurring["cadence"] }[] = [
  { days: 7, name: "weekly" }, { days: 14, name: "biweekly" }, { days: 30, name: "monthly" }, { days: 90, name: "quarterly" }, { days: 365, name: "yearly" },
];
const GAP_TOL = 0.2; // spacing tolerance
const AMOUNT_TOL = 0.1; // amounts of one subscription stay within 10 %
const GAP_SHARE = 0.8; // at least this share of the gaps must fit the cadence or a whole multiple of it

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

/**
 * Merchants with >= 3 charges of about the same amount (within 10 % of the cluster's smallest charge) at a regular
 * 7/14/30/90/365-day spacing (+-20 %). Detected from the data, not certain.
 */
export function detectRecurring(rows: AnRow[]): Recurring[] {
  const byMerchant = new Map<string, AnRow[]>();
  for (const r of rows) {
    if (!(r.amount > 0)) continue;
    const k = merchantKey(r.merchant);
    const a = byMerchant.get(k);
    if (a) a.push(r); else byMerchant.set(k, [r]);
  }
  const out: Recurring[] = [];
  for (const [mk, list] of byMerchant) {
    if (list.length < 3) continue;
    // amount clusters: sorted by amount, a cluster takes charges up to 110 % of its smallest
    const byAmount = [...list].sort((a, b) => a.amount - b.amount);
    const clusters: AnRow[][] = [];
    for (const r of byAmount) {
      const c = clusters[clusters.length - 1];
      if (c && r.amount <= c[0].amount * (1 + AMOUNT_TOL)) c.push(r); else clusters.push([r]);
    }
    for (const c of clusters) {
      if (c.length < 3) continue;
      // one charge per day
      const byDay = new Map<number, AnRow>();
      for (const r of c) byDay.set(dayNum(r.posted_on), r);
      const days = [...byDay.keys()].sort((a, b) => a - b);
      if (days.length < 3) continue;
      const gaps = days.slice(1).map((d, i) => d - days[i]);
      const g = median(gaps);
      const cad = CADENCES.find((x) => Math.abs(g - x.days) <= GAP_TOL * x.days);
      if (!cad) continue;
      // a gap fits when it is 1, 2 or 3 cadences long (a skipped charge is tolerated); at least two gaps must be exactly one cadence
      const fits = gaps.filter((x) => [1, 2, 3].some((k) => Math.abs(x - k * cad.days) <= GAP_TOL * cad.days));
      const single = gaps.filter((x) => Math.abs(x - cad.days) <= GAP_TOL * cad.days).length;
      const fit = fits.length / gaps.length;
      if (fit < GAP_SHARE || single < 2) continue;
      const last = byDay.get(days[days.length - 1])!;
      const avg = [...byDay.values()].reduce((s, r) => s + r.amount, 0) / byDay.size;
      out.push({
        merchant: mk, name: last.merchant, cadence: cad.name, cadence_days: cad.days, avg_amount: r2(avg), count: byDay.size,
        last: last.posted_on, next_expected: fromDayNum(days[days.length - 1] + cad.days),
        annual_cost: r2((avg * 365) / cad.days), confidence: r2(fit),
      });
    }
  }
  return out.sort((a, b) => b.annual_cost - a.annual_cost || (a.merchant < b.merchant ? -1 : 1)).slice(0, LIST_CAP);
}

// ---------------------------------------------------------------- anomalies

export type Anomaly = {
  kind: "large" | "duplicate";
  txn_id: number;
  posted_on: string;
  merchant: string;
  amount: number;
  user_card_id: number;
  detail: string;
  /** large: the merchant's median charge; duplicate: the earlier charge */
  median?: number;
  other_txn_id?: number;
};

export const LARGE_MIN = 100;
export const LARGE_FACTOR = 3;
export const DUP_DAYS = 3;

export function detectAnomalies(rows: AnRow[]): Anomaly[] {
  const out: Anomaly[] = [];
  const purchases = rows.filter((r) => r.amount > 0);
  // large: >= 3x the merchant's median (the merchant needs >= 3 charges so that the median means something) and >= $100
  const byMerchant = new Map<string, AnRow[]>();
  for (const r of purchases) {
    const k = merchantKey(r.merchant);
    const a = byMerchant.get(k);
    if (a) a.push(r); else byMerchant.set(k, [r]);
  }
  for (const list of byMerchant.values()) {
    if (list.length < 3) continue;
    const med = median(list.map((r) => r.amount));
    for (const r of list) {
      if (r.amount >= LARGE_MIN && r.amount >= LARGE_FACTOR * med) {
        out.push({ kind: "large", txn_id: r.id, posted_on: r.posted_on, merchant: r.merchant, amount: r2(r.amount), user_card_id: r.user_card_id, median: r2(med), detail: `${(r.amount / med).toFixed(1)}x this merchant's usual charge of ${r2(med).toFixed(2)}` });
      }
    }
  }
  // possible duplicates: same card, same merchant, same amount, within 3 days
  const groups = new Map<string, AnRow[]>();
  for (const r of purchases) {
    const k = `${r.user_card_id}|${merchantKey(r.merchant)}|${Math.round(r.amount * 100)}`;
    const a = groups.get(k);
    if (a) a.push(r); else groups.set(k, [r]);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => (a.posted_on < b.posted_on ? -1 : a.posted_on > b.posted_on ? 1 : a.id - b.id));
    for (let i = 1; i < list.length; i++) {
      const gap = dayNum(list[i].posted_on) - dayNum(list[i - 1].posted_on);
      if (gap <= DUP_DAYS) {
        out.push({ kind: "duplicate", txn_id: list[i].id, posted_on: list[i].posted_on, merchant: list[i].merchant, amount: r2(list[i].amount), user_card_id: list[i].user_card_id, other_txn_id: list[i - 1].id, detail: `Same merchant and amount ${gap === 0 ? "on the same day" : `${gap} day${gap === 1 ? "" : "s"} earlier`}: possible duplicate` });
      }
    }
  }
  return out.sort((a, b) => (a.posted_on < b.posted_on ? 1 : a.posted_on > b.posted_on ? -1 : b.txn_id - a.txn_id)).slice(0, LIST_CAP);
}

// ---------------------------------------------------------------- spending caps

const CAP_UNIT_RE = /\$\s?[\d,]+(?:\.\d+)?\s*(?:\/|per\s+|each\s+|a\s+)\s*(yr|year|qtr|quarter|mo|month|billing cycle|cycle)/i;

/** Cap window of a benefit cap text ("up to $1,500/qtr"): per-window dollars (via annualCap) and the window unit. null = no parseable cap. */
export function capWindow(cap: string): { per: "month" | "quarter" | "year"; amount: number } | null {
  const annual = annualCap(cap);
  if (annual === null) return null;
  const m = CAP_UNIT_RE.exec(cap || "");
  if (!m) return null;
  const u = m[1].toLowerCase();
  const per = u.startsWith("y") ? "year" : u.startsWith("q") ? "quarter" : "month";
  const mult = per === "year" ? 1 : per === "quarter" ? 4 : 12;
  return { per, amount: annual / mult };
}

/** Calendar window containing `today`. */
export function windowFor(per: "month" | "quarter" | "year", today: string): { start: string; end: string } {
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  const lastDay = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  if (per === "year") return { start: `${y}-01-01`, end: `${y}-12-31` };
  if (per === "month") return { start: `${y}-${pad2(m)}-01`, end: `${y}-${pad2(m)}-${pad2(lastDay(y, m))}` };
  const q0 = Math.floor((m - 1) / 3) * 3 + 1;
  return { start: `${y}-${pad2(q0)}-01`, end: `${y}-${pad2(q0 + 2)}-${pad2(lastDay(y, q0 + 2))}` };
}

export type CapUsage = {
  user_card_id: number;
  card: string;
  benefit_id: number;
  category: string;
  merchant_place: string;
  rate: number;
  reward_type: string;
  cap_text: string;
  per: "month" | "quarter" | "year";
  window_start: string;
  window_end: string;
  cap: number;
  used: number;
  remaining: number;
  pct: number;
  text: string;
};

/**
 * For each active card benefit with a parseable cap (annualCap) that is not a rotating / top-category offer: the spend that earned
 * that benefit (it was the best benefit for the purchase) in the CURRENT calendar window (month, quarter or year; "billing cycle"
 * is approximated by the calendar month) against the cap.
 */
export function capUsage(cards: AnCard[], rows: AnRow[], today: string): CapUsage[] {
  const out: CapUsage[] = [];
  for (const c of cards) {
    if (!c.active) continue;
    const mine = rows.filter((r) => r.user_card_id === c.user_card_id && r.amount > 0);
    const winner = new Map<string, number | null>(); // merchant|category -> winning benefit id
    const winnerOf = (r: AnRow): number | null => {
      const k = `${r.merchant_id}|${r.category}`;
      if (winner.has(k)) return winner.get(k)!;
      const cat = (CATEGORIES.some((x) => x.id === r.category) ? r.category : "other") as CategoryId;
      const merchant = merchantById(r.merchant_id) ?? genericFor(cat);
      const id = rewardForPurchase(c.rank, merchant, 100).benefit?.benefit.id ?? null;
      winner.set(k, id);
      return id;
    };
    for (const b of c.rank.benefits) {
      const w = capWindow(b.cap);
      if (!w || isConditionalBenefit(b)) continue;
      const win = windowFor(w.per, today);
      let used = 0;
      for (const r of mine) {
        if (r.posted_on < win.start || r.posted_on > win.end) continue;
        if (winnerOf(r) === b.id) used += r.amount;
      }
      const rate = Number(b.reward_rate) || 0;
      const perLabel = w.per === "year" ? "year" : w.per;
      out.push({
        user_card_id: c.user_card_id, card: c.name, benefit_id: b.id, category: b.category, merchant_place: b.merchant_place, rate, reward_type: b.reward_type,
        cap_text: b.cap, per: w.per, window_start: win.start, window_end: win.end, cap: r2(w.amount), used: r2(used), remaining: r2(Math.max(0, w.amount - used)),
        pct: w.amount > 0 ? r1(Math.min(999, (used / w.amount) * 100)) : 0,
        text: `${rate}${b.reward_type === "cashback" ? "%" : "x"} ${b.category} $${Math.round(w.amount).toLocaleString("en-US")}/${perLabel}: $${Math.round(used).toLocaleString("en-US")} used`,
      });
    }
  }
  return out.sort((a, b) => b.pct - a.pct).slice(0, LIST_CAP);
}

// ---------------------------------------------------------------- fees vs rewards

export type FeeVsRewards = {
  user_card_id: number;
  card: string;
  annual_fee: number;
  /** estimated rewards on this card inside the range */
  rewards_in_range: number;
  /** annualised: x 365 / days in range */
  rewards_annual: number;
  credits_used_annual: number;
  /** (rewards + credits) / fee */
  ratio: number;
  verdict: string;
};

export function feesVsRewards(cards: AnCard[], rows: AnRow[], used: number[], offers: AnOffer[], from: string, to: string): FeeVsRewards[] {
  const days = Math.max(1, dayNum(to) - dayNum(from) + 1);
  const factor = 365 / days;
  const rew = new Map<number, number>();
  rows.forEach((r, i) => { if (r.amount > 0) rew.set(r.user_card_id, (rew.get(r.user_card_id) ?? 0) + (used[i] ?? 0)); });
  const cred = new Map<number, number>();
  for (const o of offers) {
    if (!o.used || !(o.amount > 0)) continue;
    if (o.used_on && (o.used_on < from || o.used_on > to)) continue;
    cred.set(o.user_card_id, (cred.get(o.user_card_id) ?? 0) + o.amount);
  }
  const out: FeeVsRewards[] = [];
  for (const c of cards) {
    if (!(c.fee > 0)) continue;
    const inRange = rew.get(c.user_card_id) ?? 0;
    const annual = inRange * factor;
    const credits = (cred.get(c.user_card_id) ?? 0) * factor;
    const ratio = (annual + credits) / c.fee;
    out.push({
      user_card_id: c.user_card_id, card: c.name, annual_fee: r2(c.fee), rewards_in_range: r2(inRange), rewards_annual: r2(annual), credits_used_annual: r2(credits),
      ratio: r2(ratio), verdict: `earning ${ratio.toFixed(1)}x its fee (about $${Math.round(annual)} rewards + $${Math.round(credits)} credits a year vs $${Math.round(c.fee)} fee)`,
    });
  }
  return out.sort((a, b) => a.ratio - b.ratio).slice(0, LIST_CAP);
}

// ---------------------------------------------------------------- assembly

export type Totals = { spend: number; refunds: number; net: number; txn_count: number; purchase_count: number; avg_per_month: number; est_rewards: number; realised_rate: number; missed: number; potential: number };

export function computeTotals(rows: AnRow[], est: RewardEstimate, months: number): Totals {
  let spend = 0, refunds = 0, purchases = 0, rew = 0, missed = 0;
  rows.forEach((r, i) => {
    if (r.amount > 0) { spend += r.amount; purchases++; rew += est.used[i] ?? 0; missed += est.missed[i] ?? 0; }
    else refunds += -r.amount;
  });
  return {
    spend: r2(spend), refunds: r2(refunds), net: r2(spend - refunds), txn_count: rows.length, purchase_count: purchases,
    avg_per_month: r2(spend / Math.max(1, months)), est_rewards: r2(rew), realised_rate: spend > 0 ? r2((rew / spend) * 100) : 0,
    missed: r2(missed), potential: r2(rew + missed),
  };
}

export type Analysis = {
  range: { from: string; to: string; months: number };
  rows_analysed: number;
  rows_in_range: number;
  truncated: boolean;
  totals: Totals;
  monthly: MonthPoint[];
  monthly_by_category: MonthlyByCategory;
  by_category: KeyedSpend[];
  by_card: KeyedSpend[];
  by_label: KeyedSpend[];
  top_merchants: MerchantStat[];
  recurring: Recurring[];
  cap_usage: CapUsage[];
  weekday: ReturnType<typeof spendByWeekday>;
  size_buckets: ReturnType<typeof sizeBuckets>;
  anomalies: Anomaly[];
  fees_vs_rewards: FeeVsRewards[];
  missed_top: MissedItem[];
  review_queue: number;
};

export function buildAnalysis(a: {
  rows: AnRow[];
  rowsInRange: number;
  cards: AnCard[];
  labels: { id: number; name: string }[];
  offers: AnOffer[];
  /** rows of the current cap windows (may lie outside the range) */
  capRows: AnRow[];
  from: string;
  to: string;
  today: string;
  reviewQueue: number;
}): Analysis {
  const est = estimateRewards(a.rows, a.cards);
  const months = monthsBetween(a.from, a.to).length;
  return {
    range: { from: a.from, to: a.to, months },
    rows_analysed: a.rows.length,
    rows_in_range: a.rowsInRange,
    truncated: a.rowsInRange > a.rows.length,
    totals: computeTotals(a.rows, est, months),
    monthly: monthlySeries(a.rows, est.used, a.from, a.to),
    monthly_by_category: monthlyByCategory(a.rows, a.from, a.to),
    by_category: spendByCategory(a.rows),
    by_card: spendByCard(a.rows, a.cards),
    by_label: spendByLabel(a.rows, a.labels),
    top_merchants: topMerchants(a.rows),
    recurring: detectRecurring(a.rows),
    cap_usage: capUsage(a.cards, a.capRows, a.today),
    weekday: spendByWeekday(a.rows),
    size_buckets: sizeBuckets(a.rows),
    anomalies: detectAnomalies(a.rows),
    fees_vs_rewards: feesVsRewards(a.cards, a.rows, est.used, a.offers, a.from, a.to),
    missed_top: est.top,
    review_queue: a.reviewQueue,
  };
}
