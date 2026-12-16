import { NextRequest } from "next/server";
import { sessionUser } from "@/lib/agent-session";
import { claimProposal, expireStale, finishProposal, getProposal } from "@/lib/agent-store";
import { replayProposal } from "@/lib/agent-replay";
import { initDb } from "@/lib/db";
import { audit } from "@/lib/require-user";
import { failFrom, jsonFail, jsonOk, posInt, readJsonBody } from "@/lib/reporter";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

// POST /api/account/agent-proposals/[id] {decision: "approve" | "reject"}
// Session only. The proposal must belong to the signed-in user (anything else is a 404), is decided at most once
// (conditional UPDATE ... WHERE status='pending'), and approval replays the stored request through the real route
// handler as this user, with the same validation. Only routes in the replay registry can ever run.
export async function POST(req: NextRequest, ctx: Ctx) {
  const auth = await sessionUser(req);
  if ("error" in auth) return auth.error;
  try {
    const id = posInt((await ctx.params).id);
    if (!id) return jsonFail(400, "Invalid proposal id.");
    const b = await readJsonBody(req, 1_000);
    if (b.decision !== "approve" && b.decision !== "reject") return jsonFail(400, 'decision must be "approve" or "reject".');
    const email = auth.user.email;
    await initDb();
    await expireStale();
    const p = await getProposal(email, id);
    if (!p) return jsonFail(404, "Proposal not found.");
    if (p.status !== "pending") return jsonFail(409, p.status === "expired" ? "This proposal has expired and cannot be approved." : `This proposal was already decided (${p.status}).`);

    if (b.decision === "reject") {
      if (!(await claimProposal(email, id, "rejected"))) return jsonFail(409, "This proposal was already decided.");
      await audit(email, "agent-proposal.reject", `proposal#${id}`, `${p.token_name}: ${p.summary}`);
      return jsonOk({ status: "rejected", result: "" });
    }

    if (!(await claimProposal(email, id, "approved"))) return jsonFail(409, "This proposal was already decided.");
    const r = await replayProposal({ method: p.method, path: p.path, body: p.body }, auth.user, p.token_name);
    const status = r.ok ? "approved" : "failed";
    await finishProposal(email, id, status, r.result);
    await audit(email, `agent-proposal.${status === "approved" ? "approve" : "failed"}`, `proposal#${id}`, `${p.token_name}: ${p.summary} -> ${r.result}`);
    return jsonOk({ status, result: r.result, http_status: r.status });
  } catch (e) {
    return failFrom(e, "agent-proposals.decide");
  }
}
