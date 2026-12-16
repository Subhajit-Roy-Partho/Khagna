// Server-only persistence for agent access: tokens (hashed), per-minute rate counters and the approval queue.
// Secrets are shown exactly once (at creation) and only their sha256 is stored. Contract: docs/21.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getDb, initDb } from "./db";
import { ApiError, cleanText, todayIso } from "./reporter";
import { ValidationError } from "./wallet-validate";
import {
  AGENT_LIMITS, AGENT_MODES, AGENT_SCOPES,
  type AgentMode, type AgentProposal, type AgentProposalStatus, type AgentScope, type AgentTokenInfo, type AgentTokenStatus,
} from "./agent-types";

type Row = Record<string, unknown>;

export const hashToken = (secret: string) => createHash("sha256").update(secret).digest("hex");
/** khg_ + 43 base64url chars (32 random bytes). */
export const TOKEN_RE = /^khg_[A-Za-z0-9_-]{43}$/;

export type TokenRow = {
  id: number; user_email: string; name: string; prefix: string; scopes: AgentScope[]; mode: AgentMode;
  expires_at: string; created_at: string; last_used_at: string; use_count: number; revoked_at: string;
};

const asScopes = (s: unknown): AgentScope[] => String(s ?? "").split(",").filter((x): x is AgentScope => (AGENT_SCOPES as readonly string[]).includes(x));
const asMode = (m: unknown): AgentMode => (m === "direct" ? "direct" : "propose");

function toRow(r: Row): TokenRow {
  return {
    id: Number(r.id), user_email: String(r.user_email), name: String(r.name), prefix: String(r.prefix), scopes: asScopes(r.scopes), mode: asMode(r.mode),
    expires_at: String(r.expires_at), created_at: String(r.created_at ?? ""), last_used_at: String(r.last_used_at ?? ""),
    use_count: Number(r.use_count ?? 0), revoked_at: String(r.revoked_at ?? ""),
  };
}

export function tokenStatus(t: { revoked_at: string; expires_at: string }): AgentTokenStatus {
  if (t.revoked_at) return "revoked";
  return t.expires_at < todayIso() ? "expired" : "active";
}

/** Public view of a token: never the secret or its hash. */
export const toInfo = (t: TokenRow): AgentTokenInfo => ({
  id: t.id, name: t.name, prefix: t.prefix, scopes: t.scopes, mode: t.mode, expires_at: t.expires_at, created_at: t.created_at,
  last_used_at: t.last_used_at, use_count: t.use_count, status: tokenStatus(t),
});

// ---------------------------------------------------------------- tokens

/** Look a bearer secret up by its hash (constant-time compare of the hashes as a second guard). */
export async function findTokenBySecret(secret: string): Promise<TokenRow | null> {
  await initDb();
  const h = hashToken(secret);
  const row = (await getDb().execute({ sql: "SELECT * FROM agent_tokens WHERE token_hash=? LIMIT 1", args: [h] })).rows[0] as unknown as Row | undefined;
  if (!row) return null;
  const a = Buffer.from(String(row.token_hash), "hex");
  const b = Buffer.from(h, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return toRow(row);
}

export async function listTokens(email: string): Promise<AgentTokenInfo[]> {
  await initDb();
  const rows = (await getDb().execute({ sql: "SELECT * FROM agent_tokens WHERE user_email=? ORDER BY id DESC LIMIT 100", args: [email] })).rows as unknown as Row[];
  return rows.map((r) => toInfo(toRow(r)));
}

export type CreateInput = { name?: unknown; scopes?: unknown; mode?: unknown; days?: unknown };

/** Validate and create a token. Returns the secret ONCE. Atomic 5-active-token cap. */
export async function createToken(email: string, input: CreateInput): Promise<{ token: AgentTokenInfo; secret: string }> {
  const name = cleanText(input.name, AGENT_LIMITS.nameMax).replace(/:/g, "-");
  if (!name) throw new ValidationError("Give the token a name (what it is for).");
  if (typeof input.name === "string" && input.name.trim().length > AGENT_LIMITS.nameMax) throw new ValidationError(`The name must be at most ${AGENT_LIMITS.nameMax} characters.`);
  if (!Array.isArray(input.scopes) || !input.scopes.length) throw new ValidationError(`Choose at least one scope: ${AGENT_SCOPES.join(", ")}.`);
  const scopes = [...new Set(input.scopes.map(String))];
  if (scopes.some((s) => !(AGENT_SCOPES as readonly string[]).includes(s))) throw new ValidationError(`Unknown scope. Allowed: ${AGENT_SCOPES.join(", ")}.`);
  const mode = input.mode === undefined || input.mode === null || input.mode === "" ? "propose" : input.mode;
  if (!(AGENT_MODES as readonly unknown[]).includes(mode)) throw new ValidationError('mode must be "propose" or "direct".');
  const days = input.days === undefined || input.days === null || input.days === "" ? AGENT_LIMITS.defaultDays : Number(input.days);
  if (!Number.isInteger(days) || days < 1 || days > AGENT_LIMITS.maxDays) throw new ValidationError(`days must be a whole number from 1 to ${AGENT_LIMITS.maxDays}.`);

  await initDb();
  const secret = `${AGENT_LIMITS.tokenPrefix}${randomBytes(32).toString("base64url")}`;
  const expires = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const db = getDb();
  const ins = await db.execute({
    sql: `INSERT INTO agent_tokens (user_email, name, token_hash, prefix, scopes, mode, expires_at)
          SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM agent_tokens WHERE user_email=? AND revoked_at='' AND expires_at>=?) < ?`,
    args: [email, name, hashToken(secret), secret.slice(0, 8), scopes.join(","), mode as string, expires, email, todayIso(), AGENT_LIMITS.maxActiveTokens],
  });
  if (!ins.rowsAffected) throw new ApiError(409, `You can have at most ${AGENT_LIMITS.maxActiveTokens} active tokens. Revoke one first.`);
  const row = (await db.execute({ sql: "SELECT * FROM agent_tokens WHERE id=?", args: [Number(ins.lastInsertRowid)] })).rows[0] as unknown as Row;
  return { token: toInfo(toRow(row)), secret };
}

/** Revoke (idempotent). Pending proposals of the token become 'expired'. Returns null when it is not the caller's token. */
export async function revokeToken(email: string, id: number): Promise<{ already: boolean; expiredProposals: number } | null> {
  await initDb();
  const db = getDb();
  const row = (await db.execute({ sql: "SELECT revoked_at FROM agent_tokens WHERE id=? AND user_email=?", args: [id, email] })).rows[0] as unknown as Row | undefined;
  if (!row) return null;
  await db.execute({ sql: "UPDATE agent_tokens SET revoked_at=datetime('now') WHERE id=? AND user_email=? AND revoked_at=''", args: [id, email] });
  const r = await db.execute({
    sql: "UPDATE agent_proposals SET status='expired', result='Token revoked', decided_at=datetime('now') WHERE token_id=? AND user_email=? AND status='pending'",
    args: [id, email],
  });
  return { already: !!String(row.revoked_at ?? ""), expiredProposals: r.rowsAffected };
}

/** Count a request in the token's current minute; returns the count including this one. */
export async function countHit(tokenId: number): Promise<{ n: number; retryAfter: number }> {
  const db = getDb();
  const now = Date.now();
  const win = String(Math.floor(now / 60_000));
  const r = await db.execute({
    sql: `INSERT INTO agent_hits (token_id, "window", n) VALUES (?,?,1) ON CONFLICT(token_id, "window") DO UPDATE SET n=n+1 RETURNING n`,
    args: [tokenId, win],
  });
  const n = Number((r.rows[0] as unknown as Row | undefined)?.n ?? 1);
  if (n === 1) await db.execute({ sql: `DELETE FROM agent_hits WHERE "window" < ?`, args: [String(Math.floor(now / 60_000) - 5)] }).catch(() => undefined);
  return { n, retryAfter: Math.max(1, 60 - Math.floor((now % 60_000) / 1000)) };
}

export async function touchToken(tokenId: number): Promise<void> {
  await getDb().execute({ sql: "UPDATE agent_tokens SET last_used_at=datetime('now'), use_count=use_count+1 WHERE id=?", args: [tokenId] }).catch(() => undefined);
}

// ---------------------------------------------------------------- proposals

const toProposal = (r: Row): AgentProposal => ({
  id: Number(r.id), token_id: r.token_id === null || r.token_id === undefined ? null : Number(r.token_id), token_name: String(r.token_name ?? ""),
  method: String(r.method), path: String(r.path), body: String(r.body ?? ""), summary: String(r.summary ?? ""), note: String(r.note ?? ""),
  status: String(r.status) as AgentProposalStatus, result: String(r.result ?? ""), created_at: String(r.created_at ?? ""), decided_at: String(r.decided_at ?? ""),
});

/** Pending proposals older than 14 days become 'expired'. Cheap; run on every read of the queue and before a decision. */
export async function expireStale(): Promise<void> {
  await getDb().execute({
    sql: `UPDATE agent_proposals SET status='expired', result='Expired after ${AGENT_LIMITS.proposalExpiryDays} days', decided_at=datetime('now') WHERE status='pending' AND created_at < datetime('now','-${AGENT_LIMITS.proposalExpiryDays} days')`,
    args: [],
  });
}

export async function pendingCount(email: string): Promise<number> {
  await initDb();
  await expireStale();
  return Number(((await getDb().execute({ sql: "SELECT COUNT(*) n FROM agent_proposals WHERE user_email=? AND status='pending'", args: [email] })).rows[0] as unknown as { n: number }).n);
}

export async function createProposal(p: { email: string; tokenId: number; tokenName: string; method: string; path: string; body: string; summary: string; note: string }): Promise<number> {
  const db = getDb();
  const ins = await db.execute({
    sql: `INSERT INTO agent_proposals (user_email, token_id, token_name, method, path, body, summary, note) 
          SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM agent_proposals WHERE user_email=? AND status='pending') < ?`,
    args: [p.email, p.tokenId, p.tokenName, p.method, p.path, p.body, p.summary, p.note, p.email, AGENT_LIMITS.maxPendingPerUser],
  });
  if (!ins.rowsAffected) throw new ApiError(429, "Too many proposals are waiting for approval. The user must approve or reject some first.");
  return Number(ins.lastInsertRowid);
}

export async function listProposals(email: string, status: string | null, limit = 100): Promise<AgentProposal[]> {
  await initDb();
  await expireStale();
  const allowed = ["pending", "approved", "rejected", "failed", "expired"];
  const where = status && allowed.includes(status) ? " AND status=?" : "";
  const args: (string | number)[] = [email, ...(where ? [status as string] : []), Math.min(Math.max(limit, 1), 200)];
  const rows = (await getDb().execute({ sql: `SELECT * FROM agent_proposals WHERE user_email=?${where} ORDER BY id DESC LIMIT ?`, args })).rows as unknown as Row[];
  return rows.map(toProposal);
}

/** The caller's own proposal, or null (another user's id looks the same as a missing one). */
export async function getProposal(email: string, id: number): Promise<AgentProposal | null> {
  await initDb();
  const r = (await getDb().execute({ sql: "SELECT * FROM agent_proposals WHERE id=? AND user_email=? LIMIT 1", args: [id, email] })).rows[0] as unknown as Row | undefined;
  return r ? toProposal(r) : null;
}

/** Atomically move pending -> approved|rejected. True only for the single caller that wins (idempotency). */
export async function claimProposal(email: string, id: number, to: "approved" | "rejected"): Promise<boolean> {
  const r = await getDb().execute({
    sql: "UPDATE agent_proposals SET status=?, decided_at=datetime('now') WHERE id=? AND user_email=? AND status='pending'",
    args: [to, id, email],
  });
  return r.rowsAffected === 1;
}

export async function finishProposal(email: string, id: number, status: "approved" | "failed", result: string): Promise<void> {
  await getDb().execute({ sql: "UPDATE agent_proposals SET status=?, result=? WHERE id=? AND user_email=?", args: [status, result.slice(0, 500), id, email] });
}

export async function recentAgentActivity(email: string, limit = 20) {
  await initDb();
  const rows = (await getDb().execute({
    sql: "SELECT id, action, target, detail, created_at FROM audit_log WHERE actor_email=? AND action LIKE 'agent:%' ORDER BY id DESC LIMIT ?",
    args: [email, limit],
  })).rows as unknown as Row[];
  return rows.map((r) => ({ id: Number(r.id), action: String(r.action), target: String(r.target ?? ""), detail: String(r.detail ?? ""), created_at: String(r.created_at ?? "") }));
}
