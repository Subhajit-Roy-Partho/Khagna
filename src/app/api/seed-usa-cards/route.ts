import { NextResponse } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { seedUsaCards } from "@/lib/seed-usa";
import { USA_CARDS_REFRESHED } from "@/lib/usa-cards";

// POST /api/seed-usa-cards — idempotent upsert of the curated USA catalog (admin only).
export async function POST() {
  try {
    const auth = await requireAdmin();
    if ("error" in auth) return auth.error;
    const counts = await seedUsaCards();
    await audit(auth.user.email, "catalog.seed", "usa-cards", JSON.stringify(counts));
    return NextResponse.json({ ok: true, refreshed: USA_CARDS_REFRESHED, ...counts });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
