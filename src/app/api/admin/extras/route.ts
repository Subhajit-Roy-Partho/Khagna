import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/require-user";
import { adminListExtras } from "@/lib/extras";
import { failFrom, jsonOk } from "@/lib/reporter";

export const dynamic = "force-dynamic";

// GET /api/admin/extras?status=active|removed|all&q=&include_expired=1&page=&pageSize=
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const sp = req.nextUrl.searchParams;
    const r = await adminListExtras({
      status: sp.get("status") ?? undefined,
      q: sp.get("q") ?? "",
      includeExpired: sp.get("include_expired") === "1" || sp.get("include_expired") === "true",
      page: Number(sp.get("page")),
      pageSize: Number(sp.get("pageSize")),
    });
    return jsonOk(r);
  } catch (e) {
    return failFrom(e, "admin.extras.list");
  }
}
