// Shared (client + server) types and constants for extra benefits and suggestions.
// No server-only imports: client components may import this file. Contract: docs/19.

export const EXTRA_KINDS = ["shopping_portal", "browser_extension", "activation", "category_boost", "perk", "other"] as const;
export type ExtraKind = (typeof EXTRA_KINDS)[number];

export const EXTRA_KIND_LABELS: Record<ExtraKind, string> = {
  shopping_portal: "Shopping portal",
  browser_extension: "Browser extension",
  activation: "Activation offer",
  category_boost: "Category boost",
  perk: "Perk",
  other: "Other",
};

export const EXTRA_REWARD_TYPES = ["cashback", "points", "miles"] as const;
export type ExtraRewardType = (typeof EXTRA_REWARD_TYPES)[number];

export const EXTRA_STATUSES = ["active", "removed"] as const;
export type ExtraStatus = (typeof EXTRA_STATUSES)[number];

/** `expiring` = 14 days or fewer left, `expired` = past `expires_on`. */
export type ExtraExpiryState = "active" | "expiring" | "expired";
/** Display badge: `reported` (>= 2 distinct open flags) wins over `verified`; otherwise verified/unverified. */
export type ExtraBadge = "verified" | "unverified" | "reported";

export const EXPIRING_DAYS = 14;
export const EXTRA_LIMITS = { title: 120, description: 600, message: 1000, url: 300, merchant: 80, steps: 600, bank: 80, proposed: 2000 } as const;

/** A signed-in user's own state for an extra. */
export type ExtraState = { activated: boolean; activated_on: string; hidden: boolean };

/** One row of GET /api/extras (and the admin list). Never carries reporter hashes or user ids. */
export type Extra = {
  id: number;
  /** set for a card-specific extra; null when the extra is bank-wide */
  card_id: number | null;
  /** set for a bank-wide extra ('' for a card-specific one) */
  bank: string;
  /** display helpers: catalog card name ('' when bank-wide) and the bank the extra applies to */
  card_name: string;
  card_bank: string;
  title: string;
  kind: ExtraKind;
  merchant: string;
  description: string;
  reward_rate: number;
  reward_type: ExtraRewardType;
  activation_required: number; // 0 | 1
  activation_steps: string;
  url: string;
  expires_on: string; // YYYY-MM-DD, always set
  status: ExtraStatus;
  verified: number; // 0 | 1
  source: "admin" | "community";
  created_at: string;
  updated_at: string;
  /** whole days from today (UTC) to expires_on; negative once expired */
  days_left: number;
  state: ExtraExpiryState;
  /** number of distinct people with an open wrong / expired / remove suggestion on it */
  flags: number;
  badge: ExtraBadge;
  /** present for a signed-in caller who has a state row for this extra */
  mine_state?: ExtraState;
  /** only with `mine=1`: ids of the caller's wallet cards (user_cards.id) this extra applies to */
  for_wallet_cards?: number[];
};

// ---------- suggestions ----------

export const SUGGESTION_TARGETS = ["extra", "benefit", "signup", "offer", "card", "other"] as const;
export type SuggestionTarget = (typeof SUGGESTION_TARGETS)[number];

export const SUGGESTION_KINDS = ["change", "wrong", "expired", "remove", "add", "other"] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

export const SUGGESTION_KIND_LABELS: Record<SuggestionKind, string> = {
  wrong: "Wrong info",
  expired: "Expired",
  remove: "Please remove",
  change: "Change",
  add: "Addition",
  other: "Other",
};

export const SUGGESTION_STATUSES = ["open", "accepted", "rejected", "applied"] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

/** Distinct open reporters per kind for one target. */
export type SuggestionCounts = Record<SuggestionKind, number>;

/** What the author of a suggestion gets back (no hash, no user id). */
export type MySuggestion = {
  id: number;
  target_type: SuggestionTarget;
  target_id: number | null;
  card_id: number | null;
  kind: SuggestionKind;
  message: string;
  /** JSON text or '' (see docs/19: only expires_on / title / description / reward_rate / url are accepted) */
  proposed: string;
  status: SuggestionStatus;
  created_at: string;
  /** token name when the suggestion came from an agent ('' otherwise) */
  via_agent?: string;
};

/** POST /api/suggestions response: `flags` = counts per kind, `flagged` = distinct people with any open suggestion on the target. */
export type SuggestionPostResult = { ok: true; suggestion: MySuggestion; flags: SuggestionCounts; flagged: number; created: boolean };
/** GET /api/suggestions response. */
export type SuggestionCountsResult = { ok: true; counts: SuggestionCounts; flagged: number; mine?: SuggestionKind[] };

/** One group in GET /api/admin/suggestions: all suggestions with the same (target_type, target_id, kind). */
export type AdminSuggestionGroup = {
  /** id to PATCH: the newest open suggestion of the group (or the newest one when none is open) */
  id: number;
  target_type: SuggestionTarget;
  target_id: number | null;
  card_id: number | null;
  kind: SuggestionKind;
  status: SuggestionStatus; // 'open' when any suggestion of the group is open
  reports: number;
  target_summary: string;
  target_exists: boolean;
  card_name: string;
  admin_note: string;
  first_at: string;
  last_at: string;
  messages: { id: number; message: string; proposed: string; status: SuggestionStatus; created_at: string; via_agent: string }[];
  /** name of the agent token behind the newest message that came from an agent ('' when none) */
  via_agent: string;
  /** newest `proposed` JSON of the group ('' when none) */
  proposed: string;
};
