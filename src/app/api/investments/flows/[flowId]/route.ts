import { NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { handleError, parseId } from "@/lib/txn-http";
import { deleteFlow } from "@/lib/investments-store";

export async function DELETE(req: Request, ctx: { params: Promise<{ flowId: string }> }) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    const id = parseId((await ctx.params).flowId);
    await deleteFlow(auth.user.email, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e, "delete the transaction");
  }
}
