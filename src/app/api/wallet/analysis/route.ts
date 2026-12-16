import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { computeAnalysis } from "@/lib/txn-analysis-server";
import { handleError } from "@/lib/txn-http";

export const dynamic = "force-dynamic";

// GET /api/wallet/analysis?from&to&card&label&excluded=0|all  (default: last 12 calendar months, excluded rows ignored)
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    return NextResponse.json({ ok: true, ...(await computeAnalysis(auth.user.email, req.nextUrl.searchParams)) });
  } catch (e) {
    return handleError(e, "compute the analysis");
  }
}
