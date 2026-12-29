import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { createAccount, listAccounts } from "@/lib/accounts-store";
import { MAX_BODY, failed } from "@/lib/accounts-http";
import { readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";

// GET /api/wallet/accounts -> the caller's bank accounts + summary (docs/27)
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const accounts = await listAccounts(auth.user.email);
    const open = accounts.filter((a) => a.status !== "closed");
    const total_balance = Math.round(open.reduce((n, a) => n + (a.balance ?? 0), 0) * 100) / 100;
    return NextResponse.json({ ok: true, accounts, summary: { accounts: accounts.length, open: open.length, total_balance } });
  } catch (e) {
    return failed(e, "list the accounts");
  }
}

// POST /api/wallet/accounts {bank, name, type, ...}
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = await createAccount(auth.user.email, await readJsonBody(req, MAX_BODY));
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return failed(e, "add the account");
  }
}
