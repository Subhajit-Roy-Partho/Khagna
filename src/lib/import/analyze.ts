// What the imported data says (docs/29). Pure and deterministic: every number shown after an import, and every number
// given to the model for the written summary, comes from here.
import { CATEGORIES, genericFor, merchantById, rewardForPurchase, type CardWithBenefits, type CategoryId } from "../card-match";
import { detectRecurring, type AnRow, type Recurring } from "../txn-analysis";

export type AnalysisRow = {
  source: "card" | "account";
  /** card id or account id */
  owner: number;
  id: number;
  date: string;
  description: string;
  /** card: purchases positive; account: money in positive */
  amount: number;
  category: string;
  merchant_id: string;
  kind: string;
  excluded: number;
};

export type RankCard = { id: number; name: string; rank: CardWithBenefits };

export type Item = { date: string; description: string; amount: number };
export type BetterCard = { category: string; label: string; spend: number; best_card: string; best_rate: number; best_reward: number; current_reward: number; extra: number };

export type ImportAnalysis = {
  from: string;
  to: string;
  transactions: number;
  spend: { total: number; by_category: { category: string; label: string; spend: number; count: number }[]; by_month: { month: string; spend: number }[] };
  bank: null | { money_in: number; money_out: number; net: number; transfers_in: number; transfers_out: number; by_month: { month: string; money_in: number; money_out: number }[] };
  recurring: Recurring[];
  costs: { fees: number; interest_charged: number; interest_earned: number; items: Item[] };
  large: Item[];
  better_cards: BetterCard[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const EXTRA_LABELS: Record<string, string> = { housing: "Housing", fees: "Fees", income: "Income", transfer: "Transfers" };
const labelOf = (c: string) => CATEGORIES.find((x) => x.id === c)?.label ?? EXTRA_LABELS[c] ?? "Other";
const INTEREST = /interest charge|purchase interest|interest charged/i;
const FEE = /late fee|annual (membership )?fee|service fee|monthly fee|overdraft|foreign transaction fee|nsf fee|maintenance fee/i;

const isTransfer = (r: AnalysisRow) => r.source === "account" && (r.category === "transfer" || r.kind === "transfer");
const isInterest = (r: AnalysisRow) => (r.source === "card" ? r.amount > 0 && INTEREST.test(r.description) : r.amount < 0 && (r.kind === "interest" || INTEREST.test(r.description)));
const isFee = (r: AnalysisRow) => {
  const out = r.source === "card" ? r.amount > 0 : r.amount < 0;
  return out && !isInterest(r) && (r.kind === "fee" || r.category === "fees" || FEE.test(r.description));
};

export function analyzeImport(rows: AnalysisRow[], cards: RankCard[]): ImportAnalysis {
  let from = "", to = "";
  for (const r of rows) {
    if (!from || r.date < from) from = r.date;
    if (r.date > to) to = r.date;
  }
  // spending: card purchases (card payments are excluded) and bank money out that is not a transfer
  const spent = (r: AnalysisRow) => (r.source === "card" ? (r.amount > 0 && !r.excluded ? r.amount : 0) : r.amount < 0 && !isTransfer(r) ? -r.amount : 0);

  const byCat = new Map<string, { spend: number; count: number }>();
  const byMonth = new Map<string, number>();
  const flow = new Map<string, { money_in: number; money_out: number }>();
  let total = 0, moneyIn = 0, moneyOut = 0, tIn = 0, tOut = 0, fees = 0, interest = 0, earned = 0, bankRows = 0;
  const costs: Item[] = [];
  for (const r of rows) {
    const s = spent(r);
    const month = r.date.slice(0, 7);
    if (s > 0) {
      const cat = r.category || "other";
      const e = byCat.get(cat) ?? { spend: 0, count: 0 };
      e.spend += s; e.count++;
      byCat.set(cat, e);
      byMonth.set(month, (byMonth.get(month) ?? 0) + s);
      total += s;
    }
    if (r.source === "account") {
      bankRows++;
      if (isTransfer(r)) { if (r.amount > 0) tIn += r.amount; else tOut -= r.amount; }
      else {
        const f = flow.get(month) ?? { money_in: 0, money_out: 0 };
        if (r.amount > 0) { f.money_in += r.amount; moneyIn += r.amount; } else { f.money_out -= r.amount; moneyOut -= r.amount; }
        flow.set(month, f);
      }
      if (r.amount > 0 && (r.kind === "interest" || /interest (paid|payment|earned)/i.test(r.description))) earned += r.amount;
    }
    if (isInterest(r)) { interest += Math.abs(r.amount); costs.push({ date: r.date, description: r.description, amount: r2(Math.abs(r.amount)) }); }
    else if (isFee(r)) { fees += Math.abs(r.amount); costs.push({ date: r.date, description: r.description, amount: r2(Math.abs(r.amount)) }); }
  }

  const asAn: AnRow[] = rows.filter((r) => spent(r) > 0).map((r, i) => ({ id: i, user_card_id: r.source === "card" ? r.owner : -r.owner, posted_on: r.date, merchant: r.description, amount: spent(r), category: r.category, merchant_id: r.merchant_id, labels: [] }));

  // unusually large: at least $100 and either $500 or three times the typical purchase
  const sorted = asAn.map((r) => r.amount).sort((a, b) => a - b);
  const median = sorted.length ? sorted[sorted.length >> 1] : 0;
  const large = asAn
    .filter((r) => r.amount >= 100 && (r.amount >= 500 || r.amount >= 3 * median))
    .sort((a, b) => b.amount - a.amount || (a.posted_on < b.posted_on ? 1 : -1))
    .slice(0, 10)
    .map((r) => ({ date: r.posted_on, description: r.merchant, amount: r2(r.amount) }));

  // which of the user's cards would have earned more, for the biggest categories
  const rankById = new Map(cards.map((c) => [c.id, c.rank]));
  const skip = new Set(["housing", "fees", "income", "transfer"]);
  const better: BetterCard[] = [];
  const top = [...byCat].filter(([c]) => !skip.has(c) && CATEGORIES.some((x) => x.id === c)).sort((a, b) => b[1].spend - a[1].spend).slice(0, 5);
  for (const [cat, e] of top) {
    const generic = genericFor(cat as CategoryId);
    let best = { name: "", rate: 0 };
    for (const c of cards) {
      const rate = rewardForPurchase(c.rank, generic, 100).effRate;
      if (rate > best.rate) best = { name: c.name, rate };
    }
    if (!best.name) continue;
    let current = 0, bestReward = 0;
    for (const r of rows) {
      const s = spent(r);
      if (!s || (r.category || "other") !== cat) continue;
      const merchant = merchantById(r.merchant_id) ?? generic;
      const used = r.source === "card" ? rankById.get(r.owner) : undefined;
      current += used ? rewardForPurchase(used, merchant, s).reward : 0;
      bestReward += (s * best.rate) / 100;
    }
    const extra = r2(bestReward - current);
    if (extra >= 0.5) better.push({ category: cat, label: labelOf(cat), spend: r2(e.spend), best_card: best.name, best_rate: r2(best.rate), best_reward: r2(bestReward), current_reward: r2(current), extra });
  }

  return {
    from, to, transactions: rows.length,
    spend: {
      total: r2(total),
      by_category: [...byCat].map(([category, v]) => ({ category, label: labelOf(category), spend: r2(v.spend), count: v.count })).sort((a, b) => b.spend - a.spend),
      by_month: [...byMonth].map(([month, v]) => ({ month, spend: r2(v) })).sort((a, b) => (a.month < b.month ? -1 : 1)),
    },
    bank: bankRows
      ? { money_in: r2(moneyIn), money_out: r2(moneyOut), net: r2(moneyIn - moneyOut), transfers_in: r2(tIn), transfers_out: r2(tOut), by_month: [...flow].map(([month, v]) => ({ month, money_in: r2(v.money_in), money_out: r2(v.money_out) })).sort((a, b) => (a.month < b.month ? -1 : 1)) }
      : null,
    recurring: detectRecurring(asAn),
    costs: { fees: r2(fees), interest_charged: r2(interest), interest_earned: r2(earned), items: costs.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 20) },
    large,
    better_cards: better.sort((a, b) => b.extra - a.extra),
  };
}
