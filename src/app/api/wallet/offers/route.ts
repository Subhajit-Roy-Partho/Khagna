import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { listWalletCards } from "@/lib/wallet-server";
import { errorResponse } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";

// GET /api/wallet/offers: every offer and credit on the signed-in user's cards, soonest expiry first.
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    // listWalletCards also prepares the database
    const cards = await listWalletCards(auth.user.email);
    if (!cards.length) return NextResponse.json({ ok: true, offers: [] });
    const rows = (await getDb().execute({
      sql: `SELECT o.* FROM user_card_offers o JOIN user_cards u ON u.id=o.user_card_id WHERE u.user_email=?
            ORDER BY o.used, CASE WHEN o.expires_on='' THEN 1 ELSE 0 END, o.expires_on, o.id LIMIT 1000`,
      args: [auth.user.email],
    })).rows as unknown as Record<string, unknown>[];
    const byId = new Map(cards.map((c) => [c.id, c]));
    const offers = rows.map((r) => {
      const c = byId.get(Number(r.user_card_id));
      return { ...r, card_name: c?.display_name ?? "", card_last4: c?.last4 ?? "" };
    });
    return NextResponse.json({ ok: true, offers });
  } catch (e) {
    return errorResponse(e);
  }
}
