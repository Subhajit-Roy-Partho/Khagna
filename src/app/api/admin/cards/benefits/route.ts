import { NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { deleteBenefit, failResponse, readBody, serverError, updateBenefit } from "@/lib/admin-server";

export const dynamic = "force-dynamic";

// PATCH /api/admin/cards/benefits {id, category?, merchant_place?, reward_rate?, reward_type?, cap?, description?}
export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const b = await readBody(req);
    const r = await updateBenefit(b.id, b);
    if (!r.ok) return failResponse(r);
    await audit(auth.user.email, "benefit.update", `${r.id} (card ${r.card_id})`, r.changed.join(","));
    return Response.json(r);
  } catch (e) {
    return serverError(e);
  }
}

// DELETE /api/admin/cards/benefits {id}
export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const b = await readBody(req);
    const r = await deleteBenefit(b.id);
    if (!r.ok) return failResponse(r);
    await audit(auth.user.email, "benefit.delete", `${r.id} (card ${r.card_id})`);
    return Response.json(r);
  } catch (e) {
    return serverError(e);
  }
}
