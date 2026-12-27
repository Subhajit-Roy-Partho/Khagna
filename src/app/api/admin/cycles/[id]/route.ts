import { NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { deleteCycle, getCycle, parseCycleInput, updateCycle } from "@/lib/cycles-server";
import { ApiError, failFrom, jsonFail, jsonOk, posInt, readJsonBody } from "@/lib/reporter";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/admin/cycles/[id]   same body as POST (fields you leave out keep their stored value)
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const id = posInt((await ctx.params).id);
    if (!id) return jsonFail(400, "Invalid cycle id.");
    const cur = await getCycle(id);
    if (!cur) throw new ApiError(404, "Cycle not found.");
    const patch = await readJsonBody(req, 40_000);
    const input = parseCycleInput({ ...cur, ...patch });
    await updateCycle(id, input);
    await audit(auth.user.email, "cycle.update", String(id), `card=${input.card_id} ${input.year}/${input.period_kind}${input.period}`);
    return jsonOk({ cycle: await getCycle(id) });
  } catch (e) {
    return failFrom(e, "admin.cycles.patch");
  }
}

// DELETE /api/admin/cycles/[id]   hard delete (the calendar is reference data; the audit log keeps the record)
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const id = posInt((await ctx.params).id);
    if (!id) return jsonFail(400, "Invalid cycle id.");
    const cur = await getCycle(id);
    if (!cur) throw new ApiError(404, "Cycle not found.");
    await deleteCycle(id);
    await audit(auth.user.email, "cycle.delete", String(id), `card=${cur.card_id} ${cur.year}/${cur.period_kind}${cur.period}`);
    return jsonOk({ deleted: id });
  } catch (e) {
    return failFrom(e, "admin.cycles.delete");
  }
}
