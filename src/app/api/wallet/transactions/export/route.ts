import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { csvHeader, csvLine } from "@/lib/txn-export";
import { parseFilters, verifyFilters, whereSql } from "@/lib/txn-filters";
import { labelsForTxns } from "@/lib/txn-labels-store";
import { fail, handleError } from "@/lib/txn-http";
import { MAX_TXNS_PER_USER } from "@/lib/txn-store";

export const dynamic = "force-dynamic";
const PAGE = 2000;

// GET /api/wallet/transactions/export?format=csv&<same filters as the list>. Streams the CSV page by page (never more than 2000 rows in memory).
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const sp = req.nextUrl.searchParams;
    const format = sp.get("format") || "csv";
    if (format !== "csv") return fail(400, "format must be csv.");
    const email = auth.user.email;
    const f = await verifyFilters(email, parseFilters(sp, "all"));
    const w = whereSql(email, f);
    const db = getDb();
    const stamp = new Date().toISOString().slice(0, 10);
    const enc = new TextEncoder();
    let offset = 0;
    let started = false;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          if (!started) { started = true; controller.enqueue(enc.encode("﻿" + csvHeader())); return; }
          if (offset >= MAX_TXNS_PER_USER) { controller.close(); return; }
          const res = await db.execute({
            sql: `SELECT t.id, t.posted_on, t.merchant, t.amount, t.category, t.note, COALESCE(t.excluded,0) excluded, COALESCE(NULLIF(u.nickname,''), NULLIF(c.name,''), NULLIF(u.custom_name,''), 'Card') AS card_name
                  FROM card_transactions t LEFT JOIN user_cards u ON u.id=t.user_card_id LEFT JOIN cards c ON c.id=u.card_id
                  WHERE ${w.sql} ORDER BY t.posted_on DESC, t.id DESC LIMIT ? OFFSET ?`,
            args: [...w.args, PAGE, offset],
          });
          const rows = res.rows as unknown as Record<string, unknown>[];
          if (!rows.length) { controller.close(); return; }
          const labels = await labelsForTxns(email, rows.map((r) => Number(r.id)));
          let out = "";
          for (const r of rows) {
            out += csvLine({
              posted_on: String(r.posted_on), card_name: String(r.card_name ?? ""), merchant: String(r.merchant ?? ""), amount: Number(r.amount),
              category: String(r.category ?? ""), labels: (labels.get(Number(r.id)) ?? []).map((l) => l.name), note: String(r.note ?? ""), excluded: Number(r.excluded) ? 1 : 0,
            });
          }
          controller.enqueue(enc.encode(out));
          offset += rows.length;
          if (rows.length < PAGE) controller.close();
        } catch (e) {
          console.error("transactions export failed", e);
          controller.error(e);
        }
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="khagna-transactions-${stamp}.csv"`, "Cache-Control": "no-store" } });
  } catch (e) {
    return handleError(e, "export transactions");
  }
}
