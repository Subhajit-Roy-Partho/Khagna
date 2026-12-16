import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { deleteLabel, updateLabel, validateColor, validateLabelName } from "@/lib/txn-labels-store";
import { handleError, parseId, readJsonBody } from "@/lib/txn-http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

// PATCH { name?, color? }
export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const id = parseId((await ctx.params).id, "label id");
    const b = await readJsonBody(req, 10_000);
    const patch: { name?: string; color?: string } = {};
    if (b.name !== undefined) patch.name = validateLabelName(b.name);
    if (b.color !== undefined) patch.color = validateColor(b.color);
    return NextResponse.json({ ok: true, label: await updateLabel(auth.user.email, id, patch) });
  } catch (e) {
    return handleError(e, "update the label");
  }
}

// Deleting a label removes its links, never the transactions.
export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    await deleteLabel(auth.user.email, parseId((await ctx.params).id, "label id"));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e, "delete the label");
  }
}
