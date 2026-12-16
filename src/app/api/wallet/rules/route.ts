import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { createRule, listRules, validateRuleBody } from "@/lib/txn-rules-store";
import { handleError, readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    return NextResponse.json({ ok: true, rules: await listRules(auth.user.email) });
  } catch (e) {
    return handleError(e, "load rules");
  }
}

// POST { pattern, match?: contains|exact, set_category?, set_labels?: (id|name)[], set_excluded?, priority? }
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const body = validateRuleBody(await readJsonBody(req, 20_000), false);
    return NextResponse.json({ ok: true, rule: await createRule(auth.user.email, body) });
  } catch (e) {
    return handleError(e, "create the rule");
  }
}
