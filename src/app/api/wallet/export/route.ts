import { NextRequest } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { listWalletCards } from "@/lib/wallet-server";
import { errorResponse } from "@/lib/wallet-validate";
import { buildWalletExportDoc, dumpWalletYaml } from "@/lib/wallet-import";
import { listLabels } from "@/lib/txn-labels-store";
import { listRules } from "@/lib/txn-rules-store";
import { MAX_TXNS_PER_USER } from "@/lib/txn-store";

export const dynamic = "force-dynamic";

const csvCell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// GET /api/wallet/export?format=json|csv|yaml : everything Khagna stores about the caller's wallet.
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    await initDb();
    const db = getDb();
    const email = auth.user.email;
    const cards = await listWalletCards(email);
    const stamp = new Date().toISOString().slice(0, 10);
    if (req.nextUrl.searchParams.get("format") === "csv") {
      const head = ["name", "bank", "nickname", "last4", "holder_type", "primary_holder", "annual_fee_effective", "status", "opened_on", "credit_limit", "statement_day", "due_day", "balance", "balance_as_of", "notes", "card_kind", "is_business", "virtual_card", "mobile_wallets", "apr", "promo_apr", "promo_apr_ends", "autopay", "foreign_fee_pct", "closed_on", "annual_fee_day"];
      const lines = [head.join(",")].concat(
        cards.map((c) => [c.display_name, c.bank, c.nickname, c.last4, c.holder_type, c.primary_holder, c.effective_fee, c.status, c.opened_on, c.credit_limit, c.statement_day, c.due_day, c.balance, c.balance_as_of, c.notes, c.card_kind, c.is_business, c.virtual_card, c.mobile_wallets, c.apr, c.promo_apr, c.promo_apr_ends, c.autopay, c.foreign_fee_pct, c.closed_on, c.annual_fee_day].map(csvCell).join(","))
      );
      return new Response(lines.join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="khagna-wallet-${stamp}.csv"` } });
    }
    if (req.nextUrl.searchParams.get("format") === "yaml") {
      // the same format the Import sheet reads, so the file can be edited and re-imported
      const doc = await buildWalletExportDoc(email);
      return new Response(dumpWalletYaml(doc), { headers: { "Content-Type": "text/yaml; charset=utf-8", "Content-Disposition": `attachment; filename="khagna-wallet-${stamp}.yaml"` } });
    }
    const ids = cards.map((c) => c.id);
    const ph = ids.map(() => "?").join(",") || "NULL";
    const offers = ids.length ? (await db.execute({ sql: `SELECT * FROM user_card_offers WHERE user_card_id IN (${ph})`, args: ids })).rows : [];
    // same ceiling as the per-user storage limit (50,000 rows); each row carries its label names (docs/23)
    const txnRows = (await db.execute({ sql: "SELECT * FROM card_transactions WHERE user_email=? ORDER BY posted_on DESC, id DESC LIMIT ?", args: [email, MAX_TXNS_PER_USER] })).rows as unknown as Record<string, unknown>[];
    const linkRows = (await db.execute({
      sql: "SELECT k.txn_id, b.name FROM txn_label_links k JOIN txn_labels b ON b.id=k.label_id WHERE b.user_email=? ORDER BY b.name COLLATE NOCASE",
      args: [email],
    })).rows as unknown as { txn_id: number; name: string }[];
    const byTxn = new Map<number, string[]>();
    for (const l of linkRows) { const a = byTxn.get(Number(l.txn_id)) ?? []; a.push(String(l.name)); byTxn.set(Number(l.txn_id), a); }
    const txns = txnRows.map((t) => ({ ...t, labels: byTxn.get(Number(t.id)) ?? [] }));
    const labels = await listLabels(email);
    const rules = await listRules(email);
    return new Response(JSON.stringify({ exported_at: new Date().toISOString(), cards, offers, transactions: txns, labels, rules }, null, 2), {
      headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="khagna-wallet-${stamp}.json"` },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
