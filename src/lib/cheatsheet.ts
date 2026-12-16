// "Which card at the register?": best wallet card per category and for popular stores.
// Pure: ranks ONLY the cards the user owns (active) with the same engine as the finder.
import { CATEGORIES, MERCHANTS, formatRate, genericFor, rankCards, rewardLabel, type CategoryId, type Ranked } from "./card-match";
import { walletToRankable } from "./wallet-engine";
import type { WalletCard } from "./wallet-types";

export type SheetRow = {
  key: string;
  label: string; // "Groceries" or "Costco"
  category: CategoryId;
  cardName: string;
  bank: string;
  rate: string; // "5%" / "3x"
  rewardLabel: string; // "cash back" / "points" / "miles"
  /** runner-up so the user has a second choice at the register */
  second: { cardName: string; rate: string } | null;
  note: string;
};

export type CheatSheet = { categories: SheetRow[]; stores: SheetRow[]; cardCount: number; generated: string };

const POPULAR_STORES = ["costco", "walmart", "target", "amazon", "whole-foods", "starbucks", "mcdonalds", "uber", "doordash", "cvs", "shell", "chevron"];

function row(key: string, label: string, category: CategoryId, ranked: Ranked[]): SheetRow | null {
  const top = ranked[0];
  if (!top) return null;
  const sec = ranked[1];
  return {
    key, label, category, cardName: top.card.name, bank: top.card.bank,
    rate: formatRate(top.rate, top.rewardType), rewardLabel: rewardLabel(top.rewardType),
    second: sec ? { cardName: sec.card.name, rate: formatRate(sec.rate, sec.rewardType) } : null,
    note: top.best.conditional ? "Only if this is your top or rotating category" : "",
  };
}

export function buildCheatSheet(cards: WalletCard[], today: string, includeConditional = false): CheatSheet {
  const active = cards.filter((c) => c.status === "active");
  const pool = active.map(walletToRankable);
  const opts = { monthlySpend: 400, includeConditional, sort: "rate" as const };
  const categories: SheetRow[] = [];
  for (const cat of CATEGORIES) {
    const r = row(cat.id, cat.label, cat.id, rankCards(pool, genericFor(cat.id), opts));
    if (r) categories.push(r);
  }
  const stores: SheetRow[] = [];
  for (const id of POPULAR_STORES) {
    const m = MERCHANTS.find((x) => x.id === id);
    if (!m) continue;
    const ranked = rankCards(pool, m, opts);
    const r = row(m.id, m.name, m.category, ranked);
    // only list a store when it beats what the plain category answer already says
    const catRow = categories.find((c) => c.category === m.category);
    if (r && (!catRow || catRow.cardName !== r.cardName || catRow.rate !== r.rate)) stores.push(r);
  }
  return { categories, stores, cardCount: active.length, generated: today };
}
