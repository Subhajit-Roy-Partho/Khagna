// Server-side helpers for the admin panel. Every function takes an explicit
// libsql client (defaults to the app DB) so the SQL can be tested against a local
// SQLite file. All SQL is parameterised. No auth here: the route handlers call
// requireAdmin() first and write the audit_log rows.
import { purgeStatements } from "./account-purge";
import type { Client } from "@libsql/client";
import { TXN_SCHEMA, getDb, initDb } from "./db";

export type Fail = { ok: false; status: number; error: string };
export type Done<T = object> = { ok: true } & T;
export type Result<T = object> = Done<T> | Fail;

const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

type Row = Record<string, unknown>;
const num = (v: unknown): number => Number(v) || 0;

export async function adminDb(): Promise<Client> {
  await initDb();
  return getDb();
}

/** Emails are stored lower-cased; accept anything the UI sends and normalise it. */
export function normEmail(v: unknown): string {
  return String(v ?? "").trim().toLowerCase().slice(0, 254);
}

export function boundInt(v: unknown, def: number, min: number, max: number): number {
  const n = Math.floor(Number(v));
  if (!isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

// ---------------------------------------------------------------- stats

const COUNT_TABLES = [
  "users",
  "stores",
  "items",
  "prices",
  "cards",
  "card_benefits",
  "corrections",
  "comments",
  "crawl_runs",
  "user_cards",
  "user_card_benefits",
  "user_card_offers",
  "card_transactions",
  "audit_log",
] as const;

export type AdminStats = {
  users: { total: number; last7: number; last30: number; admins: number; withPassword: number; oauthOnly: number };
  wallet: { cards: number; usersWithCards: number };
  catalog: { total: number; withCustomerCare: number; withFraudNumber: number; withApplyUrl: number; withImage: number; withBankWebsite: number };
  benefits: number;
  stores: number;
  items: number;
  prices: number;
  crawl: { byStatus: Record<string, number>; last50: number; latestAt: string };
  tables: Record<string, number>;
};

export async function getStats(db?: Client): Promise<AdminStats> {
  const c = db ?? (await adminDb());
  const filled = (col: string) => `SELECT COUNT(*) AS n FROM cards WHERE TRIM(COALESCE(${col},''))<>''`;
  const stmts: string[] = [
    /* 0 */ `SELECT COUNT(*) AS total,
        COALESCE(SUM(created_at >= datetime('now','-7 days')),0) AS last7,
        COALESCE(SUM(created_at >= datetime('now','-30 days')),0) AS last30,
        COALESCE(SUM(role='admin'),0) AS admins,
        COALESCE(SUM(COALESCE(password_hash,'')<>''),0) AS with_password
      FROM users`,
    /* 1 */ `SELECT COUNT(*) AS cards, COUNT(DISTINCT user_email) AS users_with FROM user_cards`,
    /* 2 */ `SELECT COUNT(*) AS n FROM cards`,
    /* 3 */ filled("customer_care"),
    /* 4 */ filled("fraud_number"),
    /* 5 */ filled("apply_url"),
    /* 6 */ filled("image_url"),
    /* 7 */ filled("bank_website"),
    /* 8 */ `SELECT status, COUNT(*) AS n FROM (SELECT status FROM crawl_runs ORDER BY id DESC LIMIT 50) GROUP BY status`,
    /* 9 */ `SELECT COALESCE(MAX(started_at),'') AS latest FROM crawl_runs`,
    ...COUNT_TABLES.map((t) => `SELECT COUNT(*) AS n FROM ${t}`), // table names are a fixed whitelist
  ];
  const r = await c.batch(stmts, "read");
  const row = (i: number) => (r[i].rows[0] ?? {}) as unknown as Row;
  const u = row(0);
  const total = num(u.total);
  const byStatus: Record<string, number> = {};
  let last50 = 0;
  for (const s of r[8].rows as unknown as Row[]) {
    byStatus[String(s.status ?? "unknown")] = num(s.n);
    last50 += num(s.n);
  }
  const tables: Record<string, number> = {};
  COUNT_TABLES.forEach((t, i) => {
    tables[t] = num(row(10 + i).n);
  });
  return {
    users: {
      total,
      last7: num(u.last7),
      last30: num(u.last30),
      admins: num(u.admins),
      withPassword: num(u.with_password),
      oauthOnly: total - num(u.with_password),
    },
    wallet: { cards: num(row(1).cards), usersWithCards: num(row(1).users_with) },
    catalog: {
      total: num(row(2).n),
      withCustomerCare: num(row(3).n),
      withFraudNumber: num(row(4).n),
      withApplyUrl: num(row(5).n),
      withImage: num(row(6).n),
      withBankWebsite: num(row(7).n),
    },
    benefits: tables.card_benefits,
    stores: tables.stores,
    items: tables.items,
    prices: tables.prices,
    crawl: { byStatus, last50, latestAt: String(row(9).latest ?? "") },
    tables,
  };
}

// ---------------------------------------------------------------- users

export type AdminUserRow = {
  id: number;
  name: string;
  email: string;
  role: "user" | "admin";
  image: string;
  created_at: string;
  cards: number;
  hasPassword: boolean;
};

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export async function listUsers(
  opts: { q?: string; limit?: number; offset?: number },
  db?: Client
): Promise<{ users: AdminUserRow[]; total: number }> {
  const c = db ?? (await adminDb());
  const limit = boundInt(opts.limit, 25, 1, 100);
  const offset = boundInt(opts.offset, 0, 0, 1_000_000);
  const q = String(opts.q ?? "").trim().toLowerCase().slice(0, 100);
  const where = q ? "WHERE lower(u.email) LIKE ? ESCAPE '\\' OR lower(u.name) LIKE ? ESCAPE '\\'" : "";
  const like = q ? [`%${likeEscape(q)}%`, `%${likeEscape(q)}%`] : [];
  const [list, count] = await Promise.all([
    c.execute({
      sql: `SELECT u.id, u.name, u.email, COALESCE(u.role,'user') AS role, u.image, u.created_at,
              (SELECT COUNT(*) FROM user_cards uc WHERE uc.user_email = lower(u.email)) AS cards,
              (COALESCE(u.password_hash,'')<>'') AS has_password
            FROM users u ${where} ORDER BY u.id DESC LIMIT ? OFFSET ?`,
      args: [...like, limit, offset],
    }),
    c.execute({ sql: `SELECT COUNT(*) AS n FROM users u ${where}`, args: like }),
  ]);
  return {
    total: num((count.rows[0] as unknown as Row).n),
    users: (list.rows as unknown as Row[]).map((r) => ({
      id: num(r.id),
      name: String(r.name ?? ""),
      email: String(r.email ?? ""),
      role: r.role === "admin" ? "admin" : "user",
      image: String(r.image ?? ""),
      created_at: String(r.created_at ?? ""),
      cards: num(r.cards),
      hasPassword: num(r.has_password) === 1,
    })),
  };
}

/**
 * Change a role. The last-admin guard lives IN the UPDATE statement, so two
 * simultaneous demotions cannot both succeed and leave zero admins.
 */
export async function setUserRole(
  actor: string,
  emailIn: unknown,
  roleIn: unknown,
  db?: Client
): Promise<Result<{ email: string; role: "user" | "admin"; changed: boolean }>> {
  const c = db ?? (await adminDb());
  const email = normEmail(emailIn);
  if (!email) return fail(400, "email required");
  if (roleIn !== "user" && roleIn !== "admin") return fail(400, "role must be 'user' or 'admin'");
  const role = roleIn;
  const cur = (await c.execute({ sql: "SELECT role FROM users WHERE lower(email)=? LIMIT 1", args: [email] })).rows[0] as unknown as Row | undefined;
  if (!cur) return fail(404, "User not found.");
  if ((cur.role === "admin" ? "admin" : "user") === role) return { ok: true, email, role, changed: false };
  if (role === "user") {
    const r = await c.execute({
      sql: `UPDATE users SET role='user'
            WHERE lower(email)=? AND role='admin' AND (SELECT COUNT(*) FROM users WHERE role='admin') > 1`,
      args: [email],
    });
    if (r.rowsAffected === 0) {
      const self = email === normEmail(actor);
      return fail(409, self ? "You are the last admin. Promote someone else before demoting yourself." : "Cannot demote the last remaining admin.");
    }
  } else {
    await c.execute({ sql: "UPDATE users SET role='admin' WHERE lower(email)=?", args: [email] });
  }
  return { ok: true, email, role, changed: true };
}

/**
 * Delete a user and all of their wallet data in ONE transaction (db.batch).
 * The `users` delete carries the last-admin guard; the child deletes only run
 * when that user row is really gone, so a refused delete removes nothing.
 */
export async function deleteUser(
  actor: string,
  emailIn: unknown,
  db?: Client
): Promise<Result<{ email: string; removed: { cards: number; benefits: number; offers: number; transactions: number } }>> {
  const c = db ?? (await adminDb());
  const email = normEmail(emailIn);
  if (!email) return fail(400, "email required");
  if (email === normEmail(actor)) return fail(409, "You cannot delete your own account here.");
  const cur = (await c.execute({ sql: "SELECT role FROM users WHERE lower(email)=? LIMIT 1", args: [email] })).rows[0] as unknown as Row | undefined;
  if (!cur) return fail(404, "User not found.");
  const uid = Number((await c.execute({ sql: "SELECT id FROM users WHERE lower(email)=? LIMIT 1", args: [email] })).rows[0]?.id ?? 0) || null;
  await c.batch(TXN_SCHEMA, "write"); // labels / links / rules tables (idempotent; test databases may predate them)
  const purge = purgeStatements(email, uid);
  const res = await c.batch(
    [
      {
        sql: `DELETE FROM users WHERE lower(email)=? AND (COALESCE(role,'user')<>'admin' OR (SELECT COUNT(*) FROM users WHERE role='admin') > 1)`,
        args: [email],
      },
      ...purge,
    ],
    "write"
  );
  if (res[0].rowsAffected === 0) return fail(409, "Cannot delete the last remaining admin.");
  return {
    ok: true,
    email,
    removed: { transactions: res[3].rowsAffected, offers: res[4].rowsAffected, benefits: res[5].rowsAffected, cards: res[6].rowsAffected },
  };
}

// ---------------------------------------------------------------- catalog

export const CATALOG_CONTACT_FIELDS = ["customer_care", "fraud_number", "apply_url", "bank_website", "image_url"] as const;

export type AdminCardRow = {
  id: number;
  name: string;
  bank: string;
  annual_fee: number;
  rating: number;
  benefits: number;
  inWallets: number;
  missing: string[];
};

export async function listCatalog(db?: Client): Promise<AdminCardRow[]> {
  const c = db ?? (await adminDb());
  const r = await c.execute(
    `SELECT c.id, c.name, c.bank, c.annual_fee, c.rating, c.customer_care, c.fraud_number, c.apply_url, c.bank_website, c.image_url,
       (SELECT COUNT(*) FROM card_benefits b WHERE b.card_id=c.id) AS benefits,
       (SELECT COUNT(*) FROM user_cards u WHERE u.card_id=c.id) AS in_wallets
     FROM cards c ORDER BY c.bank COLLATE NOCASE, c.name COLLATE NOCASE`
  );
  return (r.rows as unknown as Row[]).map((x) => ({
    id: num(x.id),
    name: String(x.name ?? ""),
    bank: String(x.bank ?? ""),
    annual_fee: num(x.annual_fee),
    rating: num(x.rating),
    benefits: num(x.benefits),
    inWallets: num(x.in_wallets),
    missing: CATALOG_CONTACT_FIELDS.filter((f) => !String(x[f] ?? "").trim()),
  }));
}

/**
 * Delete a catalog card and its benefits. When wallets reference it the call is
 * refused (409, with the count) unless `force`: then every referencing
 * user_cards row is detached (card_id NULL) and keeps name/bank/fee as a custom
 * card so the user loses nothing. All in one batch transaction.
 */
export type CatalogDeleteRelated = {
  choiceHistoryDetached: number;
  suggestionsDetached: number;
  extrasRemoved: number;
  cyclesDeleted: number;
  communityOffersDeleted: number;
};

export async function deleteCatalogCard(
  idIn: unknown,
  force: boolean,
  db?: Client
): Promise<Result<{ id: number; name: string; detached: number; benefitsDeleted: number; related: CatalogDeleteRelated }> | (Fail & { inWallets: number })> {
  const c = db ?? (await adminDb());
  const id = Number(idIn);
  if (!Number.isInteger(id) || id <= 0) return fail(400, "valid id required");
  const card = (await c.execute({ sql: "SELECT id, name FROM cards WHERE id=? LIMIT 1", args: [id] })).rows[0] as unknown as Row | undefined;
  if (!card) return fail(404, "Card not found.");
  const inWallets = num(((await c.execute({ sql: "SELECT COUNT(*) AS n FROM user_cards WHERE card_id=?", args: [id] })).rows[0] as unknown as Row).n);
  if (inWallets > 0 && !force) {
    return { ...fail(409, `${inWallets} wallet card(s) use this catalog card. Retry with force to detach them (they keep name, bank and fee as custom cards).`), inWallets };
  }
  // Every statement below runs in ONE batch (one transaction). Without force each one
  // also carries the "no wallet row references this card" guard, so if a wallet card is
  // added between the check above and the batch, nothing at all is changed.
  // Wallet data (user_cards, their benefits, offers, transactions) is never deleted:
  // user_cards are detached (card_id NULL, custom_* copied). User choice history and
  // suggestions keep their rows and lose the card link.
  const guard = force ? "" : " AND NOT EXISTS (SELECT 1 FROM user_cards WHERE card_id=?)";
  const gargs: number[] = force ? [] : [id];
  const withGuard = (name: string, sql: string, nIds: number): [string, { sql: string; args: number[] }] => [
    name,
    { sql: sql + guard, args: [...Array(nIds).fill(id), ...gargs] },
  ];
  const plan: [string, { sql: string; args: number[] }][] = [];
  if (force) {
    plan.push([
      "detach",
      {
        sql: `UPDATE user_cards SET
              custom_name = (SELECT name FROM cards WHERE id=?),
              custom_bank = (SELECT COALESCE(bank,'') FROM cards WHERE id=?),
              custom_fee  = (SELECT COALESCE(annual_fee,0) FROM cards WHERE id=?),
              card_id = NULL, updated_at = datetime('now')
            WHERE card_id=?`,
        args: [id, id, id, id],
      },
    ]);
  }
  plan.push(withGuard("choiceHistory", "UPDATE user_choice_history SET card_id=NULL WHERE card_id=?", 1));
  plan.push(withGuard("suggestions", "UPDATE suggestions SET card_id=NULL WHERE card_id=?", 1));
  // Extras are soft-removed (status 'removed', never hard-deleted), so holders' extra state stays intact.
  plan.push(withGuard("extras", "UPDATE card_extras SET status='removed', updated_at=datetime('now') WHERE card_id=? AND status<>'removed'", 1));
  // Cycles and the pick/activation rows that point at them.
  plan.push(withGuard("activations", "DELETE FROM user_cycle_activations WHERE cycle_id IN (SELECT id FROM card_cycles WHERE card_id=?)", 1));
  plan.push(withGuard("cycles", "DELETE FROM card_cycles WHERE card_id=?", 1));
  // Community offers have NOT NULL card_id, so they cannot be detached: delete them with their reports.
  plan.push(withGuard("communityReports", "DELETE FROM community_offer_reports WHERE community_id IN (SELECT id FROM community_offers WHERE card_id=?)", 1));
  plan.push(withGuard("communityOffers", "DELETE FROM community_offers WHERE card_id=?", 1));
  plan.push(withGuard("benefits", "DELETE FROM card_benefits WHERE card_id=?", 1));
  plan.push(withGuard("card", "DELETE FROM cards WHERE id=?", 1));

  const res = await c.batch(
    plan.map(([, s]) => s),
    "write"
  );
  const rows = Object.fromEntries(plan.map(([name], i) => [name, res[i].rowsAffected]));
  if (rows.card === 0) return { ...fail(409, "A wallet card started using this catalog card. Reload and try again."), inWallets: 1 };
  const related = {
    choiceHistoryDetached: rows.choiceHistory ?? 0,
    suggestionsDetached: rows.suggestions ?? 0,
    extrasRemoved: rows.extras ?? 0,
    cyclesDeleted: rows.cycles ?? 0,
    communityOffersDeleted: rows.communityOffers ?? 0,
  };
  return { ok: true, id, name: String(card.name ?? ""), detached: rows.detach ?? 0, benefitsDeleted: rows.benefits ?? 0, related };
}

const BENEFIT_TEXT: { key: string; max: number }[] = [
  { key: "category", max: 60 },
  { key: "merchant_place", max: 80 },
  { key: "reward_type", max: 30 },
  { key: "cap", max: 200 },
  { key: "description", max: 500 },
];

export async function updateBenefit(
  idIn: unknown,
  body: Record<string, unknown>,
  db?: Client
): Promise<Result<{ id: number; card_id: number; changed: string[] }>> {
  const c = db ?? (await adminDb());
  const id = Number(idIn);
  if (!Number.isInteger(id) || id <= 0) return fail(400, "valid id required");
  const sets: string[] = [];
  const args: (string | number)[] = [];
  for (const { key, max } of BENEFIT_TEXT) {
    if (body[key] === undefined) continue;
    const v = String(body[key]).trim();
    if (v.length > max) return fail(400, `${key} is too long (max ${max} characters).`);
    if (key === "category" && !v) return fail(400, "category cannot be empty.");
    sets.push(`${key}=?`);
    args.push(v);
  }
  if (body.reward_rate !== undefined) {
    const n = Number(body.reward_rate);
    if (!isFinite(n) || n < 0 || n > 100) return fail(400, "reward_rate must be a number between 0 and 100.");
    sets.push("reward_rate=?");
    args.push(n);
  }
  if (sets.length === 0) return fail(400, "nothing to update");
  const cur = (await c.execute({ sql: "SELECT card_id FROM card_benefits WHERE id=? LIMIT 1", args: [id] })).rows[0] as unknown as Row | undefined;
  if (!cur) return fail(404, "Benefit not found.");
  await c.execute({ sql: `UPDATE card_benefits SET ${sets.join(", ")} WHERE id=?`, args: [...args, id] });
  return { ok: true, id, card_id: num(cur.card_id), changed: sets.map((s) => s.split("=")[0]) };
}

export async function deleteBenefit(idIn: unknown, db?: Client): Promise<Result<{ id: number; card_id: number }>> {
  const c = db ?? (await adminDb());
  const id = Number(idIn);
  if (!Number.isInteger(id) || id <= 0) return fail(400, "valid id required");
  const cur = (await c.execute({ sql: "SELECT card_id FROM card_benefits WHERE id=? LIMIT 1", args: [id] })).rows[0] as unknown as Row | undefined;
  if (!cur) return fail(404, "Benefit not found.");
  await c.execute({ sql: "DELETE FROM card_benefits WHERE id=?", args: [id] });
  return { ok: true, id, card_id: num(cur.card_id) };
}

// ---------------------------------------------------------------- audit

export type AuditRow = { id: number; actor_email: string; action: string; target: string; detail: string; created_at: string };

export async function listAudit(limitIn: unknown, db?: Client): Promise<AuditRow[]> {
  const c = db ?? (await adminDb());
  const limit = boundInt(limitIn, 50, 1, 200);
  const r = await c.execute({ sql: "SELECT id, actor_email, action, target, detail, created_at FROM audit_log ORDER BY id DESC LIMIT ?", args: [limit] });
  return (r.rows as unknown as Row[]).map((x) => ({
    id: num(x.id),
    actor_email: String(x.actor_email ?? ""),
    action: String(x.action ?? ""),
    target: String(x.target ?? ""),
    detail: String(x.detail ?? ""),
    created_at: String(x.created_at ?? ""),
  }));
}

/** Turn a helper Fail into a JSON Response. */
export function failResponse(f: Fail & { inWallets?: number }): Response {
  const { status, ...rest } = f;
  return Response.json(rest, { status });
}

/** Parse a small JSON object body; anything else becomes {}. */
export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text().catch(() => "");
  if (!text || text.length > 20_000) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function serverError(e: unknown): Response {
  const msg = e instanceof Error ? e.message : String(e);
  console.error("[admin]", msg);
  return Response.json({ ok: false, error: "Server error. Check the logs." }, { status: 500 });
}
