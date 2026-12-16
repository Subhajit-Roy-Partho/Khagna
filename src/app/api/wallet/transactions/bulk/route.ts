import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { bulkEdit } from "@/lib/txn-edit";
import { handleError, readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";

// POST { ids: number[] (<= 500), set?: {category?, excluded?}, add_labels?: string[], remove_labels?: string[], delete?: boolean }
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const r = await bulkEdit(auth.user.email, await readJsonBody(req, 100_000));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return handleError(e, "apply the bulk action");
  }
}
