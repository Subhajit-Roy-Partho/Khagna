// Annual-fee review ("is this card still worth it?", docs/20 item 5). Pure functions, no I/O.
// Value = estimated rewards from the card's own purchases over the last 12 months + credits marked used,
// compared with the holder's effective annual fee. Everything here is an estimate.
import { annualCap, genericFor, merchantById, rewardForPurchase, type CategoryId, type CardWithBenefits } from "./card-match";
import { walletToRankable } from "./wallet-engine";
import { CATEGORY_IDS, type WalletCard } from "./wallet-types";

export const WINDOW_DAYS = 365;
/** Below either limit the purchases say too little about a year of use. */
export const MIN_HISTORY_DAYS = 90;
export const MIN_PURCHASES = 5;
/** From this much history the 12-month total is used as it is (no scaling up). */
export const FULL_HISTORY_DAYS = 330;
export const REVIEW_LEAD_DAYS = 60;
export const KEEP_RATIO = 1.15;
export const BORDERLINE_RATIO = 0.85;

export type FeeVerdict = "keep" | "borderline" | "downgrade" | "not_enough_data";

export type ReviewTxn = { user_card_id: number; posted_on: string; merchant: string; amount: number; category: string; merchant_id: string };
export type ReviewOffer = { user_card_id: number; title: string; amount: number; used_on: string };
/** An extra benefit the holder marked activated; it has no dollar value, so it is listed, not counted. */
export type ReviewExtra = { user_card_id: number; title: string };

export type FeeReview = {
  user_card_id: number;
  card: string;
  fee: number;
  /** next fee date (first of the fee month), "" when no fee month or opening date is on file */
  fee_date: string;
  days_until_fee: number | null;
  due_soon: boolean;
  purchases: number;
  spend: number;
  history_days: number;
  /** rewards estimated from purchases actually on file */
  rewards_recorded: number;
  /** yearly figure used in the verdict (scaled up when history is shorter than a year) */
  rewards_year: number;
  annualised: boolean;
  credits_used: number;
  credits: { title: string; amount: number; used_on: string }[];
  extras: string[];
  value: number;
  net: number;
  verdict: FeeVerdict;
  reason: string;
};

export type FeeReviewResult = { reviews: FeeReview[]; no_fee: { user_card_id: number; card: string }[] };

const DAY = 86_400_000;
const at = (s: string) => Date.parse(`${s}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
export const shiftDays = (day: string, n: number) => new Date(at(day) + n * DAY).toISOString().slice(0, 10);

/** Fees and interest charged by the issuer are not purchases that earn rewards. */
const ISSUER_CHARGE = /\b(annual (membership )?fee|membership fee|late (payment )?fee|interest charge|finance charge|foreign transaction fee)\b/i;

export function nextFeeDate(c: Pick<WalletCard, "fee_month" | "opened_on">, today: string): string {
  const month = c.fee_month ?? (/^\d{4}-\d{2}-\d{2}$/.test(c.opened_on) ? Number(c.opened_on.slice(5, 7)) : null);
  if (!month) return "";
  const y = Number(today.slice(0, 4));
  const day = (yy: number) => `${yy}-${String(month).padStart(2, "0")}-01`;
  return day(y) >= today ? day(y) : day(y + 1);
}

/**
 * Rewards of the given purchases on one card. Unlike a single-purchase estimate this respects stated spending caps
 * over the year ("up to $6,000/yr, then 1%"): spend above a cap earns the card's everyday rate.
 * Caps worded "combined" are shared by the benefits that carry the same text.
 */
export function estimateCardRewards(rank: CardWithBenefits, txns: ReviewTxn[]): number {
  const baseEff = rewardForPurchase(rank, genericFor("other"), 100).effRate;
  const used = new Map<string, number>(); // cap pool -> spend already counted
  let total = 0;
  for (const t of [...txns].sort((a, b) => a.posted_on.localeCompare(b.posted_on))) {
    const cat = ((CATEGORY_IDS as readonly string[]).includes(t.category) ? t.category : "other") as CategoryId;
    const r = rewardForPurchase(rank, merchantById(t.merchant_id) ?? genericFor(cat), t.amount);
    const b = r.benefit?.benefit;
    const cap = b ? annualCap(String(b.cap ?? "")) : null;
    if (!b || cap === null || r.effRate <= baseEff) { total += r.reward; continue; }
    const pool = /combined/i.test(String(b.cap)) ? String(b.cap) : `#${b.id}`;
    const before = used.get(pool) ?? 0;
    const inCap = Math.max(0, Math.min(t.amount, cap - before));
    used.set(pool, before + t.amount);
    total += (inCap * r.effRate + (t.amount - inCap) * baseEff) / 100;
  }
  return total;
}

export function verdictFor(value: number, fee: number): FeeVerdict {
  const ratio = value / fee;
  return ratio >= KEEP_RATIO ? "keep" : ratio >= BORDERLINE_RATIO ? "borderline" : "downgrade";
}

export function buildFeeReviews(
  cards: WalletCard[],
  opts: {
    txns: ReviewTxn[];
    offers?: ReviewOffer[];
    extras?: ReviewExtra[];
    /** user_cards.id -> date of the oldest purchase on file, including ones older than the window */
    firstPurchase?: Map<number, string>;
    today: string;
  }
): FeeReviewResult {
  const { today } = opts;
  const from = shiftDays(today, -(WINDOW_DAYS - 1));
  const out: FeeReviewResult = { reviews: [], no_fee: [] };

  for (const c of cards) {
    if (c.status === "closed") continue;
    const fee = c.effective_fee;
    if (!(fee > 0)) { out.no_fee.push({ user_card_id: c.id, card: c.display_name }); continue; }

    const txns = opts.txns.filter(
      (t) => t.user_card_id === c.id && t.amount > 0 && t.posted_on >= from && t.posted_on <= today && !ISSUER_CHARGE.test(t.merchant)
    );
    let first = opts.firstPurchase?.get(c.id) ?? "";
    for (const t of txns) if (!first || t.posted_on < first) first = t.posted_on;
    const historyDays = txns.length ? Math.min(WINDOW_DAYS, Math.round((at(today) - at(first)) / DAY) + 1) : 0;
    const enough = txns.length >= MIN_PURCHASES && historyDays >= MIN_HISTORY_DAYS;
    const annualised = enough && historyDays < FULL_HISTORY_DAYS;

    const recorded = estimateCardRewards(walletToRankable(c), txns);
    const rewardsYear = annualised ? (recorded * WINDOW_DAYS) / historyDays : recorded;
    const credits = (opts.offers ?? [])
      .filter((o) => o.user_card_id === c.id && o.amount > 0 && (!o.used_on || (o.used_on >= from && o.used_on <= today)))
      .map((o) => ({ title: o.title, amount: r2(o.amount), used_on: o.used_on }));
    const creditsUsed = credits.reduce((s, x) => s + x.amount, 0);
    const value = rewardsYear + creditsUsed;

    let verdict: FeeVerdict;
    let reason: string;
    const parts = `about ${money(rewardsYear)} rewards + ${money(creditsUsed)} credits used against a ${money(fee)} fee`;
    if (!enough) {
      // credits are facts, not estimates: when they alone cover the fee, purchases cannot change the answer
      if (creditsUsed >= fee * KEEP_RATIO) {
        verdict = "keep";
        reason = `The ${money(creditsUsed)} of credits you marked used already cover the ${money(fee)} fee.`;
      } else {
        verdict = "not_enough_data";
        reason = !txns.length
          ? "No purchases on this card in the last 12 months. Add or import them to get a verdict."
          : `Only ${txns.length} purchase${txns.length === 1 ? "" : "s"} over ${historyDays} day${historyDays === 1 ? "" : "s"}. A verdict needs at least ${MIN_PURCHASES} purchases and ${MIN_HISTORY_DAYS} days of history.`;
      }
    } else {
      verdict = verdictFor(value, fee);
      reason =
        verdict === "keep" ? `It earns back its fee: ${parts}.`
        : verdict === "borderline" ? `Close to break-even: ${parts}.`
        : `It returns less than it costs: ${parts}. Ask the issuer about a no-fee version before cancelling.`;
    }

    const feeDate = nextFeeDate(c, today);
    const days = feeDate ? Math.round((at(feeDate) - at(today)) / DAY) : null;
    out.reviews.push({
      user_card_id: c.id, card: c.display_name, fee: r2(fee), fee_date: feeDate, days_until_fee: days,
      due_soon: days !== null && days <= REVIEW_LEAD_DAYS,
      purchases: txns.length, spend: r2(txns.reduce((s, t) => s + t.amount, 0)), history_days: historyDays,
      rewards_recorded: r2(recorded), rewards_year: r2(rewardsYear), annualised,
      credits_used: r2(creditsUsed), credits,
      extras: (opts.extras ?? []).filter((e) => e.user_card_id === c.id).map((e) => e.title),
      value: r2(value), net: r2(value - fee), verdict, reason,
    });
  }

  // soonest fee first; cards with no known fee date last
  out.reviews.sort((a, b) => (a.days_until_fee ?? 9999) - (b.days_until_fee ?? 9999) || a.user_card_id - b.user_card_id);
  return out;
}
