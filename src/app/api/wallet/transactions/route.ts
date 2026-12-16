import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { parseFilters } from "@/lib/txn-filters";
import { listTransactions } from "@/lib/txn-edit";
import { handleError } from "@/lib/txn-http";
import { TxnBadRequest } from "@/lib/txn-store";

export const dynamic = "force-dynamic";

function intParam(v: string | null, def: number, min: number, max: number, what: string): number {
  if (v === null || v === "") return def;
  if (!/^\d{1,9}$/.test(v)) throw new TxnBadRequest(`${what} must be a whole number.`);
  return Math.min(max, Math.max(min, Number(v)));
}

// GET /api/wallet/transactions?from&to&card&category&label&q&min&max&excluded=0|1|all&review=1&sort=date|amount&dir=asc|desc&page&pageSize
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const sp = req.nextUrl.searchParams;
    const sort = sp.get("sort") || "date";
    if (sort !== "date" && sort !== "amount") throw new TxnBadRequest("sort must be date or amount.");
    const dir = sp.get("dir") || "desc";
    if (dir !== "asc" && dir !== "desc") throw new TxnBadRequest("dir must be asc or desc.");
    const q = {
      filters: parseFilters(sp, "all"),
      sort: sort as "date" | "amount",
      dir: dir as "asc" | "desc",
      page: intParam(sp.get("page"), 1, 1, 100_000, "page"),
      pageSize: intParam(sp.get("pageSize"), 50, 1, 200, "pageSize"),
    };
    return NextResponse.json({ ok: true, ...(await listTransactions(auth.user.email, q)) });
  } catch (e) {
    return handleError(e, "load transactions");
  }
}
