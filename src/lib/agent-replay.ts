// The replay registry: the ONLY write routes an agent token can reach (directly or as an approvable proposal).
// An entry maps (method, path pattern) -> the real route module, the scope it needs and a server-side summary.
// Anything not in this table is refused for agents (403), so a route cannot become agent-writable by accident.
//
// ADD A ROUTE = ONE LINE in REPLAY_TABLE below (plus opting the route in with requireUser(req, scope) and a
// line in src/lib/agent-spec.ts; scripts/agent-spec-check.ts fails when they disagree). Contract: docs/21.
import { NextRequest } from "next/server";
import { getDb, initDb } from "./db";
import { cleanText } from "./reporter";
import { runAs } from "./agent-context";
import type { AgentScope } from "./agent-types";

export type ReplayMethod = "POST" | "PATCH" | "PUT" | "DELETE";
type Body = Record<string, unknown>;
type SumCtx = { email: string; params: Record<string, string>; query: URLSearchParams; body: Body };
type RouteModule = Record<string, unknown>;

export type ReplayEntry = {
  method: ReplayMethod;
  /** path with [name] segments, e.g. /api/wallet/[id]/offers */
  pattern: string;
  scope: AgentScope;
  load: () => Promise<RouteModule>;
  /** human sentence shown in the approval inbox (built server-side, never from agent-supplied prose) */
  summarize: (c: SumCtx) => string | Promise<string>;
  /** bodies for which the request does not change anything (e.g. an import preview): allowed even in propose mode */
  readOnlyBody?: (b: Body) => boolean;
  /** bodies that are destructive in disguise (a bulk delete): queued for approval even in direct mode */
  alwaysQueue?: (b: Body) => boolean;
};

const clip = (v: unknown, n = 40) => cleanText(typeof v === "string" || typeof v === "number" ? String(v) : "", n);

async function cardName(email: string, userCardId: string): Promise<string> {
  try {
    await initDb();
    const r = (
      await getDb().execute({
        sql: "SELECT uc.custom_name, c.name FROM user_cards uc LEFT JOIN cards c ON c.id=uc.card_id WHERE uc.id=? AND uc.user_email=? LIMIT 1",
        args: [Number(userCardId) || 0, email],
      })
    ).rows[0] as unknown as { custom_name?: string; name?: string } | undefined;
    const n = r ? clip(r.custom_name || r.name || "", 60) : "";
    return n ? `'${n}'` : `card #${clip(userCardId, 12)}`;
  } catch {
    return `card #${clip(userCardId, 12)}`;
  }
}

const statementSummary = (b: Body) =>
  `statement closing ${clip(b.period_end, 10) || "?"}: ${keysOf(b, ["period_end"]) || "(nothing)"}`;

const keysOf = (b: Body, skip: string[] = []) =>
  Object.keys(b)
    .filter((k) => !skip.includes(k))
    .slice(0, 12)
    .map((k) => `${clip(k, 24)}=${clip(typeof b[k] === "object" ? JSON.stringify(b[k]) : b[k], 30)}`)
    .join(", ");

const r = (method: ReplayMethod, pattern: string, scope: AgentScope, load: ReplayEntry["load"], summarize: ReplayEntry["summarize"], readOnlyBody?: ReplayEntry["readOnlyBody"], alwaysQueue?: ReplayEntry["alwaysQueue"]): ReplayEntry => ({
  method, pattern, scope, load, summarize, readOnlyBody, alwaysQueue,
});

export const REPLAY_TABLE: ReplayEntry[] = [
  r("POST", "/api/wallet/upload", "wallet:write", () => import("@/app/api/wallet/upload/route"),
    async ({ body }) => {
      const files = Array.isArray(body.files) ? (body.files as { name?: unknown }[]) : [];
      return `Import ${files.length || 1} bank or card file(s): ${clip(files.map((f) => String(f?.name ?? "")).join(", "), 160)}`;
    },
    (b) => b.dry_run === true),
  r("POST", "/api/wallet", "wallet:write", () => import("@/app/api/wallet/route"),
    async ({ body }) => {
      if (body.card_id) {
        try {
          const c = (await getDb().execute({ sql: "SELECT name FROM cards WHERE id=? LIMIT 1", args: [Number(body.card_id) || 0] })).rows[0] as unknown as { name?: string } | undefined;
          if (c?.name) return `Add card '${clip(c.name, 60)}' to your wallet`;
        } catch { /* fall through */ }
        return `Add catalog card #${clip(body.card_id, 12)} to your wallet`;
      }
      const cu = body.custom && typeof body.custom === "object" ? (body.custom as Body) : {};
      return `Add custom card '${clip(cu.name, 60) || "?"}' to your wallet`;
    }),
  r("PATCH", "/api/wallet/[id]", "wallet:write", () => import("@/app/api/wallet/[id]/route"),
    async ({ email, params, body }) => `Update ${await cardName(email, params.id)}: ${keysOf(body) || "(nothing)"}`),
  r("DELETE", "/api/wallet/[id]", "wallet:write", () => import("@/app/api/wallet/[id]/route"),
    async ({ email, params }) => `DELETE ${await cardName(email, params.id)} from your wallet (with its benefits, offers and transactions)`),
  // ---- card statements and bank accounts (docs/27)
  r("POST", "/api/wallet/[id]/statements", "wallet:write", () => import("@/app/api/wallet/[id]/statements/route"),
    async ({ email, params, body }) => `Save on ${await cardName(email, params.id)} the ${statementSummary(body)}`),
  r("DELETE", "/api/wallet/[id]/statements", "wallet:write", () => import("@/app/api/wallet/[id]/statements/route"),
    async ({ email, params, query }) => `DELETE statement #${clip(query.get("statement_id"), 12)} of ${await cardName(email, params.id)}`),
  r("POST", "/api/wallet/accounts", "wallet:write", () => import("@/app/api/wallet/accounts/route"),
    ({ body }) => `Add bank account '${clip(body.name, 60)}' at ${clip(body.bank, 40)}`),
  r("PATCH", "/api/wallet/accounts/[id]", "wallet:write", () => import("@/app/api/wallet/accounts/[id]/route"),
    ({ params, body }) => `Edit bank account #${clip(params.id, 12)}: ${keysOf(body) || "(nothing)"}`),
  r("DELETE", "/api/wallet/accounts/[id]", "wallet:write", () => import("@/app/api/wallet/accounts/[id]/route"),
    ({ params }) => `DELETE bank account #${clip(params.id, 12)} (with its statements and transactions)`),
  r("POST", "/api/wallet/accounts/[id]/statements", "wallet:write", () => import("@/app/api/wallet/accounts/[id]/statements/route"),
    ({ params, body }) => `Save on bank account #${clip(params.id, 12)} the ${statementSummary(body)}`),
  r("DELETE", "/api/wallet/accounts/[id]/statements", "wallet:write", () => import("@/app/api/wallet/accounts/[id]/statements/route"),
    ({ params, query }) => `DELETE statement #${clip(query.get("statement_id"), 12)} of bank account #${clip(params.id, 12)}`),
  r("POST", "/api/wallet/accounts/[id]/transactions", "wallet:write", () => import("@/app/api/wallet/accounts/[id]/transactions/route"),
    ({ params, body }) => `Add ${Array.isArray(body.transactions) ? body.transactions.length : 0} transaction(s) to bank account #${clip(params.id, 12)}`),
  r("DELETE", "/api/wallet/accounts/[id]/transactions", "wallet:write", () => import("@/app/api/wallet/accounts/[id]/transactions/route"),
    ({ params, query }) =>
      query.get("all") === "1" ? `DELETE ALL transactions of bank account #${clip(params.id, 12)}` : `DELETE transaction #${clip(query.get("txn_id"), 12)} of bank account #${clip(params.id, 12)}`),
  r("POST", "/api/wallet/[id]/benefits", "wallet:write", () => import("@/app/api/wallet/[id]/benefits/route"),
    async ({ email, params, body }) => `Add custom benefit (${clip(body.reward_rate, 8)}% ${clip(body.category, 20)}: ${clip(body.description, 50)}) to ${await cardName(email, params.id)}`),
  r("DELETE", "/api/wallet/[id]/benefits", "wallet:write", () => import("@/app/api/wallet/[id]/benefits/route"),
    async ({ email, params, query }) => `DELETE custom benefit #${clip(query.get("benefit_id"), 12)} from ${await cardName(email, params.id)}`),
  r("PUT", "/api/wallet/[id]/choices", "wallet:write", () => import("@/app/api/wallet/[id]/choices/route"),
    async ({ email, params, body }) => `Set option group '${clip(body.slot_key, 40)}' on ${await cardName(email, params.id)} to: ${Array.isArray(body.picks) ? body.picks.slice(0, 6).map((p) => clip(p, 30)).join(", ") : "(none)"}`),
  r("PUT", "/api/wallet/[id]/activation", "wallet:write", () => import("@/app/api/wallet/[id]/activation/route"),
    async ({ email, params, body }) => `${body.activated === false ? "Clear the activation mark of" : "Mark as activated"} bonus-category cycle #${clip(body.cycle_id, 12)} on ${await cardName(email, params.id)}`),
  r("POST", "/api/wallet/[id]/offers", "wallet:write", () => import("@/app/api/wallet/[id]/offers/route"),
    async ({ email, params, body }) => `Add offer '${clip(body.title, 60)}' to ${await cardName(email, params.id)}${body.expires_on ? `, expires ${clip(body.expires_on, 10)}` : ""}`),
  r("PATCH", "/api/wallet/[id]/offers", "wallet:write", () => import("@/app/api/wallet/[id]/offers/route"),
    async ({ email, params, body }) => `Update offer #${clip(body.offer_id, 12)} on ${await cardName(email, params.id)}: ${keysOf(body, ["offer_id"]) || "(nothing)"}`),
  r("DELETE", "/api/wallet/[id]/offers", "wallet:write", () => import("@/app/api/wallet/[id]/offers/route"),
    async ({ email, params, query }) => `DELETE offer #${clip(query.get("offer_id"), 12)} from ${await cardName(email, params.id)}`),
  r("POST", "/api/wallet/[id]/transactions", "wallet:write", () => import("@/app/api/wallet/[id]/transactions/route"),
    async ({ email, params, body }) => `Add ${Array.isArray(body.transactions) ? body.transactions.length : 0} transaction(s) to ${await cardName(email, params.id)}`),
  r("DELETE", "/api/wallet/[id]/transactions", "wallet:write", () => import("@/app/api/wallet/[id]/transactions/route"),
    async ({ email, params, query }) =>
      query.get("all") === "1" ? `DELETE ALL transactions of ${await cardName(email, params.id)}` : `DELETE transaction #${clip(query.get("txn_id"), 12)} of ${await cardName(email, params.id)}`),
  r("POST", "/api/wallet/import", "wallet:write", () => import("@/app/api/wallet/import/route"),
    ({ body }) => `Import a wallet file (${typeof body.content === "string" ? body.content.length : 0} characters, on_conflict=${clip(body.on_conflict, 10) || "skip"}, mode=${clip(body.mode, 10)})`,
    (b) => b.mode === "preview"),
  // ---- Transactions v2 (docs/23)
  r("POST", "/api/wallet/transactions/import", "wallet:write", () => import("@/app/api/wallet/transactions/import/route"),
    ({ body }) => `Import ${Array.isArray(body.rows) ? body.rows.length : 0} transaction row(s) across your cards`,
    (b) => b.dry_run === true),
  r("PATCH", "/api/wallet/transactions/[txnId]", "wallet:write", () => import("@/app/api/wallet/transactions/[txnId]/route"),
    ({ params, body }) => `Edit transaction #${clip(params.txnId, 12)}: ${keysOf(body) || "(nothing)"}`),
  r("DELETE", "/api/wallet/transactions/[txnId]", "wallet:write", () => import("@/app/api/wallet/transactions/[txnId]/route"),
    ({ params }) => `DELETE transaction #${clip(params.txnId, 12)}`),
  r("POST", "/api/wallet/transactions/bulk", "wallet:write", () => import("@/app/api/wallet/transactions/bulk/route"),
    ({ body }) => {
      const n = Array.isArray(body.ids) ? body.ids.length : 0;
      return body.delete === true ? `DELETE ${n} transaction(s)` : `Bulk edit ${n} transaction(s): ${keysOf(body, ["ids"]) || "(nothing)"}`;
    },
    undefined,
    (b) => b.delete === true),
  r("POST", "/api/wallet/labels", "wallet:write", () => import("@/app/api/wallet/labels/route"),
    ({ body }) => `Create label '${clip(body.name, 40)}'`),
  r("PATCH", "/api/wallet/labels/[id]", "wallet:write", () => import("@/app/api/wallet/labels/[id]/route"),
    ({ params, body }) => `Edit label #${clip(params.id, 12)}: ${keysOf(body) || "(nothing)"}`),
  r("DELETE", "/api/wallet/labels/[id]", "wallet:write", () => import("@/app/api/wallet/labels/[id]/route"),
    ({ params }) => `DELETE label #${clip(params.id, 12)} (transactions keep existing, only the label goes)`),
  r("POST", "/api/wallet/rules", "wallet:write", () => import("@/app/api/wallet/rules/route"),
    ({ body }) => `Create rule: merchant ${clip(body.match, 10) || "contains"} '${clip(body.pattern, 60)}' → ${keysOf(body, ["pattern", "match"]) || "(nothing)"}`),
  r("PATCH", "/api/wallet/rules/[id]", "wallet:write", () => import("@/app/api/wallet/rules/[id]/route"),
    ({ params, body }) => `Edit rule #${clip(params.id, 12)}: ${keysOf(body) || "(nothing)"}`),
  r("DELETE", "/api/wallet/rules/[id]", "wallet:write", () => import("@/app/api/wallet/rules/[id]/route"),
    ({ params }) => `DELETE rule #${clip(params.id, 12)}`),
  r("POST", "/api/wallet/rules/apply", "wallet:write", () => import("@/app/api/wallet/rules/apply/route"),
    ({ body }) => `Apply ${body.rule_id ? `rule #${clip(body.rule_id, 12)}` : "all rules"} to your existing transactions`,
    (b) => b.dry_run === true),
  r("PUT", "/api/extras/[id]/state", "wallet:write", () => import("@/app/api/extras/[id]/state/route"),
    ({ params, body }) => `Set your state on extra #${clip(params.id, 12)}: ${keysOf(body) || "(nothing)"}`),
  r("POST", "/api/extras", "suggest", () => import("@/app/api/extras/route"),
    ({ body }) => `Share an extra benefit '${clip(body.title, 60)}' (expires ${clip(body.expires_on, 10) || "?"}) for review`),
  r("POST", "/api/offers/community", "suggest", () => import("@/app/api/offers/community/route"),
    ({ body }) => `Share a community offer '${clip(body.title, 60)}'${body.merchant ? ` at ${clip(body.merchant, 40)}` : ""} on catalog card #${clip(body.card_id, 12)}`),
  r("POST", "/api/suggestions", "suggest", () => import("@/app/api/suggestions/route"),
    ({ body }) => `Suggestion (${clip(body.kind, 12)}) on ${clip(body.target_type, 12)}${body.target_id ? ` #${clip(body.target_id, 12)}` : ""}: ${clip(body.message, 120)}`),
];

// ---------------------------------------------------------------- matching

const compiled = REPLAY_TABLE.map((e) => ({
  e,
  names: [...e.pattern.matchAll(/\[(\w+)\]/g)].map((m) => m[1]),
  // ids are plain positive integers (the routes validate them again); anything else is not a registry route
  re: new RegExp(`^${e.pattern.replace(/\[\w+\]/g, "(\\d{1,12})")}$`),
}));

/** Find the registry entry for a request (pathname only, no query). Trailing slashes are ignored. */
export function matchRoute(method: string, pathname: string): { entry: ReplayEntry; params: Record<string, string> } | null {
  const m = method.toUpperCase();
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  for (const c of compiled) {
    if (c.e.method !== m) continue;
    const x = c.re.exec(p);
    if (!x) continue;
    const params: Record<string, string> = {};
    c.names.forEach((n, i) => (params[n] = x[i + 1]));
    return { entry: c.e, params };
  }
  return null;
}

/** Does any registry entry (any method) use this pattern? Used by the spec check for reads. */
export const hasPattern = (method: string, pattern: string) => REPLAY_TABLE.some((e) => e.method === method.toUpperCase() && e.pattern === pattern);

export async function buildSummary(entry: ReplayEntry, c: SumCtx): Promise<string> {
  try {
    return cleanText(await entry.summarize(c), 300) || `${entry.method} ${entry.pattern}`;
  } catch {
    return `${entry.method} ${entry.pattern}`;
  }
}

// ---------------------------------------------------------------- replay

export type ReplayResult = { ok: boolean; status: number; result: string };

/**
 * Re-run a stored request through the REAL route handler as the (already verified) signed-in user.
 * Only the method, path and body are used; headers are rebuilt here (stored headers are never trusted).
 */
export async function replayProposal(p: { method: string; path: string; body: string }, user: { name: string; image: string; email: string }, tokenName: string): Promise<ReplayResult> {
  const fail = (status: number, result: string): ReplayResult => ({ ok: false, status, result: cleanText(result, 500) });
  try {
    const url = new URL(p.path, "http://khagna.internal");
    const hit = matchRoute(p.method, url.pathname);
    if (!hit) return fail(400, "This kind of request can no longer be replayed.");
    const handler = (await hit.entry.load())[p.method.toUpperCase()];
    if (typeof handler !== "function") return fail(500, "The route handler is missing.");
    const hasBody = p.method.toUpperCase() !== "DELETE";
    const req = new NextRequest(url, {
      method: p.method.toUpperCase(),
      headers: hasBody ? { "content-type": "application/json" } : {},
      body: hasBody ? p.body || "{}" : undefined,
    });
    const res = (await runAs({ user, tokenName }, async () => (handler as (r: NextRequest, c: unknown) => Promise<Response>)(req, { params: Promise.resolve(hit.params) }))) as Response;
    const text = (await res.text().catch(() => "")).slice(0, 4000);
    let j: Record<string, unknown> | null = null;
    try {
      const v = JSON.parse(text);
      j = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
    } catch { /* not JSON */ }
    const ok = res.status < 400 && j?.ok !== false;
    if (ok) {
      const short = j ? Object.entries(j).filter(([k]) => k !== "ok" && typeof j![k] !== "object").map(([k, v]) => `${k}=${String(v)}`).join(", ") : "";
      return { ok: true, status: res.status, result: cleanText(`HTTP ${res.status}${short ? `: ${short}` : ""}`, 500) };
    }
    return fail(res.status, `HTTP ${res.status}: ${typeof j?.error === "string" ? j.error : text || "request failed"}`);
  } catch {
    return fail(500, "The request failed unexpectedly.");
  }
}
