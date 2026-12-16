// GET /api/wallet/analysis: loads at most MAX_ANALYSIS_ROWS rows for the range and runs the pure analysis (txn-analysis.ts).
import { getDb, initDb } from "./db";
import { walletToRankable } from "./wallet-engine";
import { listWalletCards } from "./wallet-server";
import { buildAnalysis, capWindow, defaultRange, monthsBetween, type Analysis, type AnCard, type AnRow } from "./txn-analysis";
import { parseFilters, verifyFilters, whereSql } from "./txn-filters";
import { TxnBadRequest } from "./txn-store";
import { MAX_ANALYSIS_ROWS } from "./txn-types";

type Row = Record<string, unknown>;
export const MAX_MONTHS = 24;

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function computeAnalysis(email: string, sp: URLSearchParams): Promise<Analysis> {
  await initDb();
  const base = parseFilters(sp, "0", { q: false, amount: false, category: false, review: false });
  if (base.excluded === "1") throw new TxnBadRequest("excluded must be 0 or all for the analysis.");
  const today = todayUtc();
  let from = base.from;
  let to = base.to;
  if (!from && !to) ({ from, to } = defaultRange(today));
  else if (!to) to = today < from! ? from! : today;
  else if (!from) from = defaultRange(to).from;
  if (from! > to!) throw new TxnBadRequest("from must not be after to.");
  if (monthsBetween(from!, to!).length > MAX_MONTHS) throw new TxnBadRequest(`The range can span at most ${MAX_MONTHS} months.`);

  const f = await verifyFilters(email, { ...base, from, to });
  const w = whereSql(email, f);
  const db = getDb();

  const [rowsRes, countRes, cards, labelsRes, reviewRes] = await Promise.all([
    db.execute({
      sql: `SELECT t.id, t.user_card_id, t.posted_on, t.merchant, t.amount, t.category, t.merchant_id FROM card_transactions t WHERE ${w.sql} ORDER BY t.posted_on DESC, t.id DESC LIMIT ?`,
      args: [...w.args, MAX_ANALYSIS_ROWS],
    }),
    db.execute({ sql: `SELECT COUNT(*) n FROM card_transactions t WHERE ${w.sql}`, args: w.args }),
    listWalletCards(email),
    db.execute({ sql: "SELECT id, name FROM txn_labels WHERE user_email=?", args: [email] }),
    db.execute({ sql: "SELECT COUNT(*) n FROM card_transactions WHERE user_email=? AND COALESCE(reviewed,0)=0 AND category='other'", args: [email] }),
  ]);
  const rows: AnRow[] = (rowsRes.rows as unknown as Row[]).map((r) => ({
    id: Number(r.id), user_card_id: Number(r.user_card_id), posted_on: String(r.posted_on), merchant: String(r.merchant ?? ""),
    amount: Number(r.amount), category: String(r.category ?? "other"), merchant_id: String(r.merchant_id ?? ""), labels: [],
  }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  if (rows.length) {
    // labels of the loaded rows (same WHERE; bounded by rows x labels per row)
    const links = await db.execute({
      sql: `SELECT k.txn_id, k.label_id FROM txn_label_links k JOIN card_transactions t ON t.id=k.txn_id WHERE ${w.sql} LIMIT 200000`,
      args: w.args,
    });
    for (const l of links.rows as unknown as Row[]) byId.get(Number(l.txn_id))?.labels.push(Number(l.label_id));
  }

  const anCards: AnCard[] = cards.map((c) => ({ user_card_id: c.id, name: c.display_name, fee: c.effective_fee, active: c.status === "active", rank: walletToRankable(c) }));

  // current-window rows for the cap meters (only when some card has a capped benefit); independent of the range and of card/label filters
  let capRows: AnRow[] = [];
  const hasCaps = anCards.some((c) => c.active && c.rank.benefits.some((b) => capWindow(b.cap)));
  if (hasCaps) {
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const cr = await db.execute({
      sql: "SELECT id, user_card_id, posted_on, merchant, amount, category, merchant_id FROM card_transactions WHERE user_email=? AND COALESCE(excluded,0)=0 AND posted_on>=? AND posted_on<=? AND amount>0 ORDER BY posted_on DESC LIMIT ?",
      args: [email, yearStart, today, MAX_ANALYSIS_ROWS],
    });
    capRows = (cr.rows as unknown as Row[]).map((r) => ({
      id: Number(r.id), user_card_id: Number(r.user_card_id), posted_on: String(r.posted_on), merchant: String(r.merchant ?? ""),
      amount: Number(r.amount), category: String(r.category ?? "other"), merchant_id: String(r.merchant_id ?? ""), labels: [],
    }));
  }

  const feeCards = anCards.filter((c) => c.fee > 0).map((c) => c.user_card_id);
  const offers = feeCards.length
    ? ((await db.execute({ sql: `SELECT user_card_id, amount, used, used_on FROM user_card_offers WHERE used=1 AND user_card_id IN (${feeCards.map(() => "?").join(",")})`, args: feeCards })).rows as unknown as Row[]).map((o) => ({
        user_card_id: Number(o.user_card_id), amount: Number(o.amount) || 0, used: Number(o.used) || 0, used_on: String(o.used_on ?? ""),
      }))
    : [];

  return buildAnalysis({
    rows, rowsInRange: Number((countRes.rows[0] as unknown as Row).n), cards: anCards,
    labels: (labelsRes.rows as unknown as Row[]).map((l) => ({ id: Number(l.id), name: String(l.name) })),
    offers, capRows, from: from!, to: to!, today, reviewQueue: Number((reviewRes.rows[0] as unknown as Row).n),
  });
}
