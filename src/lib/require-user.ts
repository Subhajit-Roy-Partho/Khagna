import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { authOptions } from "@/lib/auth";
import { getDb, initDb } from "@/lib/db";
import { currentRunAs } from "@/lib/agent-context";
import { matchRoute, buildSummary } from "@/lib/agent-replay";
import { AGENT_LIMITS, type AgentScope } from "@/lib/agent-types";
import { TOKEN_RE, countHit, createProposal, findTokenBySecret, touchToken } from "@/lib/agent-store";
import { cleanText, todayIso } from "@/lib/reporter";

export type AuthedUser = { name: string; image: string; email: string };
export type AdminUser = AuthedUser & { role: "admin" };
/** session = signed-in browser; agent = Bearer token (direct mode); approved = replay of a proposal the user just approved. */
export type AuthVia = "session" | "agent" | "approved";
export type Authed = { user: AuthedUser; via: AuthVia; tokenName?: string };

function deny(status: number, error: string, extra: Record<string, string> = {}): { error: Response } {
  return { error: Response.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store", ...extra } }) };
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

async function authHeader(req?: Request): Promise<string> {
  if (req) return req.headers.get("authorization") ?? "";
  try {
    return (await headers()).get("authorization") ?? "";
  } catch {
    return ""; // outside a request (scripts): there is no header to inspect
  }
}

/**
 * The single choke point for "who is calling".
 *
 *  - Plain `requireUser()` is SESSION ONLY: a request that carries `Authorization: Bearer ...` is refused (403),
 *    so a route has to opt in to agents explicitly with `requireUser(req, scope)`.
 *  - `requireUser(req, scope)` additionally accepts an agent token that has `scope`. Reads pass through; writes by a
 *    `propose`-mode token, and every DELETE, are stored as proposals for the user to approve (the returned `error`
 *    is then a 202 response that the route returns unchanged). Only routes in the replay registry can be written.
 *  - Inside runAs() (approval endpoint only) the approved user is returned and nothing is intercepted.
 * Contract: docs/21.
 */
export async function requireUser(req?: Request, scope?: AgentScope): Promise<Authed | { error: Response }> {
  const replay = currentRunAs();
  if (replay) return { user: replay.user, via: "approved", tokenName: replay.tokenName };

  const authz = await authHeader(req);
  if (/^\s*bearer\b/i.test(authz)) return agentAuth(req, scope, authz);

  const session = await getServerSession(authOptions);
  const u = session?.user as { name?: string; image?: string; email?: string } | undefined;
  if (!u?.email) return deny(401, "Sign in to make changes.");
  return { user: { name: u.name || u.email, image: u.image || "", email: u.email.toLowerCase() }, via: "session" };
}

async function agentAuth(req: Request | undefined, scope: AgentScope | undefined, authz: string): Promise<Authed | { error: Response }> {
  if (!req || !scope) return deny(403, "This endpoint is not available to agents.");
  const secret = authz.replace(/^\s*bearer\s+/i, "").trim();
  if (!TOKEN_RE.test(secret)) return deny(401, "Invalid agent token.");
  const tok = await findTokenBySecret(secret);
  if (!tok) return deny(401, "Invalid agent token.");
  if (tok.revoked_at) return deny(401, "This agent token has been revoked.");
  if (tok.expires_at < todayIso()) return deny(401, "This agent token has expired.");

  const hit = await countHit(tok.id);
  if (hit.n > AGENT_LIMITS.ratePerMinute) {
    return deny(429, `Rate limit: at most ${AGENT_LIMITS.ratePerMinute} requests per minute per token.`, { "Retry-After": String(hit.retryAfter) });
  }
  if (!tok.scopes.includes(scope)) return deny(403, `This token does not have the "${scope}" scope.`);
  await touchToken(tok.id);

  const method = req.method.toUpperCase();
  const url = new URL(req.url);
  const who = { name: tok.name, image: "", email: tok.user_email.toLowerCase() };
  const actAs = (): Authed => ({ user: who, via: "agent", tokenName: tok.name });

  if (READ_METHODS.has(method)) {
    if (hit.n === 1) await audit(who.email, `agent:${tok.name}:${method} ${url.pathname}`, `token#${tok.id}`, "read (first of the minute)");
    return actAs();
  }

  // ---- writes: only registry routes, and only with the scope the registry names
  const route = matchRoute(method, url.pathname);
  if (!route || route.entry.scope !== scope) return deny(403, "This endpoint is not available to agents.");
  const isDelete = method === "DELETE";

  let bodyText = "";
  let body: Record<string, unknown> = {};
  const needsBody = !isDelete && (tok.mode === "propose" || !!route.entry.readOnlyBody || !!route.entry.alwaysQueue);
  if (needsBody) {
    bodyText = await req.clone().text().catch(() => "");
    try {
      const v = JSON.parse(bodyText);
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
      body = v as Record<string, unknown>;
    } catch {
      if (tok.mode === "propose") return deny(400, "The request body must be a JSON object.");
    }
    if (route.entry.readOnlyBody?.(body)) {
      await audit(who.email, `agent:${tok.name}:${method} ${url.pathname}`, `token#${tok.id}`, "read-only (preview)");
      return actAs();
    }
  }

  const disguisedDelete = !isDelete && !!route.entry.alwaysQueue?.(body);
  if (tok.mode === "direct" && !isDelete && !disguisedDelete) {
    await audit(who.email, `agent:${tok.name}:${method} ${url.pathname}`, `token#${tok.id}`, "applied directly");
    return actAs();
  }

  // ---- queue for approval (propose mode, or any DELETE)
  if (Buffer.byteLength(bodyText) > AGENT_LIMITS.proposalBodyMax) return deny(413, `Too large to queue for approval (limit ${AGENT_LIMITS.proposalBodyMax / 1000} KB). Send smaller requests.`);
  const path = (url.pathname + url.search).slice(0, 300);
  if (url.search.length > 200) return deny(414, "The query string is too long.");
  try {
    await initDb();
    const summary = await buildSummary(route.entry, { email: who.email, params: route.params, query: url.searchParams, body });
    const note = cleanText(req.headers.get("x-agent-note") ?? "", AGENT_LIMITS.noteMax);
    const id = await createProposal({ email: who.email, tokenId: tok.id, tokenName: tok.name, method, path, body: isDelete ? "" : bodyText, summary, note });
    await audit(who.email, `agent:${tok.name}:${method} ${url.pathname}`, `proposal#${id}`, `queued for approval: ${summary}`);
    return {
      error: Response.json(
        { ok: true, queued: true, proposal_id: id, message: "Queued. The user must approve this in Khagna before it is applied." },
        { status: 202, headers: { "Cache-Control": "no-store" } }
      ),
    };
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 429) return deny(429, (e as Error).message, { "Retry-After": "300" });
    console.error("[agent] could not queue a proposal");
    return deny(500, "Could not queue the request.");
  }
}

/**
 * Admin only. The role is checked against the DATABASE on every call (not the
 * cached JWT) so demoting an admin takes effect immediately.
 */
export async function requireAdmin(): Promise<{ user: AdminUser } | { error: Response }> {
  const auth = await requireUser();
  if ("error" in auth) return auth;
  if (auth.via !== "session") return deny(403, "Admin access requires a signed-in session.");
  await initDb();
  const row = (
    await getDb().execute({ sql: "SELECT role FROM users WHERE email=? LIMIT 1", args: [auth.user.email] })
  ).rows[0] as unknown as { role?: string } | undefined;
  if (row?.role !== "admin") return deny(403, "Admin access required.");
  return { user: { ...auth.user, role: "admin" } };
}

/** Role check by e-mail against the database (used where an endpoint serves both users and admins). */
export async function isAdminEmail(email: string): Promise<boolean> {
  await initDb();
  const row = (await getDb().execute({ sql: "SELECT role FROM users WHERE email=? LIMIT 1", args: [email.toLowerCase()] })).rows[0] as unknown as { role?: string } | undefined;
  return row?.role === "admin";
}

export async function audit(actor: string, action: string, target = "", detail = ""): Promise<void> {
  try {
    await getDb().execute({
      sql: "INSERT INTO audit_log (actor_email, action, target, detail) VALUES (?,?,?,?)",
      args: [actor, action, target.slice(0, 200), detail.slice(0, 1000)],
    });
  } catch {
    /* auditing must never break the action */
  }
}
