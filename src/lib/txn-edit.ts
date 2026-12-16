// Wallet-wide transaction list, single edit, bulk actions and "similar" lookups (docs/23).
// Every query is scoped by the caller's lower-cased email; ids from the URL/body are verified to belong to the caller (404 otherwise).
import type { InStatement } from "@libsql/client";
import { getDb, initDb } from "./db";
import { normalizeDescription } from "./txn-categorize";
import { escapeLike, verifyFilters, whereSql, type Filters } from "./txn-filters";
import { ensureLabelIds, labelMap, labelsForTxns, parseLabelNames } from "./txn-labels-store";
import { createRule, hasEffect, listRules, updateRule } from "./txn-rules-store";
import { TxnBadRequest, merchantIdFor, validDate } from "./txn-store";
import { MAX_ANALYSIS_ROWS, MAX_BULK_IDS, MAX_RULES_PER_USER, MAX_RULE_PATTERN, type TxnView } from "./txn-types";
import { CATEGORY_IDS } from "./wallet-types";

type Row = Record<string, unknown>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const chunk = <T,>(a: T[], n: number): T[][] => { const o: T[][] = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

const CARD_NAME_SQL = "COALESCE(NULLIF(u.nickname,''), NULLIF(c.name,''), NULLIF(u.custom_name,''), 'Card')";
const SELECT_VIEW = `SELECT t.id, t.user_card_id, t.posted_on, t.merchant, t.amount, t.category, t.merchant_id, t.note, t.source, t.external_id, t.created_at, COALESCE(t.excluded,0) excluded, COALESCE(t.reviewed,0) reviewed, ${CARD_NAME_SQL} AS card_name, COALESCE(u.last4,'') last4 FROM card_transactions t LEFT JOIN user_cards u ON u.id=t.user_card_id LEFT JOIN cards c ON c.id=u.card_id`;

function toView(r: Row, labels: TxnView["labels"]): TxnView {
  return {
    id: Number(r.id), user_card_id: Number(r.user_card_id), card_name: String(r.card_name ?? "Card"), last4: String(r.last4 ?? ""),
    posted_on: String(r.posted_on), merchant: String(r.merchant ?? ""), amount: Number(r.amount), category: String(r.category ?? "other"),
    merchant_id: String(r.merchant_id ?? ""), note: String(r.note ?? ""), source: String(r.source || "manual"), external_id: String(r.external_id ?? ""),
    created_at: String(r.created_at ?? ""), excluded: Number(r.excluded) ? 1 : 0, reviewed: Number(r.reviewed) ? 1 : 0, labels,
  };
}

// ---------------------------------------------------------------- list

export type ListQuery = { filters: Filters; sort: "date" | "amount"; dir: "asc" | "desc"; page: number; pageSize: number };

export async function listTransactions(email: string, q: ListQuery): Promise<{ transactions: TxnView[]; total: number; sum: number; page: number; pageSize: number }> {
  const f = await verifyFilters(email, q.filters);
  const w = whereSql(email, f);
  const db = getDb();
  const dir = q.dir === "asc" ? "ASC" : "DESC";
  const order = q.sort === "amount" ? `t.amount ${dir}, t.id ${dir}` : `t.posted_on ${dir}, t.id ${dir}`;
  const [rows, agg] = await Promise.all([
    db.execute({ sql: `${SELECT_VIEW} WHERE ${w.sql} ORDER BY ${order} LIMIT ? OFFSET ?`, args: [...w.args, q.pageSize, (q.page - 1) * q.pageSize] }),
    db.execute({ sql: `SELECT COUNT(*) n, COALESCE(SUM(t.amount),0) s FROM card_transactions t WHERE ${w.sql}`, args: w.args }),
  ]);
  const list = rows.rows as unknown as Row[];
  const labels = await labelsForTxns(email, list.map((r) => Number(r.id)));
  const a = agg.rows[0] as unknown as { n: number; s: number };
  return { transactions: list.map((r) => toView(r, labels.get(Number(r.id)) ?? [])), total: Number(a.n), sum: r2(Number(a.s)), page: q.page, pageSize: q.pageSize };
}

export async function getTxnView(email: string, id: number): Promise<TxnView | null> {
  await initDb();
  const r = (await getDb().execute({ sql: `${SELECT_VIEW} WHERE t.id=? AND t.user_email=?`, args: [id, email] })).rows[0] as unknown as Row | undefined;
  if (!r) return null;
  return toView(r, (await labelsForTxns(email, [id])).get(id) ?? []);
}

// ---------------------------------------------------------------- similar

/** Rows of the caller whose NORMALISED merchant text equals that of `merchant` (excluding `exceptId`). Capped at 20,000 candidates. */
export async function findSimilar(email: string, merchant: string, exceptId: number): Promise<{ ids: number[]; norm: string }> {
  const norm = normalizeDescription(merchant);
  if (!norm) return { ids: [], norm };
  // prefilter on the longest plain-ASCII token (apostrophes do not split tokens in normalizeDescription); "seven eleven" comes from "7-11" text, so no prefilter then
  const tok = norm.split(" ").filter((t) => /^[a-z]{3,}$/.test(t) && t !== "seven" && t !== "eleven").sort((a, b) => b.length - a.length)[0];
  const stripped = "lower(replace(replace(replace(t.merchant, '''', ''), char(8217), ''), '`', ''))";
  const sql = tok && !norm.includes("seven eleven")
    ? `SELECT t.id, t.merchant FROM card_transactions t WHERE t.user_email=? AND t.id<>? AND ${stripped} LIKE ? ESCAPE '\\' LIMIT ?`
    : "SELECT t.id, t.merchant FROM card_transactions t WHERE t.user_email=? AND t.id<>? LIMIT ?";
  const args: (string | number)[] = tok && !norm.includes("seven eleven") ? [email, exceptId, `%${escapeLike(tok)}%`, MAX_ANALYSIS_ROWS] : [email, exceptId, MAX_ANALYSIS_ROWS];
  const rows = (await getDb().execute({ sql, args })).rows as unknown as Row[];
  return { ids: rows.filter((r) => normalizeDescription(String(r.merchant ?? "")) === norm).map((r) => Number(r.id)), norm };
}

// ---------------------------------------------------------------- patch one

function parseExcluded(v: unknown): number {
  if (v === 0 || v === 1 || v === true || v === false) return v ? 1 : 0;
  throw new TxnBadRequest("excluded must be 0, 1, true or false.");
}
function parseBool(v: unknown, what: string): boolean {
  if (v === true || v === false) return v;
  throw new TxnBadRequest(`${what} must be true or false.`);
}

export type PatchResult = { transaction: TxnView; similar: number; similar_ids: number[]; updated_similar?: number; rule_id?: number };

/**
 * Edit one transaction. Body fields (all optional, at least one): posted_on, merchant, amount, category, note, excluded, reviewed,
 * labels (names, replaces the set; unknown names are created), apply_similar (copy category/excluded/labels to every row with the
 * same normalised merchant), create_rule (store an exact rule for this merchant from category/excluded/labels).
 * reviewed=1 is set when the category changes (or when `reviewed` is sent).
 */
export async function patchTransaction(email: string, id: number, b: Record<string, unknown>): Promise<PatchResult> {
  await initDb();
  const db = getDb();
  const cur = (await db.execute({ sql: "SELECT id, merchant, category, merchant_id, amount, posted_on, COALESCE(reviewed,0) reviewed FROM card_transactions WHERE id=? AND user_email=?", args: [id, email] })).rows[0] as unknown as Row | undefined;
  if (!cur) throw new TxnBadRequest("Transaction not found.", 404);

  const known = ["posted_on", "merchant", "amount", "category", "note", "excluded", "reviewed", "labels", "apply_similar", "create_rule"];
  if (!known.some((k) => b[k] !== undefined)) throw new TxnBadRequest(`Nothing to update (${known.join(", ")}).`);
  const sets: string[] = [];
  const args: (string | number)[] = [];
  let merchant = String(cur.merchant ?? "");
  let category = String(cur.category ?? "other");
  let categoryGiven: string | undefined;
  let excluded: number | undefined;
  if (b.posted_on !== undefined) {
    if (!validDate(b.posted_on)) throw new TxnBadRequest("posted_on must be a real date (YYYY-MM-DD).");
    sets.push("posted_on=?"); args.push(b.posted_on);
  }
  if (b.merchant !== undefined) {
    if (typeof b.merchant !== "string" || !b.merchant.trim()) throw new TxnBadRequest("merchant is required.");
    const m = b.merchant.replace(/\s+/g, " ").trim();
    if (m.length > 200) throw new TxnBadRequest("merchant is longer than 200 characters.");
    merchant = m; sets.push("merchant=?"); args.push(m);
  }
  if (b.amount !== undefined) {
    if (typeof b.amount !== "number" || !Number.isFinite(b.amount) || Math.abs(b.amount) >= 10_000_000) throw new TxnBadRequest("amount must be a non-zero number below 10,000,000.");
    const a = Math.round(b.amount * 100) / 100;
    if (a === 0) throw new TxnBadRequest("amount must be a non-zero number below 10,000,000.");
    sets.push("amount=?"); args.push(a);
  }
  if (b.category !== undefined) {
    if (typeof b.category !== "string" || !(CATEGORY_IDS as readonly string[]).includes(b.category)) throw new TxnBadRequest("Unknown category.");
    categoryGiven = b.category;
  }
  if (b.note !== undefined) {
    if (typeof b.note !== "string" || b.note.length > 200) throw new TxnBadRequest("note must be a string of at most 200 characters.");
    sets.push("note=?"); args.push(b.note.trim());
  }
  if (b.excluded !== undefined) { excluded = parseExcluded(b.excluded); sets.push("excluded=?"); args.push(excluded); }
  let reviewedFlag: number | undefined;
  if (b.reviewed !== undefined) reviewedFlag = parseExcluded(b.reviewed);
  const labelNames = b.labels !== undefined ? parseLabelNames(b.labels) : undefined;
  const applySimilar = b.apply_similar !== undefined ? parseBool(b.apply_similar, "apply_similar") : false;
  const createRuleFlag = b.create_rule !== undefined ? parseBool(b.create_rule, "create_rule") : false;
  if ((applySimilar || createRuleFlag) && categoryGiven === undefined && excluded === undefined && labelNames === undefined) {
    throw new TxnBadRequest("apply_similar / create_rule need a category, excluded or labels in the same request.");
  }

  const categoryChanged = categoryGiven !== undefined && categoryGiven !== category;
  if (categoryGiven !== undefined) category = categoryGiven;
  if (categoryGiven !== undefined || b.merchant !== undefined) { sets.push("category=?", "merchant_id=?"); args.push(category, merchantIdFor(merchant, category)); }
  const reviewed = reviewedFlag ?? (categoryChanged ? 1 : undefined);
  if (reviewed !== undefined) { sets.push("reviewed=?"); args.push(reviewed); }

  // "similar" means the same normalised merchant as the row after this edit (the same text the rule would match)
  const sim = await findSimilar(email, merchant, id);
  const normNew = normalizeDescription(merchant);
  const labelIds = labelNames ? [...(await ensureLabelIds(email, labelNames)).values()] : undefined;

  const stmts: InStatement[] = [];
  if (sets.length) stmts.push({ sql: `UPDATE card_transactions SET ${sets.join(", ")} WHERE id=? AND user_email=?`, args: [...args, id, email] });
  if (labelIds) {
    stmts.push({ sql: "DELETE FROM txn_label_links WHERE txn_id=(SELECT id FROM card_transactions WHERE id=? AND user_email=?)", args: [id, email] });
    for (const l of [...new Set(labelIds)]) stmts.push({ sql: "INSERT OR IGNORE INTO txn_label_links (txn_id, label_id) SELECT id, ? FROM card_transactions WHERE id=? AND user_email=?", args: [l, id, email] });
  }
  let updatedSimilar: number | undefined;
  if (applySimilar && sim.ids.length) {
    const simRows = (await db.execute({ sql: `SELECT id, merchant FROM card_transactions WHERE user_email=? AND id IN (${sim.ids.slice(0, 5000).map(() => "?").join(",")})`, args: [email, ...sim.ids.slice(0, 5000)] })).rows as unknown as Row[];
    stmts.push(...similarStatements(email, simRows, { category: categoryGiven, excluded, labelIds }));
    updatedSimilar = simRows.length;
  } else if (applySimilar) updatedSimilar = 0;
  let ruleId: number | undefined;
  if (createRuleFlag) {
    if (!normNew) throw new TxnBadRequest("This merchant text has no letters to build a rule from.");
    if (normNew.length > MAX_RULE_PATTERN) throw new TxnBadRequest(`The merchant text is too long for a rule (more than ${MAX_RULE_PATTERN} characters).`);
    const existing = (await listRules(email)).find((r) => r.match === "exact" && r.pattern.toLowerCase() === normNew);
    const patchBody = { pattern: normNew, match: "exact" as const, set_category: categoryGiven ?? undefined, set_excluded: excluded === 1 ? 1 : undefined, set_labels: labelIds && labelIds.length ? labelIds : undefined };
    if (existing) {
      ruleId = (await updateRule(email, existing.id, { ...stripUndef(patchBody) })).id;
    } else {
      if ((await listRules(email)).length >= MAX_RULES_PER_USER) throw new TxnBadRequest(`At most ${MAX_RULES_PER_USER} rules. Delete one first.`);
      const rb = { pattern: normNew, match: "exact" as const, set_category: categoryGiven ?? "", set_excluded: excluded === 1 ? 1 : 0, set_labels: labelIds ?? [] };
      if (!hasEffect({ set_category: rb.set_category, set_labels: rb.set_labels, set_excluded: rb.set_excluded })) throw new TxnBadRequest("Nothing to put in a rule (set a category, label or exclude).");
      ruleId = (await createRule(email, rb)).id;
    }
  }
  if (stmts.length) await db.batch(stmts, "write");
  const view = (await getTxnView(email, id))!;
  return { transaction: view, similar: sim.ids.length, similar_ids: sim.ids.slice(0, MAX_BULK_IDS), updated_similar: updatedSimilar, rule_id: ruleId };
}

const stripUndef = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
/** UPDATE/INSERT statements that copy category / excluded / labels onto rows (grouped, merchant_id recomputed per merchant). */
function similarStatements(email: string, rows: Row[], what: { category?: string; excluded?: number; labelIds?: number[] }): InStatement[] {
  const stmts: InStatement[] = [];
  const ids = rows.map((r) => Number(r.id));
  if (what.category !== undefined) {
    const groups = new Map<string, number[]>();
    for (const r of rows) {
      const k = merchantIdFor(String(r.merchant ?? ""), what.category);
      const g = groups.get(k) ?? [];
      g.push(Number(r.id)); groups.set(k, g);
    }
    for (const [mid, gids] of groups) for (const part of chunk(gids, 400)) stmts.push({ sql: `UPDATE card_transactions SET category=?, merchant_id=?, reviewed=1 WHERE user_email=? AND id IN (${part.map(() => "?").join(",")})`, args: [what.category, mid, email, ...part] });
  }
  if (what.excluded !== undefined) for (const part of chunk(ids, 400)) stmts.push({ sql: `UPDATE card_transactions SET excluded=? WHERE user_email=? AND id IN (${part.map(() => "?").join(",")})`, args: [what.excluded, email, ...part] });
  if (what.labelIds?.length) {
    const pairs = ids.flatMap((id) => what.labelIds!.map((l) => [id, l] as const));
    for (const part of chunk(pairs, 200)) stmts.push({ sql: `INSERT OR IGNORE INTO txn_label_links (txn_id, label_id) VALUES ${part.map(() => "(?,?)").join(",")}`, args: part.flat() });
  }
  return stmts;
}

export async function deleteTransaction(email: string, id: number): Promise<void> {
  await initDb();
  const own = (await getDb().execute({ sql: "SELECT id FROM card_transactions WHERE id=? AND user_email=?", args: [id, email] })).rows[0];
  if (!own) throw new TxnBadRequest("Transaction not found.", 404);
  await getDb().batch([
    { sql: "DELETE FROM txn_label_links WHERE txn_id=(SELECT id FROM card_transactions WHERE id=? AND user_email=?)", args: [id, email] },
    { sql: "DELETE FROM card_transactions WHERE id=? AND user_email=?", args: [id, email] },
  ], "write");
}

// ---------------------------------------------------------------- bulk

export type BulkResult = { updated: number; deleted: number };

/**
 * { ids (<= 500), set?: {category?, excluded?}, add_labels?: names, remove_labels?: names, delete?: true }.
 * All ids must belong to the caller (404 otherwise, nothing is changed). One atomic db.batch.
 */
export async function bulkEdit(email: string, b: Record<string, unknown>): Promise<BulkResult> {
  await initDb();
  const db = getDb();
  if (!Array.isArray(b.ids) || !b.ids.length) throw new TxnBadRequest("ids must be a non-empty array.");
  if (b.ids.length > MAX_BULK_IDS) throw new TxnBadRequest(`At most ${MAX_BULK_IDS} ids per request.`);
  const ids: number[] = [];
  for (const x of b.ids) {
    if (typeof x !== "number" || !Number.isSafeInteger(x) || x <= 0) throw new TxnBadRequest("ids must be positive integers.");
    ids.push(x);
  }
  const uniq = [...new Set(ids)];
  let setCategory: string | undefined;
  let setExcluded: number | undefined;
  if (b.set !== undefined && b.set !== null) {
    if (typeof b.set !== "object" || Array.isArray(b.set)) throw new TxnBadRequest("set must be an object.");
    const s = b.set as Record<string, unknown>;
    if (s.category !== undefined) {
      if (typeof s.category !== "string" || !(CATEGORY_IDS as readonly string[]).includes(s.category)) throw new TxnBadRequest("Unknown category.");
      setCategory = s.category;
    }
    if (s.excluded !== undefined) setExcluded = parseExcluded(s.excluded);
    if (setCategory === undefined && setExcluded === undefined) throw new TxnBadRequest("set needs category or excluded.");
  }
  const add = b.add_labels !== undefined ? parseLabelNames(b.add_labels, "add_labels") : [];
  const remove = b.remove_labels !== undefined ? parseLabelNames(b.remove_labels, "remove_labels") : [];
  const del = b.delete !== undefined ? parseBool(b.delete, "delete") : false;
  if (del && (setCategory !== undefined || setExcluded !== undefined || add.length || remove.length)) throw new TxnBadRequest("delete cannot be combined with other actions.");
  if (!del && setCategory === undefined && setExcluded === undefined && !add.length && !remove.length) throw new TxnBadRequest("Nothing to do: give set, add_labels, remove_labels or delete.");

  const ph = uniq.map(() => "?").join(",");
  const owned = (await db.execute({ sql: `SELECT id, merchant FROM card_transactions WHERE user_email=? AND id IN (${ph})`, args: [email, ...uniq] })).rows as unknown as Row[];
  if (owned.length !== uniq.length) throw new TxnBadRequest("Some transactions were not found.", 404);

  const stmts: InStatement[] = [];
  if (del) {
    stmts.push({ sql: `DELETE FROM txn_label_links WHERE txn_id IN (SELECT id FROM card_transactions WHERE user_email=? AND id IN (${ph}))`, args: [email, ...uniq] });
    stmts.push({ sql: `DELETE FROM card_transactions WHERE user_email=? AND id IN (${ph})`, args: [email, ...uniq] });
    const res = await db.batch(stmts, "write");
    return { updated: 0, deleted: res[1].rowsAffected };
  }
  if (setCategory !== undefined || setExcluded !== undefined) stmts.push(...similarStatements(email, owned, { category: setCategory, excluded: setExcluded }));
  if (add.length) {
    const lid = await ensureLabelIds(email, add);
    const pairs = uniq.flatMap((id) => [...new Set(add.map((n) => lid.get(n.toLowerCase())!))].map((l) => [id, l] as const));
    for (const part of chunk(pairs, 200)) stmts.push({ sql: `INSERT OR IGNORE INTO txn_label_links (txn_id, label_id) VALUES ${part.map(() => "(?,?)").join(",")}`, args: part.flat() });
  }
  if (remove.length) {
    // names resolve in JS (Unicode-aware lower-casing, same as everywhere else); SQLite's lower()/NOCASE only fold ASCII
    const lm = await labelMap(email);
    const rmIds = [...new Set(remove.map((n) => lm.byLower.get(n.toLowerCase())?.id).filter((x): x is number => x !== undefined))];
    if (rmIds.length) stmts.push({ sql: `DELETE FROM txn_label_links WHERE txn_id IN (${ph}) AND label_id IN (${rmIds.map(() => "?").join(",")})`, args: [...uniq, ...rmIds] });
  }
  await db.batch(stmts, "write");
  return { updated: uniq.length, deleted: 0 };
}

