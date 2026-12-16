import { NextRequest } from "next/server";
import { requireUser } from "@/lib/require-user";
import { setExtraState } from "@/lib/extras";
import { failFrom, jsonFail, jsonOk, posInt, readJsonBody } from "@/lib/reporter";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

// PUT /api/extras/[id]/state {activated?: boolean, hidden?: boolean}: the caller's own activation state.
export async function PUT(req: NextRequest, ctx: Ctx) {
  const auth = await requireUser(req, "wallet:write");
  if ("error" in auth) return auth.error;
  try {
    const id = posInt((await ctx.params).id);
    if (!id) return jsonFail(400, "Invalid extra id.");
    const state = await setExtraState(auth.user.email, id, await readJsonBody(req, 2_000));
    return jsonOk({ state });
  } catch (e) {
    return failFrom(e, "extras.state");
  }
}
