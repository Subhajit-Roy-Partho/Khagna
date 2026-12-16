import { NextRequest, NextResponse } from "next/server";
import { buildIcs } from "@/lib/ics";
import { loadDeadlines, parseHorizon, pickToday } from "@/lib/deadlines-server";
import { requireUser } from "@/lib/require-user";
import { errorResponse } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";
const PRIVATE = { "Cache-Control": "private, no-store" };

// GET /api/wallet/deadlines?horizon=400 -> { ok, today, deadlines, counts }   (signed-in)
// `today` (optional) is the caller's own calendar day, accepted only within one day of UTC.
// GET /api/wallet/deadlines?format=ics  -> text/calendar attachment (all-day events, reminder 3 days before)
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) {
      auth.error.headers.set("Cache-Control", "private, no-store");
      return auth.error;
    }
    const sp = req.nextUrl.searchParams;
    const today = pickToday(sp.get("today"));
    const { deadlines, counts } = await loadDeadlines(auth.user.email, parseHorizon(sp.get("horizon")), today);
    if (sp.get("format") === "ics") {
      return new NextResponse(buildIcs(deadlines), {
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": 'attachment; filename="khagna-deadlines.ics"',
          ...PRIVATE,
        },
      });
    }
    return NextResponse.json({ ok: true, today, deadlines, counts }, { headers: PRIVATE });
  } catch (e) {
    return errorResponse(e);
  }
}
