import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { getUserCard } from "@/lib/wallet-server";
import { ValidationError, errorResponse, parseOffer } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

async function own(ctx: Ctx, email: string) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? { id, card: await getUserCard(email, id) } : { id, card: null };
}
const notFound = () => NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });

export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return notFound();
    const rows = (await getDb().execute({
      sql: "SELECT * FROM user_card_offers WHERE user_card_id=? ORDER BY used, CASE WHEN expires_on='' THEN 1 ELSE 0 END, expires_on, id",
      args: [id],
    })).rows;
    return NextResponse.json({ ok: true, offers: rows });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return notFound();
    const n = Number(((await getDb().execute({ sql: "SELECT COUNT(*) n FROM user_card_offers WHERE user_card_id=?", args: [id] })).rows[0] as unknown as { n: number }).n);
    if (n >= 200) throw new ValidationError("Too many offers on this card.");
    const f = parseOffer((await req.json().catch(() => ({}))) as Record<string, unknown>, false);
    const r = await getDb().execute({
      sql: "INSERT INTO user_card_offers (user_card_id, title, kind, amount, cadence, expires_on, notes) VALUES (?,?,?,?,?,?,?)",
      args: [id, f.title, f.kind, f.amount, f.cadence, f.expires_on, f.notes],
    });
    return NextResponse.json({ ok: true, id: Number(r.lastInsertRowid) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return notFound();
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const oid = Number(b.offer_id);
    if (!Number.isInteger(oid) || oid <= 0) throw new ValidationError("offer_id required.");
    const f: Record<string, string | number> = parseOffer(b, true);
    if (b.used !== undefined) {
      const used = Number(b.used) ? 1 : 0;
      f.used = used;
      f.used_on = used ? new Date().toISOString().slice(0, 10) : "";
    }
    const keys = Object.keys(f);
    if (!keys.length) throw new ValidationError("Nothing to update.");
    const r = await getDb().execute({
      sql: `UPDATE user_card_offers SET ${keys.map((k) => `${k}=?`).join(", ")} WHERE id=? AND user_card_id=?`,
      args: [...Object.values(f), oid, id],
    });
    if (!r.rowsAffected) return NextResponse.json({ ok: false, error: "Offer not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return notFound();
    const oid = Number(req.nextUrl.searchParams.get("offer_id"));
    if (!Number.isInteger(oid) || oid <= 0) throw new ValidationError("offer_id required.");
    const r = await getDb().execute({ sql: "DELETE FROM user_card_offers WHERE id=? AND user_card_id=?", args: [oid, id] });
    return NextResponse.json({ ok: true, deleted: r.rowsAffected });
  } catch (e) {
    return errorResponse(e);
  }
}
