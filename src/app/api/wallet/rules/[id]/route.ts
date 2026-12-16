import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { deleteRule, updateRule, validateRuleBody } from "@/lib/txn-rules-store";
import { handleError, parseId, readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = parseId((await ctx.params).id, "rule id");
    const body = validateRuleBody(await readJsonBody(req, 20_000), true);
    return NextResponse.json({ ok: true, rule: await updateRule(auth.user.email, id, body) });
  } catch (e) {
    return handleError(e, "update the rule");
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    await deleteRule(auth.user.email, parseId((await ctx.params).id, "rule id"));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e, "delete the rule");
  }
}
