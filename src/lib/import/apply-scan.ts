// Save a reviewed scan (docs/29) through the docs/27 store functions and the card-transaction importer.
// Existing cards / accounts are matched by bank + last four digits; nothing is guessed without them.
import { getDb } from "../db";
import { createAccount, insertAccountTransactions, listAccounts, updateAccount, upsertAccountStatement, upsertCardStatement } from "../accounts-store";
import { MAX_ACCOUNT_TXN_ROWS } from "../accounts-types";
import { redactAccountNumbers } from "../accounts-validate";
import { importRows } from "../txn-import";
import { TxnBadRequest } from "../txn-store";
import { ValidationError, parseUserCardFields } from "../wallet-validate";
import { listWalletCards } from "../wallet-server";
import { normalizeScan, type ScanAccount } from "../ai/scan";
import { bankHints } from "./detect";
import { createCustomCard } from "./upload";

export type ApplyResult = { index: number; ok: boolean; error?: string; type?: "card" | "account"; id?: number; created?: boolean; name?: string; added?: number; skipped?: number; statement?: boolean };

const sameBank = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/\b(bank|credit union|n\.a\.)\b/g, "").replace(/[^a-z0-9]+/g, "");
  const x = n(a), y = n(b);
  return !x || !y || x.includes(y) || y.includes(x);
};

/** The one record with these last four digits at this bank; null when none or several. */
export function matchByBankLast4<T extends { bank: string; last4: string }>(list: T[], a: { bank: string; last4: string }): T | null {
  if (!a.last4) return null;
  const hit = list.filter((x) => x.last4 === a.last4 && sameBank(x.bank, a.bank));
  return hit.length === 1 ? hit[0] : null;
}

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** Facts the wallet has no column for go into one "Scanned ..." line of the notes. */
function scanNote(a: ScanAccount, today: string): string {
  const facts = [
    a.available_credit !== null ? `available credit ${money(a.available_credit)}` : "",
    a.rewards_balance !== null ? `rewards balance ${a.rewards_balance.toLocaleString("en-US")}` : "",
    a.autopay ? `autopay ${a.autopay}` : "",
  ].filter(Boolean);
  return facts.length ? `Scanned ${today}: ${facts.join("; ")}` : "";
}

async function applyCard(email: string, a: ScanAccount, target: number | undefined, out: ApplyResult, today: string) {
  const cards = await listWalletCards(email);
  let card = target ? cards.find((c) => c.id === target) ?? null : target === 0 ? null : matchByBankLast4(cards, a);
  if (target && !card) throw new ValidationError("Card not found.");
  if (!card) {
    if (target !== 0 && !a.last4) throw new ValidationError("No card matches. Choose a card, or choose to add it as a new one.");
    const id = await createCustomCard(email, { bank: a.bank, name: a.name || `${a.bank} card ${a.last4}`.trim(), last4: a.last4 });
    card = (await listWalletCards(email)).find((c) => c.id === id)!;
    out.created = true;
  }
  out.type = "card";
  out.id = card.id;
  out.name = card.display_name;

  const fields: Record<string, unknown> = {};
  if (a.credit_limit !== null) fields.credit_limit = a.credit_limit;
  if (a.apr !== null) fields.apr = a.apr;
  if (a.due_day !== null) fields.due_day = a.due_day;
  if (a.statement_date) fields.statement_day = Number(a.statement_date.slice(8, 10));
  if (a.annual_fee !== null && a.annual_fee !== card.effective_fee) fields.annual_fee_override = a.annual_fee;
  const asOf = a.balance_as_of || today;
  if (a.balance !== null && (!card.balance_as_of || card.balance_as_of <= asOf)) {
    fields.balance = a.balance;
    fields.balance_as_of = asOf;
  }
  if (!card.last4 && a.last4) fields.last4 = a.last4;
  const note = scanNote(a, today);
  if (note) fields.notes = [...card.notes.split("\n").filter((l) => l && !l.startsWith("Scanned ")), note].join("\n").slice(0, 1000);
  if (Object.keys(fields).length) {
    const f = parseUserCardFields(fields, true);
    const keys = Object.keys(f);
    await getDb().execute({ sql: `UPDATE user_cards SET ${keys.map((k) => `${k}=?`).join(", ")}, updated_at=datetime('now') WHERE id=? AND user_email=?`, args: [...Object.values(f), card.id, email] });
  }
  if (a.statement_date) {
    await upsertCardStatement(email, card.id, {
      period_end: a.statement_date, due_date: a.due_date, statement_balance: a.statement_balance, minimum_payment: a.minimum_payment,
      credit_limit: a.credit_limit, available_credit: a.available_credit, purchase_apr: a.apr, rewards_balance: a.rewards_balance,
      source: "ai", update_card: false,
    });
    out.statement = true;
  }
  if (a.transactions.length) {
    const r = await importRows(
      email,
      a.transactions.map((t) => ({ posted_on: t.date, merchant: t.description, amount: t.amount, category_hint: t.category, excluded: t.kind === "payment" ? 1 : 0 })),
      { defaultCardId: card.id, ignoreCardField: true },
    );
    out.added = r.added;
    out.skipped = r.skipped;
  }
}

async function applyBank(email: string, a: ScanAccount, target: number | undefined, out: ApplyResult, today: string) {
  const accounts = await listAccounts(email);
  let acct = target ? accounts.find((x) => x.id === target) ?? null : target === 0 ? null : matchByBankLast4(accounts, a);
  if (target && !acct) throw new ValidationError("Account not found.");
  const asOf = a.balance_as_of || today;
  if (!acct) {
    if (target !== 0 && !a.last4) throw new ValidationError("No account matches. Choose an account, or choose to add it as a new one.");
    const id = await createAccount(email, {
      bank: a.bank || "My bank", name: a.name || `${a.account_type} ${a.last4}`.trim(), type: a.account_type, last4: a.last4,
      ...(a.balance !== null ? { balance: a.balance, balance_as_of: asOf } : {}), ...(a.apy !== null ? { apy: a.apy } : {}),
    });
    acct = (await listAccounts(email)).find((x) => x.id === id)!;
    out.created = true;
  } else {
    const fields: Record<string, unknown> = {};
    if (a.balance !== null && (!acct.balance_as_of || acct.balance_as_of <= asOf)) {
      fields.balance = a.balance;
      fields.balance_as_of = asOf;
    }
    if (a.apy !== null) fields.apy = a.apy;
    if (!acct.last4 && a.last4) fields.last4 = a.last4;
    if (Object.keys(fields).length) await updateAccount(email, acct.id, fields);
  }
  out.type = "account";
  out.id = acct.id;
  out.name = `${acct.bank} ${acct.name}`;
  if (a.statement_date && a.statement_balance !== null) {
    await upsertAccountStatement(email, acct.id, { period_end: a.statement_date, closing_balance: a.statement_balance, apy: a.apy, source: "ai", update_account: false });
    out.statement = true;
  }
  if (a.transactions.length) {
    const rows = a.transactions.map((t) => {
      const description = redactAccountNumbers(t.description);
      const h = bankHints(description, t.amount);
      return { date: t.date, description, amount: t.amount, category: t.category || h.category, kind: t.kind || h.kind };
    });
    const r = await insertAccountTransactions(email, acct.id, rows, { source: "ai", maxRows: Math.max(MAX_ACCOUNT_TXN_ROWS, rows.length) });
    out.added = r?.added ?? 0;
    out.skipped = r?.skipped ?? 0;
  }
}

/** `raw` = [{...ScanAccount, target_id?: number (0 = create new)}]. Each account succeeds or fails on its own. */
export async function applyScan(email: string, raw: unknown): Promise<ApplyResult[]> {
  if (!Array.isArray(raw) || !raw.length) throw new ValidationError("accounts must be a non-empty array.");
  if (raw.length > 20) throw new ValidationError("At most 20 accounts per request.");
  const today = new Date().toISOString().slice(0, 10);
  const results: ApplyResult[] = [];
  for (let i = 0; i < raw.length; i++) {
    const out: ApplyResult = { index: i, ok: true };
    results.push(out);
    try {
      const a = normalizeScan({ accounts: [raw[i]] }).scan.accounts[0];
      if (!a) throw new ValidationError("This entry is empty.");
      const t = (raw[i] as { target_id?: unknown }).target_id;
      const target = typeof t === "number" && Number.isSafeInteger(t) && t >= 0 ? t : undefined;
      if (a.type === "card") await applyCard(email, a, target, out, today);
      else await applyBank(email, a, target, out, today);
    } catch (e) {
      if (!(e instanceof ValidationError) && !(e instanceof TxnBadRequest)) throw e;
      out.ok = false;
      out.error = e.message;
    }
  }
  return results;
}
