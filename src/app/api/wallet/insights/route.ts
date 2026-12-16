import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { MONTH_RE, computeInsights, currentMonth } from "@/lib/txn-insights";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const month = req.nextUrl.searchParams.get("month") || currentMonth();
    if (!MONTH_RE.test(month)) return NextResponse.json({ ok: false, error: "month must be YYYY-MM." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await computeInsights(auth.user.email, month)) });
  } catch (e) {
    console.error("insights failed", e);
    return NextResponse.json({ ok: false, error: "Could not compute insights." }, { status: 500 });
  }
}
