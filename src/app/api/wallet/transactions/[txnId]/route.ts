import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { deleteTransaction, getTxnView, patchTransaction } from "@/lib/txn-edit";
import { fail, handleError, parseId, readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ txnId: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const t = await getTxnView(auth.user.email, parseId((await ctx.params).txnId, "transaction id"));
    return t ? NextResponse.json({ ok: true, transaction: t }) : fail(404, "Transaction not found.");
  } catch (e) {
    return handleError(e, "load the transaction");
  }
}

// PATCH body: posted_on, merchant, amount, category, note, excluded, reviewed, labels (names), apply_similar, create_rule
export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = parseId((await ctx.params).txnId, "transaction id");
    const r = await patchTransaction(auth.user.email, id, await readJsonBody(req, 50_000));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return handleError(e, "update the transaction");
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    await deleteTransaction(auth.user.email, parseId((await ctx.params).txnId, "transaction id"));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e, "delete the transaction");
  }
}
