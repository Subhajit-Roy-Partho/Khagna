import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { deleteAccountStatement, listAccountStatements, ownsAccount, upsertAccountStatement } from "@/lib/accounts-store";
import { MAX_BODY, failed, notFound } from "@/lib/accounts-http";
import { parseId, readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const statements = await listAccountStatements(auth.user.email, parseId((await ctx.params).id, "account id"));
    return statements ? NextResponse.json({ ok: true, statements }) : notFound("Account");
  } catch (e) {
    return failed(e, "list the statements");
  }
}

// POST: insert or update the statement closing on period_end
export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = parseId((await ctx.params).id, "account id");
    const r = await upsertAccountStatement(auth.user.email, id, await readJsonBody(req, MAX_BODY));
    return r ? NextResponse.json({ ok: true, ...r }) : notFound("Account");
  } catch (e) {
    return failed(e, "save the statement");
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = parseId((await ctx.params).id, "account id");
    if (!(await ownsAccount(auth.user.email, id))) return notFound("Account");
    const sid = parseId(req.nextUrl.searchParams.get("statement_id") ?? "", "statement_id");
    const deleted = await deleteAccountStatement(auth.user.email, id, sid);
    return deleted ? NextResponse.json({ ok: true, deleted }) : notFound("Statement");
  } catch (e) {
    return failed(e, "delete the statement");
  }
}
