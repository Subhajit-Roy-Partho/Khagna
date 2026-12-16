import { NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { adminResolveSuggestion } from "@/lib/suggestions";
import { failFrom, jsonFail, jsonOk, posInt, readJsonBody } from "@/lib/reporter";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/admin/suggestions/[id] {status: open|accepted|rejected, admin_note?, apply?: boolean}
// apply:true (with status accepted) performs the automatic action for the target/kind (see docs/19) and sets
// status 'applied'. Every open suggestion with the same (target, kind) is resolved together.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const id = posInt((await ctx.params).id);
    if (!id) return jsonFail(400, "Invalid suggestion id.");
    const r = await adminResolveSuggestion(id, await readJsonBody(req));
    if (!r) return jsonFail(404, "Suggestion not found.");
    const s = r.suggestion;
    await audit(auth.user.email, r.applied ? "suggestion.apply" : "suggestion.resolve", String(id), `${s.target_type}#${s.target_id ?? ""} ${s.kind} status=${s.status} resolved=${r.resolved}${r.applied ? ` action=${r.applied}` : ""}`);
    return jsonOk({ suggestion: s, applied: r.applied, resolved: r.resolved });
  } catch (e) {
    return failFrom(e, "admin.suggestions.patch");
  }
}
