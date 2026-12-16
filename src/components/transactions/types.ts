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

export type KeyVal = { key: string; spend: number; count: number; pct: number };

export type Analysis = {
  range?: { from: string; to: string };
  totals: {
    spend: number; refunds: number; net: number; txn_count: number; avg_per_month: number;
    est_rewards: number; realised_rate: number; missed: number; potential: number;
  };
  monthly: { month: string; spend: number; rewards_est: number }[];
  monthly_by_category: { month: string; [key: string]: number | string }[];
  by_category: KeyVal[];
  by_card: KeyVal[];
  by_label: KeyVal[];
  top_merchants: { merchant: string; spend: number; count: number; avg: number; last: string }[];
  recurring: { merchant: string; cadence: string; avg_amount: number; last: string; next_expected: string; annual_cost: number }[];
  cap_usage: { card: string; benefit?: string; label?: string; category?: string; used: number; cap: number; window?: string; period?: string }[];
  weekday: { day: string | number; spend: number; count?: number }[];
  size_buckets: { bucket: string; count: number; sum: number }[];
  anomalies: { kind: string; merchant: string; amount: number; date: string; note?: string; txn_id?: number; median?: number }[];
  fees_vs_rewards: { card: string; annual_fee: number; rewards_est: number; credits_used: number; verdict: string }[];
  review_queue: number;
};
