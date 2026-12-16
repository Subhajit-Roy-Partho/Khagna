import { NextRequest } from "next/server";
import { requireUser } from "@/lib/require-user";
import { createSuggestion, publicCounts } from "@/lib/suggestions";
import { failFrom, jsonOk, readJsonBody } from "@/lib/reporter";

export const dynamic = "force-dynamic";

// GET /api/suggestions?target_type=&target_id=: public counts per kind (no messages, no identities).
// `mine` (kinds the signed-in caller already has open) is only present for a signed-in caller.
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const auth = await requireUser();
    const r = await publicCounts(sp.get("target_type"), sp.get("target_id"), "user" in auth ? auth.user.email : undefined);
    return jsonOk(r);
  } catch (e) {
    return failFrom(e, "suggestions.counts");
  }
}

// POST /api/suggestions {target_type, target_id?, kind, message, proposed?}
export async function POST(req: NextRequest) {
  const auth = await requireUser(req, "suggest");
  if ("error" in auth) return auth.error;
  try {
    return jsonOk(await createSuggestion(auth.user.email, await readJsonBody(req, 10_000), { viaAgent: auth.via === "session" ? "" : auth.tokenName }));
  } catch (e) {
    return failFrom(e, "suggestions.create");
  }
}
