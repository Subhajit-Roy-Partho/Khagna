import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { deleteAccountTransactions, insertAccountTransactions, listAccountTransactions, ownsAccount } from "@/lib/accounts-store";
import { MAX_BODY, failed, notFound } from "@/lib/accounts-http";
import { parseId, readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const p = req.nextUrl.searchParams;
    const r = await listAccountTransactions(auth.user.email, parseId((await ctx.params).id, "account id"), {
      from: p.get("from") ?? "", to: p.get("to") ?? "", q: p.get("q") ?? "", limit: Number(p.get("limit")) || 100, offset: Number(p.get("offset")) || 0,
    });
    return r ? NextResponse.json({ ok: true, ...r }) : notFound("Account");
  } catch (e) {
    return failed(e, "list the transactions");
  }
}

// POST {transactions:[...], source?, dedupe?}
export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = parseId((await ctx.params).id, "account id");
    const b = await readJsonBody(req, MAX_BODY);
    const r = await insertAccountTransactions(auth.user.email, id, b.transactions, { source: b.source, dedupe: b.dedupe !== false });
    return r ? NextResponse.json({ ok: true, ...r }) : notFound("Account");
  } catch (e) {
    return failed(e, "save the transactions");
  }
}

// DELETE ?txn_id=N or ?all=1
export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = parseId((await ctx.params).id, "account id");
    if (!(await ownsAccount(auth.user.email, id))) return notFound("Account");
    const p = req.nextUrl.searchParams;
    const target = p.get("all") === "1" ? "all" : parseId(p.get("txn_id") ?? "", "txn_id");
    const deleted = await deleteAccountTransactions(auth.user.email, id, target);
    return deleted || target === "all" ? NextResponse.json({ ok: true, deleted }) : notFound("Transaction");
  } catch (e) {
    return failed(e, "delete the transactions");
  }
}
