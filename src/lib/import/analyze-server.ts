// Loads the stored rows of the chosen cards / accounts (ownership enforced by the email filter) and analyses them.
import { getDb, initDb } from "../db";
import { walletToRankable } from "../wallet-engine";
import { listWalletCards } from "../wallet-server";
import { categorizeMerchant } from "../txn-categorize";
import { analyzeImport, type AnalysisRow, type ImportAnalysis } from "./analyze";

type Row = Record<string, unknown>;
const MAX_ROWS = 20_000;
const marks = (n: number) => Array(n).fill("?").join(",");

export async function analyzeStored(email: string, cardIds: number[], accountIds: number[]): Promise<ImportAnalysis> {
  await initDb();
  const db = getDb();
  const rows: AnalysisRow[] = [];
  if (cardIds.length) {
    const r = await db.execute({
      sql: `SELECT id, user_card_id, posted_on, merchant, amount, category, merchant_id, COALESCE(excluded,0) excluded FROM card_transactions WHERE user_email=? AND user_card_id IN (${marks(cardIds.length)}) ORDER BY posted_on DESC, id DESC LIMIT ?`,
      args: [email, ...cardIds, MAX_ROWS],
    });
    for (const t of r.rows as unknown as Row[]) {
      rows.push({ source: "card", owner: Number(t.user_card_id), id: Number(t.id), date: String(t.posted_on), description: String(t.merchant), amount: Number(t.amount), category: String(t.category || "other"), merchant_id: String(t.merchant_id ?? ""), kind: "", excluded: Number(t.excluded) });
    }
  }
  if (accountIds.length) {
    const r = await db.execute({
      sql: `SELECT id, account_id, date, description, amount, category, kind FROM account_transactions WHERE user_email=? AND account_id IN (${marks(accountIds.length)}) ORDER BY date DESC, id DESC LIMIT ?`,
      args: [email, ...accountIds, MAX_ROWS],
    });
    for (const t of r.rows as unknown as Row[]) {
      const description = String(t.description);
      rows.push({ source: "account", owner: Number(t.account_id), id: Number(t.id), date: String(t.date), description, amount: Number(t.amount), category: String(t.category || "other"), merchant_id: categorizeMerchant(description).merchant_id, kind: String(t.kind ?? ""), excluded: 0 });
    }
  }
  const cards = (await listWalletCards(email)).filter((c) => c.status === "active").map((c) => ({ id: c.id, name: c.display_name, rank: walletToRankable(c) }));
  return analyzeImport(rows, cards);
}
