import { NextRequest, NextResponse } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { runPipeline, ALL_RETAILERS } from "@/lib/crawl/pipeline";
import type { RetailerId } from "@/lib/crawl/types";
import { audit, requireAdmin } from "@/lib/require-user";
import { createHash, timingSafeEqual } from "crypto";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // Hobby + fluid compute allows up to 300 s; see route segment config docs
// The pipeline must finish on its own, before the platform kills the function
// (a kill mid-run loses the SerpApi backfill and every retailer not yet reached).
// 60 s of headroom for DB writes, the response and cold start.
const BUDGET_MS = (maxDuration - 60) * 1000;

// POST /api/crawl { retailers?, queries?, limit?, dryRun?, seedOnly? }
// Runs the Tempe grocery crawler server-side (Vercel cron calls this nightly).
export async function POST(req: NextRequest) {
  try {
    // Manual runs spend SerpApi/LLM budget and write shared prices: admin only.
    // (The weekly Vercel cron uses the GET ?run=1 path below.)
    const auth = await requireAdmin();
    if ("error" in auth) return auth.error;
    const body = (await req.json().catch(() => ({}))) as {
      retailers?: RetailerId[];
      queries?: string[];
      limit?: number;
      dryRun?: boolean;
      seedOnly?: boolean;
    };
    const summary = await runPipeline({
      retailers: body.retailers?.filter((r) => (ALL_RETAILERS as string[]).includes(r)),
      queries: body.queries,
      limit: Math.min(Number(body.limit) || 6, 12),
      budgetMs: BUDGET_MS,
      dryRun: body.dryRun,
      seedOnly: body.seedOnly,
    });
    await audit(auth.user.email, "crawl.run", (body.retailers ?? []).join(",").slice(0, 100), `prices=${summary.pricesUpserted} dryRun=${!!body.dryRun}`);
    return NextResponse.json({ ok: true, ...summary });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

// GET /api/crawl — recent crawl runs + Tempe store coverage.
// GET /api/crawl?run=1[&retailers=frys&queries=milk,eggs&limit=5] — trigger a run.
// (Vercel cron only sends GET, so the nightly job uses this; it defaults to a
// small staples subset to stay under serverless timeouts. Use POST for full runs.)
const CRON_STAPLES = ["milk", "eggs", "bread", "chicken", "banana", "basmati", "sugar", "coffee"];

/** Constant-time string equality (hashes first so the lengths never leak). */
function sameSecret(given: string, secret: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  const h = (x: Buffer) => createHash("sha256").update(x).digest();
  return timingSafeEqual(h(a), h(b)) && a.length === b.length;
}

/**
 * Gate for GET ?run=1 (the Vercel cron path).
 *  - CRON_SECRET set: `Authorization: Bearer <CRON_SECRET>` (what Vercel cron sends) or an admin session.
 *    Anything else is refused before the pipeline starts.
 *  - CRON_SECRET not set: the cron keeps working without a secret, but a run is refused while a run
 *    started in the last 6 hours is recorded in crawl_runs (429, with Retry-After).
 * Returns a Response to send back, or null to go ahead.
 */
async function authorizeCronRun(req: NextRequest): Promise<Response | null> {
  const secret = (process.env.CRON_SECRET ?? "").trim();
  if (secret) {
    const authz = req.headers.get("authorization") ?? "";
    if (/^\s*bearer\b/i.test(authz)) {
      const given = authz.replace(/^\s*bearer\s+/i, "").trim();
      if (given && sameSecret(given, secret)) return null;
      return Response.json({ ok: false, error: "Invalid cron secret." }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    const auth = await requireAdmin();
    return "error" in auth ? auth.error : null;
  }
  await initDb();
  const recent = (
    await getDb().execute(
      `SELECT started_at, CAST((julianday(started_at,'+6 hours') - julianday('now')) * 86400 AS INTEGER) AS retry_after
       FROM crawl_runs WHERE started_at >= datetime('now','-6 hours') ORDER BY id DESC LIMIT 1`
    )
  ).rows[0] as unknown as { started_at?: string; retry_after?: number } | undefined;
  if (!recent?.started_at) return null;
  const wait = Math.max(60, Number(recent.retry_after) || 3600);
  return Response.json(
    { ok: false, error: `A crawl started at ${recent.started_at} UTC. Refusing to start another within 6 hours.`, last_started_at: recent.started_at },
    { status: 429, headers: { "Retry-After": String(wait), "Cache-Control": "no-store" } }
  );
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    if (sp.get("run") === "1") {
      const refused = await authorizeCronRun(req);
      if (refused) return refused;
      const retailers = (sp.get("retailers")?.split(",") ?? ["frys"]).filter((r) =>
        (ALL_RETAILERS as string[]).includes(r)
      ) as RetailerId[];
      const summary = await runPipeline({
        retailers: retailers.length ? retailers : (["frys"] as RetailerId[]),
        queries: sp.get("queries")?.split(",").filter(Boolean) ?? CRON_STAPLES,
        limit: Math.min(Number(sp.get("limit")) || 5, 12),
        budgetMs: BUDGET_MS,
      });
      return NextResponse.json({ ok: true, via: "cron-get", ...summary });
    }
    await initDb();
    const db = getDb();
    const runs = await db.execute("SELECT * FROM crawl_runs ORDER BY id DESC LIMIT 50");
    const coverage = await db.execute({
      sql: `SELECT s.name, s.city, COUNT(p.id) as scraped_prices, MAX(p.updated_at) as last_scrape
            FROM stores s LEFT JOIN prices p ON p.store_id=s.id AND p.source='scraped'
            WHERE s.city IN ('Tempe','Mesa','Chandler')
            GROUP BY s.id ORDER BY s.city, s.name`,
      args: [],
    });
    return NextResponse.json({ ok: true, runs: runs.rows, coverage: coverage.rows });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
