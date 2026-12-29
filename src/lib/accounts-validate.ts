// Input validation for card statements and bank accounts (docs/27). Pure: throws ValidationError (-> HTTP 400).
// Privacy rule: no full card, account or routing number is ever stored. Short fields REJECT long digit runs;
// bulk transaction text REDACTS them to ****last4 so one reference number does not fail a whole statement.
import {
  ACCOUNT_CATEGORIES, ACCOUNT_STATEMENT_NUMBERS, ACCOUNT_STATUSES, ACCOUNT_TXN_KINDS, ACCOUNT_TYPE_IDS, CARD_STATEMENT_NUMBERS, STATEMENT_SOURCES,
} from "./accounts-types";
import { categorizeMerchant } from "./txn-categorize";
import { isValidDate } from "./txn-types";
import { HOLDER_TYPES } from "./wallet-types";
import { ValidationError, last4, noCardNumber, nullableNum, oneOf, redactCardNumbers, requiredStr, str } from "./wallet-validate";

const bad = (m: string): never => {
  throw new ValidationError(m);
};

const ISO_DATES = /\b\d{4}-\d{2}-\d{2}\b/g;
/** 7 or more digits, optionally grouped by spaces or dashes: too long to be anything but an account-like number here. */
const LONG_RUN = /\d(?:[ -]?\d){6,}/;
const LONG_RUN_ALL = /\d(?:[ -]?\d){6,}/g;

/** Short free text: refuse card-like and account-like numbers. */
export function noAccountNumber(s: string, label: string): string {
  noCardNumber(s, label);
  if (LONG_RUN.test(s.replace(ISO_DATES, " "))) bad(`${label} looks like it contains an account, routing or card number. Only enter the last 4 digits.`);
  return s;
}

/** Bulk statement text: every long digit run becomes ****last4 (ISO dates are kept). */
export function redactAccountNumbers(s: string): string {
  const kept: string[] = [];
  const masked = redactCardNumbers(s).replace(ISO_DATES, (d) => `\u0000${String.fromCharCode(65 + kept.push(d) - 1)}\u0000`);
  return masked
    .replace(LONG_RUN_ALL, (run) => `****${run.replace(/\D/g, "").slice(-4)}`)
    .replace(/\u0000(.)\u0000/g, (_, c: string) => kept[c.charCodeAt(0) - 65]);
}

const FORBIDDEN_KEYS = ["account_number", "routing_number", "card_number", "iban", "cvv", "pin", "ssn"];
function refuseSecrets(b: Record<string, unknown>) {
  for (const k of FORBIDDEN_KEYS) if (b[k] !== undefined) bad(`Never send "${k}". Khagna stores the last 4 digits only.`);
}

const MONEY = 100_000_000;
const RATE_FIELDS = new Set(["apy", "purchase_apr", "cash_apr"]);
const numberField = (v: unknown, key: string) =>
  RATE_FIELDS.has(key) ? nullableNum(v, key, 0, 100) : nullableNum(v, key, key.startsWith("rewards_") ? -1e12 : -MONEY, key.startsWith("rewards_") ? 1e12 : MONEY);

export function realDate(v: unknown, label: string, required = false): string {
  const s = str(v, 20);
  if (!s) return required ? bad(`${label} is required (YYYY-MM-DD).`) : "";
  if (!isValidDate(s)) bad(`${label} must be a real date (YYYY-MM-DD).`);
  return s;
}

const isFlag = (v: unknown) => v === true || v === 1 || v === "1" || v === "true";
const notFalse = (v: unknown) => !(v === false || v === 0 || v === "0" || v === "false");

export type AccountFields = Record<string, string | number | null>;

/** Columns of bank_accounts a client may set. `partial` = PATCH (only keys present). */
export function parseBankAccount(b: Record<string, unknown>, partial: boolean): AccountFields {
  refuseSecrets(b);
  const out: AccountFields = {};
  const take = (k: string, f: () => string | number | null) => {
    if (!partial || b[k] !== undefined) out[k] = f();
  };
  take("bank", () => noAccountNumber(requiredStr(b.bank, "Bank", 80), "Bank"));
  take("name", () => noAccountNumber(requiredStr(b.name, "Account name", 80), "Account name"));
  take("type", () => oneOf(b.type ?? "checking", ACCOUNT_TYPE_IDS, "Type"));
  take("last4", () => last4(b.last4));
  take("holder_type", () => oneOf(b.holder_type ?? "primary", HOLDER_TYPES.map((h) => h.id), "Holder type"));
  take("apy", () => nullableNum(b.apy, "APY", 0, 100));
  take("balance", () => nullableNum(b.balance, "Balance", -MONEY, MONEY));
  take("balance_as_of", () => realDate(b.balance_as_of, "Balance date"));
  take("monthly_fee", () => nullableNum(b.monthly_fee, "Monthly fee", 0, 10_000));
  take("min_balance", () => nullableNum(b.min_balance, "Minimum balance", 0, MONEY));
  take("status", () => oneOf(b.status ?? "active", ACCOUNT_STATUSES, "Status"));
  take("notes", () => noAccountNumber(str(b.notes, 1000), "Notes"));
  return out;
}

export type StatementInput = {
  period_start: string;
  period_end: string;
  due_date: string;
  source: string;
  notes: string;
  numbers: Record<string, number | null>;
  /** overwrite every field on an existing statement, clearing the omitted ones */
  replace: boolean;
  /** also refresh the current values of the card / account when this is its latest statement */
  updateParent: boolean;
};

function parseStatement(b: Record<string, unknown>, keys: readonly string[], parentFlag: string): StatementInput {
  refuseSecrets(b);
  const period_end = realDate(b.period_end, "period_end", true);
  const period_start = realDate(b.period_start, "period_start");
  if (period_start && period_start > period_end) bad("period_start is after period_end.");
  const numbers: Record<string, number | null> = {};
  for (const k of keys) numbers[k] = numberField(b[k], k);
  return {
    period_start,
    period_end,
    due_date: realDate(b.due_date, "due_date"),
    source: b.source === undefined || b.source === "" ? "manual" : oneOf(b.source, STATEMENT_SOURCES, "source"),
    notes: noAccountNumber(str(b.notes, 1000), "Notes"),
    numbers,
    replace: isFlag(b.replace),
    updateParent: notFalse(b[parentFlag]),
  };
}

export const parseCardStatement = (b: Record<string, unknown>) => parseStatement(b, CARD_STATEMENT_NUMBERS, "update_card");
export const parseAccountStatement = (b: Record<string, unknown>) => parseStatement(b, ACCOUNT_STATEMENT_NUMBERS, "update_account");

export type AccountTxnInput = {
  date: string;
  description: string;
  amount: number;
  category: string;
  kind: string;
  balance_after: number | null;
  external_id: string;
  dedupe_key: string;
};

const DEDUPE_KEY = /^[hxm]:[0-9a-f]{32,40}$/;

/** Strict validation of one bank transaction. */
export function parseAccountTxn(raw: unknown, i: number): AccountTxnInput {
  const row = `Row ${i + 1}`;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad(`${row}: not an object.`);
  const r = raw as Record<string, unknown>;
  refuseSecrets(r);
  const date = realDate(r.date, `${row}: date`, true);
  if (typeof r.description !== "string" || !r.description.trim()) bad(`${row}: description is required.`);
  const description = redactAccountNumbers(String(r.description).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim());
  if (description.length > 200) bad(`${row}: description is longer than 200 characters.`);
  if (typeof r.amount !== "number" || !Number.isFinite(r.amount) || Math.abs(r.amount) >= MONEY) bad(`${row}: amount must be a number (money in positive, money out negative).`);
  const amount = Math.round((r.amount as number) * 100) / 100;
  if (amount === 0) bad(`${row}: amount must not be zero.`);
  let category: string;
  if (r.category === undefined || r.category === null || r.category === "") {
    const guess = amount < 0 ? categorizeMerchant(description).category : "other";
    category = (ACCOUNT_CATEGORIES as readonly string[]).includes(guess) ? guess : "other";
  } else category = oneOf(r.category, ACCOUNT_CATEGORIES, `${row}: category`);
  const kind = r.kind === undefined || r.kind === null || r.kind === "" ? (amount > 0 ? "deposit" : "withdrawal") : oneOf(r.kind, ACCOUNT_TXN_KINDS, `${row}: kind`);
  const external = r.external_id === undefined || r.external_id === null ? "" : String(r.external_id);
  if (external.length > 100) bad(`${row}: external_id is longer than 100 characters.`);
  const key = typeof r.dedupe_key === "string" && DEDUPE_KEY.test(r.dedupe_key) ? r.dedupe_key : "";
  return { date, description, amount, category, kind, balance_after: nullableNum(r.balance_after, `${row}: balance_after`, -MONEY, MONEY), external_id: external, dedupe_key: key };
}
