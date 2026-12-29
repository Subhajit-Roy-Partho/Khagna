// Bridges the wallet (UserCard + catalog card + the user's own benefits) to the
// ranking engine. Pure and client-safe.
import type { BenefitRow, CardRow, CardWithBenefits } from "./card-match";
import { isConditionalBenefit } from "./card-match";
import type { WalletCard } from "./wallet-types";

/** Id used for a wallet card in ranking lists: the catalog id, or a negative id for custom cards. */
export function walletRankId(w: { card_id: number | null; id: number }): number {
  return w.card_id ?? -w.id;
}

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * "Today" for a holder whose calendar date the server does not know. Every local calendar day is within one day
 * of the UTC day (UTC-12 .. UTC+14), so the UTC day moved back one is never later than the holder's own day:
 * a pick or bonus that is still valid today (local) is never treated as expired. The price is that near midnight
 * a holder east of UTC can see an item one day late, and a holder west of UTC can see the previous period's
 * bonus-category row for a few hours. Callers that know the holder's date should pass it instead.
 */
export function lenientToday(now: Date = new Date()): string {
  return isoDay(now.getTime() - DAY_MS);
}

/** A calendar date the client sent (YYYY-MM-DD) when it is within one day of the UTC day; otherwise lenientToday(). */
export function clientOrLenientToday(raw: unknown, now: Date = new Date()): string {
  if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw) && Number.isFinite(Date.parse(`${raw}T00:00:00Z`))) {
    const off = Math.abs(Date.parse(`${raw}T00:00:00Z`) - Date.parse(`${isoDay(now.getTime())}T00:00:00Z`)) / DAY_MS;
    if (off <= 1) return raw;
  }
  return lenientToday(now);
}

/**
 * Rankable form of an owned card:
 *  - the holder's effective annual fee replaces the catalog fee (AU = $0 etc.)
 *  - the user's picks and custom benefits are added as CONFIRMED benefits
 *  - when the user has picked categories, the catalog's generic "rotating / top
 *    category" offer is dropped (the pick replaces it)
 *  - a pick is dropped only after its valid_to day has passed (lenientToday(), or rankableOnDay with the holder's date)
 */
export function walletToRankable(w: WalletCard): CardWithBenefits {
  return rankableOnDay(w, lenientToday());
}

/** walletToRankable for a known calendar day (YYYY-MM-DD). */
export function rankableOnDay(w: WalletCard, t: string): CardWithBenefits {
  const live = w.user_benefits.filter((b) => !b.valid_to || b.valid_to >= t);
  const hasPicks = live.some((b) => b.kind === "choice");
  const catalog = hasPicks ? w.benefits.filter((b) => !isConditionalBenefit(b)) : w.benefits;
  const extra: BenefitRow[] = live.map((b) => ({
    id: -b.id,
    card_id: walletRankId(w),
    category: b.category,
    merchant_place: b.merchant_place || "any",
    reward_rate: b.reward_rate,
    reward_type: b.reward_type,
    cap: b.cap,
    description: b.description,
  }));
  const base: CardRow = w.card ?? {
    id: walletRankId(w), name: w.display_name, bank: w.bank, image_url: "", annual_fee: w.custom_fee, rating: 0,
    apply_url: "", customer_care: "", fraud_number: "", bank_website: "",
  };
  return {
    card: { ...base, id: walletRankId(w), name: w.nickname ? `${base.name} (${w.nickname})` : base.name, annual_fee: w.effective_fee },
    benefits: [...catalog.map((b) => ({ ...b, card_id: walletRankId(w) })), ...extra],
  };
}
