// Bridges the wallet (UserCard + catalog card + the user's own benefits) to the
// ranking engine. Pure and client-safe.
import type { BenefitRow, CardRow, CardWithBenefits } from "./card-match";
import { isConditionalBenefit } from "./card-match";
import type { WalletCard } from "./wallet-types";

/** Id used for a wallet card in ranking lists: the catalog id, or a negative id for custom cards. */
export function walletRankId(w: { card_id: number | null; id: number }): number {
  return w.card_id ?? -w.id;
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Rankable form of an owned card:
 *  - the holder's effective annual fee replaces the catalog fee (AU = $0 etc.)
 *  - the user's picks and custom benefits are added as CONFIRMED benefits
 *  - when the user has picked categories, the catalog's generic "rotating / top
 *    category" offer is dropped (the pick replaces it)
 */
export function walletToRankable(w: WalletCard): CardWithBenefits {
  const t = today();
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
