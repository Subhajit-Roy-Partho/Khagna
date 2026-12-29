import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { deleteAccount, getAccount, updateAccount } from "@/lib/accounts-store";
import { MAX_BODY, failed, notFound } from "@/lib/accounts-http";
import { parseId, readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const account = await getAccount(auth.user.email, parseId((await ctx.params).id, "account id"));
    return account ? NextResponse.json({ ok: true, account }) : notFound("Account");
  } catch (e) {
    return failed(e, "load the account");
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = parseId((await ctx.params).id, "account id");
    const ok = await updateAccount(auth.user.email, id, await readJsonBody(req, MAX_BODY));
    return ok ? NextResponse.json({ ok: true }) : notFound("Account");
  } catch (e) {
    return failed(e, "update the account");
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const ok = await deleteAccount(auth.user.email, parseId((await ctx.params).id, "account id"));
    return ok ? NextResponse.json({ ok: true }) : notFound("Account");
  } catch (e) {
    return failed(e, "delete the account");
  }
}
