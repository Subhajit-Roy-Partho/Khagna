// Community offers: card-linked deals that users choose to share. Anonymous by
// design: only the offer terms and a salted HMAC of the reporter's e-mail are
// stored (see docs/14-community-offers.md). Everything here is server-only.
import { createHash } from "node:crypto";
import { getDb, initDb } from "./db";
import { OFFER_KINDS, ValidationError } from "./wallet-validate";
import { cleanText, publicText, reporterHash, todayIso } from "./reporter";

// cleanText stays importable from here for existing callers
export { cleanText, reporterHash };

export type CommunityBadge = "verified" | "conflict" | "reported" | "unverified";
export const COMMUNITY_STATUSES = ["unverified", "verified", "rejected", "hidden"] as const;
export type CommunityStatus = (typeof COMMUNITY_STATUSES)[number];

export type CommunityOffer = {
  id: number;
  card_id: number;
  card_name: string;
  card_bank: string;
  merchant: string;
  title: string;
  kind: string;
  amount: number;
  min_spend: number;
  max_reward: number;
  expires_on: string;
  activation_required: number;
  status: CommunityStatus;
  badge: CommunityBadge;
  report_count: number;
  conflict: boolean;
  conflict_with: number[];
  reported_by_me: boolean;
  expired: boolean;
  first_seen: string;
  last_seen: string;
  admin_note?: string;
};

export type SubmitInput = {
  title: string;
  kind: string;
  amount: number;
  merchant?: string;
  expires_on?: string;
  activation_required?: number | boolean;
  min_spend?: number;
  max_reward?: number;
  notes?: string; // accepted for convenience but NEVER stored or shared
};

export type SubmitResult = { community_id: number; status: string; report_count: number; is_new: boolean };
export type SubmitDetail = SubmitResult & { badge: CommunityBadge; conflict: boolean };
export type SubmitFailure = { ok: false; code: "invalid" | "not_shareable" | "rate_limited" | "card_cap"; message: string };

export const LIMITS = { perHour: 30, perDay: 200, perCard: 500, maxAmount: 100_000 } as const;

// ---------- helpers ----------

const today = todayIso;

export function normalizeMerchant(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 60);
}

function money(v: unknown, label: string, dflt = 0): number {
  if (v === undefined || v === null || v === "") return dflt;
  if (typeof v !== "number" && typeof v !== "string") throw new ValidationError(`${label} must be a number.`);
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > LIMITS.maxAmount) throw new ValidationError(`${label} must be between 0 and ${LIMITS.maxAmount}.`);
  return Math.round(n * 100) / 100;
}

function isoDate(v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  const s = typeof v === "string" ? v.trim() : "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new ValidationError("Expiry must be a valid YYYY-MM-DD date.");
  return s;
}

function flag(v: unknown): number {
  return v === true || v === 1 || v === "1" || v === "true" ? 1 : 0;
}

type Clean = {
  merchant: string;
  merchant_key: string;
  title: string;
  kind: string;
  amount: number;
  min_spend: number;
  max_reward: number;
  expires_on: string;
  activation_required: number;
  fingerprint: string;
};

/** Validate and normalise caller input. Throws ValidationError. */
export function cleanOfferInput(o: SubmitInput): Clean {
  return cleanInput(o);
}

function cleanInput(o: SubmitInput): Clean {
  if (!o || typeof o !== "object") throw new ValidationError("Offer is required.");
  const title = publicText(o.title, "Title", 120);
  if (!title) throw new ValidationError("Title is required.");
  const merchant = publicText(o.merchant ?? "", "Merchant", 80);
  const kindRaw = typeof o.kind === "string" ? o.kind : "";
  if (!(OFFER_KINDS as readonly string[]).includes(kindRaw)) throw new ValidationError(`Kind must be one of: ${OFFER_KINDS.join(", ")}.`);
  const kind = kindRaw;
  const amount = money(o.amount, "Amount");
  const min_spend = money(o.min_spend, "Minimum spend");
  const max_reward = money(o.max_reward, "Maximum reward");
  const expires_on = isoDate(o.expires_on);
  if (expires_on && expires_on < today()) throw new ValidationError("This offer has already expired.");
  if (expires_on && expires_on > `${Number(today().slice(0, 4)) + 5}${today().slice(4)}`) throw new ValidationError("Expiry is too far in the future.");
  const activation_required = flag(o.activation_required);
  const merchant_key = normalizeMerchant(merchant) || normalizeMerchant(title);
  if (!merchant_key) throw new ValidationError("Merchant or title must contain letters or digits.");
  const fingerprint = createHash("sha1")
    .update([kind, amount.toFixed(2), min_spend.toFixed(2), max_reward.toFixed(2), expires_on, activation_required].join("|"))
    .digest("hex");
  return { merchant, merchant_key, title, kind, amount, min_spend, max_reward, expires_on, activation_required, fingerprint };
}

// ---------- reading ----------

const ACTIVE = (a: string) => `(${a}.status NOT IN ('rejected','hidden') AND (COALESCE(${a}.expires_on,'')='' OR ${a}.expires_on >= date('now')))`;

type Row = Record<string, unknown>;

/** Inner SELECT shared by the public and admin queries. Conflicts are computed here, at read time. */
function baseSelect(): string {
  return `SELECT o.id, o.card_id, COALESCE(c.name,'') card_name, COALESCE(c.bank,'') card_bank,
      o.merchant_key, o.merchant, o.title, o.kind, o.amount, o.min_spend, o.max_reward, COALESCE(o.expires_on,'') expires_on,
      o.activation_required, o.status, COALESCE(o.admin_note,'') admin_note, o.first_seen, o.last_seen,
      (SELECT COUNT(*) FROM community_offer_reports r WHERE r.community_id=o.id) report_count,
      CASE WHEN ?='' THEN 0 ELSE (SELECT COUNT(*) FROM community_offer_reports r WHERE r.community_id=o.id AND r.reporter_hash=?) END reported_by_me,
      CASE WHEN COALESCE(o.expires_on,'')<>'' AND o.expires_on < date('now') THEN 1 ELSE 0 END expired,
      CASE WHEN ${ACTIVE("o")} THEN (SELECT group_concat(b.id) FROM community_offers b
        WHERE b.card_id=o.card_id AND b.merchant_key=o.merchant_key AND b.id<>o.id AND ${ACTIVE("b")}) ELSE NULL END conflict_ids
    FROM community_offers o LEFT JOIN cards c ON c.id=o.card_id`;
}

function toOffer(r: Row, admin: boolean): CommunityOffer {
  const ids = r.conflict_ids ? String(r.conflict_ids).split(",").map(Number).filter(Number.isFinite).sort((a, b) => a - b) : [];
  const status = (COMMUNITY_STATUSES as readonly string[]).includes(String(r.status)) ? (String(r.status) as CommunityStatus) : "unverified";
  const count = Number(r.report_count ?? 0);
  const badge: CommunityBadge = status === "verified" ? "verified" : ids.length ? "conflict" : count >= 2 ? "reported" : "unverified";
  const out: CommunityOffer = {
    id: Number(r.id),
    card_id: Number(r.card_id),
    card_name: String(r.card_name ?? ""),
    card_bank: String(r.card_bank ?? ""),
    merchant: String(r.merchant ?? ""),
    title: String(r.title ?? ""),
    kind: String(r.kind ?? "offer"),
    amount: Number(r.amount ?? 0),
    min_spend: Number(r.min_spend ?? 0),
    max_reward: Number(r.max_reward ?? 0),
    expires_on: String(r.expires_on ?? ""),
    activation_required: Number(r.activation_required ?? 0) ? 1 : 0,
    status,
    badge,
    report_count: count,
    conflict: ids.length > 0,
    conflict_with: ids,
    reported_by_me: Number(r.reported_by_me ?? 0) > 0,
    expired: Number(r.expired ?? 0) > 0,
    first_seen: String(r.first_seen ?? ""),
    last_seen: String(r.last_seen ?? ""),
  };
  if (admin) out.admin_note = String(r.admin_note ?? "");
  return out;
}

const posInt = (v: unknown): number | undefined => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** Public list: never includes rejected/hidden rows or identities. */
export async function listCommunityOffers(opts: { cardId?: number; merchant?: string; includeExpired?: boolean; email?: string; limit?: number } = {}): Promise<CommunityOffer[]> {
  await initDb();
  const hash = opts.email ? reporterHash(opts.email) : "";
  const where = ["o.status NOT IN ('rejected','hidden')"];
  const args: (string | number)[] = [hash, hash];
  const cardId = posInt(opts.cardId);
  if (opts.cardId !== undefined && opts.cardId !== null && !cardId) return [];
  if (cardId) {
    where.push("o.card_id=?");
    args.push(cardId);
  }
  const mk = opts.merchant ? normalizeMerchant(String(opts.merchant)) : "";
  if (mk) {
    where.push("o.merchant_key LIKE ?");
    args.push(`%${mk}%`);
  }
  if (!opts.includeExpired) where.push("(COALESCE(o.expires_on,'')='' OR o.expires_on >= date('now'))");
  const limit = Math.min(Math.max(Math.floor(Number(opts.limit)) || 300, 1), 500);
  const res = await getDb().execute({
    sql: `${baseSelect()} WHERE ${where.join(" AND ")}
      ORDER BY (o.status='verified') DESC, report_count DESC, (COALESCE(o.expires_on,'')='') , o.expires_on, o.id LIMIT ${limit}`,
    args,
  });
  return (res.rows as unknown as Row[]).map((r) => toOffer(r, false));
}

async function getOne(id: number, email?: string): Promise<CommunityOffer | null> {
  const hash = email ? reporterHash(email) : "";
  const res = await getDb().execute({ sql: `${baseSelect()} WHERE o.id=?`, args: [hash, hash, id] });
  const r = res.rows[0] as unknown as Row | undefined;
  return r ? toOffer(r, true) : null;
}

// ---------- submitting ----------

/** Full-detail submit used by the API: reports a precise failure code (rate limit -> 429). */
export async function submitCommunityOfferDetailed(email: string, cardCatalogId: number, o: SubmitInput): Promise<SubmitDetail | SubmitFailure> {
  try {
    const cardId = posInt(cardCatalogId);
    if (!cardId || typeof email !== "string" || !email.includes("@")) return { ok: false, code: "not_shareable", message: "Only offers on catalog cards can be shared." };
    let c: Clean;
    try {
      c = cleanInput(o);
    } catch (e) {
      if (e instanceof ValidationError) return { ok: false, code: "invalid", message: e.message };
      throw e;
    }
    await initDb();
    const db = getDb();
    const card = await db.execute({ sql: "SELECT id FROM cards WHERE id=? LIMIT 1", args: [cardId] });
    if (!card.rows.length) return { ok: false, code: "not_shareable", message: "Only offers on catalog cards can be shared." };

    const hash = reporterHash(email);
    const existing = (
      await db.execute({
        sql: `SELECT o.id, o.status, (SELECT COUNT(*) FROM community_offer_reports r WHERE r.community_id=o.id AND r.reporter_hash=?) mine
              FROM community_offers o WHERE o.card_id=? AND o.merchant_key=? AND o.fingerprint=?`,
        args: [hash, cardId, c.merchant_key, c.fingerprint],
      })
    ).rows[0] as unknown as { id: number; status: string; mine: number } | undefined;

    let id: number | null = existing ? Number(existing.id) : null;
    let isNew = false;

    // Moderated rows and repeat reports by the same person never add a report.
    const needsReport = !existing || (existing.status !== "rejected" && existing.status !== "hidden" && !Number(existing.mine));
    if (needsReport) {
      const lim = (
        await db.execute({
          sql: `SELECT SUM(created_at >= datetime('now','-1 hour')) h, COUNT(*) d FROM community_offer_actions WHERE reporter_hash=? AND created_at >= datetime('now','-1 day')`,
          args: [hash],
        })
      ).rows[0] as unknown as { h: number | null; d: number };
      if (Number(lim?.h ?? 0) >= LIMITS.perHour || Number(lim?.d ?? 0) >= LIMITS.perDay)
        return { ok: false, code: "rate_limited", message: "You are sharing offers too quickly. Try again later." };
    }

    if (!existing) {
      const cnt = Number(((await db.execute({ sql: "SELECT COUNT(*) n FROM community_offers WHERE card_id=?", args: [cardId] })).rows[0] as unknown as { n: number }).n);
      if (cnt >= LIMITS.perCard) return { ok: false, code: "card_cap", message: "This card already has the maximum number of community offers." };
      const ins = await db.execute({
        sql: `INSERT OR IGNORE INTO community_offers (card_id, merchant_key, merchant, title, kind, amount, min_spend, max_reward, expires_on, activation_required, fingerprint)
              VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        args: [cardId, c.merchant_key, c.merchant, c.title, c.kind, c.amount, c.min_spend, c.max_reward, c.expires_on, c.activation_required, c.fingerprint],
      });
      isNew = ins.rowsAffected > 0;
      const row = (await db.execute({ sql: "SELECT id, status FROM community_offers WHERE card_id=? AND merchant_key=? AND fingerprint=?", args: [cardId, c.merchant_key, c.fingerprint] })).rows[0] as unknown as { id: number; status: string };
      id = Number(row.id);
      if (row.status === "rejected" || row.status === "hidden") return await detail(id, email, false);
    }

    if (needsReport && id !== null) {
      const rep = await db.execute({ sql: "INSERT OR IGNORE INTO community_offer_reports (community_id, reporter_hash) VALUES (?,?)", args: [id, hash] });
      if (rep.rowsAffected > 0) await db.execute({ sql: "INSERT INTO community_offer_actions (reporter_hash) VALUES (?)", args: [hash] });
    }
    if (id !== null) await db.execute({ sql: "UPDATE community_offers SET last_seen=datetime('now') WHERE id=?", args: [id] });
    // Opportunistic pruning of the rate-limit log.
    if (isNew) await db.execute("DELETE FROM community_offer_actions WHERE created_at < datetime('now','-2 days')");
    return await detail(id as number, email, isNew);
  } catch {
    return { ok: false, code: "invalid", message: "Could not share this offer right now." };
  }
}

async function detail(id: number, email: string, isNew: boolean): Promise<SubmitDetail | SubmitFailure> {
  const row = await getOne(id, email);
  if (!row) return { ok: false, code: "invalid", message: "Offer not found." };
  return { community_id: row.id, status: row.status, report_count: row.report_count, is_new: isNew, badge: row.badge, conflict: row.conflict };
}

/** Submit (or add a report to) a community offer. Returns null when the offer is not shareable, invalid or rate limited. Never throws. */
export async function submitCommunityOffer(email: string, cardCatalogId: number, o: SubmitInput): Promise<SubmitResult | null> {
  const r = await submitCommunityOfferDetailed(email, cardCatalogId, o);
  if ("ok" in r) return null;
  return { community_id: r.community_id, status: r.status, report_count: r.report_count, is_new: r.is_new };
}

/** Remove only the caller's report. An unverified offer left with no reports is deleted. */
export async function withdrawReport(email: string, communityId: number): Promise<{ removed: boolean; deleted: boolean }> {
  const id = posInt(communityId);
  if (!id || typeof email !== "string" || !email) return { removed: false, deleted: false };
  await initDb();
  const db = getDb();
  const del = await db.execute({ sql: "DELETE FROM community_offer_reports WHERE community_id=? AND reporter_hash=?", args: [id, reporterHash(email)] });
  if (!del.rowsAffected) return { removed: false, deleted: false };
  const left = Number(((await db.execute({ sql: "SELECT COUNT(*) n FROM community_offer_reports WHERE community_id=?", args: [id] })).rows[0] as unknown as { n: number }).n);
  if (left > 0) return { removed: true, deleted: false };
  const gone = await db.execute({ sql: "DELETE FROM community_offers WHERE id=? AND status='unverified' AND NOT EXISTS (SELECT 1 FROM community_offer_reports WHERE community_id=?)", args: [id, id] });
  if (gone.rowsAffected) await db.execute({ sql: "UPDATE user_card_offers SET community_id=NULL WHERE community_id=?", args: [id] });
  return { removed: true, deleted: gone.rowsAffected > 0 };
}

// ---------- admin ----------

export type AdminFilters = { status?: string; conflicts?: boolean; cardId?: number; search?: string; limit?: number; offset?: number };

const likeEsc = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export async function adminListCommunityOffers(f: AdminFilters): Promise<{ offers: CommunityOffer[]; total: number; counts: Record<string, number> }> {
  await initDb();
  const db = getDb();
  const where: string[] = [];
  const args: (string | number)[] = ["", ""];
  if (f.status && (COMMUNITY_STATUSES as readonly string[]).includes(f.status)) {
    where.push("status=?");
    args.push(f.status);
  }
  if (f.conflicts) where.push("conflict_ids IS NOT NULL");
  const cardId = posInt(f.cardId);
  if (cardId) {
    where.push("card_id=?");
    args.push(cardId);
  }
  const q = cleanText(f.search ?? "", 80);
  if (q) {
    where.push("(merchant LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' OR card_name LIKE ? ESCAPE '\\' OR merchant_key LIKE ? ESCAPE '\\')");
    const p = `%${likeEsc(q)}%`;
    args.push(p, p, p, `%${likeEsc(normalizeMerchant(q) || q.toLowerCase())}%`);
  }
  const W = where.length ? ` WHERE ${where.join(" AND ")}` : "";
  const limit = Math.min(Math.max(Math.floor(Number(f.limit)) || 25, 1), 100);
  const offset = Math.max(Math.floor(Number(f.offset)) || 0, 0);
  const inner = baseSelect();
  const rows = await db.execute({ sql: `SELECT * FROM (${inner})${W} ORDER BY (conflict_ids IS NOT NULL) DESC, (status='unverified') DESC, report_count DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, args });
  const total = Number(((await db.execute({ sql: `SELECT COUNT(*) n FROM (${inner})${W}`, args })).rows[0] as unknown as { n: number }).n);
  const c = (
    await db.execute({
      sql: `SELECT COUNT(*) total, COALESCE(SUM(status='unverified'),0) unverified, COALESCE(SUM(status='verified'),0) verified,
              COALESCE(SUM(status='rejected'),0) rejected, COALESCE(SUM(status='hidden'),0) hidden,
              COALESCE(SUM(conflict_ids IS NOT NULL),0) conflicts FROM (${inner})`,
      args: ["", ""],
    })
  ).rows[0] as unknown as Record<string, number>;
  const counts: Record<string, number> = {};
  for (const k of ["total", "unverified", "verified", "rejected", "hidden", "conflicts"]) counts[k] = Number(c[k] ?? 0);
  return { offers: (rows.rows as unknown as Row[]).map((r) => toOffer(r, true)), total, counts };
}

export async function adminModerate(id: number, status: unknown, note: unknown): Promise<CommunityOffer | null> {
  const oid = posInt(id);
  if (!oid) throw new ValidationError("id required.");
  if (!(COMMUNITY_STATUSES as readonly string[]).includes(String(status))) throw new ValidationError(`status must be one of: ${COMMUNITY_STATUSES.join(", ")}.`);
  await initDb();
  const sets = ["status=?"];
  const args: (string | number)[] = [String(status)];
  if (note !== undefined) {
    sets.push("admin_note=?");
    args.push(cleanText(note, 500));
  }
  const r = await getDb().execute({ sql: `UPDATE community_offers SET ${sets.join(", ")} WHERE id=?`, args: [...args, oid] });
  return r.rowsAffected ? getOne(oid) : null;
}

/** Admin apply of an agent's `add_offer` suggestion: an unverified row (no reporter attached). Idempotent on the fingerprint. */
export async function adminCreateCommunityOffer(cardCatalogId: number, o: SubmitInput): Promise<{ id: number; is_new: boolean } | null> {
  const cardId = posInt(cardCatalogId);
  if (!cardId) throw new ValidationError("card_id required.");
  const c = cleanInput(o);
  await initDb();
  const db = getDb();
  if (!(await db.execute({ sql: "SELECT id FROM cards WHERE id=? LIMIT 1", args: [cardId] })).rows.length) return null;
  const ins = await db.execute({
    sql: `INSERT OR IGNORE INTO community_offers (card_id, merchant_key, merchant, title, kind, amount, min_spend, max_reward, expires_on, activation_required, fingerprint)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    args: [cardId, c.merchant_key, c.merchant, c.title, c.kind, c.amount, c.min_spend, c.max_reward, c.expires_on, c.activation_required, c.fingerprint],
  });
  const row = (await db.execute({ sql: "SELECT id FROM community_offers WHERE card_id=? AND merchant_key=? AND fingerprint=?", args: [cardId, c.merchant_key, c.fingerprint] })).rows[0] as unknown as { id: number };
  return { id: Number(row.id), is_new: ins.rowsAffected > 0 };
}

export async function adminDeleteCommunityOffer(id: number): Promise<boolean> {
  const oid = posInt(id);
  if (!oid) throw new ValidationError("id required.");
  await initDb();
  const rs = await getDb().batch(
    [
      { sql: "DELETE FROM community_offer_reports WHERE community_id=?", args: [oid] },
      { sql: "UPDATE user_card_offers SET community_id=NULL WHERE community_id=?", args: [oid] },
      { sql: "DELETE FROM community_offers WHERE id=?", args: [oid] },
    ],
    "write"
  );
  return rs[2].rowsAffected > 0;
}
