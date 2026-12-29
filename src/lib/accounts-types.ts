// Card statements, bank accounts, their statements and transactions (docs/27). Client-safe: no server imports.
import type { HolderType } from "./wallet-types";

export const ACCOUNT_TYPES = [
  { id: "checking", label: "Checking" },
  { id: "savings", label: "Savings" },
  { id: "cd", label: "Certificate of deposit" },
  { id: "money_market", label: "Money market" },
  { id: "other", label: "Other" },
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number]["id"];
export const ACCOUNT_TYPE_IDS = ACCOUNT_TYPES.map((t) => t.id);

export const ACCOUNT_STATUSES = ["active", "frozen", "closed"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** How a bank transaction happened. */
export const ACCOUNT_TXN_KINDS = ["deposit", "withdrawal", "transfer", "payment", "debit_card", "check", "atm", "fee", "interest", "other"] as const;
export type AccountTxnKind = (typeof ACCOUNT_TXN_KINDS)[number];

/** The card spending categories plus the ones only a bank account has. */
export const ACCOUNT_CATEGORIES = ["grocery", "dining", "fuel", "travel", "online", "pharmacy", "shopping", "utilities", "transit", "entertainment", "income", "transfer", "housing", "fees", "other"] as const;
export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number];

export const STATEMENT_SOURCES = ["manual", "ai", "import", "csv", "ofx", "qif", "pdf", "agent", "restore"] as const;
export type StatementSource = (typeof STATEMENT_SOURCES)[number];

export const CARD_STATEMENT_NUMBERS = [
  "statement_balance", "minimum_payment", "previous_balance", "payments_credits", "purchases", "fees", "interest",
  "credit_limit", "available_credit", "purchase_apr", "cash_apr", "rewards_earned", "rewards_balance",
] as const;
export const ACCOUNT_STATEMENT_NUMBERS = ["opening_balance", "closing_balance", "deposits", "withdrawals", "fees", "interest_earned", "apy"] as const;

export type CardStatement = {
  id: number;
  user_card_id: number;
  period_start: string;
  period_end: string;
  due_date: string;
  source: string;
  notes: string;
  created_at: string;
  updated_at: string;
} & Record<(typeof CARD_STATEMENT_NUMBERS)[number], number | null>;

export type AccountStatement = {
  id: number;
  account_id: number;
  period_start: string;
  period_end: string;
  source: string;
  notes: string;
  created_at: string;
  updated_at: string;
} & Record<(typeof ACCOUNT_STATEMENT_NUMBERS)[number], number | null>;

export type BankAccount = {
  id: number;
  bank: string;
  name: string;
  type: AccountType;
  last4: string; // last four digits ONLY, never a full account or routing number
  holder_type: HolderType;
  apy: number | null;
  balance: number | null;
  balance_as_of: string;
  monthly_fee: number | null;
  min_balance: number | null;
  status: AccountStatus;
  notes: string;
  created_at: string;
  updated_at: string;
  statements_count: number;
  transactions_count: number;
};

export type AccountTransaction = {
  id: number;
  account_id: number;
  date: string;
  description: string;
  amount: number; // money in positive, money out negative
  category: string;
  kind: string;
  balance_after: number | null;
  dedupe_key: string;
  source: string;
  created_at: string;
};

export const MAX_ACCOUNTS = 50;
export const MAX_STATEMENTS = 600; // per card / account
export const MAX_ACCOUNT_TXN_ROWS = 500; // per request
export const MAX_ACCOUNT_TXNS_PER_USER = 50_000;
