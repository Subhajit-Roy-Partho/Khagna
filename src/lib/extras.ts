// Extra benefits (shopping portals, browser extensions, activation perks ...): validation, listing,
// per-user activation state and flag counts. Server-only. Contract: docs/19.
// Every extra has an expiry date. Reporter identity is the HMAC from reporter.ts (never returned).
import { getDb, initDb } from "./db";
import { ValidationError } from "./wallet-validate";
import { ApiError, httpsUrl, isRealDate, likeEsc, posInt, publicText, reporterHash, todayIso } from "./reporter";
import { daysBetween } from "./signup-bonus";
import {
  EXPIRING_DAYS, EXTRA_KINDS, EXTRA_LIMITS, EXTRA_REWARD_TYPES, EXTRA_STATUSES,
  type Extra, type ExtraBadge, type ExtraExpiryState, type ExtraKind, type ExtraRewardType, type ExtraState, type ExtraStatus,
} from "./extras-types";

type Row = Record<string, unknown>;
type Arg = string | number | null;

export const EXTRA_USER_LIMIT_PER_DAY = 10;
const MAX_YEARS_AHEAD = 5;
const PUBLIC_LIMIT = 500;

// ---------------------------------------------------------------- validation

const bad = (m: string): never => {
  throw new ValidationError(m);
};

const present = (b: Record<string, unknown>, k: string) => b[k] !== undefined;

function text(b: Record<string, unknown>, k: string, label: string, max: number, required = false): string {
  const v = b[k];
  if (v === undefined || v === null) {
    if (required) bad(`${label} is required.`);
    return "";
  }
  if (typeof v !== "string") return bad(`${label} must be text.`);
  if (v.trim().length > max) bad(`${label} must be at most ${max} characters.`);
  const s = publicText(v, label, max);
  if (required && !s) bad(`${label} is required.`);
  return s;
}

function flag(v: unknown, label: string): number {
  if (v === true || v === 1 || v === "1" || v === "true") return 1;
  if (v === false || v === 0 || v === "0" || v === "false" || v === null || v === undefined || v === "") return 0;
  return bad(`${label} must be true or false.`);
}

function enumVal<T extends string>(v: unknown, allowed: readonly T[], label: string): T {
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) bad(`${label} must be one of: ${allowed.join(", ")}.`);
  return v as T;
}

function rate(v: unknown): number {
  if (v === undefined || v === null || v === "") return 0;
  if (typeof v !== "number" && typeof v !== "string") return bad("Reward rate must be a number.");
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) return bad("Reward rate must be between 0 and 100.");
  return Math.round(n * 100) / 100;
}

/** Required-by-contract expiry date: valid YYYY-MM-DD, at most 5 years ahead; past dates only when `allowPast` (admin back-fill). */
export function expiryDate(v: unknown, allowPast: boolean, label = "Expiry date"): string {
  if (typeof v !== "string" || !v.trim()) return bad(`${label} is required (YYYY-MM-DD).`);
  const s = v.trim();
  if (!isRealDate(s)) return bad(`${label} must be a valid YYYY-MM-DD date.`);
  const t = todayIso();
  if (!allowPast && s < t) bad("This has already expired. Pick a future expiry date.");
  if (s > `${Number(t.slice(0, 4)) + MAX_YEARS_AHEAD}${t.slice(4)}`) bad(`${label} is too far in the future (max ${MAX_YEARS_AHEAD} years).`);
  return s;
}

export type ExtraFields = {
  card_id?: number | null;
  bank?: string;
  title?: string;
  kind?: ExtraKind;
  merchant?: string;
  description?: string;
  reward_rate?: number;
  reward_type?: ExtraRewardType;
  activation_required?: number;
  activation_steps?: string;
  url?: string;
  expires_on?: string;
  status?: ExtraStatus;
  verified?: number;
};

/** Resolve the card_id / bank pair: exactly one must be given on create. Returns null when neither is present (PATCH). */
async function resolveTarget(b: Record<string, unknown>): Promise<{ card_id: number | null; bank: string } | null> {
  const hasCard = b.card_id !== undefined && b.card_id !== null && b.card_id !== "";
  const hasBank = b.bank !== undefined && b.bank !== null && b.bank !== "";
  if (hasCard && hasBank) return bad("Give either card_id or bank, not both.");
  const db = getDb();
  if (hasCard) {
    const id = posInt(b.card_id);
    if (!id) return bad("card_id must be a positive integer.");
    const r = (await db.execute({ sql: "SELECT id FROM cards WHERE id=? LIMIT 1", args: [id] })).rows[0];
    if (!r) return bad("That card is not in the catalog.");
    return { card_id: id, bank: "" };
  }
  if (hasBank) {
    if (typeof b.bank !== "string") return bad("Bank must be text.");
    const name = b.bank.trim();
    if (name.length > EXTRA_LIMITS.bank) return bad(`Bank must be at most ${EXTRA_LIMITS.bank} characters.`);
    const r = (await db.execute({ sql: "SELECT bank FROM cards WHERE lower(trim(bank))=lower(?) LIMIT 1", args: [name] })).rows[0] as unknown as { bank: string } | undefined;
    if (!r) return bad("No catalog card belongs to that bank.");
    return { card_id: null, bank: String(r.bank).trim() };
  }
  return null;
}

/** Validate caller input. `partial` = PATCH (only keys present). Throws ValidationError / ApiError. */
export async function parseExtraInput(b: Record<string, unknown>, opts: { partial: boolean; admin: boolean }): Promise<ExtraFields> {
  await initDb();
  const { partial, admin } = opts;
  const out: ExtraFields = {};
  const target = await resolveTarget(b);
  if (target) {
    out.card_id = target.card_id;
    out.bank = target.bank;
  } else if (!partial) bad("Give a card_id (one card) or a bank (every card of that bank).");
  if (!partial || present(b, "title")) out.title = text(b, "title", "Title", EXTRA_LIMITS.title, true);
  if (!partial || present(b, "kind")) out.kind = enumVal(b.kind ?? "other", EXTRA_KINDS, "Kind");
  if (!partial || present(b, "merchant")) out.merchant = text(b, "merchant", "Merchant", EXTRA_LIMITS.merchant);
  if (!partial || present(b, "description")) out.description = text(b, "description", "Description", EXTRA_LIMITS.description);
  if (!partial || present(b, "reward_rate")) out.reward_rate = rate(b.reward_rate);
  if (!partial || present(b, "reward_type")) out.reward_type = enumVal(b.reward_type ?? "cashback", EXTRA_REWARD_TYPES, "Reward type");
  if (!partial || present(b, "activation_required")) out.activation_required = flag(b.activation_required, "activation_required");
  if (!partial || present(b, "activation_steps")) out.activation_steps = text(b, "activation_steps", "Activation steps", EXTRA_LIMITS.steps);
  if (!partial || present(b, "url")) out.url = httpsUrl(b.url, "Link", EXTRA_LIMITS.url);
  if (!partial || present(b, "expires_on")) out.expires_on = expiryDate(b.expires_on, admin);
  if (admin) {
    if (present(b, "status")) out.status = enumVal(b.status, EXTRA_STATUSES, "Status");
    if (present(b, "verified")) out.verified = flag(b.verified, "verified");
  }
  return out;
}

// ---------------------------------------------------------------- reading

const FLAGS_SQL = `(SELECT COUNT(DISTINCT s.reporter_hash) FROM suggestions s
    WHERE s.target_type='extra' AND s.target_id=e.id AND s.status='open' AND s.kind IN ('expired','wrong','remove'))`;

const SELECT_EXTRA = `SELECT e.id, e.card_id, e.bank, e.title, e.kind, e.merchant, e.description, e.reward_rate, e.reward_type,
    e.activation_required, e.activation_steps, e.url, e.expires_on, e.status, e.verified, e.source, e.created_at, e.updated_at,
    COALESCE(c.name,'') card_name, CASE WHEN e.card_id IS NULL THEN e.bank ELSE COALESCE(c.bank,'') END card_bank,
    ${FLAGS_SQL} flags
  FROM card_extras e LEFT JOIN cards c ON c.id=e.card_id`;

export function expiryState(daysLeft: number): ExtraExpiryState {
  return daysLeft < 0 ? "expired" : daysLeft <= EXPIRING_DAYS ? "expiring" : "active";
}

function toExtra(r: Row, today = todayIso()): Extra {
  const expires = String(r.expires_on ?? "");
  const daysLeft = isRealDate(expires) ? daysBetween(today, expires) : -1;
  const flags = Number(r.flags ?? 0);
  const verified = Number(r.verified ?? 0) ? 1 : 0;
  const badge: ExtraBadge = flags >= 2 ? "reported" : verified ? "verified" : "unverified";
  return {
    id: Number(r.id),
    card_id: r.card_id === null || r.card_id === undefined ? null : Number(r.card_id),
    bank: String(r.bank ?? ""),
    card_name: String(r.card_name ?? ""),
    card_bank: String(r.card_bank ?? ""),
    title: String(r.title ?? ""),
    kind: (EXTRA_KINDS as readonly string[]).includes(String(r.kind)) ? (String(r.kind) as ExtraKind) : "other",
    merchant: String(r.merchant ?? ""),
    description: String(r.description ?? ""),
    reward_rate: Number(r.reward_rate ?? 0),
    reward_type: (EXTRA_REWARD_TYPES as readonly string[]).includes(String(r.reward_type)) ? (String(r.reward_type) as ExtraRewardType) : "cashback",
    activation_required: Number(r.activation_required ?? 0) ? 1 : 0,
    activation_steps: String(r.activation_steps ?? ""),
    url: String(r.url ?? ""),
    expires_on: expires,
    status: r.status === "removed" ? "removed" : "active",
    verified,
    source: r.source === "admin" ? "admin" : "community",
    created_at: String(r.created_at ?? ""),
    updated_at: String(r.updated_at ?? ""),
    days_left: daysLeft,
    state: expiryState(daysLeft),
    flags,
    badge,
  };
}

/** users.id for a (lower-cased) e-mail, or null. */
export async function userIdFor(email: string): Promise<number | null> {
  await initDb();
  const r = (await getDb().execute({ sql: "SELECT id FROM users WHERE email=? LIMIT 1", args: [email.toLowerCase()] })).rows[0] as unknown as { id: number } | undefined;
  return r ? Number(r.id) : null;
}

export async function getExtra(id: number): Promise<Extra | null> {
  await initDb();
  const r = (await getDb().execute({ sql: `${SELECT_EXTRA} WHERE e.id=?`, args: [id] })).rows[0] as unknown as Row | undefined;
  return r ? toExtra(r) : null;
}

export type ListOptions = {
  cardId?: number;
  bank?: string;
  /** signed-in e-mail: adds mine_state; with `mine` restricts to the caller's wallet cards */
  email?: string;
  mine?: boolean;
  merchant?: string;
  includeExpired?: boolean;
  limit?: number;
};

/** Public listing. Removed extras never appear; expired ones only with includeExpired. */
export async function listExtras(o: ListOptions): Promise<Extra[]> {
  await initDb();
  const db = getDb();
  const where = ["e.status='active'"];
  const args: Arg[] = [];
  if (!o.includeExpired) where.push("e.expires_on >= date('now')");

  let wallet: { id: number; card_id: number | null; bank: string }[] = [];
  if (o.mine) {
    if (!o.email) return [];
    wallet = (
      await db.execute({
        sql: `SELECT uc.id, uc.card_id, lower(trim(COALESCE(NULLIF(c.bank,''), uc.custom_bank, ''))) bank
              FROM user_cards uc LEFT JOIN cards c ON c.id=uc.card_id WHERE uc.user_email=? AND uc.status<>'closed' LIMIT 100`,
        args: [o.email],
      })
    ).rows.map((r) => ({ id: Number(r.id), card_id: r.card_id === null ? null : Number(r.card_id), bank: String(r.bank ?? "") }));
    if (!wallet.length) return [];
    const ids = [...new Set(wallet.map((w) => w.card_id).filter((x): x is number => x !== null))];
    const banks = [...new Set(wallet.map((w) => w.bank).filter(Boolean))];
    const parts: string[] = [];
    if (ids.length) {
      parts.push(`e.card_id IN (${ids.map(() => "?").join(",")})`);
      args.push(...ids);
    }
    if (banks.length) {
      parts.push(`(e.card_id IS NULL AND lower(trim(e.bank)) IN (${banks.map(() => "?").join(",")}))`);
      args.push(...banks);
    }
    where.push(`(${parts.join(" OR ")})`);
  }
  if (o.cardId !== undefined) {
    const id = posInt(o.cardId);
    if (!id) return [];
    const c = (await db.execute({ sql: "SELECT bank FROM cards WHERE id=? LIMIT 1", args: [id] })).rows[0] as unknown as { bank: string } | undefined;
    if (!c) return [];
    const bank = String(c.bank ?? "").trim();
    where.push(bank ? "(e.card_id=? OR (e.card_id IS NULL AND lower(trim(e.bank))=lower(?)))" : "e.card_id=?");
    args.push(id);
    if (bank) args.push(bank);
  }
  if (o.bank) {
    const bank = String(o.bank).trim().slice(0, EXTRA_LIMITS.bank);
    where.push("(lower(trim(e.bank))=lower(?) OR e.card_id IN (SELECT id FROM cards WHERE lower(trim(bank))=lower(?)))");
    args.push(bank, bank);
  }
  const m = String(o.merchant ?? "").trim().slice(0, EXTRA_LIMITS.merchant).toLowerCase();
  if (m) {
    where.push("lower(e.merchant) LIKE ? ESCAPE '\\'");
    args.push(`%${likeEsc(m)}%`);
  }
  const limit = Math.min(Math.max(Math.floor(Number(o.limit)) || PUBLIC_LIMIT, 1), 1000);
  const rows = (
    await db.execute({
      sql: `${SELECT_EXTRA} WHERE ${where.join(" AND ")} ORDER BY (e.expires_on < date('now')), e.expires_on, e.id LIMIT ${limit}`,
      args,
    })
  ).rows as unknown as Row[];
  const extras = rows.map((r) => toExtra(r));

  if (o.mine) {
    for (const x of extras) {
      x.for_wallet_cards = wallet
        .filter((w) => (x.card_id !== null ? w.card_id === x.card_id : w.bank !== "" && w.bank === x.bank.trim().toLowerCase()))
        .map((w) => w.id);
    }
  }
  if (o.email && extras.length) await attachState(extras, o.email);
  return extras;
}

async function attachState(extras: Extra[], email: string): Promise<void> {
  const uid = await userIdFor(email);
  if (uid === null) return;
  const ids = extras.map((x) => x.id);
  const rows = (
    await getDb().execute({
      sql: `SELECT extra_id, activated, activated_on, hidden FROM user_extra_state WHERE user_id=? AND extra_id IN (${ids.map(() => "?").join(",")})`,
      args: [uid, ...ids],
    })
  ).rows as unknown as Row[];
  const byId = new Map(rows.map((r) => [Number(r.extra_id), r]));
  for (const x of extras) {
    const r = byId.get(x.id);
    if (r) x.mine_state = toState(r);
  }
}

const toState = (r: Row): ExtraState => ({ activated: Number(r.activated ?? 0) === 1, activated_on: String(r.activated_on ?? ""), hidden: Number(r.hidden ?? 0) === 1 });

// ---------------------------------------------------------------- create / update / remove

/** Create an extra. Non-admin: unverified, community, rate limited, future expiry only. Admin: verified, source admin. */
export async function createExtra(who: { email: string; admin: boolean }, body: Record<string, unknown>): Promise<Extra> {
  const f = await parseExtraInput(body, { partial: false, admin: who.admin });
  const db = getDb();
  const hash = who.admin ? "admin" : reporterHash(who.email);
  if (!who.admin) {
    const n = Number(
      ((await db.execute({ sql: "SELECT COUNT(*) n FROM card_extras WHERE created_by=? AND created_at >= datetime('now','-1 day')", args: [hash] })).rows[0] as unknown as { n: number }).n
    );
    if (n >= EXTRA_USER_LIMIT_PER_DAY) throw new ApiError(429, "You are adding extras too quickly. Try again later.");
  }
  const r = await db.execute({
    sql: `INSERT INTO card_extras (card_id, bank, title, kind, merchant, description, reward_rate, reward_type, activation_required, activation_steps, url, expires_on, status, verified, source, created_by)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?,?)`,
    args: [
      f.card_id ?? null, f.bank ?? "", f.title!, f.kind!, f.merchant!, f.description!, f.reward_rate!, f.reward_type!,
      f.activation_required!, f.activation_steps!, f.url!, f.expires_on!, who.admin ? 1 : 0, who.admin ? "admin" : "community", hash,
    ],
  });
  const extra = await getExtra(Number(r.lastInsertRowid));
  if (!extra) throw new ApiError(500, "Could not save the extra.");
  return extra;
}

/** Admin edit. Any field of the contract plus status / verified. Returns null when the id does not exist. */
export async function updateExtra(id: number, body: Record<string, unknown>): Promise<{ extra: Extra; changed: string[] } | null> {
  const f = await parseExtraInput(body, { partial: true, admin: true });
  const keys = Object.keys(f) as (keyof ExtraFields)[];
  if (!keys.length) throw new ValidationError("Nothing to update.");
  await initDb();
  const db = getDb();
  const r = await db.execute({
    sql: `UPDATE card_extras SET ${keys.map((k) => `${k}=?`).join(", ")}, updated_at=datetime('now') WHERE id=?`,
    args: [...keys.map((k) => (f[k] ?? null) as Arg), id],
  });
  if (!r.rowsAffected) return null;
  const extra = await getExtra(id);
  return extra ? { extra, changed: keys as string[] } : null;
}

/** Soft remove (status='removed'). Nothing is ever hard-deleted. */
export async function removeExtra(id: number): Promise<Extra | null> {
  await initDb();
  const r = await getDb().execute({ sql: "UPDATE card_extras SET status='removed', updated_at=datetime('now') WHERE id=?", args: [id] });
  return r.rowsAffected ? getExtra(id) : null;
}

// ---------------------------------------------------------------- admin list

export type AdminExtraFilters = { status?: string; q?: string; includeExpired?: boolean; page?: number; pageSize?: number };

export async function adminListExtras(f: AdminExtraFilters): Promise<{ extras: Extra[]; total: number; page: number; pageSize: number }> {
  await initDb();
  const db = getDb();
  const where: string[] = [];
  const args: Arg[] = [];
  const status = f.status === "removed" || f.status === "all" ? f.status : "active";
  if (status !== "all") {
    where.push("e.status=?");
    args.push(status);
  }
  if (!f.includeExpired) where.push("e.expires_on >= date('now')");
  const q = String(f.q ?? "").trim().slice(0, 80).toLowerCase();
  if (q) {
    const p = `%${likeEsc(q)}%`;
    where.push("(lower(e.title) LIKE ? ESCAPE '\\' OR lower(e.merchant) LIKE ? ESCAPE '\\' OR lower(e.description) LIKE ? ESCAPE '\\' OR lower(e.bank) LIKE ? ESCAPE '\\' OR lower(COALESCE(c.name,'')) LIKE ? ESCAPE '\\' OR lower(COALESCE(c.bank,'')) LIKE ? ESCAPE '\\')");
    args.push(p, p, p, p, p, p);
  }
  const W = where.length ? ` WHERE ${where.join(" AND ")}` : "";
  const pageSize = Math.min(Math.max(Math.floor(Number(f.pageSize)) || 25, 1), 100);
  const page = Math.min(Math.max(Math.floor(Number(f.page)) || 1, 1), 100_000);
  const rows = (
    await db.execute({
      sql: `${SELECT_EXTRA}${W} ORDER BY (e.expires_on < date('now')), e.expires_on, e.id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      args,
    })
  ).rows as unknown as Row[];
  const total = Number(((await db.execute({ sql: `SELECT COUNT(*) n FROM card_extras e LEFT JOIN cards c ON c.id=e.card_id${W}`, args })).rows[0] as unknown as { n: number }).n);
  return { extras: rows.map((r) => toExtra(r)), total, page, pageSize };
}

// ---------------------------------------------------------------- per-user state

/** Set the caller's activation / hidden flags for an extra. activated_on = today when turning on, cleared when turning off. */
export async function setExtraState(email: string, extraId: number, body: Record<string, unknown>): Promise<ExtraState> {
  const hasA = body.activated !== undefined;
  const hasH = body.hidden !== undefined;
  if (!hasA && !hasH) throw new ValidationError("Send activated and/or hidden.");
  if (hasA && typeof body.activated !== "boolean") throw new ValidationError("activated must be true or false.");
  if (hasH && typeof body.hidden !== "boolean") throw new ValidationError("hidden must be true or false.");
  await initDb();
  const db = getDb();
  const uid = await userIdFor(email);
  if (uid === null) throw new ApiError(401, "Account not found. Sign in again.");
  const ex = (await db.execute({ sql: "SELECT id FROM card_extras WHERE id=? AND status='active' LIMIT 1", args: [extraId] })).rows[0];
  if (!ex) throw new ApiError(404, "Extra not found.");
  const cur = (await db.execute({ sql: "SELECT activated, activated_on, hidden FROM user_extra_state WHERE user_id=? AND extra_id=?", args: [uid, extraId] })).rows[0] as unknown as Row | undefined;
  const prev = cur ? toState(cur) : { activated: false, activated_on: "", hidden: false };
  const next: ExtraState = { ...prev };
  if (hasA) {
    next.activated = body.activated as boolean;
    next.activated_on = next.activated ? (prev.activated ? prev.activated_on || todayIso() : todayIso()) : "";
  }
  if (hasH) next.hidden = body.hidden as boolean;
  await db.execute({
    sql: `INSERT INTO user_extra_state (user_id, extra_id, activated, activated_on, hidden, updated_at) VALUES (?,?,?,?,?,datetime('now'))
          ON CONFLICT(user_id, extra_id) DO UPDATE SET activated=excluded.activated, activated_on=excluded.activated_on, hidden=excluded.hidden, updated_at=datetime('now')`,
    args: [uid, extraId, next.activated ? 1 : 0, next.activated_on, next.hidden ? 1 : 0],
  });
  return next;
}

// ---------------------------------------------------------------- flags

/** Distinct people with an open wrong / expired / remove suggestion, per extra id. */
export async function flagCounts(extraIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (!extraIds.length) return out;
  await initDb();
  const rows = (
    await getDb().execute({
      sql: `SELECT target_id, COUNT(DISTINCT reporter_hash) n FROM suggestions
            WHERE target_type='extra' AND status='open' AND kind IN ('expired','wrong','remove') AND target_id IN (${extraIds.map(() => "?").join(",")}) GROUP BY target_id`,
      args: extraIds,
    })
  ).rows as unknown as Row[];
  for (const r of rows) out.set(Number(r.target_id), Number(r.n));
  return out;
}
