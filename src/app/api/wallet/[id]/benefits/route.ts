import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { getUserCard } from "@/lib/wallet-server";
import { errorResponse, parseBenefit, ValidationError } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

async function own(ctx: Ctx, email: string) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? { id, card: await getUserCard(email, id) } : { id, card: null };
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    const n = Number(((await getDb().execute({ sql: "SELECT COUNT(*) n FROM user_card_benefits WHERE user_card_id=?", args: [id] })).rows[0] as unknown as { n: number }).n);
    if (n >= 60) throw new ValidationError("Too many custom benefits on this card.");
    const x = parseBenefit((await req.json().catch(() => ({}))) as Record<string, unknown>);
    const r = await getDb().execute({
      sql: "INSERT INTO user_card_benefits (user_card_id, category, merchant_place, reward_rate, reward_type, cap, description, kind, valid_to) VALUES (?,?,?,?,?,?,?,'custom',?)",
      args: [id, x.category, x.merchant_place, x.reward_rate, x.reward_type, x.cap, x.description, x.valid_to],
    });
    return NextResponse.json({ ok: true, id: Number(r.lastInsertRowid) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    const bid = Number(req.nextUrl.searchParams.get("benefit_id"));
    if (!Number.isInteger(bid) || bid <= 0) throw new ValidationError("benefit_id required.");
    const r = await getDb().execute({ sql: "DELETE FROM user_card_benefits WHERE id=? AND user_card_id=?", args: [bid, id] });
    return NextResponse.json({ ok: true, deleted: r.rowsAffected });
  } catch (e) {
    return errorResponse(e);
  }
}
