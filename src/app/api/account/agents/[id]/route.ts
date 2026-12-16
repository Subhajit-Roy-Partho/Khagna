import { NextRequest } from "next/server";
import { sessionUser } from "@/lib/agent-session";
import { revokeToken } from "@/lib/agent-store";
import { audit } from "@/lib/require-user";
import { failFrom, jsonFail, jsonOk, posInt } from "@/lib/reporter";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

// DELETE /api/account/agents/[id] -> revoke the caller's token (pending proposals of it become 'expired').
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const auth = await sessionUser(req);
  if ("error" in auth) return auth.error;
  try {
    const id = posInt((await ctx.params).id);
    if (!id) return jsonFail(400, "Invalid token id.");
    const r = await revokeToken(auth.user.email, id);
    if (!r) return jsonFail(404, "Token not found.");
    if (!r.already) await audit(auth.user.email, "agent-token.revoke", `token#${id}`, `expired proposals: ${r.expiredProposals}`);
    return jsonOk({ revoked: true, expired_proposals: r.expiredProposals });
  } catch (e) {
    return failFrom(e, "agents.revoke");
  }
}
