// Server-side reads and writes for card statements and bank accounts (docs/27). Every function takes the
// signed-in email and checks ownership itself (null = not found or not yours), so importers can call them directly.
// initDb() is called here, so callers need not.
import { createHash, randomBytes } from "node:crypto";
import type { InValue } from "@libsql/client";
import { getDb, initDb } from "./db";
import {
  ACCOUNT_STATEMENT_NUMBERS, CARD_STATEMENT_NUMBERS, MAX_ACCOUNTS, MAX_ACCOUNT_TXNS_PER_USER, MAX_ACCOUNT_TXN_ROWS, MAX_STATEMENTS,
  STATEMENT_SOURCES, type AccountStatement, type AccountTransaction, type BankAccount, type CardStatement,
} from "./accounts-types";
import { parseAccountStatement, parseAccountTxn, parseBankAccount, parseCardStatement, type StatementInput } from "./accounts-validate";
import { ValidationError } from "./wallet-validate";

type Row = Record<string, unknown>;
const rows = <T>(r: { rows: unknown[]; columns: string[] }): T[] =>
  (r.rows as Row[]).map((row) => Object.fromEntries(r.columns.filter((c) => c !== "user_email").map((c) => [c, row[c]])) as T);

async function db() {
  await initDb();
  return getDb();
}

async function one(sql: string, args: InValue[]): Promise<Row | null> {
  return ((await (await db()).execute({ sql, args })).rows[0] as unknown as Row) ?? null;
}

export const ownsCard = async (email: string, id: number) => !!(await one("SELECT id FROM user_cards WHERE id=? AND user_email=?", [id, email]));
export const ownsAccount = async (email: string, id: number) => !!(await one("SELECT id FROM bank_accounts WHERE id=? AND user_email=?", [id, email]));

// ---------------------------------------------------------------- bank accounts
const ACCOUNT_SELECT = `SELECT a.*,
  (SELECT COUNT(*) FROM account_statements s WHERE s.account_id=a.id) AS statements_count,
  (SELECT COUNT(*) FROM account_transactions t WHERE t.account_id=a.id) AS transactions_count
  FROM bank_accounts a WHERE a.user_email=?`;

export async function listAccounts(email: string): Promise<BankAccount[]> {
  return rows<BankAccount>(await (await db()).execute({ sql: `${ACCOUNT_SELECT} ORDER BY CASE a.status WHEN 'closed' THEN 1 ELSE 0 END, a.id`, args: [email] }));
}

export async function getAccount(email: string, id: number): Promise<BankAccount | null> {
  return rows<BankAccount>(await (await db()).execute({ sql: `${ACCOUNT_SELECT} AND a.id=?`, args: [email, id] }))[0] ?? null;
}

export async function createAccount(email: string, body: Record<string, unknown>): Promise<number> {
  const f = parseBankAccount(body, false);
  const n = Number((await one("SELECT COUNT(*) AS n FROM bank_accounts WHERE user_email=?", [email]))?.n);
  if (n >= MAX_ACCOUNTS) throw new ValidationError(`You can keep at most ${MAX_ACCOUNTS} bank accounts.`);
  const cols = Object.keys(f);
  const r = await (await db()).execute({
    sql: `INSERT INTO bank_accounts (user_email, ${cols.join(",")}) VALUES (?,${cols.map(() => "?").join(",")})`,
    args: [email, ...Object.values(f)],
  });
  return Number(r.lastInsertRowid);
}

export async function updateAccount(email: string, id: number, body: Record<string, unknown>): Promise<boolean> {
  const f = parseBankAccount(body, true);
  const cols = Object.keys(f);
  if (!cols.length) throw new ValidationError("Nothing to update.");
  const r = await (await db()).execute({
    sql: `UPDATE bank_accounts SET ${cols.map((c) => `${c}=?`).join(", ")}, updated_at=datetime('now') WHERE id=? AND user_email=?`,
    args: [...Object.values(f), id, email],
  });
  return r.rowsAffected > 0;
}

export async function deleteAccount(email: string, id: number): Promise<boolean> {
  const res = await (await db()).batch(
    [
      { sql: "DELETE FROM account_transactions WHERE account_id=? AND user_email=?", args: [id, email] },
      { sql: "DELETE FROM account_statements WHERE account_id=? AND user_email=?", args: [id, email] },
      { sql: "DELETE FROM bank_accounts WHERE id=? AND user_email=?", args: [id, email] },
    ],
    "write"
  );
  return res[2].rowsAffected > 0;
}

// ---------------------------------------------------------------- statements (card and account share the upsert)
type StatementTable = { table: "card_statements" | "account_statements"; parent: "user_card_id" | "account_id"; numbers: readonly string[]; hasDue: boolean };
const CARD_T: StatementTable = { table: "card_statements", parent: "user_card_id", numbers: CARD_STATEMENT_NUMBERS, hasDue: true };
const ACCOUNT_T: StatementTable = { table: "account_statements", parent: "account_id", numbers: ACCOUNT_STATEMENT_NUMBERS, hasDue: false };

async function upsertStatement(t: StatementTable, email: string, parentId: number, s: StatementInput): Promise<{ id: number; created: boolean }> {
  const existing = await one(`SELECT id FROM ${t.table} WHERE ${t.parent}=? AND period_end=?`, [parentId, s.period_end]);
  if (!existing) {
    const n = Number((await one(`SELECT COUNT(*) AS n FROM ${t.table} WHERE ${t.parent}=?`, [parentId]))?.n);
    if (n >= MAX_STATEMENTS) throw new ValidationError(`At most ${MAX_STATEMENTS} statements can be kept.`);
  }
  const texts = ["period_start", ...(t.hasDue ? ["due_date"] : []), "notes"] as ("period_start" | "due_date" | "notes")[];
  const cols = ["user_email", t.parent, "period_end", "source", ...texts, ...t.numbers];
  const args: InValue[] = [email, parentId, s.period_end, s.source, ...texts.map((k) => s[k]), ...t.numbers.map((k) => s.numbers[k])];
  // without `replace`, a blank in the new data never wipes a stored value
  const set = [
    "source=excluded.source",
    ...texts.map((k) => (s.replace ? `${k}=excluded.${k}` : `${k}=CASE WHEN excluded.${k}='' THEN ${t.table}.${k} ELSE excluded.${k} END`)),
    ...t.numbers.map((k) => (s.replace ? `${k}=excluded.${k}` : `${k}=COALESCE(excluded.${k}, ${t.table}.${k})`)),
    "updated_at=datetime('now')",
  ];
  await (await db()).execute({
    sql: `INSERT INTO ${t.table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")}) ON CONFLICT(${t.parent}, period_end) DO UPDATE SET ${set.join(", ")}`,
    args,
  });
  const id = Number((await one(`SELECT id FROM ${t.table} WHERE ${t.parent}=? AND period_end=?`, [parentId, s.period_end]))?.id);
  return { id, created: !existing };
}

const isLatest = async (t: StatementTable, parentId: number, periodEnd: string) =>
  !(await one(`SELECT 1 AS x FROM ${t.table} WHERE ${t.parent}=? AND period_end>? LIMIT 1`, [parentId, periodEnd]));

export async function listCardStatements(email: string, userCardId: number): Promise<CardStatement[] | null> {
  if (!(await ownsCard(email, userCardId))) return null;
  return rows<CardStatement>(await (await db()).execute({ sql: "SELECT * FROM card_statements WHERE user_card_id=? AND user_email=? ORDER BY period_end DESC", args: [userCardId, email] }));
}

/** Insert or update the statement closing on period_end. null = not your card. */
export async function upsertCardStatement(email: string, userCardId: number, body: Record<string, unknown>): Promise<{ id: number; created: boolean; card_updated: boolean } | null> {
  if (!(await ownsCard(email, userCardId))) return null;
  const s = parseCardStatement(body);
  const res = await upsertStatement(CARD_T, email, userCardId, s);
  let card_updated = false;
  if (s.updateParent && (await isLatest(CARD_T, userCardId, s.period_end))) {
    const st = (await one("SELECT * FROM card_statements WHERE id=?", [res.id])) as Row;
    const day = (iso: unknown) => (iso ? Number(String(iso).slice(8, 10)) : null);
    // balance only moves forward in time; limit and APR follow the latest statement; days only fill blanks
    const newer = "(COALESCE(balance_as_of,'')='' OR balance_as_of<=?)";
    const r = await (await db()).execute({
      sql: `UPDATE user_cards SET
        balance=CASE WHEN ? IS NOT NULL AND ${newer} THEN ? ELSE balance END,
        balance_as_of=CASE WHEN ? IS NOT NULL AND ${newer} THEN ? ELSE balance_as_of END,
        credit_limit=COALESCE(?, credit_limit), apr=COALESCE(?, apr),
        statement_day=COALESCE(statement_day, ?), due_day=COALESCE(due_day, ?),
        updated_at=datetime('now') WHERE id=? AND user_email=?`,
      args: [
        st.statement_balance, s.period_end, st.statement_balance,
        st.statement_balance, s.period_end, s.period_end,
        st.credit_limit, st.purchase_apr, day(s.period_end), day(st.due_date), userCardId, email,
      ] as InValue[],
    });
    card_updated = r.rowsAffected > 0;
  }
  return { ...res, card_updated };
}

export async function deleteCardStatement(email: string, userCardId: number, statementId: number): Promise<number> {
  return (await (await db()).execute({ sql: "DELETE FROM card_statements WHERE id=? AND user_card_id=? AND user_email=?", args: [statementId, userCardId, email] })).rowsAffected;
}

export async function listAccountStatements(email: string, accountId: number): Promise<AccountStatement[] | null> {
  if (!(await ownsAccount(email, accountId))) return null;
  return rows<AccountStatement>(await (await db()).execute({ sql: "SELECT * FROM account_statements WHERE account_id=? AND user_email=? ORDER BY period_end DESC", args: [accountId, email] }));
}

export async function upsertAccountStatement(email: string, accountId: number, body: Record<string, unknown>): Promise<{ id: number; created: boolean; account_updated: boolean } | null> {
  if (!(await ownsAccount(email, accountId))) return null;
  const s = parseAccountStatement(body);
  const res = await upsertStatement(ACCOUNT_T, email, accountId, s);
  let account_updated = false;
  if (s.updateParent && (await isLatest(ACCOUNT_T, accountId, s.period_end))) {
    const st = (await one("SELECT * FROM account_statements WHERE id=?", [res.id])) as Row;
    const newer = "(COALESCE(balance_as_of,'')='' OR balance_as_of<=?)";
    const r = await (await db()).execute({
      sql: `UPDATE bank_accounts SET
        balance=CASE WHEN ? IS NOT NULL AND ${newer} THEN ? ELSE balance END,
        balance_as_of=CASE WHEN ? IS NOT NULL AND ${newer} THEN ? ELSE balance_as_of END,
        apy=COALESCE(?, apy), updated_at=datetime('now') WHERE id=? AND user_email=?`,
      args: [st.closing_balance, s.period_end, st.closing_balance, st.closing_balance, s.period_end, s.period_end, st.apy, accountId, email] as InValue[],
    });
    account_updated = r.rowsAffected > 0;
  }
  return { ...res, account_updated };
}

export async function deleteAccountStatement(email: string, accountId: number, statementId: number): Promise<number> {
  return (await (await db()).execute({ sql: "DELETE FROM account_statements WHERE id=? AND account_id=? AND user_email=?", args: [statementId, accountId, email] })).rowsAffected;
}

// ---------------------------------------------------------------- account transactions
const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");
export type TxnInsertResult = { total: number; added: number; skipped: number };
export type TxnInsertOptions = { source?: unknown; dedupe?: boolean; dryRun?: boolean; maxRows?: number };

/**
 * Validate every row first, then insert in one atomic batch, skipping duplicates.
 * Key: the row's external_id, else date + amount + description + n-th occurrence within this request.
 * dedupe=false (manual entry) always inserts. null = not your account.
 */
export async function insertAccountTransactions(
  email: string, accountId: number, rawRows: unknown, opts: TxnInsertOptions = {}
): Promise<TxnInsertResult | null> {
  if (!(await ownsAccount(email, accountId))) return null;
  if (!Array.isArray(rawRows) || !rawRows.length) throw new ValidationError("transactions must be a non-empty array.");
  const max = opts.maxRows ?? MAX_ACCOUNT_TXN_ROWS;
  if (rawRows.length > max) throw new ValidationError(`At most ${max} transactions per request.`);
  const source = (STATEMENT_SOURCES as readonly string[]).includes(String(opts.source)) ? String(opts.source) : "manual";
  const parsed = rawRows.map((r, i) => parseAccountTxn(r, i));
  const have = Number((await one("SELECT COUNT(*) AS n FROM account_transactions WHERE user_email=?", [email]))?.n);
  if (have + parsed.length > MAX_ACCOUNT_TXNS_PER_USER) throw new ValidationError(`You can keep at most ${MAX_ACCOUNT_TXNS_PER_USER} bank transactions.`);
  const seen = new Map<string, number>();
  const stmts = parsed.map((t) => {
    let key = t.dedupe_key;
    if (!key && opts.dedupe === false) key = `m:${randomBytes(20).toString("hex")}`;
    if (!key && t.external_id) key = `x:${sha1(t.external_id)}`; // hashed: a bank reference id is never stored as-is
    if (!key) {
      const base = `${t.date}|${t.amount.toFixed(2)}|${t.description.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      key = `h:${sha1(`${base}|${n}`)}`;
    }
    return {
      sql: "INSERT OR IGNORE INTO account_transactions (user_email, account_id, date, description, amount, category, kind, balance_after, dedupe_key, source) VALUES (?,?,?,?,?,?,?,?,?,?)",
      args: [email, accountId, t.date, t.description, t.amount, t.category, t.kind, t.balance_after, key, source] as InValue[],
    };
  });
  if (opts.dryRun) {
    const stored = new Set<string>();
    const keys = stmts.map((s) => String(s.args[8]));
    for (let i = 0; i < keys.length; i += 400) {
      const part = keys.slice(i, i + 400);
      const q = await (await db()).execute({ sql: `SELECT dedupe_key FROM account_transactions WHERE account_id=? AND user_email=? AND dedupe_key IN (${part.map(() => "?").join(",")})`, args: [accountId, email, ...part] });
      for (const r of q.rows as unknown as Row[]) stored.add(String(r.dedupe_key));
    }
    const fresh = new Set(keys.filter((k) => !stored.has(k))).size;
    return { total: parsed.length, added: fresh, skipped: parsed.length - fresh };
  }
  const res = await (await db()).batch(stmts, "write");
  const added = res.reduce((n, r) => n + r.rowsAffected, 0);
  return { total: parsed.length, added, skipped: parsed.length - added };
}

export async function listAccountTransactions(
  email: string, accountId: number, q: { from?: string; to?: string; q?: string; limit?: number; offset?: number } = {}
): Promise<{ transactions: AccountTransaction[]; total: number } | null> {
  if (!(await ownsAccount(email, accountId))) return null;
  const where = ["account_id=?", "user_email=?"];
  const args: InValue[] = [accountId, email];
  if (q.from) { where.push("date>=?"); args.push(q.from); }
  if (q.to) { where.push("date<=?"); args.push(q.to); }
  if (q.q) { where.push("instr(lower(description), lower(?))>0"); args.push(q.q.slice(0, 80)); }
  const w = where.join(" AND ");
  const limit = Math.min(MAX_ACCOUNT_TXN_ROWS, Math.max(1, Math.floor(q.limit || 100)));
  const offset = Math.max(0, Math.floor(q.offset || 0));
  const d = await db();
  const total = Number((await one(`SELECT COUNT(*) AS n FROM account_transactions WHERE ${w}`, args))?.n);
  const transactions = rows<AccountTransaction>(await d.execute({ sql: `SELECT * FROM account_transactions WHERE ${w} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`, args: [...args, limit, offset] }));
  return { transactions, total };
}

export async function deleteAccountTransactions(email: string, accountId: number, txnId: number | "all"): Promise<number> {
  const all = txnId === "all";
  return (await (await db()).execute({
    sql: `DELETE FROM account_transactions WHERE account_id=? AND user_email=?${all ? "" : " AND id=?"}`,
    args: all ? [accountId, email] : [accountId, email, txnId],
  })).rowsAffected;
}

// ---------------------------------------------------------------- export
export async function exportAccountData(email: string) {
  const d = await db();
  const all = async <T>(sql: string) => rows<T>(await d.execute({ sql, args: [email] }));
  return {
    card_statements: await all<CardStatement>("SELECT * FROM card_statements WHERE user_email=? ORDER BY user_card_id, period_end"),
    accounts: await all<Omit<BankAccount, "statements_count" | "transactions_count">>("SELECT * FROM bank_accounts WHERE user_email=? ORDER BY id"),
    account_statements: await all<AccountStatement>("SELECT * FROM account_statements WHERE user_email=? ORDER BY account_id, period_end"),
    account_transactions: await all<AccountTransaction>("SELECT * FROM account_transactions WHERE user_email=? ORDER BY account_id, date, id"),
  };
}
