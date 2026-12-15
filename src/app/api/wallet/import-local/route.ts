import { NextRequest, NextResponse } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { errorResponse } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";

// POST /api/wallet/import-local {owned:number[]}: move the old per-device "mine" list into the account.
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    await initDb();
    const db = getDb();
    const b = (await req.json().catch(() => ({}))) as { owned?: unknown };
    const ids = [...new Set((Array.isArray(b.owned) ? b.owned : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100);
    if (!ids.length) return NextResponse.json({ ok: true, added: 0 });
    const ph = ids.map(() => "?").join(",");
    const existing = new Set(
      (await db.execute({ sql: `SELECT card_id FROM user_cards WHERE user_email=? AND card_id IN (${ph})`, args: [auth.user.email, ...ids] })).rows.map((r) => Number((r as unknown as { card_id: number }).card_id))
    );
    const valid = (await db.execute({ sql: `SELECT id FROM cards WHERE id IN (${ph})`, args: ids })).rows.map((r) => Number((r as unknown as { id: number }).id));
    const todo = valid.filter((i) => !existing.has(i));
    if (todo.length) {
      await db.batch(todo.map((cid) => ({ sql: "INSERT INTO user_cards (user_email, card_id) VALUES (?,?)", args: [auth.user.email, cid] })), "write");
    }
    return NextResponse.json({ ok: true, added: todo.length });
  } catch (e) {
    return errorResponse(e);
  }
}
