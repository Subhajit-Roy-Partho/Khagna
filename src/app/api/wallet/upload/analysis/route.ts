import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { failed } from "@/lib/accounts-http";
import { analyzeStored } from "@/lib/import/analyze-server";
import { parseIdList } from "@/lib/import/ids";

export const dynamic = "force-dynamic";

// GET ?cards=1,2&accounts=3 -> deterministic analysis of the stored rows of those cards / accounts (docs/29)
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const q = req.nextUrl.searchParams;
    const analysis = await analyzeStored(auth.user.email, parseIdList(q.get("cards")), parseIdList(q.get("accounts")));
    return NextResponse.json({ ok: true, analysis });
  } catch (e) {
    return failed(e, "analyse the data");
  }
}
