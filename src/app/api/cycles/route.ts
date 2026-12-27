import { NextRequest, NextResponse } from "next/server";
import { cycleAfter, cycleAt, compareCycles } from "@/lib/cycles";
import { listCycles } from "@/lib/cycles-server";
import { posInt } from "@/lib/reporter";

// GET /api/cycles?card_id=12   the bonus-category calendar of one card (all years) + the live and next cycle
// GET /api/cycles              live + next cycle of every card that has a calendar
// Public and rarely changing: cacheable.
export async function GET(req: NextRequest) {
  try {
    const raw = req.nextUrl.searchParams.get("card_id");
    const cardId = raw ? posInt(raw) : null;
    if (raw && !cardId) return NextResponse.json({ ok: false, error: "Invalid card_id." }, { status: 400 });
    const today = new Date().toISOString().slice(0, 10);
    const all = await listCycles(cardId ? [cardId] : undefined);
    const headers = { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=3600" };
    if (cardId) {
      return NextResponse.json({ ok: true, cycles: all, current: cycleAt(all, today), next: cycleAfter(all, today), comparison: compareCycles(all) }, { headers });
    }
    const ids = [...new Set(all.map((c) => c.card_id))];
    const cards = ids.map((id) => {
      const mine = all.filter((c) => c.card_id === id);
      return { card_id: id, current: cycleAt(mine, today), next: cycleAfter(mine, today), count: mine.length };
    });
    return NextResponse.json({ ok: true, cards }, { headers });
  } catch (e) {
    console.error("[cycles]", e instanceof Error ? e.message : "error");
    return NextResponse.json({ ok: false, error: "Server error. Please try again." }, { status: 500 });
  }
}
