import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { importRows } from "@/lib/txn-import";
import { handleError, readJsonBody } from "@/lib/txn-http";
import { TxnBadRequest } from "@/lib/txn-store";

export const dynamic = "force-dynamic";

// POST { rows: [{posted_on, merchant, amount, category?, note?, labels?, card?, external_id?}], default_card_id?, dry_run? }
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const b = await readJsonBody(req);
    let defaultCardId: number | undefined;
    if (b.default_card_id !== undefined && b.default_card_id !== null) {
      if (typeof b.default_card_id !== "number" || !Number.isSafeInteger(b.default_card_id) || b.default_card_id <= 0) throw new TxnBadRequest("default_card_id must be a card id.");
      defaultCardId = b.default_card_id;
    }
    if (b.dry_run !== undefined && typeof b.dry_run !== "boolean") throw new TxnBadRequest("dry_run must be true or false.");
    const r = await importRows(auth.user.email, b.rows, { defaultCardId, dryRun: b.dry_run === true });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return handleError(e, "import transactions");
  }
}
