import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/require-user";
import { adminListSuggestions } from "@/lib/suggestions";
import { failFrom, jsonOk } from "@/lib/reporter";

export const dynamic = "force-dynamic";

// GET /api/admin/suggestions?status=open|accepted|rejected|applied|all&target_type=&q=&page=&pageSize=
// Grouped by (target_type, target_id, kind) with the report count and every message. No reporter identities.
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const sp = req.nextUrl.searchParams;
    return jsonOk(
      await adminListSuggestions({
        status: sp.get("status") ?? undefined,
        targetType: sp.get("target_type") ?? undefined,
        q: sp.get("q") ?? "",
        page: Number(sp.get("page")),
        pageSize: Number(sp.get("pageSize")),
      })
    );
  } catch (e) {
    return failFrom(e, "admin.suggestions.list");
  }
}
