import { NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { deleteUser, failResponse, listUsers, readBody, serverError, setUserRole } from "@/lib/admin-server";

export const dynamic = "force-dynamic";

// GET /api/admin/users?q=&limit=&offset=
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const sp = req.nextUrl.searchParams;
    const r = await listUsers({ q: sp.get("q") ?? "", limit: Number(sp.get("limit")), offset: Number(sp.get("offset")) });
    return Response.json({ ok: true, ...r });
  } catch (e) {
    return serverError(e);
  }
}

// PATCH /api/admin/users {email, role: 'user'|'admin'}
export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const b = await readBody(req);
    const r = await setUserRole(auth.user.email, b.email, b.role);
    if (!r.ok) return failResponse(r);
    if (r.changed) await audit(auth.user.email, "user.role", r.email, `role=${r.role}`);
    return Response.json(r);
  } catch (e) {
    return serverError(e);
  }
}

// DELETE /api/admin/users {email}: removes the user and their wallet data.
export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const b = await readBody(req);
    const r = await deleteUser(auth.user.email, b.email);
    if (!r.ok) return failResponse(r);
    const x = r.removed;
    await audit(auth.user.email, "user.delete", r.email, `cards=${x.cards} benefits=${x.benefits} offers=${x.offers} transactions=${x.transactions}`);
    return Response.json(r);
  } catch (e) {
    return serverError(e);
  }
}
