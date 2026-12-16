import { NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { removeExtra, updateExtra } from "@/lib/extras";
import { failFrom, jsonFail, jsonOk, posInt, readJsonBody } from "@/lib/reporter";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/admin/extras/[id]: any extra field plus status (active|removed) and verified.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const id = posInt((await ctx.params).id);
    if (!id) return jsonFail(400, "Invalid extra id.");
    const r = await updateExtra(id, await readJsonBody(req));
    if (!r) return jsonFail(404, "Extra not found.");
    await audit(auth.user.email, "extra.update", String(id), `fields=${r.changed.join(",")} expires=${r.extra.expires_on} status=${r.extra.status}`);
    return jsonOk({ extra: r.extra });
  } catch (e) {
    return failFrom(e, "admin.extras.patch");
  }
}

// DELETE /api/admin/extras/[id]: soft remove (status='removed'); nothing is hard-deleted.
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const id = posInt((await ctx.params).id);
    if (!id) return jsonFail(400, "Invalid extra id.");
    const extra = await removeExtra(id);
    if (!extra) return jsonFail(404, "Extra not found.");
    await audit(auth.user.email, "extra.remove", String(id), extra.title);
    return jsonOk({ extra });
  } catch (e) {
    return failFrom(e, "admin.extras.delete");
  }
}
