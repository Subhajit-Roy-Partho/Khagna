import { NextRequest, NextResponse } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { getWalletCard, withBonusDefaults } from "@/lib/wallet-server";
import { getCardOptions } from "@/lib/card-options";
import { ValidationError, errorResponse, parseUserCardFields } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

async function ownedId(ctx: Ctx): Promise<number> {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError("Invalid card id.");
  return id;
}

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const card = await getWalletCard(auth.user.email, await ownedId(ctx));
    if (!card) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    return NextResponse.json({ ok: true, card, slots: card.card ? getCardOptions(card.card.bank, card.card.name) : [] });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = await ownedId(ctx);
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = parseUserCardFields(b, true);
    if (!Object.keys(parsed).length) throw new ValidationError("Nothing to update.");
    // a bonus never has a blank deadline: assume one (flagged) when the user gave none
    const fields = await withBonusDefaults(auth.user.email, id, null, parsed);
    const keys = Object.keys(fields);
    const r = await getDb().execute({
      sql: `UPDATE user_cards SET ${keys.map((k) => `${k}=?`).join(", ")}, updated_at=datetime('now') WHERE id=? AND user_email=?`,
      args: [...Object.values(fields), id, auth.user.email],
    });
    if (!r.rowsAffected) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    await initDb();
    const id = await ownedId(ctx);
    const email = auth.user.email;
    const own = (await getDb().execute({ sql: "SELECT id FROM user_cards WHERE id=? AND user_email=?", args: [id, email] })).rows[0];
    if (!own) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    await getDb().batch(
      [
        { sql: "DELETE FROM user_choice_history WHERE user_card_id=? AND user_email=?", args: [id, email] },
        { sql: "DELETE FROM user_cycle_activations WHERE user_card_id=? AND user_email=?", args: [id, email] },
        { sql: "DELETE FROM card_statements WHERE user_card_id=? AND user_email=?", args: [id, email] },
        { sql: "DELETE FROM user_card_benefits WHERE user_card_id=?", args: [id] },
        { sql: "DELETE FROM user_card_offers WHERE user_card_id=?", args: [id] },
        { sql: "DELETE FROM txn_label_links WHERE txn_id IN (SELECT id FROM card_transactions WHERE user_card_id=? AND user_email=?)", args: [id, email] },
        { sql: "DELETE FROM card_transactions WHERE user_card_id=? AND user_email=?", args: [id, email] },
        { sql: "DELETE FROM user_cards WHERE id=? AND user_email=?", args: [id, email] },
      ],
      "write"
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
