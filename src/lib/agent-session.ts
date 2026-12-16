// Guard for the account-side agent endpoints (token management, approval inbox): SESSION ONLY.
// An agent token can never reach these routes: plain requireUser() refuses any Authorization: Bearer header,
// and an approved-replay context is refused here too. Contract: docs/21.
import { requireUser, type AuthedUser } from "@/lib/require-user";
import { jsonFail } from "@/lib/reporter";

export async function sessionUser(req: Request): Promise<{ user: AuthedUser } | { error: Response }> {
  const auth = await requireUser(); // no (req, scope): Bearer tokens get 403 here
  if ("error" in auth) return auth;
  if (auth.via !== "session") return { error: jsonFail(403, "This endpoint is not available to agents.") };
  // defence in depth next to SameSite cookies: a browser marks cross-site requests, refuse the ones that change data
  if (!["GET", "HEAD"].includes(req.method.toUpperCase()) && req.headers.get("sec-fetch-site") === "cross-site") {
    return { error: jsonFail(403, "Cross-site requests are not allowed.") };
  }
  return { user: auth.user };
}
