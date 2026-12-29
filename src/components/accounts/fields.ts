// Form field lists for the statement and bank-account dialogs.
import { ACCOUNT_CATEGORIES, ACCOUNT_STATUSES, ACCOUNT_TXN_KINDS, ACCOUNT_TYPES } from "@/lib/accounts-types";
import { HOLDER_TYPES } from "@/lib/wallet-types";
import type { FieldDef } from "./FormSheet";

export const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).replace(/_/g, " ") : "");
const opts = (ids: readonly string[]) => ids.map((id) => ({ id, label: cap(id) }));
const num = (key: string, label: string, hint?: string): FieldDef => ({ key, label, type: "number", hint });
const date = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "date", ...extra });
const notes: FieldDef = { key: "notes", label: "Notes", type: "textarea" };

export const ACCOUNT_FIELDS: FieldDef[] = [
  { key: "bank", label: "Bank", required: true, maxLength: 80 },
  { key: "name", label: "Account name", required: true, maxLength: 80 },
  { key: "type", label: "Type", type: "select", options: ACCOUNT_TYPES },
  { key: "last4", label: "Last 4 digits", maxLength: 4, hint: "Never the full account or routing number." },
  { key: "holder_type", label: "Your role", type: "select", options: HOLDER_TYPES },
  { key: "status", label: "Status", type: "select", options: opts(ACCOUNT_STATUSES) },
  num("balance", "Balance ($)"),
  date("balance_as_of", "Balance as of"),
  num("apy", "APY (%)"),
  num("monthly_fee", "Monthly fee ($)"),
  num("min_balance", "Minimum balance ($)"),
  notes,
];

export const ACCOUNT_STATEMENT_FIELDS: FieldDef[] = [
  date("period_start", "Period start"),
  date("period_end", "Period end", { required: true }),
  num("opening_balance", "Opening balance ($)"),
  num("closing_balance", "Closing balance ($)"),
  num("deposits", "Deposits ($)"),
  num("withdrawals", "Withdrawals ($)"),
  num("fees", "Fees ($)"),
  num("interest_earned", "Interest earned ($)"),
  num("apy", "APY (%)"),
  notes,
];

export const CARD_STATEMENT_FIELDS: FieldDef[] = [
  date("period_start", "Period start"),
  date("period_end", "Closing date", { required: true }),
  date("due_date", "Payment due date"),
  num("statement_balance", "Statement balance ($)"),
  num("minimum_payment", "Minimum payment ($)"),
  num("previous_balance", "Previous balance ($)"),
  num("payments_credits", "Payments and credits ($)"),
  num("purchases", "Purchases ($)"),
  num("fees", "Fees ($)"),
  num("interest", "Interest charged ($)"),
  num("credit_limit", "Credit limit ($)"),
  num("available_credit", "Available credit ($)"),
  num("purchase_apr", "Purchase APR (%)"),
  num("cash_apr", "Cash advance APR (%)"),
  num("rewards_earned", "Rewards earned"),
  num("rewards_balance", "Rewards balance"),
  notes,
];

export const TXN_FIELDS: FieldDef[] = [
  date("date", "Date", { required: true }),
  { key: "direction", label: "Direction", type: "select", options: [{ id: "out", label: "Money out" }, { id: "in", label: "Money in" }] },
  { key: "amount", label: "Amount ($)", type: "number", required: true },
  { key: "description", label: "Description", required: true, maxLength: 200 },
  { key: "category", label: "Category", type: "select", options: [{ id: "", label: "Automatic" }, ...opts(ACCOUNT_CATEGORIES)] },
  { key: "kind", label: "Kind", type: "select", options: [{ id: "", label: "Automatic" }, ...opts(ACCOUNT_TXN_KINDS)] },
  num("balance_after", "Balance after ($)"),
];
