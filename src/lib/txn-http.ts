// Small helpers shared by the Transactions v2 route handlers.
import { NextResponse } from "next/server";
import { TxnBadRequest } from "./txn-store";

export const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status });

export const MAX_BODY = 1_500_000; // bytes of JSON

/** JSON object body with a size limit. Throws TxnBadRequest. */
export async function readJsonBody(req: Request, max = MAX_BODY, allowEmpty = false): Promise<Record<string, unknown>> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > max) throw new TxnBadRequest("Request is too large.", 413);
  const text = await req.text();
  if (text.length > max) throw new TxnBadRequest("Request is too large.", 413);
  if (allowEmpty && !text.trim()) return {};
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new TxnBadRequest("Body must be JSON."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new TxnBadRequest("Body must be a JSON object.");
  return body as Record<string, unknown>;
}

/** Positive safe integer from a URL segment. */
export function parseId(s: string, what = "id"): number {
  if (!/^\d{1,15}$/.test(s)) throw new TxnBadRequest(`Invalid ${what}.`);
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n <= 0) throw new TxnBadRequest(`Invalid ${what}.`);
  return n;
}

export function handleError(e: unknown, what: string): NextResponse {
  if (e instanceof TxnBadRequest) return fail(e.status, e.message);
  console.error(`${what} failed`, e);
  return fail(500, `Could not ${what}.`);
}
