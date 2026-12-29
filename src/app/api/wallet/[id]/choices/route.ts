import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { getWalletCard } from "@/lib/wallet-server";
import { choiceToBenefits, getCardOptions } from "@/lib/card-options";
import { ValidationError, dateStr, errorResponse } from "@/lib/wallet-validate";
import { listChoiceHistory, recordChoice } from "@/lib/cycles-server";
import { periodBounds, periodOf } from "@/lib/cycles";
import { clientOrLenientToday } from "@/lib/wallet-engine";

export const dynamic = "force-dynamic";

// GET /api/wallet/[id]/choices   the holder's pick history for this card (newest first), kept after picks expire
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const id = Number((await ctx.params).id);
    const w = Number.isInteger(id) && id > 0 ? await getWalletCard(auth.user.email, id) : null;
    if (!w) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    return NextResponse.json({ ok: true, history: await listChoiceHistory(auth.user.email, id) });
  } catch (e) {
    return errorResponse(e);
  }
}

// PUT /api/wallet/[id]/choices {slot_key, picks: string[], valid_to?, today?}
// Monthly and quarterly picks default to the end of the current month / quarter when valid_to is omitted.
// `today` (optional, YYYY-MM-DD) is the holder's own calendar date; without it the lenient UTC day is used
// (clientOrLenientToday), so a holder east or west of UTC is not filed under the wrong period.
// Every save is also filed in the pick history (docs/24).
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = Number((await ctx.params).id);
    const w = Number.isInteger(id) && id > 0 ? await getWalletCard(auth.user.email, id) : null;
    if (!w) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    if (!w.card) throw new ValidationError("Custom cards have no preset options. Add a custom benefit instead.");

    const b = (await req.json().catch(() => ({}))) as { slot_key?: string; picks?: unknown; valid_to?: unknown; today?: unknown };
    const slot = getCardOptions(w.card.bank, w.card.name).find((s) => s.key === b.slot_key);
    if (!slot) throw new ValidationError("Unknown option group for this card.");
    const picks = Array.isArray(b.picks) ? b.picks.map(String) : [];
    const valid = new Set(slot.options.map((o) => o.id));
    if (picks.some((p) => !valid.has(p))) throw new ValidationError("One of the picks is not an option of this card.");
    if (new Set(picks).size > slot.picks) throw new ValidationError(`Pick at most ${slot.picks}.`);
    const today = clientOrLenientToday(b.today);
    let validTo = dateStr(b.valid_to, "Valid until");
    if (!validTo && picks.length && (slot.period === "monthly" || slot.period === "quarterly")) {
      const kind = slot.period === "monthly" ? "month" : "quarter";
      const p = periodOf(kind, today);
      validTo = periodBounds(kind, p.year, p.period).ends;
    }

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
    await recordChoice(
      auth.user.email, id, w.card_id, slot,
      slot.options.filter((o) => picks.includes(o.id)).map((o) => ({ id: o.id, label: o.label })),
      today
    );
    const fresh = await getWalletCard(auth.user.email, id, today);
    return NextResponse.json({ ok: true, benefits: fresh?.user_benefits ?? [] });
  } catch (e) {
    return errorResponse(e);
  }
}
