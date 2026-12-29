import { NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { handleError, readJsonBody } from "@/lib/txn-http";
import { createHolding, listAll } from "@/lib/investments-store";

const noStore = { headers: { "Cache-Control": "private, no-store" } };

export async function GET(req: Request) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    return NextResponse.json({ ok: true, ...(await listAll(auth.user.email)) }, noStore);
  } catch (e) {
    return handleError(e, "load investments");
  }
}

export async function POST(req: Request) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    const body = await readJsonBody(req, 10_000);
    const newId = await createHolding(auth.user.email, body);
    return NextResponse.json({ ok: true, id: newId });
  } catch (e) {
    return handleError(e, "add the investment");
  }
}
