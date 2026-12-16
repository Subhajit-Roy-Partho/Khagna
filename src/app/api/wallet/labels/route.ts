import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { createLabel, listLabels, validateColor, validateLabelName } from "@/lib/txn-labels-store";
import { handleError, readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    return NextResponse.json({ ok: true, labels: await listLabels(auth.user.email) });
  } catch (e) {
    return handleError(e, "load labels");
  }
}

// POST { name, color? }
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const b = await readJsonBody(req, 10_000);
    const label = await createLabel(auth.user.email, validateLabelName(b.name), validateColor(b.color));
    return NextResponse.json({ ok: true, label });
  } catch (e) {
    return handleError(e, "create the label");
  }
}
