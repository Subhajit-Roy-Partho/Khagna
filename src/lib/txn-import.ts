// Wallet-wide transaction import (docs/23) and the per-card insert used by POST /api/wallet/[id]/transactions.
//  - rows are validated strictly, routed to cards (last4 / nickname / display name, never guessed), rules applied
//    BEFORE auto-categorisation, de-duplicated with the docs/10 hash, then inserted in one atomic db.batch
//  - dry_run computes the same plan and writes nothing (no rows, no labels)
import { createHash } from "node:crypto";
import type { InStatement } from "@libsql/client";
import { getDb, initDb } from "./db";
import { MAX_ROWS, MAX_TXNS_PER_USER, TxnBadRequest, alnum, parseRowRaw, resolveCategory } from "./txn-store";
import { applyCompiled, compileRules } from "./txn-rules";
import { loadRuleInputs } from "./txn-rules-store";
import { ensureLabelIds, labelMap, parseLabelNames } from "./txn-labels-store";

type Row = Record<string, unknown>;

export type ImportOptions = {
  defaultCardId?: number;
  dryRun?: boolean;
  /** per-card route: a `card` field in the rows is ignored */
  ignoreCardField?: boolean;
  /** rows without external_id get sha1(date|amount|merchant|n-th occurrence); false = manual entries, never deduplicated by content */
  hashDedupe?: boolean;
  /** name of the array in error messages */
  fieldName?: string;
};

export type ImportPreviewRow = {
  row: number;
  posted_on: string;
  merchant: string;
  amount: number;
  user_card_id: number | null;
  card_name: string;
  category: string;
  excluded: number;
  labels: string[];
  duplicate: boolean;
  rule_ids: number[];
};

export type ImportResult = {
  dry_run: boolean;
  total: number;
  added: number;
  skipped: number;
  unmatched_count: number;
  unmatched: { row: number; merchant: string; card: string; reason: string }[];
  by_card: { user_card_id: number; name: string; added: number }[];
  /** rows changed by at least one of the user's rules */
  rules_applied: number;
  labels_created: string[];
  preview: ImportPreviewRow[];
};

type CardInfo = { id: number; nickname: string; last4: string; display: string };

async function loadCards(email: string): Promise<CardInfo[]> {
  const res = await getDb().execute({
    sql: "SELECT u.id, u.nickname, u.last4, u.custom_name, c.name AS cname FROM user_cards u LEFT JOIN cards c ON c.id=u.card_id WHERE u.user_email=?",
    args: [email],
  });
  return (res.rows as unknown as Row[]).map((r) => ({
    id: Number(r.id),
    nickname: String(r.nickname ?? "").trim(),
    last4: String(r.last4 ?? "").trim(),
    display: String(r.nickname || r.cname || r.custom_name || "Card"),
  }));
}

/** Match a card reference against the wallet. Never guesses: no match or several matches => reason. */
export function matchCard(cards: CardInfo[], ref: string): { id: number } | { reason: string } {
  const t = ref.trim();
  if (!t) return { reason: "empty card reference" };
  const lc = t.toLowerCase();
  const pick = (c: CardInfo[], what: string): { id: number } | { reason: string } | null =>
    c.length === 1 ? { id: c[0].id } : c.length > 1 ? { reason: `"${t}" matches ${c.length} cards by ${what}` } : null;
  const m = /^[x*•.\s-]{0,12}(\d{4})$/i.exec(t);
  if (m) {
    const r = pick(cards.filter((c) => c.last4 === m[1]), "last 4 digits");
    if (r) return r;
  }
  const byNick = pick(cards.filter((c) => c.nickname && c.nickname.toLowerCase() === lc), "nickname");
  if (byNick) return byNick;
  const byName = pick(cards.filter((c) => c.display.toLowerCase() === lc), "name");
  if (byName) return byName;
  return { reason: `no card in the wallet matches "${t}"` };
}

type Plan = {
  idx: number;
  cardId: number;
  posted_on: string;
  merchant: string;
  amount: number;
  category: string;
  merchant_id: string;
  note: string;
  external_id: string;
  excluded: number;
  labelNames: string[];
  ruleLabelIds: number[];
  ruleIds: number[];
  reviewed: number;
  duplicate: boolean;
  /** id of a stored manual entry this row matched (its external_id is set to this row's id on the real run) */
  claimId?: number;
};

/** Content key of a row or stored entry: card, date, amount to the cent, merchant letters and digits only. */
const contentKey = (cardId: number, postedOn: string, amount: number, merchant: string) =>
  `${cardId}|${postedOn}|${amount.toFixed(2)}|${alnum(merchant)}`;

const chunk = <T,>(a: T[], n: number): T[][] => { const o: T[][] = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

export async function importRows(email: string, rawRows: unknown, opts: ImportOptions = {}): Promise<ImportResult> {
  const field = opts.fieldName ?? "rows";
  if (!Array.isArray(rawRows) || !rawRows.length) throw new TxnBadRequest(`${field} must be a non-empty array.`);
  if (rawRows.length > MAX_ROWS) throw new TxnBadRequest(`At most ${MAX_ROWS} ${field} per request.`);
  // 1. strict validation of every row (first problem wins) before anything else happens
  const parsed = rawRows.map((raw, i) => {
    const p = parseRowRaw(raw, i);
    const r = raw as Record<string, unknown>;
    let card = "";
    if (!opts.ignoreCardField && r.card !== undefined && r.card !== null && r.card !== "") {
      if (typeof r.card !== "string" || r.card.length > 80) throw new TxnBadRequest(`Row ${i + 1}: card must be text of at most 80 characters.`);
      card = r.card;
    }
    let labels: string[] = [];
    if (r.labels !== undefined && r.labels !== null) {
      try { labels = parseLabelNames(r.labels, "labels"); } catch (e) { throw new TxnBadRequest(`Row ${i + 1}: ${(e as Error).message}`); }
    }
    const flag = (name: string, v: unknown): boolean => {
      if (v === undefined || v === null || v === false || v === 0) return false;
      if (v === true || v === 1) return true;
      throw new TxnBadRequest(`Row ${i + 1}: ${name} must be true or false.`);
    };
    return { ...p, card, labels, excluded: flag("excluded", r.excluded), reviewed: flag("reviewed", r.reviewed) };
  });

  await initDb();
  const db = getDb();
  const cards = await loadCards(email);
  const byId = new Map(cards.map((c) => [c.id, c]));
  if (opts.defaultCardId !== undefined && !byId.has(opts.defaultCardId)) throw new TxnBadRequest("Card not found.", 404);
  const [ruleInputs, lm] = await Promise.all([loadRuleInputs(email), labelMap(email)]);
  const compiled = compileRules(ruleInputs);

  // 2. route to cards, categorise, apply rules
  const unmatched: ImportResult["unmatched"] = [];
  let unmatchedCount = 0;
  const plans: Plan[] = [];
  parsed.forEach((p, idx) => {
    let cardId: number | undefined;
    let reason = "";
    if (p.card) {
      const m = matchCard(cards, p.card);
      if ("id" in m) cardId = m.id; else reason = m.reason;
    }
    if (cardId === undefined && opts.defaultCardId !== undefined) cardId = opts.defaultCardId;
    if (cardId === undefined) {
      unmatchedCount++;
      if (unmatched.length < 200) unmatched.push({ row: idx + 1, merchant: p.merchant, card: p.card, reason: reason || "no card given and no default card" });
      return;
    }
    const o = applyCompiled(compiled, p.merchant);
    const c = resolveCategory(p.merchant, p.category, o.category);
    plans.push({
      idx, cardId, posted_on: p.posted_on, merchant: p.merchant, amount: p.amount, category: c.category, merchant_id: c.merchant_id,
      note: p.note, external_id: p.external_id, excluded: o.excluded || p.excluded ? 1 : 0, labelNames: p.labels, ruleLabelIds: o.labels, ruleIds: o.matched,
      reviewed: p.reviewed ? 1 : 0, duplicate: false,
    });
  });

  // 3. stable ids for rows without one: sha1(date|amount|merchant|n-th occurrence of that key on the same card in this request)
  if (opts.hashDedupe !== false) {
    const seen = new Map<string, number>();
    for (const p of plans) {
      if (p.external_id) continue;
      const key = `${p.posted_on}|${p.amount.toFixed(2)}|${alnum(p.merchant)}`;
      const ck = `${p.cardId}|${key}`;
      const n = seen.get(ck) ?? 0;
      seen.set(ck, n + 1);
      p.external_id = `h:${createHash("sha1").update(`${key}|${n}`).digest("hex")}`;
    }
  }

  // 4. duplicates: already stored (same card + external_id) or repeated inside this request
  const ext = [...new Set(plans.filter((p) => p.external_id).map((p) => p.external_id))];
  const stored = new Set<string>();
  for (const part of chunk(ext, 400)) {
    const res = await db.execute({ sql: `SELECT user_card_id, external_id FROM card_transactions WHERE user_email=? AND external_id IN (${part.map(() => "?").join(",")})`, args: [email, ...part] });
    for (const r of res.rows as unknown as Row[]) stored.add(`${Number(r.user_card_id)}|${String(r.external_id)}`);
  }
  const inBatch = new Set<string>();
  for (const p of plans) {
    if (!p.external_id) continue;
    const k = `${p.cardId}|${p.external_id}`;
    p.duplicate = stored.has(k) || inBatch.has(k);
    inBatch.add(k);
  }

  // 4b. claim: a row that is not stored yet may be a manual entry already in the wallet (same card, date, amount and merchant,
  // no external_id). Every stored manual entry can be claimed once, so two identical manual purchases in one backup match
  // two entries, not one. A claim gives the entry this row's external_id, so the next restore finds it by id and adds nothing.
  const candidates = plans.filter((p) => p.external_id && !p.duplicate);
  if (candidates.length) {
    const dates = [...new Set(candidates.map((p) => p.posted_on))];
    const pool = new Map<string, number[]>();
    for (const part of chunk(dates, 400)) {
      const res = await db.execute({
        sql: `SELECT id, user_card_id, posted_on, amount, merchant FROM card_transactions WHERE user_email=? AND COALESCE(external_id,'')='' AND posted_on IN (${part.map(() => "?").join(",")}) ORDER BY id`,
        args: [email, ...part],
      });
      for (const r of res.rows as unknown as Row[]) {
        const k = contentKey(Number(r.user_card_id), String(r.posted_on), Number(r.amount), String(r.merchant ?? ""));
        const list = pool.get(k) ?? [];
        list.push(Number(r.id));
        pool.set(k, list);
      }
    }
    for (const p of candidates) {
      const list = pool.get(contentKey(p.cardId, p.posted_on, p.amount, p.merchant));
      if (list?.length) {
        p.claimId = list.shift();
        p.duplicate = true;
      }
    }
  }
  const claimed = plans.filter((p) => p.claimId !== undefined);
  const fresh = plans.filter((p) => !p.duplicate);

  const have = Number(((await db.execute({ sql: "SELECT COUNT(*) n FROM card_transactions WHERE user_email=?", args: [email] })).rows[0] as unknown as Row).n);
  if (have + fresh.length > MAX_TXNS_PER_USER) throw new TxnBadRequest(`Limit of ${MAX_TXNS_PER_USER} stored transactions reached. Delete old ones first.`, 413);

  // report pieces shared by dry run and real run
  const nameOf = (id: number) => byId.get(id)?.display ?? "Card";
  const allNames = (p: Plan) => {
    const out = [...p.labelNames];
    for (const id of p.ruleLabelIds) { const n = lm.byId.get(id); if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n); }
    return out;
  };
  const newLabelNames = [...new Map(fresh.flatMap((p) => p.labelNames).filter((n) => !lm.byLower.has(n.toLowerCase())).map((n) => [n.toLowerCase(), n])).values()];
  const result: ImportResult = {
    dry_run: !!opts.dryRun,
    total: parsed.length,
    added: fresh.length,
    skipped: plans.length - fresh.length,
    unmatched_count: unmatchedCount,
    unmatched,
    by_card: [],
    rules_applied: plans.filter((p) => p.ruleIds.length > 0).length,
    labels_created: newLabelNames,
    preview: plans.slice(0, 20).map((p) => ({
      row: p.idx + 1, posted_on: p.posted_on, merchant: p.merchant, amount: p.amount, user_card_id: p.cardId, card_name: nameOf(p.cardId),
      category: p.category, excluded: p.excluded, labels: allNames(p), duplicate: p.duplicate, rule_ids: p.ruleIds,
    })),
  };
  const tally = (list: Plan[]) => {
    const m = new Map<number, number>();
    for (const p of list) m.set(p.cardId, (m.get(p.cardId) ?? 0) + 1);
    return [...m].map(([user_card_id, added]) => ({ user_card_id, name: nameOf(user_card_id), added })).sort((a, b) => b.added - a.added);
  };
  if (opts.dryRun || (!fresh.length && !claimed.length)) { result.by_card = tally(fresh); return result; }

  // 5. real insert: labels first (idempotent), then one atomic batch for claims, rows and links
  const needNames = [...new Map(fresh.flatMap((p) => p.labelNames).map((n) => [n.toLowerCase(), n])).values()];
  const ids = await ensureLabelIds(email, needNames);
  const source = opts.hashDedupe === false ? "manual" : "csv";
  const stmts: InStatement[] = [];
  const insertAt: number[] = [];
  for (const p of claimed) {
    if (p.claimId === undefined) continue;
    stmts.push({ sql: "UPDATE card_transactions SET external_id=? WHERE id=? AND user_email=? AND COALESCE(external_id,'')=''", args: [p.external_id, p.claimId, email] });
  }
  for (const p of fresh) {
    insertAt.push(stmts.length);
    stmts.push({
      sql: "INSERT OR IGNORE INTO card_transactions (user_card_id, user_email, posted_on, merchant, amount, category, merchant_id, note, source, external_id, excluded, reviewed) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      args: [p.cardId, email, p.posted_on, p.merchant, p.amount, p.category, p.merchant_id, p.note, source, p.external_id, p.excluded, p.reviewed],
    });
    const labelIds = new Set<number>(p.ruleLabelIds);
    for (const n of p.labelNames) { const id = ids.get(n.toLowerCase()); if (id !== undefined) labelIds.add(id); }
    for (const l of [...labelIds].sort((a, b) => a - b)) {
      stmts.push(p.external_id
        ? { sql: "INSERT OR IGNORE INTO txn_label_links (txn_id, label_id) SELECT id, ? FROM card_transactions WHERE user_card_id=? AND user_email=? AND external_id=?", args: [l, p.cardId, email, p.external_id] }
        // manual rows have no external id and are always inserted: inside the batch's single write transaction the newest id of the
        // caller is the row just inserted (last_insert_rowid() would move on after the first link row)
        : { sql: "INSERT OR IGNORE INTO txn_label_links (txn_id, label_id) SELECT (SELECT MAX(id) FROM card_transactions WHERE user_email=?), ?", args: [email, l] });
    }
  }
  const out = stmts.length ? await db.batch(stmts, "write") : [];
  const inserted = fresh.filter((_, i) => out[insertAt[i]]?.rowsAffected > 0);
  result.added = inserted.length;
  result.skipped = plans.length - inserted.length;
  result.by_card = tally(inserted);
  return result;
}

/** Per-card insert used by POST /api/wallet/[id]/transactions (backwards compatible; rules and labels are applied). */
export async function addTransactions(email: string, cardId: number, rows: unknown[], source: "manual" | "csv"): Promise<{ added: number; skipped: number }> {
  const r = await importRows(email, rows, { defaultCardId: cardId, ignoreCardField: true, hashDedupe: source === "csv", fieldName: "transactions" });
  return { added: r.added, skipped: r.skipped };
}
