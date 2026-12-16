// "Pay with" for the basket: the best GROCERY card for a basket total, same engine as the cheat sheet
// (rankCards on the generic grocery merchant, rate order, no rotating categories) plus the reward on the total.
import { genericFor, formatRate, rankCards, rewardForPurchase, rewardLabel, type CardWithBenefits } from "./card-match";

export type PayPick = {
  cardId: number;
  name: string;
  bank: string;
  /** printed rate, "5%" / "3x" */
  rate: string;
  label: string; // cash back | points | miles
  /** estimated reward value in dollars on the total (spending caps ignored) */
  reward: number;
};

export type PayWith = { best: PayPick; second: PayPick | null; cardCount: number };

export function payWithForTotal(pool: CardWithBenefits[], total: number): PayWith | null {
  const grocery = genericFor("grocery");
  const ranked = rankCards(pool, grocery, { monthlySpend: 400, includeConditional: false, sort: "rate" });
  if (!ranked.length || !(total >= 0)) return null;
  const byId = new Map(pool.map((c) => [c.card.id, c]));
  const pick = (r: (typeof ranked)[number]): PayPick => {
    const src = byId.get(r.card.id);
    const reward = src ? rewardForPurchase(src, grocery, total).reward : (total * r.effRate) / 100;
    return { cardId: r.card.id, name: r.card.name, bank: r.card.bank, rate: formatRate(r.rate, r.rewardType), label: rewardLabel(r.rewardType), reward };
  };
  return { best: pick(ranked[0]), second: ranked[1] ? pick(ranked[1]) : null, cardCount: pool.length };
}
