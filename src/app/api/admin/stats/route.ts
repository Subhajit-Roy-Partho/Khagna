import { requireAdmin } from "@/lib/require-user";
import { getStats, serverError } from "@/lib/admin-server";

export const dynamic = "force-dynamic";

// GET /api/admin/stats: counts for the Overview tab (admin only).
export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    return Response.json({ ok: true, stats: await getStats() });
  } catch (e) {
    return serverError(e);
  }
}
