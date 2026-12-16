// Shapes of the Transactions v2 API (docs/23). Kept local and lenient so the UI keeps working if the
// server adds fields. Money is dollars; purchases are positive, refunds and payments negative.

export type LabelRef = { id: number; name: string; color: string };
export type LabelInfo = LabelRef & { usage: number };

export type TxRow = {
  id: number;
  user_card_id: number;
  card_name: string;
  posted_on: string;
  merchant: string;
  amount: number;
  category: string;
  note: string;
  excluded: number | boolean;
  reviewed?: number | boolean;
  labels: LabelRef[];
};

export type Rule = {
  id: number;
  pattern: string;
  match: "contains" | "exact";
  set_category: string;
  set_labels: number[] | string;
  set_excluded: number | boolean;
  priority: number;
};

export type Filters = {
  /** preset id, or "custom" when from/to are typed */
  range: "this_month" | "last_month" | "3m" | "12m" | "all" | "custom";
  from: string;
  to: string;
  card: string;
  category: string;
  label: string;
  q: string;
  min: string;
  max: string;
  review: boolean;
  excluded: "0" | "1" | "all";
};

export type CardLite = { id: number; display_name: string; last4: string; nickname: string; bank: string };

// The analysis response is typed by the server module (type-only import: nothing is bundled).
export type { Analysis, KeyedSpend, MonthlyByCategory, Recurring, CapUsage, Anomaly, FeeVsRewards, MerchantStat } from "@/lib/txn-analysis";
