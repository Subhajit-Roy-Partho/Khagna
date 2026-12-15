// Validation and atomic, de-duplicated insertion of card transactions.
// Used by POST /api/wallet/[id]/transactions; callers must already have verified card ownership.
import { createHash } from "node:crypto";
import { getDb, initDb } from "./db";
import { categorizeMerchant } from "./txn-categorize";
import { CATEGORY_IDS } from "./wallet-types";

export const MAX_ROWS = 1000;
export const MAX_TXNS_PER_USER = 50_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class TxnBadRequest extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function validDate(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= "1990-01-01" && s <= "2100-12-31";
}

export type Parsed = { posted_on: string; merchant: string; amount: number; category: string; merchant_id: string; note: string; external_id: string };

const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function parseRow(raw: unknown, i: number): Omit<Parsed, "external_id"> & { external_id: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TxnBadRequest(`Row ${i + 1}: not an object.`);
  const r = raw as Record<string, unknown>;
  if (!validDate(r.posted_on)) throw new TxnBadRequest(`Row ${i + 1}: posted_on must be a real date (YYYY-MM-DD).`);
  if (typeof r.merchant !== "string" || !r.merchant.trim()) throw new TxnBadRequest(`Row ${i + 1}: merchant is required.`);
  const merchant = r.merchant.replace(/\s+/g, " ").trim();
  if (merchant.length > 200) throw new TxnBadRequest(`Row ${i + 1}: merchant is longer than 200 characters.`);
  const amt = typeof r.amount === "number" ? r.amount : NaN;
  if (!Number.isFinite(amt) || Math.abs(amt) >= 10_000_000 || amt === 0) throw new TxnBadRequest(`Row ${i + 1}: amount must be a non-zero number below 10,000,000.`);
  const amount = Math.round(amt * 100) / 100;
  if (amount === 0) throw new TxnBadRequest(`Row ${i + 1}: amount rounds to zero.`);
  let note = "";
  if (r.note !== undefined && r.note !== null) {
    if (typeof r.note !== "string" || r.note.length > 200) throw new TxnBadRequest(`Row ${i + 1}: note must be a string of at most 200 characters.`);
    note = r.note.trim();
  }
  let external_id = "";
  if (r.external_id !== undefined && r.external_id !== null && r.external_id !== "") {
    if (typeof r.external_id !== "string" || r.external_id.length > 100) throw new TxnBadRequest(`Row ${i + 1}: external_id must be a string of at most 100 characters.`);
    external_id = r.external_id;
  }
  let category = "other";
  if (r.category !== undefined && r.category !== null && r.category !== "") {
    if (typeof r.category !== "string" || !(CATEGORY_IDS as readonly string[]).includes(r.category)) throw new TxnBadRequest(`Row ${i + 1}: unknown category.`);
    category = r.category;
  }
  // infer when absent or 'other'; keep an explicit category and only reuse the merchant match when it agrees
  const guess = categorizeMerchant(merchant);
  let merchant_id = "";
  if (category === "other") { category = guess.category; merchant_id = guess.merchant_id; }
  else if (guess.category === category) merchant_id = guess.merchant_id;
  return { posted_on: r.posted_on, merchant, amount, category, merchant_id, note, external_id };
}

/** Insert `rows` for the user's card. Duplicates (same external_id on the card) are skipped. */
export async function addTransactions(email: string, cardId: number, rows: unknown[], source: "manual" | "csv"): Promise<{ added: number; skipped: number }> {
  if (!rows.length) throw new TxnBadRequest("transactions must be a non-empty array.");
  if (rows.length > MAX_ROWS) throw new TxnBadRequest(`At most ${MAX_ROWS} transactions per request.`);
  const parsed = rows.map(parseRow);
  // stable ids for rows without one (CSV imports): sha1 of date|amount|merchant|n-th occurrence in the batch.
  // Manual entries are never deduplicated by content (two identical coffees on one day are legitimate).
  if (source === "csv") {
    const seen = new Map<string, number>();
    for (const p of parsed) {
      if (p.external_id) continue;
      const key = `${p.posted_on}|${p.amount.toFixed(2)}|${alnum(p.merchant)}`;
      const n = seen.get(key) ?? 0;
      seen.set(key, n + 1);
      p.external_id = `h:${createHash("sha1").update(`${key}|${n}`).digest("hex")}`;
    }
  }

  await initDb();
  const db = getDb();
  const have = Number(((await db.execute({ sql: "SELECT COUNT(*) n FROM card_transactions WHERE user_email=?", args: [email] })).rows[0] as unknown as { n: number }).n);
  if (have + parsed.length > MAX_TXNS_PER_USER) throw new TxnBadRequest(`Limit of ${MAX_TXNS_PER_USER} stored transactions reached. Delete old ones first.`, 413);

  const results = await db.batch(
    parsed.map((p) => ({
      sql: "INSERT OR IGNORE INTO card_transactions (user_card_id, user_email, posted_on, merchant, amount, category, merchant_id, note, source, external_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
      args: [cardId, email, p.posted_on, p.merchant, p.amount, p.category, p.merchant_id, p.note, source, p.external_id],
    })),
    "write",
  );
  const added = results.reduce((s, r) => s + r.rowsAffected, 0);
  return { added, skipped: parsed.length - added };
}
