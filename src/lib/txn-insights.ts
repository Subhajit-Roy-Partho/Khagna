// Monthly spending insights: spend by category / card, estimated rewards, missed rewards.
// Server-side; every query is scoped by the caller's lower-cased email.
import { getDb, initDb } from "./db";
import { genericFor, merchantById, rewardForPurchase, type CategoryId, type CardWithBenefits } from "./card-match";
import { listWalletCards } from "./wallet-server";
import { walletToRankable } from "./wallet-engine";
import { CATEGORY_IDS } from "./wallet-types";

export type MissedReward = {
  txn_id: number;
  posted_on: string;
  merchant: string;
  amount: number;
  used_card: string;
  used_rate: number; // effective cash-back %
  best_card: string;
  best_rate: number;
  missed: number; // dollars
};

export type Insights = {
  month: string;
  total_spend: number;
  earned_est: number;
  by_category: { category: string; spend: number; count: number }[];
  by_card: { user_card_id: number; name: string; spend: number; earned_est: number }[];
  missed: MissedReward[];
};

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const MISSED_MIN = 0.25;
export const MISSED_TOP = 15;
const MAX_ROWS = 20_000;

const r2 = (n: number) => Math.round(n * 100) / 100;

export function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

/** [first day, first day of next month) as YYYY-MM-DD strings. */
export function monthRange(month: string): { start: string; end: string } {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return { start: `${month}-01`, end: `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}-01` };
}

type TxnRow = { id: number; user_card_id: number; posted_on: string; merchant: string; amount: number; category: string; merchant_id: string };

export async function computeInsights(email: string, month: string): Promise<Insights> {
  await initDb();
  const { start, end } = monthRange(month);
  const res = await getDb().execute({
    sql: "SELECT id, user_card_id, posted_on, merchant, amount, category, merchant_id FROM card_transactions WHERE user_email=? AND posted_on>=? AND posted_on<? ORDER BY posted_on, id LIMIT ?",
    args: [email, start, end, MAX_ROWS],
  });
  const txns = res.rows.map((r) => {
    const x = r as unknown as Record<string, unknown>;
    return { id: Number(x.id), user_card_id: Number(x.user_card_id), posted_on: String(x.posted_on), merchant: String(x.merchant ?? ""), amount: Number(x.amount), category: String(x.category ?? "other"), merchant_id: String(x.merchant_id ?? "") } as TxnRow;
  });
  const out: Insights = { month, total_spend: 0, earned_est: 0, by_category: [], by_card: [], missed: [] };
  if (!txns.length) return out;

  const cards = await listWalletCards(email);
  const rank = new Map<number, CardWithBenefits>(cards.map((c) => [c.id, walletToRankable(c)]));
  const active = cards.filter((c) => c.status === "active");

  const cat = new Map<string, { spend: number; count: number }>();
  const perCard = new Map<number, { spend: number; earned: number }>();
  const missed: MissedReward[] = [];
  let total = 0;
  let earned = 0;

  for (const t of txns) {
    if (!(t.amount > 0)) continue; // refunds and payments are not spend
    total += t.amount;
    const c = cat.get(t.category) ?? { spend: 0, count: 0 };
    c.spend += t.amount; c.count += 1;
    cat.set(t.category, c);

    const category = ((CATEGORY_IDS as readonly string[]).includes(t.category) ? t.category : "other") as CategoryId;
    const merchant = merchantById(t.merchant_id) ?? genericFor(category);
    const usedRank = rank.get(t.user_card_id);
    const used = usedRank ? rewardForPurchase(usedRank, merchant, t.amount) : null;
    const pc = perCard.get(t.user_card_id) ?? { spend: 0, earned: 0 };
    pc.spend += t.amount;
    pc.earned += used?.reward ?? 0;
    perCard.set(t.user_card_id, pc);
    earned += used?.reward ?? 0;

    // best ACTIVE card for this purchase (strictly better wins, so ties keep the first card)
    let best: { name: string; reward: number; effRate: number } | null = null;
    for (const w of active) {
      const rk = rank.get(w.id);
      if (!rk) continue;
      const rr = rewardForPurchase(rk, merchant, t.amount);
      if (!best || rr.reward > best.reward) best = { name: w.display_name, reward: rr.reward, effRate: rr.effRate };
    }
    const usedName = cards.find((w) => w.id === t.user_card_id)?.display_name ?? "Unknown card";
    const usedReward = used?.reward ?? 0;
    if (best && best.reward - usedReward >= MISSED_MIN) {
      missed.push({
        txn_id: t.id, posted_on: t.posted_on, merchant: t.merchant, amount: r2(t.amount),
        used_card: usedName, used_rate: r2(used?.effRate ?? 0), best_card: best.name, best_rate: r2(best.effRate),
        missed: r2(best.reward - usedReward),
      });
    }
  }

  missed.sort((a, b) => b.missed - a.missed || a.txn_id - b.txn_id);
  out.total_spend = r2(total);
  out.earned_est = r2(earned);
  out.by_category = [...cat].map(([category, v]) => ({ category, spend: r2(v.spend), count: v.count })).sort((a, b) => b.spend - a.spend);
  out.by_card = [...perCard]
    .map(([id, v]) => ({ user_card_id: id, name: cards.find((c) => c.id === id)?.display_name ?? "Unknown card", spend: r2(v.spend), earned_est: r2(v.earned) }))
    .sort((a, b) => b.spend - a.spend);
  out.missed = missed.slice(0, MISSED_TOP);
  return out;
}
