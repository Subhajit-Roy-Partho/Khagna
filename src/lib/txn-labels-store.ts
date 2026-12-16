// Label storage (docs/23). Every function takes the caller's lower-cased email and scopes by it.
import type { InStatement } from "@libsql/client";
import { getDb, initDb } from "./db";
import { TxnBadRequest } from "./txn-store";
import { MAX_LABELS_PER_TXN, MAX_LABELS_PER_USER, MAX_LABEL_NAME, type TxnLabel } from "./txn-types";

type Row = Record<string, unknown>;

export type LabelWithCount = TxnLabel & { count: number; created_at: string };

const CTRL = /[\u0000-\u001f\u007f]/;
const COLOR_RE = /^(?:#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|[a-z][a-z0-9-]{0,19})$/;

export function validateLabelName(v: unknown, what = "Label name"): string {
  if (typeof v !== "string") throw new TxnBadRequest(`${what} must be text.`);
  const s = v.replace(/\s+/g, " ").trim();
  if (!s) throw new TxnBadRequest(`${what} is required.`);
  if (s.length > MAX_LABEL_NAME) throw new TxnBadRequest(`${what} is longer than ${MAX_LABEL_NAME} characters.`);
  if (CTRL.test(s)) throw new TxnBadRequest(`${what} has control characters.`);
  return s;
}

export function validateColor(v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v !== "string" || !COLOR_RE.test(v)) throw new TxnBadRequest("color must be empty, a #hex colour or a short palette name.");
  return v;
}

/** Array of label names (<= 10, case-insensitive unique). */
export function parseLabelNames(v: unknown, field = "labels"): string[] {
  if (!Array.isArray(v)) throw new TxnBadRequest(`${field} must be an array of label names.`);
  if (v.length > MAX_LABELS_PER_TXN) throw new TxnBadRequest(`At most ${MAX_LABELS_PER_TXN} labels in ${field}.`);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of v) {
    const n = validateLabelName(x, `Each entry of ${field}`);
    if (!seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); out.push(n); }
  }
  return out;
}

const toLabel = (r: Row): LabelWithCount => ({ id: Number(r.id), name: String(r.name), color: String(r.color ?? ""), count: Number(r.n ?? 0), created_at: String(r.created_at ?? "") });

export async function listLabels(email: string): Promise<LabelWithCount[]> {
  await initDb();
  const res = await getDb().execute({
    sql: "SELECT l.id, l.name, l.color, l.created_at, (SELECT COUNT(*) FROM txn_label_links k WHERE k.label_id=l.id) n FROM txn_labels l WHERE l.user_email=? ORDER BY l.name COLLATE NOCASE",
    args: [email],
  });
  return res.rows.map((r) => toLabel(r as unknown as Row));
}

export async function getLabel(email: string, id: number): Promise<LabelWithCount | null> {
  await initDb();
  const r = (await getDb().execute({
    sql: "SELECT l.id, l.name, l.color, l.created_at, (SELECT COUNT(*) FROM txn_label_links k WHERE k.label_id=l.id) n FROM txn_labels l WHERE l.id=? AND l.user_email=?",
    args: [id, email],
  })).rows[0];
  return r ? toLabel(r as unknown as Row) : null;
}

const isUnique = (e: unknown) => /UNIQUE|constraint/i.test(String((e as Error)?.message ?? e));

export async function createLabel(email: string, name: string, color: string): Promise<LabelWithCount> {
  await initDb();
  const db = getDb();
  const n = Number(((await db.execute({ sql: "SELECT COUNT(*) n FROM txn_labels WHERE user_email=?", args: [email] })).rows[0] as unknown as Row).n);
  if (n >= MAX_LABELS_PER_USER) throw new TxnBadRequest(`At most ${MAX_LABELS_PER_USER} labels. Delete one first.`);
  try {
    const r = await db.execute({ sql: "INSERT INTO txn_labels (user_email, name, color) VALUES (?,?,?)", args: [email, name, color] });
    return (await getLabel(email, Number(r.lastInsertRowid)))!;
  } catch (e) {
    if (isUnique(e)) throw new TxnBadRequest("A label with this name already exists.", 409);
    throw e;
  }
}

export async function updateLabel(email: string, id: number, patch: { name?: string; color?: string }): Promise<LabelWithCount> {
  const cur = await getLabel(email, id);
  if (!cur) throw new TxnBadRequest("Label not found.", 404);
  const sets: string[] = [];
  const args: (string | number)[] = [];
  if (patch.name !== undefined) { sets.push("name=?"); args.push(patch.name); }
  if (patch.color !== undefined) { sets.push("color=?"); args.push(patch.color); }
  if (!sets.length) throw new TxnBadRequest("Nothing to update (name, color).");
  try {
    await getDb().execute({ sql: `UPDATE txn_labels SET ${sets.join(",")} WHERE id=? AND user_email=?`, args: [...args, id, email] });
  } catch (e) {
    if (isUnique(e)) throw new TxnBadRequest("A label with this name already exists.", 409);
    throw e;
  }
  return (await getLabel(email, id))!;
}

/** Deleting a label removes its links, never the transactions. */
export async function deleteLabel(email: string, id: number): Promise<void> {
  const cur = await getLabel(email, id);
  if (!cur) throw new TxnBadRequest("Label not found.", 404);
  await getDb().batch([
    { sql: "DELETE FROM txn_label_links WHERE label_id=(SELECT id FROM txn_labels WHERE id=? AND user_email=?)", args: [id, email] },
    { sql: "DELETE FROM txn_labels WHERE id=? AND user_email=?", args: [id, email] },
  ], "write");
}

/** Ids of the caller's labels among `ids`; throws 404 when one of them is not theirs. */
export async function verifyLabelIds(email: string, ids: number[]): Promise<void> {
  if (!ids.length) return;
  await initDb();
  const uniq = [...new Set(ids)];
  const res = await getDb().execute({ sql: `SELECT id FROM txn_labels WHERE user_email=? AND id IN (${uniq.map(() => "?").join(",")})`, args: [email, ...uniq] });
  if (res.rows.length !== uniq.length) throw new TxnBadRequest("Label not found.", 404);
}

/**
 * Label ids for `names` (case-insensitive); unknown names are created (up to the per-user limit). Call only after all
 * validation passed, so a rejected request never leaves new labels behind.
 */
export async function ensureLabelIds(email: string, names: string[]): Promise<Map<string, number>> {
  await initDb();
  const db = getDb();
  const out = new Map<string, number>();
  if (!names.length) return out;
  const have = (await db.execute({ sql: "SELECT id, name FROM txn_labels WHERE user_email=?", args: [email] })).rows as unknown as Row[];
  const byLower = new Map(have.map((r) => [String(r.name).toLowerCase(), Number(r.id)]));
  const missing = [...new Map(names.filter((n) => !byLower.has(n.toLowerCase())).map((n) => [n.toLowerCase(), n])).values()];
  if (have.length + missing.length > MAX_LABELS_PER_USER) throw new TxnBadRequest(`At most ${MAX_LABELS_PER_USER} labels. Delete one first.`);
  if (missing.length) {
    await db.batch(missing.map((n): InStatement => ({ sql: "INSERT OR IGNORE INTO txn_labels (user_email, name) VALUES (?,?)", args: [email, n] })), "write");
    const after = (await db.execute({ sql: "SELECT id, name FROM txn_labels WHERE user_email=?", args: [email] })).rows as unknown as Row[];
    for (const r of after) byLower.set(String(r.name).toLowerCase(), Number(r.id));
  }
  for (const n of names) {
    const id = byLower.get(n.toLowerCase());
    if (id !== undefined) out.set(n.toLowerCase(), id);
  }
  return out;
}

/** Names of existing labels (lower-cased) -> ids, for read-only planning (dry runs). */
export async function labelMap(email: string): Promise<{ byLower: Map<string, { id: number; name: string }>; byId: Map<number, string> }> {
  await initDb();
  const rows = (await getDb().execute({ sql: "SELECT id, name FROM txn_labels WHERE user_email=?", args: [email] })).rows as unknown as Row[];
  return {
    byLower: new Map(rows.map((r) => [String(r.name).toLowerCase(), { id: Number(r.id), name: String(r.name) }])),
    byId: new Map(rows.map((r) => [Number(r.id), String(r.name)])),
  };
}

/** Labels attached to the given transactions, keyed by txn id. */
export async function labelsForTxns(email: string, txnIds: number[]): Promise<Map<number, TxnLabel[]>> {
  const out = new Map<number, TxnLabel[]>();
  if (!txnIds.length) return out;
  const res = await getDb().execute({
    sql: `SELECT k.txn_id, b.id, b.name, b.color FROM txn_label_links k JOIN txn_labels b ON b.id=k.label_id WHERE b.user_email=? AND k.txn_id IN (${txnIds.map(() => "?").join(",")}) ORDER BY b.name COLLATE NOCASE`,
    args: [email, ...txnIds],
  });
  for (const r of res.rows as unknown as Row[]) {
    const id = Number(r.txn_id);
    const a = out.get(id) ?? [];
    a.push({ id: Number(r.id), name: String(r.name), color: String(r.color ?? "") });
    out.set(id, a);
  }
  return out;
}
