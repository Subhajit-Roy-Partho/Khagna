import { NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { deleteCatalogCard, failResponse, listCatalog, readBody, serverError } from "@/lib/admin-server";

export const dynamic = "force-dynamic";

// GET /api/admin/cards: catalog with benefit counts, wallet counts, blank contact fields.
export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    return Response.json({ ok: true, cards: await listCatalog() });
  } catch (e) {
    return serverError(e);
  }
}

// DELETE /api/admin/cards {id, force?}
export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const b = await readBody(req);
    const r = await deleteCatalogCard(b.id, b.force === true);
    if (!r.ok) return failResponse(r);
    const rel = r.related;
    await audit(
      auth.user.email,
      "card.delete",
      `${r.id} ${r.name}`,
      `force=${b.force === true} detached=${r.detached} benefits=${r.benefitsDeleted} cycles=${rel.cyclesDeleted} extrasRemoved=${rel.extrasRemoved} communityOffers=${rel.communityOffersDeleted} choiceHistoryDetached=${rel.choiceHistoryDetached} suggestionsDetached=${rel.suggestionsDetached}`
    );
    return Response.json(r);
  } catch (e) {
    return serverError(e);
  }
}
