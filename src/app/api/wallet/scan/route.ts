import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { MAX_BODY, failed } from "@/lib/accounts-http";
import { readJsonBody } from "@/lib/txn-http";
import { applyScan } from "@/lib/import/apply-scan";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST {accounts:[reviewed ScanAccount + target_id?]} -> save them. SESSION ONLY (agents use the routes of docs/27/29).
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    const b = await readJsonBody(req, MAX_BODY);
    return NextResponse.json({ ok: true, results: await applyScan(auth.user.email, b.accounts) });
  } catch (e) {
    return failed(e, "save the accounts");
  }
}
