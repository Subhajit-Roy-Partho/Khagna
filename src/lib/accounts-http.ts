// Small helpers shared by the card-statement and bank-account route handlers.
import { NextResponse } from "next/server";
import { TxnBadRequest } from "./txn-store";
import { ValidationError } from "./wallet-validate";

export const MAX_BODY = 500_000; // bytes of JSON
export const notFound = (what: string) => NextResponse.json({ ok: false, error: `${what} not found.` }, { status: 404 });

export function failed(e: unknown, what: string): NextResponse {
  if (e instanceof ValidationError) return NextResponse.json({ ok: false, error: e.message }, { status: 400 });
  if (e instanceof TxnBadRequest) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
  console.error(`${what} failed`, e);
  return NextResponse.json({ ok: false, error: `Could not ${what}.` }, { status: 500 });
}
