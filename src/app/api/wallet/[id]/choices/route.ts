import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { getWalletCard } from "@/lib/wallet-server";
import { choiceToBenefits, getCardOptions } from "@/lib/card-options";
import { ValidationError, dateStr, errorResponse } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";

// PUT /api/wallet/[id]/choices {slot_key, picks: string[], valid_to?}
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = Number((await ctx.params).id);
    const w = Number.isInteger(id) && id > 0 ? await getWalletCard(auth.user.email, id) : null;
    if (!w) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    if (!w.card) throw new ValidationError("Custom cards have no preset options. Add a custom benefit instead.");

    const b = (await req.json().catch(() => ({}))) as { slot_key?: string; picks?: unknown; valid_to?: unknown };
    const slot = getCardOptions(w.card.bank, w.card.name).find((s) => s.key === b.slot_key);
    if (!slot) throw new ValidationError("Unknown option group for this card.");
    const picks = Array.isArray(b.picks) ? b.picks.map(String) : [];
    const valid = new Set(slot.options.map((o) => o.id));
    if (picks.some((p) => !valid.has(p))) throw new ValidationError("One of the picks is not an option of this card.");
    if (new Set(picks).size > slot.picks) throw new ValidationError(`Pick at most ${slot.picks}.`);
    const validTo = dateStr(b.valid_to, "Valid until");

    const rows = choiceToBenefits(slot, [...new Set(picks)], "", validTo);
    const db = getDb();
    await db.batch(
      [
        { sql: "DELETE FROM user_card_benefits WHERE user_card_id=? AND kind='choice' AND choice_key LIKE ?", args: [id, `${slot.key}:%`] },
        ...rows.map((r) => ({
          sql: "INSERT INTO user_card_benefits (user_card_id, category, merchant_place, reward_rate, reward_type, cap, description, kind, choice_key, valid_from, valid_to) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
          args: [id, r.category, r.merchant_place, r.reward_rate, r.reward_type, r.cap, r.description, r.kind, r.choice_key, r.valid_from, r.valid_to],
        })),
      ],
      "write"
    );
    const fresh = await getWalletCard(auth.user.email, id);
    return NextResponse.json({ ok: true, benefits: fresh?.user_benefits ?? [] });
  } catch (e) {
    return errorResponse(e);
  }
}
