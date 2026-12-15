import { NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { failResponse, readBody, serverError } from "@/lib/admin-server";
import { adminDeleteCommunityOffer, adminListCommunityOffers, adminModerate } from "@/lib/community-offers";
import { ValidationError } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";

const bad = (error: string) => failResponse({ ok: false, status: 400, error });

// GET /api/admin/offers?status=&conflicts=1&card_id=&search=&limit=&offset=
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const sp = req.nextUrl.searchParams;
    const r = await adminListCommunityOffers({
      status: sp.get("status") ?? undefined,
      conflicts: sp.get("conflicts") === "1" || sp.get("conflicts") === "true",
      cardId: sp.get("card_id") ? Number(sp.get("card_id")) : undefined,
      search: sp.get("search") ?? "",
      limit: Number(sp.get("limit")),
      offset: Number(sp.get("offset")),
    });
    return Response.json({ ok: true, ...r });
  } catch (e) {
    return serverError(e);
  }
}

// PATCH /api/admin/offers {id, status: verified|rejected|hidden|unverified, admin_note?}
export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const b = await readBody(req);
    const row = await adminModerate(Number(b.id), b.status, b.admin_note);
    if (!row) return failResponse({ ok: false, status: 404, error: "Offer not found." });
    await audit(auth.user.email, "offer.moderate", String(row.id), `status=${row.status} card=${row.card_id} merchant=${row.merchant}`);
    return Response.json({ ok: true, offer: row });
  } catch (e) {
    if (e instanceof ValidationError) return bad(e.message);
    return serverError(e);
  }
}

// DELETE /api/admin/offers {id}: removes the offer and all its reports.
export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const b = await readBody(req);
    const ok = await adminDeleteCommunityOffer(Number(b.id));
    if (!ok) return failResponse({ ok: false, status: 404, error: "Offer not found." });
    await audit(auth.user.email, "offer.delete", String(b.id));
    return Response.json({ ok: true, deleted: true });
  } catch (e) {
    if (e instanceof ValidationError) return bad(e.message);
    return serverError(e);
  }
}
