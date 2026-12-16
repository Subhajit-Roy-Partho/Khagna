import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { getUserCard } from "@/lib/wallet-server";
import { TxnBadRequest, validDate } from "@/lib/txn-store";
import { addTransactions } from "@/lib/txn-import";
import type { Txn } from "@/lib/wallet-types";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

const MAX_BODY = 1_500_000; // bytes of JSON

class BadRequest extends Error {}

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status });

async function authorize(req: NextRequest, ctx: Ctx, scope: "wallet:read" | "wallet:write"): Promise<{ email: string; cardId: number } | { error: Response }> {
  const auth = await requireUser(req, scope);
  if ("error" in auth) return { error: auth.error };
  const cardId = Number((await ctx.params).id);
  if (!Number.isInteger(cardId) || cardId <= 0) return { error: fail(400, "Invalid card id.") };
  const card = await getUserCard(auth.user.email, cardId);
  if (!card) return { error: fail(404, "Card not found.") };
  return { email: auth.user.email, cardId };
}

function toTxn(r: Record<string, unknown>): Txn {
  return {
    id: Number(r.id),
    user_card_id: Number(r.user_card_id),
    posted_on: String(r.posted_on),
    merchant: String(r.merchant ?? ""),
    amount: Number(r.amount),
    category: String(r.category ?? "other"),
    merchant_id: String(r.merchant_id ?? ""),
    note: String(r.note ?? ""),
    source: (String(r.source || "manual") as Txn["source"]),
    external_id: String(r.external_id ?? ""),
    created_at: String(r.created_at ?? ""),
    excluded: Number(r.excluded) ? 1 : 0,
    reviewed: Number(r.reviewed) ? 1 : 0,
  };
}

function intParam(v: string | null, def: number, min: number, max: number): number {
  if (v === null || v === "") return def;
  const n = Number(v);
  if (!Number.isInteger(n)) throw new BadRequest("Invalid number in query.");
  return Math.min(max, Math.max(min, n));
}

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const a = await authorize(req, ctx, "wallet:read");
    if ("error" in a) return a.error;
    const sp = req.nextUrl.searchParams;
    const from = sp.get("from") || "";
    const to = sp.get("to") || "";
    if ((from && !validDate(from)) || (to && !validDate(to))) return fail(400, "from/to must be YYYY-MM-DD.");
    const q = (sp.get("q") || "").trim().slice(0, 100);
    const limit = intParam(sp.get("limit"), 100, 1, 500);
    const offset = intParam(sp.get("offset"), 0, 0, 1_000_000);

    const where = ["user_card_id=?", "user_email=?"];
    const args: (string | number)[] = [a.cardId, a.email];
    if (from) { where.push("posted_on>=?"); args.push(from); }
    if (to) { where.push("posted_on<=?"); args.push(to); }
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push("(merchant LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\')");
      args.push(like, like);
    }
    const w = where.join(" AND ");
    const db = getDb();
    const rows = await db.execute({
      sql: `SELECT * FROM card_transactions WHERE ${w} ORDER BY posted_on DESC, id DESC LIMIT ? OFFSET ?`,
      args: [...args, limit, offset],
    });
    const agg = (await db.execute({ sql: `SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM card_transactions WHERE ${w}`, args })).rows[0] as unknown as { n: number; s: number };
    return NextResponse.json({
      ok: true,
      transactions: rows.rows.map((r) => toTxn(r as unknown as Record<string, unknown>)),
      total: Number(agg.n),
      sum: Math.round(Number(agg.s) * 100) / 100,
    });
  } catch (e) {
    if (e instanceof BadRequest) return fail(400, e.message);
    console.error("transactions GET failed", e);
    return fail(500, "Could not load transactions.");
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const a = await authorize(req, ctx, "wallet:write");
    if ("error" in a) return a.error;
    const text = await req.text();
    if (text.length > MAX_BODY) return fail(413, "Request is too large. Import at most 1000 rows at a time.");
    let body: unknown;
    try { body = JSON.parse(text); } catch { return fail(400, "Body must be JSON."); }
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const rows = b.transactions;
    if (!Array.isArray(rows)) return fail(400, "transactions must be a non-empty array.");
    const source = b.source === undefined ? "manual" : b.source;
    if (source !== "manual" && source !== "csv") return fail(400, "source must be 'manual' or 'csv'.");
    const r = await addTransactions(a.email, a.cardId, rows, source);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof TxnBadRequest) return fail(e.status, e.message);
    if (e instanceof BadRequest) return fail(400, e.message);
    console.error("transactions POST failed", e);
    return fail(500, "Could not save transactions.");
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const a = await authorize(req, ctx, "wallet:write");
    if ("error" in a) return a.error;
    const sp = req.nextUrl.searchParams;
    const db = getDb();
    if (sp.get("all") === "1") {
      const r = await db.batch([
        { sql: "DELETE FROM txn_label_links WHERE txn_id IN (SELECT id FROM card_transactions WHERE user_card_id=? AND user_email=?)", args: [a.cardId, a.email] },
        { sql: "DELETE FROM card_transactions WHERE user_card_id=? AND user_email=?", args: [a.cardId, a.email] },
      ], "write");
      return NextResponse.json({ ok: true, deleted: r[1].rowsAffected });
    }
    const tid = Number(sp.get("txn_id"));
    if (!Number.isInteger(tid) || tid <= 0) return fail(400, "Give txn_id or all=1.");
    const r = await db.batch([
      { sql: "DELETE FROM txn_label_links WHERE txn_id IN (SELECT id FROM card_transactions WHERE id=? AND user_card_id=? AND user_email=?)", args: [tid, a.cardId, a.email] },
      { sql: "DELETE FROM card_transactions WHERE id=? AND user_card_id=? AND user_email=?", args: [tid, a.cardId, a.email] },
    ], "write");
    return NextResponse.json({ ok: true, deleted: r[1].rowsAffected });
  } catch (e) {
    console.error("transactions DELETE failed", e);
    return fail(500, "Could not delete transactions.");
  }
}
