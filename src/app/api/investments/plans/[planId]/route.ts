import { NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { handleError, parseId, readJsonBody } from "@/lib/txn-http";
import { deletePlan, updatePlan } from "@/lib/investments-store";

export async function PATCH(req: Request, ctx: { params: Promise<{ planId: string }> }) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    const id = parseId((await ctx.params).planId);
    const body = await readJsonBody(req, 10_000);
    await updatePlan(auth.user.email, id, body);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e, "update the plan");
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ planId: string }> }) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    const id = parseId((await ctx.params).planId);
    await deletePlan(auth.user.email, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e, "delete the plan");
  }
}
