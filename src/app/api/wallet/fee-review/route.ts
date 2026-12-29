import { NextRequest, NextResponse } from "next/server";
import { pickToday } from "@/lib/deadlines-server";
import { loadFeeReview } from "@/lib/fee-review-server";
import { requireUser } from "@/lib/require-user";
import { errorResponse } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";
const PRIVATE = { "Cache-Control": "private, no-store" };

// GET /api/wallet/fee-review -> { ok, today, reviews, no_fee }   (signed-in session only)
// `today` (optional) is the caller's own calendar day, accepted only within one day of UTC.
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) {
      auth.error.headers.set("Cache-Control", "private, no-store");
      return auth.error;
    }
    const today = pickToday(req.nextUrl.searchParams.get("today"));
    return NextResponse.json({ ok: true, today, ...(await loadFeeReview(auth.user.email, today)) }, { headers: PRIVATE });
  } catch (e) {
    return errorResponse(e);
  }
}
