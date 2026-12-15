import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/require-user";
import { listAudit, serverError } from "@/lib/admin-server";

export const dynamic = "force-dynamic";

// GET /api/admin/audit?limit= (latest first, max 200)
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    return Response.json({ ok: true, entries: await listAudit(req.nextUrl.searchParams.get("limit")) });
  } catch (e) {
    return serverError(e);
  }
}
