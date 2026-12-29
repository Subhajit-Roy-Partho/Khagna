import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { getUserCard, getWalletCard, withBonusDefaults } from "@/lib/wallet-server";
import { getCardOptions } from "@/lib/card-options";
import { ValidationError, assertCardDates, errorResponse, parseUserCardFields } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** The body must be a JSON object; anything else is a 400 with a plain message (never a TypeError on null). */
async function bodyObject(req: NextRequest): Promise<Record<string, unknown>> {
  const v = await req.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("The request body must be a JSON object.");
  return v as Record<string, unknown>;
}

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
    const b = await bodyObject(req);
    const parsed = parseUserCardFields(b, true);
    if (!Object.keys(parsed).length) throw new ValidationError("Nothing to update.");
    // the closed date is checked against the opened date as it will be stored (a PATCH may send only one of them)
    if ("opened_on" in parsed || "closed_on" in parsed) {
      const cur = await getUserCard(auth.user.email, id);
      if (cur) assertCardDates("opened_on" in parsed ? (parsed.opened_on as string) : cur.opened_on, "closed_on" in parsed ? (parsed.closed_on as string) : cur.closed_on);
    }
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
    const id = await ownedId(ctx);
    const email = auth.user.email;
    const own = (await getDb().execute({ sql: "SELECT id FROM user_cards WHERE id=? AND user_email=?", args: [id, email] })).rows[0];
    if (!own) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    await getDb().batch(
      [
        { sql: "DELETE FROM user_choice_history WHERE user_card_id=? AND user_email=?", args: [id, email] },
        { sql: "DELETE FROM user_cycle_activations WHERE user_card_id=? AND user_email=?", args: [id, email] },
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
