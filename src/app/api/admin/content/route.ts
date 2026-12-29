import { NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { failResponse, serverError } from "@/lib/admin-server";
import { deleteContent, listContent } from "@/lib/admin-content";

export const dynamic = "force-dynamic";

// GET /api/admin/content?kind=stores|items|prices|comments|corrections&q=&store_id=&item_id=&limit=&offset=
// Admin only (401 anonymous, 403 signed-in non-admin).
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const sp = req.nextUrl.searchParams;
    const r = await listContent(sp.get("kind"), {
      q: sp.get("q") ?? "",
      store_id: sp.get("store_id") ?? undefined,
      item_id: sp.get("item_id") ?? undefined,
      limit: sp.get("limit") ?? undefined,
      offset: sp.get("offset") ?? undefined,
    });
    if (!r.ok) return failResponse(r);
    return Response.json(r);
  } catch (e) {
    return serverError(e);
  }
}

// DELETE /api/admin/content?kind=store|item|comment&id=N
// Store and item deletes also remove their prices and comments; the corrections log is kept.
export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const sp = req.nextUrl.searchParams;
    const r = await deleteContent(sp.get("kind"), sp.get("id"));
    if (!r.ok) return failResponse(r);
    const rm = r.removed;
    await audit(
      auth.user.email,
      `content.delete.${r.kind}`,
      `${r.kind} ${r.id} ${r.name}`.slice(0, 200),
      `prices=${rm.prices} comments=${rm.comments} correctionsDetached=${rm.correctionsDetached}`
    );
    return Response.json(r);
  } catch (e) {
    return serverError(e);
  }
}
