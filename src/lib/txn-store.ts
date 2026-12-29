// Validation and atomic, de-duplicated insertion of card transactions.
// Row validation shared by POST /api/wallet/[id]/transactions (one card) and the wallet-wide import (txn-import.ts).
import { categorizeMerchant } from "./txn-categorize";
import { CATEGORY_IDS } from "./wallet-types";
import { isValidDate } from "./txn-types";
import { redactCardNumbers } from "./wallet-validate";

export const MAX_ROWS = 1000;
export const MAX_TXNS_PER_USER = 50_000;

export class TxnBadRequest extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function validDate(s: unknown): s is string {
  return isValidDate(s);
}

export type Parsed = { posted_on: string; merchant: string; amount: number; category: string; merchant_id: string; note: string; external_id: string };
/** A validated row before categorisation: `category` is "" when none was given. */
export type ParsedRaw = { posted_on: string; merchant: string; amount: number; category: string; note: string; external_id: string };

export const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Strict validation of one incoming row. Throws TxnBadRequest("Row N: ...") on the first problem. */
export function parseRowRaw(raw: unknown, i: number): ParsedRaw {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TxnBadRequest(`Row ${i + 1}: not an object.`);
  const r = raw as Record<string, unknown>;
  if (!validDate(r.posted_on)) throw new TxnBadRequest(`Row ${i + 1}: posted_on must be a real date (YYYY-MM-DD).`);
  if (typeof r.merchant !== "string" || !r.merchant.trim()) throw new TxnBadRequest(`Row ${i + 1}: merchant is required.`);
  const merchant = redactCardNumbers(r.merchant.replace(/\s+/g, " ").trim());
  if (merchant.length > 200) throw new TxnBadRequest(`Row ${i + 1}: merchant is longer than 200 characters.`);
  const amt = typeof r.amount === "number" ? r.amount : NaN;
  if (!Number.isFinite(amt) || Math.abs(amt) >= 10_000_000 || amt === 0) throw new TxnBadRequest(`Row ${i + 1}: amount must be a non-zero number below 10,000,000.`);
  const amount = Math.round(amt * 100) / 100;
  if (amount === 0) throw new TxnBadRequest(`Row ${i + 1}: amount rounds to zero.`);
  let note = "";
  if (r.note !== undefined && r.note !== null) {
    if (typeof r.note !== "string" || r.note.length > 200) throw new TxnBadRequest(`Row ${i + 1}: note must be a string of at most 200 characters.`);
    note = redactCardNumbers(r.note.trim());
  }
  let external_id = "";
  if (r.external_id !== undefined && r.external_id !== null && r.external_id !== "") {
    if (typeof r.external_id !== "string" || r.external_id.length > 100) throw new TxnBadRequest(`Row ${i + 1}: external_id must be a string of at most 100 characters.`);
    external_id = r.external_id;
  }
  let category = "";
  if (r.category !== undefined && r.category !== null && r.category !== "") {
    if (typeof r.category !== "string" || !(CATEGORY_IDS as readonly string[]).includes(r.category)) throw new TxnBadRequest(`Row ${i + 1}: unknown category.`);
    category = r.category;
  }
  return { posted_on: r.posted_on, merchant, amount, category, note, external_id };
}

/** merchant_id to store for `merchant` under `category`: the matched merchant only when it agrees with the category. */
export function merchantIdFor(merchant: string, category: string): string {
  const g = categorizeMerchant(merchant);
  return g.category === category ? g.merchant_id : "";
}

/**
 * Final category and merchant_id of an incoming row.
 * Order: an explicit category (including "other") is final; else a rule's category; else auto-detection from the merchant text.
 * Auto-detection runs only when no category was sent.
 */
export function resolveCategory(merchant: string, explicit: string, ruleCategory: string): { category: string; merchant_id: string } {
  const guess = categorizeMerchant(merchant);
  if (explicit) return { category: explicit, merchant_id: guess.category === explicit ? guess.merchant_id : "" };
  if (ruleCategory) return { category: ruleCategory, merchant_id: guess.category === ruleCategory ? guess.merchant_id : "" };
  return { category: guess.category, merchant_id: guess.merchant_id };
}

/** Back-compatible single-row parser (no rules): validation plus auto-categorisation. */
export function parseRow(raw: unknown, i: number): Parsed {
  const p = parseRowRaw(raw, i);
  const c = resolveCategory(p.merchant, p.category, "");
  return { ...p, category: c.category, merchant_id: c.merchant_id };
}
