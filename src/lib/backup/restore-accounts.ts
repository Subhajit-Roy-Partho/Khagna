// Restores the docs/27 part of a backup through the same routes the pages use. Adds what is missing and never
// overwrites: existing accounts are matched by bank, name, type and last4; existing statements by closing date;
// transactions by their stored dedupe key. Run it after the cards are restored.
import { ACCOUNT_STATEMENT_NUMBERS, CARD_STATEMENT_NUMBERS } from "../accounts-types";
import { chunk, type WalletExport } from "./bundle";

type Rec = Record<string, unknown>;
type Api = <T>(url: string, init?: { method?: string; body?: unknown }) => Promise<{ ok: true; data: T } | { ok: false; error: string }>;

const ACCOUNT_KEYS = ["bank", "name", "type", "last4", "holder_type", "apy", "balance", "balance_as_of", "monthly_fee", "min_balance", "status", "notes"];
const STATEMENT_TEXT = ["period_start", "period_end", "due_date", "source", "notes"];
const TXN_KEYS = ["date", "description", "amount", "category", "kind", "balance_after", "dedupe_key"];

const pick = (r: Rec, keys: readonly string[]): Rec => Object.fromEntries(keys.filter((k) => r[k] !== null && r[k] !== undefined && r[k] !== "").map((k) => [k, r[k]]));
const lc = (v: unknown) => String(v ?? "").trim().toLowerCase();
const accountKey = (a: Rec) => [a.bank, a.name, a.type, a.last4].map(lc).join("|");

export async function restoreAccounts(w: WalletExport, api: Api): Promise<string[]> {
  const call = async <T>(url: string, body?: unknown): Promise<T> => {
    const r = await api<T>(url, body === undefined ? undefined : { method: "POST", body });
    if (!r.ok) throw new Error(r.error);
    return r.data;
  };
  let added = 0, there = 0, statements = 0, txns = 0, unmatched = 0, failed = 0;

  async function addStatements(url: string, list: Rec[], numbers: readonly string[], flag: Rec) {
    if (!list.length) return;
    const have = new Set((await call<{ statements: Rec[] }>(url)).statements.map((s) => String(s.period_end)));
    for (const s of list) {
      if (have.has(String(s.period_end))) continue;
      const r = await api(url, { method: "POST", body: { ...pick(s, [...STATEMENT_TEXT, ...numbers]), ...flag } });
      if (r.ok) statements++;
      else failed++;
    }
  }

  if (w.card_statements.length) {
    const current = (await call<{ cards: Rec[] }>("/api/wallet")).cards;
    for (const old of w.cards) {
      const list = w.card_statements.filter((s) => Number(s.user_card_id) === Number(old.id));
      if (!list.length) continue;
      const byLast4 = old.last4 ? current.filter((c) => c.last4 === old.last4) : [];
      const byName = current.filter((c) => lc(c.display_name) === lc(old.display_name));
      const hit = byLast4.length === 1 ? byLast4[0] : byName.length === 1 ? byName[0] : null;
      if (!hit) { unmatched += list.length; continue; }
      await addStatements(`/api/wallet/${Number(hit.id)}/statements`, list, CARD_STATEMENT_NUMBERS, { update_card: false });
    }
  }

  if (w.accounts.length) {
    const pool = [...(await call<{ accounts: Rec[] }>("/api/wallet/accounts")).accounts];
    for (const old of w.accounts) {
      const i = pool.findIndex((a) => accountKey(a) === accountKey(old));
      let id: number;
      if (i >= 0) { id = Number(pool.splice(i, 1)[0].id); there++; }
      else { id = (await call<{ id: number }>("/api/wallet/accounts", pick(old, ACCOUNT_KEYS))).id; added++; }
      const mine = (list: Rec[]) => list.filter((x) => Number(x.account_id) === Number(old.id));
      await addStatements(`/api/wallet/accounts/${id}/statements`, mine(w.account_statements), ACCOUNT_STATEMENT_NUMBERS, { update_account: false });
      for (const part of chunk(mine(w.account_transactions), 500)) {
        const r = await call<{ added: number }>(`/api/wallet/accounts/${id}/transactions`, { transactions: part.map((t) => pick(t, TXN_KEYS)), source: "restore" });
        txns += r.added;
      }
    }
  }
  return [
    `Bank accounts: ${added} added, ${there} already there; ${txns} transactions added.`,
    `Statements: ${statements} added${unmatched ? `, ${unmatched} not matched to a card in your wallet` : ""}${failed ? `, ${failed} could not be restored` : ""}.`,
  ];
}
