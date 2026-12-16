// Query filters shared by the wallet-wide list, the CSV export and the analysis. Parameterised SQL only.
import { getDb, initDb } from "./db";
import { TxnBadRequest, validDate } from "./txn-store";
import { CATEGORY_IDS } from "./wallet-types";

export type LabelFilter = { kind: "id"; id: number } | { kind: "name"; name: string } | { kind: "none" };
export type Filters = {
  from?: string;
  to?: string;
  card?: number;
  category?: string;
  label?: LabelFilter;
  q?: string;
  min?: number;
  max?: number;
  excluded: "0" | "1" | "all";
  review: boolean;
};

function num(v: string | null, what: string): number | undefined {
  if (v === null || v === "") return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > 1e9) throw new TxnBadRequest(`${what} must be a number.`);
  return n;
}

/** Parse and validate the filter query string. `defaultExcluded` differs between the list ("all") and the analysis ("0"). */
export function parseFilters(sp: URLSearchParams, defaultExcluded: "0" | "all", allowed: { q?: boolean; amount?: boolean; category?: boolean; review?: boolean } = { q: true, amount: true, category: true, review: true }): Filters {
  const f: Filters = { excluded: defaultExcluded, review: false };
  const from = sp.get("from") || "";
  const to = sp.get("to") || "";
  if (from) { if (!validDate(from)) throw new TxnBadRequest("from must be YYYY-MM-DD."); f.from = from; }
  if (to) { if (!validDate(to)) throw new TxnBadRequest("to must be YYYY-MM-DD."); f.to = to; }
  if (f.from && f.to && f.from > f.to) throw new TxnBadRequest("from must not be after to.");
  const card = sp.get("card");
  if (card) {
    if (!/^\d{1,15}$/.test(card) || Number(card) <= 0) throw new TxnBadRequest("card must be a card id.");
    f.card = Number(card);
  }
  const category = sp.get("category");
  if (category && allowed.category !== false) {
    if (!(CATEGORY_IDS as readonly string[]).includes(category)) throw new TxnBadRequest("Unknown category.");
    f.category = category;
  }
  const label = (sp.get("label") || "").trim();
  if (label) {
    if (label.length > 40) throw new TxnBadRequest("label is too long.");
    if (label === "none") f.label = { kind: "none" };
    else if (/^\d{1,15}$/.test(label)) f.label = { kind: "id", id: Number(label) };
    else f.label = { kind: "name", name: label };
  }
  if (allowed.q !== false) {
    const q = (sp.get("q") || "").trim().slice(0, 100);
    if (q) f.q = q;
  }
  if (allowed.amount !== false) {
    f.min = num(sp.get("min"), "min");
    f.max = num(sp.get("max"), "max");
  }
  const ex = sp.get("excluded");
  if (ex !== null && ex !== "") {
    if (ex !== "0" && ex !== "1" && ex !== "all") throw new TxnBadRequest("excluded must be 0, 1 or all.");
    f.excluded = ex;
  }
  if (allowed.review !== false && sp.get("review") === "1") f.review = true;
  return f;
}

/** Verify that the card and label named in the filters belong to the caller (404 otherwise) and resolve a label name to its id. */
export async function verifyFilters(email: string, f: Filters): Promise<Filters & { labelId?: number }> {
  await initDb();
  const db = getDb();
  const out: Filters & { labelId?: number } = { ...f };
  if (f.card !== undefined) {
    const r = (await db.execute({ sql: "SELECT id FROM user_cards WHERE id=? AND user_email=?", args: [f.card, email] })).rows[0];
    if (!r) throw new TxnBadRequest("Card not found.", 404);
  }
  if (f.label && f.label.kind !== "none") {
    let id: number | undefined;
    if (f.label.kind === "id") {
      const r = (await db.execute({ sql: "SELECT id FROM txn_labels WHERE id=? AND user_email=?", args: [f.label.id, email] })).rows[0] as unknown as { id: number } | undefined;
      id = r ? Number(r.id) : undefined;
    } else {
      // case-insensitive in JS (Unicode-aware); the UNIQUE index itself only folds ASCII
      const rows = (await db.execute({ sql: "SELECT id, name FROM txn_labels WHERE user_email=?", args: [email] })).rows as unknown as { id: number; name: string }[];
      id = rows.find((r) => String(r.name).toLowerCase() === (f.label as { name: string }).name.toLowerCase())?.id;
    }
    if (id === undefined) throw new TxnBadRequest("Label not found.", 404);
    out.labelId = Number(id);
  }
  return out;
}

export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** WHERE clause over `card_transactions t` for the caller. `f` must have passed verifyFilters. */
export function whereSql(email: string, f: Filters & { labelId?: number }): { sql: string; args: (string | number)[] } {
  const w = ["t.user_email=?"];
  const args: (string | number)[] = [email];
  if (f.from) { w.push("t.posted_on>=?"); args.push(f.from); }
  if (f.to) { w.push("t.posted_on<=?"); args.push(f.to); }
  if (f.card !== undefined) { w.push("t.user_card_id=?"); args.push(f.card); }
  if (f.category) { w.push("t.category=?"); args.push(f.category); }
  if (f.label?.kind === "none") w.push("NOT EXISTS (SELECT 1 FROM txn_label_links k WHERE k.txn_id=t.id)");
  else if (f.labelId !== undefined) { w.push("EXISTS (SELECT 1 FROM txn_label_links k WHERE k.txn_id=t.id AND k.label_id=?)"); args.push(f.labelId); }
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    w.push("(t.merchant LIKE ? ESCAPE '\\' OR t.note LIKE ? ESCAPE '\\')");
    args.push(like, like);
  }
  if (f.min !== undefined) { w.push("t.amount>=?"); args.push(f.min); }
  if (f.max !== undefined) { w.push("t.amount<=?"); args.push(f.max); }
  if (f.excluded === "0") w.push("COALESCE(t.excluded,0)=0");
  else if (f.excluded === "1") w.push("t.excluded=1");
  if (f.review) w.push("COALESCE(t.reviewed,0)=0 AND t.category='other'");
  return { sql: w.join(" AND "), args };
}
