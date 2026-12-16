// Compare cards: pure helpers for /cards/compare (2-3 catalog cards side by side).
// No I/O: the page feeds in catalog cards (GET /api/cards) and extras (GET /api/extras?card_id=).
import {
  CATEGORIES, formatRate, genericFor, pointValueCents, rankCards, rewardLabel,
  type CardWithBenefits, type CategoryId,
} from "./card-match";
import { effectiveSignupExpiry, hasActiveSignup } from "./signup-bonus";

export const MIN_COMPARE = 2;
export const MAX_COMPARE = 3;

export type ParsedIds = {
  /** valid, unique positive ids in the order given, at most MAX_COMPARE */
  ids: number[];
  /** pieces of the input that are not a positive whole number (shown to the user) */
  invalid: string[];
  /** more valid ids were given than MAX_COMPARE */
  truncated: boolean;
};

/** `?ids=3,7,12` -> validated ids. Accepts a string or an array (repeated ?ids=). Never throws. */
export function parseCompareIds(raw: string | string[] | undefined | null): ParsedIds {
  const text = Array.isArray(raw) ? raw.join(",") : raw ?? "";
  const seen = new Set<number>();
  const ids: number[] = [];
  const invalid: string[] = [];
  let truncated = false;
  for (const part of text.split(",")) {
    const p = part.trim();
    if (!p) continue;
    if (!/^\d{1,9}$/.test(p) || Number(p) <= 0) {
      invalid.push(p.slice(0, 20));
      continue;
    }
    const n = Number(p);
    if (seen.has(n)) continue;
    seen.add(n);
    if (ids.length >= MAX_COMPARE) truncated = true;
    else ids.push(n);
  }
  return { ids, invalid, truncated };
}

export function compareHref(ids: number[]): string {
  return `/cards/compare?ids=${ids.join(",")}`;
}

/**
 * Which entries are best. `max`: highest wins, `min`: lowest wins. `null` = no value (never best).
 * Nothing is flagged when fewer than two cards have a value (nothing to compare) or when every value is
 * equal (a tie says nothing). Ties between some cards flag all of the tied winners.
 */
export function bestFlags(values: (number | null)[], dir: "max" | "min"): boolean[] {
  const present = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const none = values.map(() => false);
  if (present.length < 2) return none;
  const best = dir === "max" ? Math.max(...present) : Math.min(...present);
  const worst = dir === "max" ? Math.min(...present) : Math.max(...present);
  if (Math.abs(best - worst) < 1e-9) return none;
  return values.map((v) => v !== null && Number.isFinite(v) && Math.abs(v - best) < 1e-9);
}

export type CategoryCell = {
  /** printed rate, e.g. "5%" or "3x" */
  text: string;
  /** cents-per-point converted rate, 0 when none */
  effRate: number;
  /** "cash back" | "points" | "miles" */
  label: string;
  /** extra line: "≈ 3.6% value" for points, or the cap text */
  sub: string;
};

/** Best non-conditional rate of one card in a category (same engine as the finder, "rate" order). */
export function categoryCell(c: CardWithBenefits, cat: CategoryId): CategoryCell | null {
  const r = rankCards([c], genericFor(cat), { monthlySpend: 400, includeConditional: false, sort: "rate" })[0];
  if (!r) return null;
  const printed = formatRate(r.rate, r.rewardType);
  const approx = Math.abs(r.effRate - r.rate) > 0.05 ? `≈ ${(Math.round(r.effRate * 10) / 10).toString()}% value` : "";
  // a flat "everything else" rate has no cap worth showing (the catalog sometimes stores a niche cap on it)
  const sub = [approx, r.best.baseline ? "" : r.best.benefit.cap].filter(Boolean).join(" · ");
  return { text: printed, effRate: r.effRate, label: rewardLabel(r.rewardType), sub };
}

export type CategoryRow = { id: CategoryId; label: string; cells: (CategoryCell | null)[]; best: boolean[] };

export function categoryRows(cards: CardWithBenefits[]): CategoryRow[] {
  return CATEGORIES.map((cat) => {
    const cells = cards.map((c) => categoryCell(c, cat.id));
    return { id: cat.id, label: cat.label, cells, best: bestFlags(cells.map((x) => (x ? x.effRate : null)), "max") };
  });
}

export type SignupInfo = {
  active: boolean;
  text: string;
  /** end date YYYY-MM-DD ("" when none) and whether it is our assumption */
  ends: string;
  assumed: boolean;
  /** "Spend $4,000 in 90 days" or "" */
  requirement: string;
  /** rough dollar value of the reward (cash, or points at the typical program value), null when unknown */
  valueUsd: number | null;
};

export function signupInfo(card: CardWithBenefits["card"], today?: string): SignupInfo {
  const active = hasActiveSignup(card, today);
  if (!active) return { active: false, text: "", ends: "", assumed: false, requirement: "", valueUsd: null };
  const e = effectiveSignupExpiry(card, today);
  const spend = Number(card.signup_spend) || 0;
  const days = Number(card.signup_days) || 0;
  const amount = Number(card.signup_amount) || 0;
  const type = String(card.signup_type || "").toLowerCase();
  let valueUsd: number | null = null;
  if (amount > 0) {
    valueUsd = type === "cash" || type === "credit" ? amount : (amount * pointValueCents(card, type === "miles" ? "miles" : "points")) / 100;
  }
  return {
    active: true,
    text: String(card.signup_text || ""),
    ends: e.date,
    assumed: e.assumed,
    requirement: spend > 0 ? `Spend $${spend.toLocaleString("en-US")}${days > 0 ? ` in ${days} days` : ""}` : "",
    valueUsd,
  };
}

/** Extras that are still worth showing: not removed, not expired. */
export function liveExtras<T extends { status?: string; state?: string }>(extras: T[]): T[] {
  return extras.filter((e) => e.status !== "removed" && e.state !== "expired");
}
