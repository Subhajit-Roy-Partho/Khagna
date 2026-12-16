// Rule storage and "apply to existing rows" (docs/23). Rules themselves are evaluated by txn-rules.ts.
import type { InStatement } from "@libsql/client";
import { getDb, initDb } from "./db";
import { TxnBadRequest, merchantIdFor } from "./txn-store";
import { applyCompiled, compileRules, normalizePattern, type RuleInput } from "./txn-rules";
import { ensureLabelIds, labelMap, validateLabelName, verifyLabelIds } from "./txn-labels-store";
import { MAX_LABELS_PER_TXN, MAX_RULES_PER_USER, MAX_RULE_PATTERN, MAX_ANALYSIS_ROWS, type TxnRule } from "./txn-types";
import { CATEGORY_IDS } from "./wallet-types";

type Row = Record<string, unknown>;

function parseLabelsJson(s: unknown): number[] {
  try {
    const v = JSON.parse(String(s ?? "[]"));
    return Array.isArray(v) ? v.filter((x): x is number => Number.isSafeInteger(x) && x > 0) : [];
  } catch { return []; }
}

/** All rules of the user; label ids that no longer exist are dropped. */
export async function listRules(email: string): Promise<TxnRule[]> {
  await initDb();
  const db = getDb();
  const [rows, labels] = await Promise.all([
    db.execute({ sql: "SELECT * FROM txn_rules WHERE user_email=? ORDER BY priority DESC, id ASC", args: [email] }),
    labelMap(email),
  ]);
  return (rows.rows as unknown as Row[]).map((r) => ({
    id: Number(r.id),
    pattern: String(r.pattern),
    match: (String(r.match) === "exact" ? "exact" : "contains") as TxnRule["match"],
    set_category: String(r.set_category ?? ""),
    set_labels: parseLabelsJson(r.set_labels).filter((id) => labels.byId.has(id)),
    set_excluded: Number(r.set_excluded) ? 1 : 0,
    priority: Number(r.priority) || 0,
    created_at: String(r.created_at ?? ""),
  }));
}

export async function loadRuleInputs(email: string): Promise<RuleInput[]> {
  return (await listRules(email)).map(({ id, pattern, match, set_category, set_labels, set_excluded, priority }) => ({ id, pattern, match, set_category, set_labels, set_excluded, priority }));
}

export type RuleBody = { pattern?: string; match?: "contains" | "exact"; set_category?: string; set_labels?: (number | string)[]; set_excluded?: number; priority?: number };

/** Strict validation of a rule body; `partial` allows omitted fields (PATCH). Does NOT touch the database. */
export function validateRuleBody(b: Record<string, unknown>, partial: boolean): RuleBody {
  const out: RuleBody = {};
  if (b.pattern !== undefined || !partial) {
    if (typeof b.pattern !== "string") throw new TxnBadRequest("pattern is required.");
    const p = b.pattern.replace(/\s+/g, " ").trim();
    if (!p || p.length > MAX_RULE_PATTERN) throw new TxnBadRequest(`pattern must be 1 to ${MAX_RULE_PATTERN} characters.`);
    if (!normalizePattern(p)) throw new TxnBadRequest("pattern must contain letters (digits, store numbers and noise words are ignored when matching).");
    out.pattern = p;
  }
  if (b.match !== undefined) {
    if (b.match !== "contains" && b.match !== "exact") throw new TxnBadRequest("match must be 'contains' or 'exact'.");
    out.match = b.match;
  } else if (!partial) out.match = "contains";
  if (b.set_category !== undefined && b.set_category !== null) {
    if (typeof b.set_category !== "string" || (b.set_category !== "" && !(CATEGORY_IDS as readonly string[]).includes(b.set_category))) throw new TxnBadRequest("set_category must be empty or a known category.");
    out.set_category = b.set_category;
  } else if (!partial) out.set_category = "";
  if (b.set_excluded !== undefined && b.set_excluded !== null) {
    if (!(b.set_excluded === 0 || b.set_excluded === 1 || b.set_excluded === true || b.set_excluded === false)) throw new TxnBadRequest("set_excluded must be 0, 1, true or false.");
    out.set_excluded = b.set_excluded ? 1 : 0;
  } else if (!partial) out.set_excluded = 0;
  if (b.priority !== undefined && b.priority !== null) {
    if (typeof b.priority !== "number" || !Number.isInteger(b.priority) || b.priority < -1000 || b.priority > 1000) throw new TxnBadRequest("priority must be an integer between -1000 and 1000.");
    out.priority = b.priority;
  } else if (!partial) out.priority = 0;
  if (b.set_labels !== undefined && b.set_labels !== null) {
    if (!Array.isArray(b.set_labels) || b.set_labels.length > MAX_LABELS_PER_TXN) throw new TxnBadRequest(`set_labels must be an array of at most ${MAX_LABELS_PER_TXN} label ids or names.`);
    out.set_labels = b.set_labels.map((x) => {
      if (typeof x === "number") {
        if (!Number.isSafeInteger(x) || x <= 0) throw new TxnBadRequest("set_labels ids must be positive integers.");
        return x;
      }
      return validateLabelName(x, "Each entry of set_labels");
    });
  } else if (!partial) out.set_labels = [];
  return out;
}

/** Label entries (ids verified as the caller's, names created) -> sorted unique ids. */
export async function resolveRuleLabels(email: string, entries: (number | string)[]): Promise<number[]> {
  const ids = entries.filter((x): x is number => typeof x === "number");
  const names = entries.filter((x): x is string => typeof x === "string");
  await verifyLabelIds(email, ids);
  const created = await ensureLabelIds(email, names);
  return [...new Set([...ids, ...created.values()])].sort((a, b) => a - b);
}

const hasEffect = (r: { set_category: string; set_labels: number[]; set_excluded: number }) => !!r.set_category || r.set_labels.length > 0 || r.set_excluded === 1;

export async function createRule(email: string, body: RuleBody): Promise<TxnRule> {
  await initDb();
  const db = getDb();
  const n = Number(((await db.execute({ sql: "SELECT COUNT(*) n FROM txn_rules WHERE user_email=?", args: [email] })).rows[0] as unknown as Row).n);
  if (n >= MAX_RULES_PER_USER) throw new TxnBadRequest(`At most ${MAX_RULES_PER_USER} rules. Delete one first.`);
  // an incomplete rule is rejected before any label is created
  const named = (body.set_labels ?? []).length > 0;
  if (!body.set_category && !body.set_excluded && !named) throw new TxnBadRequest("A rule needs at least one effect: set_category, set_labels or set_excluded.");
  const labels = await resolveRuleLabels(email, body.set_labels ?? []);
  const r = await db.execute({
    sql: "INSERT INTO txn_rules (user_email, pattern, match, set_category, set_labels, set_excluded, priority) VALUES (?,?,?,?,?,?,?)",
    args: [email, body.pattern!, body.match ?? "contains", body.set_category ?? "", JSON.stringify(labels), body.set_excluded ?? 0, body.priority ?? 0],
  });
  return (await getRule(email, Number(r.lastInsertRowid)))!;
}

export async function getRule(email: string, id: number): Promise<TxnRule | null> {
  return (await listRules(email)).find((r) => r.id === id) ?? null;
}

export async function updateRule(email: string, id: number, body: RuleBody): Promise<TxnRule> {
  const cur = await getRule(email, id);
  if (!cur) throw new TxnBadRequest("Rule not found.", 404);
  const next = {
    set_category: body.set_category ?? cur.set_category,
    set_excluded: body.set_excluded ?? cur.set_excluded,
    set_labels: body.set_labels !== undefined ? body.set_labels : cur.set_labels,
  };
  if (!next.set_category && !next.set_excluded && next.set_labels.length === 0) throw new TxnBadRequest("A rule needs at least one effect: set_category, set_labels or set_excluded.");
  const sets: string[] = [];
  const args: (string | number)[] = [];
  if (body.pattern !== undefined) { sets.push("pattern=?"); args.push(body.pattern); }
  if (body.match !== undefined) { sets.push("match=?"); args.push(body.match); }
  if (body.set_category !== undefined) { sets.push("set_category=?"); args.push(body.set_category); }
  if (body.set_excluded !== undefined) { sets.push("set_excluded=?"); args.push(body.set_excluded); }
  if (body.priority !== undefined) { sets.push("priority=?"); args.push(body.priority); }
  if (body.set_labels !== undefined) { sets.push("set_labels=?"); args.push(JSON.stringify(await resolveRuleLabels(email, body.set_labels))); }
  if (!sets.length) throw new TxnBadRequest("Nothing to update.");
  await getDb().execute({ sql: `UPDATE txn_rules SET ${sets.join(",")} WHERE id=? AND user_email=?`, args: [...args, id, email] });
  return (await getRule(email, id))!;
}

export async function deleteRule(email: string, id: number): Promise<void> {
  const cur = await getRule(email, id);
  if (!cur) throw new TxnBadRequest("Rule not found.", 404);
  await getDb().execute({ sql: "DELETE FROM txn_rules WHERE id=? AND user_email=?", args: [id, email] });
}

export { hasEffect };

// ---------------------------------------------------------------- apply to existing rows

export type ApplyResult = {
  dry_run: boolean;
  scanned: number;
  /** rows matched by at least one rule */
  matched: number;
  /** rows that would change (dry run) or did change; always the same number */
  would_change: number;
  /** rows actually changed: 0 on a dry run */
  changed: number;
  category_changes: number;
  excluded_changes: number;
  labels_added: number;
  truncated: boolean;
};

const chunk = <T,>(a: T[], n: number): T[][] => { const o: T[][] = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

/**
 * Apply the rules (or only `ruleId`) to the user's UNREVIEWED rows (reviewed=1 rows are never changed).
 * A rule's category replaces the stored one, a rule exclusion sets excluded=1, labels are added. Rule changes never mark a row reviewed.
 */
export async function applyRulesToExisting(email: string, opts: { ruleId?: number; dryRun?: boolean }): Promise<ApplyResult> {
  await initDb();
  const db = getDb();
  let rules = await loadRuleInputs(email);
  if (opts.ruleId !== undefined) {
    rules = rules.filter((r) => r.id === opts.ruleId);
    if (!rules.length) throw new TxnBadRequest("Rule not found.", 404);
  }
  const compiled = compileRules(rules);
  const res: ApplyResult = { dry_run: !!opts.dryRun, scanned: 0, matched: 0, would_change: 0, changed: 0, category_changes: 0, excluded_changes: 0, labels_added: 0, truncated: false };
  if (!compiled.length) return res;
  const rows = (await db.execute({
    sql: "SELECT id, merchant, category, merchant_id, excluded FROM card_transactions WHERE user_email=? AND reviewed=0 ORDER BY id LIMIT ?",
    args: [email, MAX_ANALYSIS_ROWS + 1],
  })).rows as unknown as Row[];
  if (rows.length > MAX_ANALYSIS_ROWS) { res.truncated = true; rows.length = MAX_ANALYSIS_ROWS; }
  res.scanned = rows.length;
  const maxId = rows.length ? Number(rows[rows.length - 1].id) : 0;
  const links = new Map<number, Set<number>>();
  const lres = (await db.execute({
    sql: "SELECT k.txn_id, k.label_id FROM txn_label_links k JOIN card_transactions t ON t.id=k.txn_id WHERE t.user_email=? AND t.reviewed=0 AND t.id<=?",
    args: [email, maxId],
  })).rows as unknown as Row[];
  for (const l of lres) {
    const s = links.get(Number(l.txn_id)) ?? new Set<number>();
    s.add(Number(l.label_id));
    links.set(Number(l.txn_id), s);
  }

  const catGroups = new Map<string, number[]>(); // "category\u0000merchant_id" -> ids
  const excludeIds: number[] = [];
  const newLinks: [number, number][] = [];
  const changedIds = new Set<number>();
  for (const r of rows) {
    const id = Number(r.id);
    const o = applyCompiled(compiled, String(r.merchant ?? ""));
    if (!o.matched.length) continue;
    res.matched++;
    if (o.category && o.category !== String(r.category)) {
      const k = `${o.category}\u0000${merchantIdFor(String(r.merchant ?? ""), o.category)}`;
      const g = catGroups.get(k) ?? [];
      g.push(id); catGroups.set(k, g);
      res.category_changes++; changedIds.add(id);
    }
    if (o.excluded && !Number(r.excluded)) { excludeIds.push(id); res.excluded_changes++; changedIds.add(id); }
    const have = links.get(id);
    for (const l of o.labels) if (!have?.has(l)) { newLinks.push([id, l]); res.labels_added++; changedIds.add(id); }
  }
  res.would_change = changedIds.size;
  if (opts.dryRun || !res.would_change) return res;
  res.changed = res.would_change;

  const stmts: InStatement[] = [];
  for (const [k, ids] of catGroups) {
    const [category, merchantId] = k.split("\u0000");
    for (const part of chunk(ids, 400)) stmts.push({ sql: `UPDATE card_transactions SET category=?, merchant_id=? WHERE user_email=? AND reviewed=0 AND id IN (${part.map(() => "?").join(",")})`, args: [category, merchantId, email, ...part] });
  }
  for (const part of chunk(excludeIds, 400)) stmts.push({ sql: `UPDATE card_transactions SET excluded=1 WHERE user_email=? AND reviewed=0 AND id IN (${part.map(() => "?").join(",")})`, args: [email, ...part] });
  for (const part of chunk(newLinks, 200)) stmts.push({ sql: `INSERT OR IGNORE INTO txn_label_links (txn_id, label_id) VALUES ${part.map(() => "(?,?)").join(",")}`, args: part.flat() });
  await db.batch(stmts, "write");
  return res;
}
