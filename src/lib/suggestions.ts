// Suggestions: "change / wrong / expired / remove / other" reports on extras, benefits, sign-up bonuses,
// community offers and cards. One vote per person per (target, kind); admins review them grouped by target
// and can apply the obvious ones. Server-only. Contract: docs/19.
// The reporter hash is stored for dedupe and spam control and is NEVER returned, not even to admins.
import { getDb, initDb } from "./db";
import { ValidationError } from "./wallet-validate";
import { ApiError, cleanText, httpsUrl, isRealDate, likeEsc, posInt, publicText, reporterHash } from "./reporter";
import { expiryDate } from "./extras";
import { adminModerate } from "./community-offers";
import {
  EXTRA_LIMITS, SUGGESTION_KINDS, SUGGESTION_STATUSES, SUGGESTION_TARGETS,
  type AdminSuggestionGroup, type MySuggestion, type SuggestionCounts, type SuggestionKind, type SuggestionStatus, type SuggestionTarget,
} from "./extras-types";

type Row = Record<string, unknown>;
type Arg = string | number | null;

export const SUGGESTION_USER_LIMIT_PER_DAY = 20;

const bad = (m: string): never => {
  throw new ValidationError(m);
};

const emptyCounts = (): SuggestionCounts => ({ change: 0, wrong: 0, expired: 0, remove: 0, other: 0 });
const asTarget = (v: unknown): SuggestionTarget => {
  if (typeof v !== "string" || !(SUGGESTION_TARGETS as readonly string[]).includes(v)) return bad(`target_type must be one of: ${SUGGESTION_TARGETS.join(", ")}.`);
  return v as SuggestionTarget;
};
const asKind = (v: unknown): SuggestionKind => {
  if (typeof v !== "string" || !(SUGGESTION_KINDS as readonly string[]).includes(v)) return bad(`kind must be one of: ${SUGGESTION_KINDS.join(", ")}.`);
  return v as SuggestionKind;
};

// ---------------------------------------------------------------- proposed

/** `proposed` is an optional object (or its JSON text) with a small whitelist of keys; stored as normalised JSON text. */
export function parseProposed(v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  let obj: unknown = v;
  if (typeof v === "string") {
    if (v.length > EXTRA_LIMITS.proposed) return bad(`proposed must be at most ${EXTRA_LIMITS.proposed} characters.`);
    try {
      obj = JSON.parse(v);
    } catch {
      return bad("proposed must be a JSON object.");
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return bad("proposed must be a JSON object.");
  const o = obj as Record<string, unknown>;
  const out: Record<string, string | number> = {};
  for (const k of Object.keys(o)) {
    const x = o[k];
    if (x === undefined || x === null || x === "") continue;
    switch (k) {
      case "expires_on":
        out.expires_on = expiryDate(x, true, "proposed.expires_on");
        break;
      case "title":
        if (typeof x !== "string") bad("proposed.title must be text.");
        out.title = publicText(x, "proposed.title", EXTRA_LIMITS.title);
        break;
      case "description":
        if (typeof x !== "string") bad("proposed.description must be text.");
        out.description = publicText(x, "proposed.description", EXTRA_LIMITS.description);
        break;
      case "reward_rate": {
        const n = typeof x === "number" || typeof x === "string" ? Number(x) : NaN;
        if (!Number.isFinite(n) || n < 0 || n > 100) bad("proposed.reward_rate must be between 0 and 100.");
        out.reward_rate = n;
        break;
      }
      case "url":
        out.url = httpsUrl(x, "proposed.url", EXTRA_LIMITS.url);
        break;
      default:
        bad(`proposed.${k.slice(0, 30)} is not an allowed field (use expires_on, title, description, reward_rate, url).`);
    }
  }
  if (!Object.keys(out).length) return "";
  const s = JSON.stringify(out);
  if (s.length > EXTRA_LIMITS.proposed) return bad(`proposed must be at most ${EXTRA_LIMITS.proposed} characters.`);
  return s;
}

function proposedExpiry(p: string): string {
  if (!p) return "";
  try {
    const x = (JSON.parse(p) as Record<string, unknown>).expires_on;
    return isRealDate(x) ? x : "";
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------- targets

type Resolved = { card_id: number | null };

/** Check the target exists (and is not already removed) and derive the card it concerns. */
async function resolveTarget(type: SuggestionTarget, id: number | null): Promise<Resolved> {
  const db = getDb();
  const one = async (sql: string) => (await db.execute({ sql, args: [id] })).rows[0] as unknown as Row | undefined;
  const missing = () => new ApiError(404, "That item does not exist (anymore).");
  switch (type) {
    case "extra": {
      const r = await one("SELECT card_id FROM card_extras WHERE id=? AND status='active' LIMIT 1");
      if (!r) throw missing();
      return { card_id: r.card_id === null ? null : Number(r.card_id) };
    }
    case "benefit": {
      const r = await one("SELECT card_id FROM card_benefits WHERE id=? LIMIT 1");
      if (!r) throw missing();
      return { card_id: Number(r.card_id) };
    }
    case "signup":
    case "card": {
      const r = await one("SELECT id FROM cards WHERE id=? LIMIT 1");
      if (!r) throw missing();
      return { card_id: Number(r.id) };
    }
    case "offer": {
      const r = await one("SELECT card_id FROM community_offers WHERE id=? AND status NOT IN ('rejected','hidden') LIMIT 1");
      if (!r) throw missing();
      return { card_id: Number(r.card_id) };
    }
    default:
      return { card_id: null };
  }
}

function targetIdOf(type: SuggestionTarget, raw: unknown): number | null {
  if (type === "other") return null;
  const id = posInt(raw);
  if (!id) return bad("target_id must be a positive integer.");
  return id;
}

// ---------------------------------------------------------------- counts

async function countsFor(type: SuggestionTarget, id: number | null, hash: string): Promise<{ counts: SuggestionCounts; flagged: number; mine: SuggestionKind[] }> {
  const db = getDb();
  const counts = emptyCounts();
  const rows = (
    await db.execute({
      sql: `SELECT kind, COUNT(DISTINCT reporter_hash) n FROM suggestions WHERE target_type=? AND target_id IS ? AND status='open' GROUP BY kind`,
      args: [type, id],
    })
  ).rows as unknown as Row[];
  for (const r of rows) if (String(r.kind) in counts) counts[String(r.kind) as SuggestionKind] = Number(r.n);
  const fl = (
    await db.execute({ sql: "SELECT COUNT(DISTINCT reporter_hash) n FROM suggestions WHERE target_type=? AND target_id IS ? AND status='open'", args: [type, id] })
  ).rows[0] as unknown as { n: number };
  let mine: SuggestionKind[] = [];
  if (hash) {
    mine = (
      (await db.execute({ sql: "SELECT kind FROM suggestions WHERE target_type=? AND target_id IS ? AND status='open' AND reporter_hash=?", args: [type, id, hash] })).rows as unknown as Row[]
    ).map((r) => String(r.kind) as SuggestionKind);
  }
  return { counts, flagged: Number(fl?.n ?? 0), mine };
}

/** Public counts for one target: no messages, no hashes. `mine` only for a signed-in caller. */
export async function publicCounts(typeIn: unknown, idIn: unknown, email?: string): Promise<{ counts: SuggestionCounts; flagged: number; mine?: SuggestionKind[] }> {
  await initDb();
  const type = asTarget(typeIn);
  const id = type === "other" ? null : targetIdOf(type, idIn);
  const r = await countsFor(type, id, email ? reporterHash(email) : "");
  return { counts: r.counts, flagged: r.flagged, ...(email ? { mine: r.mine } : {}) };
}

// ---------------------------------------------------------------- create

const toMine = (r: Row): MySuggestion => ({
  id: Number(r.id),
  target_type: String(r.target_type) as SuggestionTarget,
  target_id: r.target_id === null || r.target_id === undefined ? null : Number(r.target_id),
  card_id: r.card_id === null || r.card_id === undefined ? null : Number(r.card_id),
  kind: String(r.kind) as SuggestionKind,
  message: String(r.message ?? ""),
  proposed: String(r.proposed ?? ""),
  status: (SUGGESTION_STATUSES as readonly string[]).includes(String(r.status)) ? (String(r.status) as SuggestionStatus) : "open",
  created_at: String(r.created_at ?? ""),
});

/**
 * Create (or update) the caller's suggestion for a (target, kind).
 * A repeat while open updates message/proposed; a repeat after a rejection re-opens it; accepted/applied ones stay as they are.
 */
export async function createSuggestion(email: string, body: Record<string, unknown>) {
  const type = asTarget(body.target_type);
  const kind = asKind(body.kind);
  const targetId = targetIdOf(type, body.target_id);
  if (typeof body.message !== "string") bad("message is required.");
  const raw = String(body.message).trim();
  if (!raw) bad("message is required.");
  if (raw.length > EXTRA_LIMITS.message) bad(`message must be at most ${EXTRA_LIMITS.message} characters.`);
  const message = publicText(raw, "Message", EXTRA_LIMITS.message);
  if (!message) bad("message is required.");
  const proposed = parseProposed(body.proposed);

  await initDb();
  const db = getDb();
  const { card_id } = await resolveTarget(type, targetId);
  const hash = reporterHash(email);

  const find = async () =>
    (await db.execute({ sql: "SELECT * FROM suggestions WHERE target_type=? AND target_id IS ? AND kind=? AND reporter_hash=? LIMIT 1", args: [type, targetId, kind, hash] })).rows[0] as unknown as Row | undefined;
  const overLimit = async () =>
    Number(((await db.execute({ sql: "SELECT COUNT(*) n FROM suggestions WHERE reporter_hash=? AND created_at >= datetime('now','-1 day')", args: [hash] })).rows[0] as unknown as { n: number }).n) >= SUGGESTION_USER_LIMIT_PER_DAY;
  const limited = () => new ApiError(429, "You are sending suggestions too quickly. Try again later.");

  let row = await find();
  let created = false;
  if (!row) {
    if (await overLimit()) throw limited();
    const ins = await db.execute({
      sql: "INSERT OR IGNORE INTO suggestions (target_type, target_id, card_id, kind, message, proposed, reporter_hash) VALUES (?,?,?,?,?,?,?)",
      args: [type, targetId, card_id, kind, message, proposed, hash],
    });
    created = ins.rowsAffected > 0;
    row = await find();
    if (!created && row && String(row.status) === "open") {
      // lost a race with ourselves: behave like a repeat
      await db.execute({ sql: "UPDATE suggestions SET message=?, proposed=? WHERE id=?", args: [message, proposed, Number(row.id)] });
      row = await find();
    }
  } else if (String(row.status) === "open") {
    await db.execute({ sql: "UPDATE suggestions SET message=?, proposed=?, card_id=? WHERE id=?", args: [message, proposed, card_id, Number(row.id)] });
    row = await find();
  } else if (String(row.status) === "rejected") {
    if (await overLimit()) throw limited();
    await db.execute({
      sql: "UPDATE suggestions SET message=?, proposed=?, card_id=?, status='open', admin_note='', resolved_at='', created_at=datetime('now') WHERE id=?",
      args: [message, proposed, card_id, Number(row.id)],
    });
    row = await find();
    created = true;
  }
  if (!row) throw new ApiError(500, "Could not save the suggestion.");
  const c = await countsFor(type, targetId, hash);
  return { suggestion: toMine(row), flags: c.counts, flagged: c.flagged, created };
}

// ---------------------------------------------------------------- admin list

export type AdminSuggestionFilters = { status?: string; targetType?: string; q?: string; page?: number; pageSize?: number };

type Where = { sql: string; args: Arg[] };

function adminWhere(f: AdminSuggestionFilters): Where {
  const where: string[] = [];
  const args: Arg[] = [];
  const status = f.status && (f.status === "all" || (SUGGESTION_STATUSES as readonly string[]).includes(f.status)) ? f.status : "open";
  if (status !== "all") {
    where.push("s.status=?");
    args.push(status);
  }
  if (f.targetType) {
    where.push("s.target_type=?");
    args.push(asTarget(f.targetType));
  }
  const q = cleanText(f.q ?? "", 80).toLowerCase();
  if (q) {
    const p = `%${likeEsc(q)}%`;
    where.push("(lower(s.message) LIKE ? ESCAPE '\\' OR s.card_id IN (SELECT id FROM cards WHERE lower(name) LIKE ? ESCAPE '\\' OR lower(bank) LIKE ? ESCAPE '\\'))");
    args.push(p, p, p);
  }
  return { sql: where.length ? ` WHERE ${where.join(" AND ")}` : "", args };
}

type TargetInfo = { summary: string; exists: boolean; card_id: number | null };

async function targetInfos(keys: { type: SuggestionTarget; id: number | null }[]): Promise<Map<string, TargetInfo>> {
  const db = getDb();
  const out = new Map<string, TargetInfo>();
  const ids = (t: SuggestionTarget) => [...new Set(keys.filter((k) => k.type === t && k.id !== null).map((k) => k.id as number))];
  const ph = (n: number) => Array(n).fill("?").join(",");
  const key = (t: SuggestionTarget, id: number | null) => `${t}:${id ?? 0}`;
  const q = async (sql: string, list: number[]) => (list.length ? ((await db.execute({ sql: sql.replace("%IN%", `(${ph(list.length)})`), args: list })).rows as unknown as Row[]) : []);

  for (const r of await q(`SELECT e.id, e.card_id, e.title, e.bank, e.expires_on, e.status, COALESCE(c.name,'') card_name FROM card_extras e LEFT JOIN cards c ON c.id=e.card_id WHERE e.id IN %IN%`, ids("extra"))) {
    out.set(key("extra", Number(r.id)), {
      summary: `Extra: ${r.title} (${r.card_name || `all ${r.bank} cards`}), expires ${r.expires_on}${r.status === "removed" ? " [removed]" : ""}`,
      exists: r.status !== "removed",
      card_id: r.card_id === null ? null : Number(r.card_id),
    });
  }
  for (const r of await q(`SELECT b.id, b.card_id, b.category, b.merchant_place, b.reward_rate, b.reward_type, COALESCE(c.name,'') card_name FROM card_benefits b LEFT JOIN cards c ON c.id=b.card_id WHERE b.id IN %IN%`, ids("benefit"))) {
    out.set(key("benefit", Number(r.id)), {
      summary: `Benefit: ${r.reward_rate}% ${r.reward_type} on ${r.category}${r.merchant_place && r.merchant_place !== "any" ? ` at ${r.merchant_place}` : ""} (${r.card_name})`,
      exists: true,
      card_id: Number(r.card_id),
    });
  }
  for (const t of ["signup", "card"] as const) {
    for (const r of await q(`SELECT id, name, signup_text, signup_expires FROM cards WHERE id IN %IN%`, ids(t))) {
      out.set(key(t, Number(r.id)), {
        summary: t === "signup" ? `Sign-up bonus: ${r.signup_text || "(none stored)"}${r.signup_expires ? `, ends ${r.signup_expires}` : ""} (${r.name})` : `Card: ${r.name}`,
        exists: true,
        card_id: Number(r.id),
      });
    }
  }
  for (const r of await q(`SELECT o.id, o.card_id, o.title, o.merchant, o.expires_on, o.status, COALESCE(c.name,'') card_name FROM community_offers o LEFT JOIN cards c ON c.id=o.card_id WHERE o.id IN %IN%`, ids("offer"))) {
    out.set(key("offer", Number(r.id)), {
      summary: `Community offer: ${r.title}${r.merchant ? ` at ${r.merchant}` : ""}${r.expires_on ? `, expires ${r.expires_on}` : ""} (${r.card_name}) [${r.status}]`,
      exists: r.status !== "hidden" && r.status !== "rejected",
      card_id: Number(r.card_id),
    });
  }
  return out;
}

/** Open queue grouped by (target_type, target_id, kind). Messages are included, reporter identities never. */
export async function adminListSuggestions(f: AdminSuggestionFilters): Promise<{ suggestions: AdminSuggestionGroup[]; total: number; page: number; pageSize: number }> {
  await initDb();
  const db = getDb();
  const W = adminWhere(f);
  const pageSize = Math.min(Math.max(Math.floor(Number(f.pageSize)) || 25, 1), 100);
  const page = Math.min(Math.max(Math.floor(Number(f.page)) || 1, 1), 100_000);
  const groups = (
    await db.execute({
      sql: `SELECT s.target_type, s.target_id, s.kind, COUNT(DISTINCT s.reporter_hash) reports, MIN(s.created_at) first_at, MAX(s.created_at) last_at,
              MAX(s.id) max_id, MAX(CASE WHEN s.status='open' THEN s.id END) open_id, MAX(s.card_id) card_id
            FROM suggestions s${W.sql} GROUP BY s.target_type, COALESCE(s.target_id,0), s.kind
            ORDER BY (open_id IS NOT NULL) DESC, reports DESC, last_at DESC, max_id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      args: W.args,
    })
  ).rows as unknown as Row[];
  const total = Number(
    ((await db.execute({ sql: `SELECT COUNT(*) n FROM (SELECT 1 FROM suggestions s${W.sql} GROUP BY s.target_type, COALESCE(s.target_id,0), s.kind)`, args: W.args })).rows[0] as unknown as { n: number }).n
  );
  if (!groups.length) return { suggestions: [], total, page, pageSize };

  // status / note of each group's newest suggestion
  const newest = new Map<number, Row>();
  const maxIds = groups.map((g) => Number(g.max_id));
  for (const r of (await db.execute({ sql: `SELECT id, status, admin_note FROM suggestions WHERE id IN (${maxIds.map(() => "?").join(",")})`, args: maxIds })).rows as unknown as Row[]) newest.set(Number(r.id), r);

  // messages of the groups on this page (same status filter, newest first)
  const statusPart = W.sql.includes("s.status=?") ? " AND s.status=?" : "";
  const statusArg = statusPart ? [W.args[0] as Arg] : [];
  const gcond = groups.map(() => "(s.target_type=? AND s.target_id IS ? AND s.kind=?)").join(" OR ");
  const gargs: Arg[] = groups.flatMap((g) => [String(g.target_type), g.target_id === null || g.target_id === undefined ? null : Number(g.target_id), String(g.kind)]);
  const msgs = (
    await db.execute({
      sql: `SELECT s.id, s.target_type, s.target_id, s.kind, s.message, s.proposed, s.status, s.created_at FROM suggestions s WHERE (${gcond})${statusPart} ORDER BY s.id DESC LIMIT 2000`,
      args: [...gargs, ...statusArg],
    })
  ).rows as unknown as Row[];
  const gk = (t: unknown, id: unknown, k: unknown) => `${t}:${id === null || id === undefined ? 0 : Number(id)}:${k}`;
  const byGroup = new Map<string, Row[]>();
  for (const m of msgs) (byGroup.get(gk(m.target_type, m.target_id, m.kind)) ?? byGroup.set(gk(m.target_type, m.target_id, m.kind), []).get(gk(m.target_type, m.target_id, m.kind))!).push(m);

  const infos = await targetInfos(groups.map((g) => ({ type: String(g.target_type) as SuggestionTarget, id: g.target_id === null ? null : Number(g.target_id) })));
  const cardIds = [...new Set(groups.map((g) => (g.card_id === null || g.card_id === undefined ? null : Number(g.card_id))).filter((x): x is number => x !== null))];
  const cardNames = new Map<number, string>();
  if (cardIds.length) {
    for (const r of (await db.execute({ sql: `SELECT id, name FROM cards WHERE id IN (${cardIds.map(() => "?").join(",")})`, args: cardIds })).rows as unknown as Row[]) cardNames.set(Number(r.id), String(r.name));
  }

  const suggestions = groups.map((g): AdminSuggestionGroup => {
    const type = String(g.target_type) as SuggestionTarget;
    const tid = g.target_id === null || g.target_id === undefined ? null : Number(g.target_id);
    const list = byGroup.get(gk(type, tid, g.kind)) ?? [];
    const info = infos.get(`${type}:${tid ?? 0}`);
    const cardId = g.card_id === null || g.card_id === undefined ? info?.card_id ?? null : Number(g.card_id);
    const hasOpen = g.open_id !== null && g.open_id !== undefined;
    const proposed = list.find((m) => String(m.proposed ?? ""))?.proposed;
    return {
      id: hasOpen ? Number(g.open_id) : Number(g.max_id),
      target_type: type,
      target_id: tid,
      card_id: cardId,
      kind: String(g.kind) as SuggestionKind,
      status: hasOpen ? "open" : (String(newest.get(Number(g.max_id))?.status ?? "open") as SuggestionStatus),
      reports: Number(g.reports),
      target_summary: info?.summary ?? (type === "other" ? "General suggestion" : `${type} #${tid} (not found)`),
      target_exists: type === "other" ? true : !!info?.exists,
      card_name: cardId !== null ? cardNames.get(cardId) ?? "" : "",
      admin_note: String(newest.get(Number(g.max_id))?.admin_note ?? ""),
      first_at: String(g.first_at ?? ""),
      last_at: String(g.last_at ?? ""),
      messages: list.slice(0, 50).map((m) => ({
        id: Number(m.id),
        message: String(m.message ?? ""),
        proposed: String(m.proposed ?? ""),
        status: String(m.status) as SuggestionStatus,
        created_at: String(m.created_at ?? ""),
      })),
      proposed: proposed ? String(proposed) : "",
    };
  });
  return { suggestions, total, page, pageSize };
}

// ---------------------------------------------------------------- admin resolve / apply

const SIGNUP_CLEAR = "signup_text='', signup_amount=NULL, signup_type='', signup_spend=NULL, signup_days=NULL, signup_expires='', signup_conditions='', signup_source='', signup_checked=''";

/** Run the automatic action for (target_type, kind) when there is one. Returns a label, or null when the admin must edit by hand. */
async function applyAction(row: Row, proposedText: string): Promise<string | null> {
  const db = getDb();
  const type = String(row.target_type);
  const kind = String(row.kind);
  const id = row.target_id === null ? null : Number(row.target_id);
  const gone = () => new ApiError(409, "The target no longer exists. Reject this suggestion instead.");
  if (id === null) return null;
  const removal = kind === "expired" || kind === "remove";
  const newExpiry = kind === "change" ? proposedExpiry(proposedText) : "";

  if (type === "extra" && removal) {
    const ex = (await db.execute({ sql: "SELECT status FROM card_extras WHERE id=?", args: [id] })).rows[0];
    if (!ex) throw gone();
    await db.execute({ sql: "UPDATE card_extras SET status='removed', updated_at=datetime('now') WHERE id=?", args: [id] });
    return "extra.removed";
  }
  if (type === "extra" && newExpiry) {
    const r = await db.execute({ sql: "UPDATE card_extras SET expires_on=?, updated_at=datetime('now') WHERE id=?", args: [newExpiry, id] });
    if (!r.rowsAffected) throw gone();
    return "extra.expiry_changed";
  }
  if (type === "signup" && removal) {
    const r = await db.execute({ sql: `UPDATE cards SET ${SIGNUP_CLEAR} WHERE id=?`, args: [id] });
    if (!r.rowsAffected) throw gone();
    return "signup.cleared";
  }
  if (type === "signup" && newExpiry) {
    const r = await db.execute({ sql: "UPDATE cards SET signup_expires=? WHERE id=?", args: [newExpiry, id] });
    if (!r.rowsAffected) throw gone();
    return "signup.expiry_changed";
  }
  if (type === "offer" && removal) {
    const off = await adminModerate(id, "hidden", undefined);
    if (!off) throw gone();
    return "offer.hidden";
  }
  return null;
}

export type ResolveResult = { suggestion: MySuggestion & { admin_note: string; resolved_at: string }; applied: string | null; resolved: number };

/** Admin decision on one suggestion; every open suggestion with the same (target, kind) is resolved together. */
export async function adminResolveSuggestion(id: number, body: Record<string, unknown>): Promise<ResolveResult | null> {
  const status = body.status;
  if (status === "applied") bad("Use apply:true with status 'accepted' to apply a suggestion.");
  if (status !== "open" && status !== "accepted" && status !== "rejected") bad("status must be one of: open, accepted, rejected.");
  if (body.apply !== undefined && typeof body.apply !== "boolean") bad("apply must be true or false.");
  const apply = body.apply === true;
  if (apply && status !== "accepted") bad("apply requires status 'accepted'.");
  let note: string | null = null;
  if (body.admin_note !== undefined) {
    if (typeof body.admin_note !== "string") bad("admin_note must be text.");
    if ((body.admin_note as string).trim().length > 500) bad("admin_note must be at most 500 characters.");
    note = cleanText(body.admin_note, 500);
  }
  await initDb();
  const db = getDb();
  const row = (await db.execute({ sql: "SELECT * FROM suggestions WHERE id=? LIMIT 1", args: [id] })).rows[0] as unknown as Row | undefined;
  if (!row) return null;

  let finalStatus: SuggestionStatus = status as SuggestionStatus;
  let applied: string | null = null;
  if (apply) {
    let prop = String(row.proposed ?? "");
    if (!prop) {
      const other = (
        await db.execute({
          sql: "SELECT proposed FROM suggestions WHERE target_type=? AND target_id IS ? AND kind=? AND status='open' AND proposed<>'' ORDER BY id DESC LIMIT 1",
          args: [String(row.target_type), row.target_id === null ? null : Number(row.target_id), String(row.kind)],
        })
      ).rows[0] as unknown as { proposed: string } | undefined;
      prop = other ? String(other.proposed) : "";
    }
    applied = await applyAction(row, prop);
    if (applied) finalStatus = "applied";
  }

  const setNote = note !== null ? ", admin_note=?" : "";
  const noteArg: Arg[] = note !== null ? [note] : [];
  const resolvedAt = finalStatus === "open" ? "''" : "datetime('now')";
  const res = await db.execute({
    sql: `UPDATE suggestions SET status=?${setNote}, resolved_at=${resolvedAt}
          WHERE id=? OR (status='open' AND target_type=? AND target_id IS ? AND kind=?)`,
    args: [finalStatus, ...noteArg, id, String(row.target_type), row.target_id === null ? null : Number(row.target_id), String(row.kind)],
  });
  const after = (await db.execute({ sql: "SELECT * FROM suggestions WHERE id=?", args: [id] })).rows[0] as unknown as Row;
  return { suggestion: { ...toMine(after), admin_note: String(after.admin_note ?? ""), resolved_at: String(after.resolved_at ?? "") }, applied, resolved: res.rowsAffected };
}
