import { NextRequest } from "next/server";
import { sessionUser } from "@/lib/agent-session";
import { listProposals } from "@/lib/agent-store";
import { failFrom, jsonOk } from "@/lib/reporter";

export const dynamic = "force-dynamic";

// GET /api/account/agent-proposals?status=pending -> the caller's approval inbox (newest first; all statuses without ?status).
export async function GET(req: NextRequest) {
  const auth = await sessionUser(req);
  if ("error" in auth) return auth.error;
  try {
    const status = req.nextUrl.searchParams.get("status");
    return jsonOk({ proposals: await listProposals(auth.user.email, status) });
  } catch (e) {
    return failFrom(e, "agent-proposals.list");
  }
}
