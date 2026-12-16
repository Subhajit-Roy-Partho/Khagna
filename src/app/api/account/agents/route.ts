import { NextRequest } from "next/server";
import { sessionUser } from "@/lib/agent-session";
import { createToken, listTokens, pendingCount, recentAgentActivity } from "@/lib/agent-store";
import { audit } from "@/lib/require-user";
import { failFrom, jsonOk, readJsonBody } from "@/lib/reporter";

export const dynamic = "force-dynamic";

// GET /api/account/agents -> the caller's agent tokens (never the secret or its hash), pending approvals, recent agent activity.
// Session only: an agent token can never manage tokens.
export async function GET(req: NextRequest) {
  const auth = await sessionUser(req);
  if ("error" in auth) return auth.error;
  try {
    const email = auth.user.email;
    const [tokens, pending, activity] = await Promise.all([listTokens(email), pendingCount(email), recentAgentActivity(email, 20)]);
    return jsonOk({ tokens, pending, activity });
  } catch (e) {
    return failFrom(e, "agents.list");
  }
}

// POST /api/account/agents {name, scopes[], mode?: "propose"|"direct", days?: 1..90}
// Creates a token (at most 5 active). The response carries `secret` ONCE; only its sha256 is stored.
export async function POST(req: NextRequest) {
  const auth = await sessionUser(req);
  if ("error" in auth) return auth.error;
  try {
    const b = await readJsonBody(req, 5_000);
    const { token, secret } = await createToken(auth.user.email, b);
    await audit(auth.user.email, "agent-token.create", `token#${token.id}`, `${token.name} scopes=${token.scopes.join("+")} mode=${token.mode} expires=${token.expires_at}`);
    return jsonOk({ token, secret, message: "Copy the secret now. It is shown only once." }, 201);
  } catch (e) {
    return failFrom(e, "agents.create");
  }
}
