// Shared types and limits for Transactions v2 (docs/23). Pure and client-safe (no Node APIs).

/** One normalised row as parsed from a file/paste or sent by an agent to POST /api/wallet/transactions/import. */
export type ImportRow = {
  posted_on: string; // YYYY-MM-DD
  merchant: string;
  amount: number; // purchases positive, refunds/payments negative
  category?: string;
  note?: string;
  labels?: string[];
  /** last4, nickname or display name of a wallet card; matched, never guessed */
  card?: string;
  external_id?: string;
};

/** One row the importer could not read: where it is in the file ("line 12", "transaction 3") and why. */
export type RowIssue = { at: string; reason: string };

export type TxnLabel = { id: number; name: string; color: string };

export type TxnRule = {
  id: number;
  pattern: string;
  match: "contains" | "exact";
  set_category: string; // "" = no change
  set_labels: number[]; // label ids
  set_excluded: number; // 0 | 1
  priority: number;
  created_at: string;
};

/** A transaction as returned by the wallet-wide list. */
export type TxnView = {
  id: number;
  user_card_id: number;
  card_name: string;
  last4: string;
  posted_on: string;
  merchant: string;
  amount: number;
  category: string;
  merchant_id: string;
  note: string;
  source: string;
  external_id: string;
  created_at: string;
  excluded: number; // 0 | 1
  reviewed: number; // 0 | 1
  labels: TxnLabel[];
};

export const MAX_LABELS_PER_USER = 50;
export const MAX_RULES_PER_USER = 200;
export const MAX_LABELS_PER_TXN = 10;
export const MAX_LABEL_NAME = 40;
export const MAX_RULE_PATTERN = 80;
export const MAX_BULK_IDS = 500;
export const MAX_ANALYSIS_ROWS = 20_000;
export const MAX_FILE_BYTES = 5_000_000;

/** True for a real calendar date YYYY-MM-DD between 1990 and 2100. */
export function isValidDate(s: unknown): s is string {
  if (typeof s !== "string" || s.length !== 10 || s[4] !== "-" || s[7] !== "-") return false;
  const y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Last 4 digits of an account number, or "" when it has fewer than 4 digits. Never keeps more than 4 digits. */
export function last4Digits(raw: string): string {
  const digits = String(raw ?? "").replace(/\D+/g, "");
  return digits.length >= 4 ? digits.slice(-4) : "";
}
