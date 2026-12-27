import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { getWalletCard } from "@/lib/wallet-server";
import { getCycle, setActivation } from "@/lib/cycles-server";
import { ValidationError, errorResponse } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";

// PUT /api/wallet/[id]/activation {cycle_id, activated: boolean}
// "I activated this quarter's bonus categories with the issuer": stops the reminder and is kept as history.
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = Number((await ctx.params).id);
    const w = Number.isInteger(id) && id > 0 ? await getWalletCard(auth.user.email, id) : null;
    if (!w) return NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as { cycle_id?: unknown; activated?: unknown };
    const cycleId = Number(b.cycle_id);
    if (!Number.isInteger(cycleId) || cycleId <= 0) throw new ValidationError("cycle_id is required.");
    if (typeof b.activated !== "boolean") throw new ValidationError("activated must be true or false.");
    const cycle = await getCycle(cycleId);
    if (!cycle || cycle.card_id !== w.card_id) throw new ValidationError("That cycle does not belong to this card.");
    const today = new Date().toISOString().slice(0, 10);
    await setActivation(auth.user.email, id, cycleId, b.activated, today);
    const fresh = await getWalletCard(auth.user.email, id);
    return NextResponse.json({ ok: true, cycle: fresh?.cycle ?? null });
  } catch (e) {
    return errorResponse(e);
  }
}
