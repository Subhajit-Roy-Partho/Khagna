// Shared (client + server) types and constants for the wallet. No imports from
// server-only modules so client components can use this file.
import type { BenefitRow, CardRow } from "./card-match";
import type { AutopayMode, CardKind } from "./card-fields";

export type HolderType = "primary" | "authorized_user" | "joint_holder" | "additional_card" | "employee";

export const HOLDER_TYPES: { id: HolderType; label: string; help: string }[] = [
  { id: "primary", label: "Primary cardholder", help: "The account is in your name and you are responsible for the balance." },
  { id: "authorized_user", label: "Authorized user", help: "Someone else owns the account and added you. Often $0 or a reduced fee." },
  { id: "additional_card", label: "Additional card member", help: "An extra card on another person's account (for example an Amex additional card)." },
  { id: "joint_holder", label: "Joint account holder", help: "You and another person are both responsible for the account." },
  { id: "employee", label: "Employee card", help: "A business card issued to you on your employer's account." },
];

export type CardStatus = "active" | "closed" | "frozen";

/** One row of `user_cards`. */
export type UserCard = {
  id: number;
  card_id: number | null; // catalog card, null for a fully custom card
  custom_name: string;
  custom_bank: string;
  custom_fee: number;
  nickname: string;
  last4: string; // last four digits ONLY. Never store a full card number or CVV.
  holder_type: HolderType;
  primary_holder: string; // who owns the account when you are not the primary
  annual_fee_override: number | null; // null = use catalog fee; 0 = no charge for you
  fee_month: number | null; // 1-12 month the annual fee posts
  opened_on: string; // YYYY-MM-DD or ""
  credit_limit: number | null;
  statement_day: number | null; // 1-31
  due_day: number | null; // 1-31
  balance: number | null;
  balance_as_of: string;
  status: CardStatus;
  notes: string;
  /** the holder's own sign-up bonus tracking (all optional) */
  bonus_text: string;
  bonus_reward: string;
  bonus_target_spend: number | null;
  bonus_deadline: string; // YYYY-MM-DD; the server never leaves it blank while a bonus exists
  /** true when the server filled bonus_deadline with a guess (the holder never picked a date) */
  bonus_deadline_assumed: boolean;
  bonus_spent: number | null; // manual override; null = computed from transactions since opened_on
  bonus_done: number; // 0 | 1
  /** 1 = the holder decided not to pursue the sign-up bonus: hidden from highlights and deadlines */
  bonus_skipped: number; // 0 | 1
  /** card kind and terms (src/lib/card-fields.ts); all optional */
  card_kind: CardKind;
  is_business: number; // 0 | 1
  virtual_card: number; // 0 | 1
  mobile_wallets: string; // comma list of MOBILE_WALLETS ids, "" = none
  apr: number | null; // purchase APR, percent 0..100
  promo_apr: number | null; // promotional APR, percent 0..100
  promo_apr_ends: string; // YYYY-MM-DD or ""
  autopay: AutopayMode;
  foreign_fee_pct: number | null; // 0..10
  closed_on: string; // YYYY-MM-DD or "", never before opened_on
  annual_fee_day: number | null; // 1..31, day within fee_month (clamped to the month length)
  created_at: string;
  updated_at: string;
};

export type UserBenefit = {
  id: number;
  user_card_id: number;
  category: string;
  merchant_place: string;
  reward_rate: number;
  reward_type: string;
  cap: string;
  description: string;
  kind: "choice" | "custom";
  choice_key: string; // which option slot generated it ("" for custom)
  valid_from: string;
  valid_to: string;
};

export type OfferKind = "credit" | "offer" | "perk";
export type OfferCadence = "once" | "monthly" | "quarterly" | "semiannual" | "annual";

export type UserOffer = {
  id: number;
  user_card_id: number;
  title: string;
  kind: OfferKind;
  amount: number;
  cadence: OfferCadence;
  expires_on: string;
  used: number; // 0 | 1
  used_on: string;
  notes: string;
  /** merchant the offer applies to (free text, e.g. "Target"); '' for card-wide credits */
  merchant: string;
  activation_required: number; // 0 | 1
  activated: number; // 0 | 1
  activated_on: string;
  /** manual | import | community */
  source: string;
  /** 1 = the offer terms may be submitted to the shared community list (no identity attached) */
  share: number;
  community_id: number | null;
  created_at: string;
};

export type Txn = {
  id: number;
  user_card_id: number;
  posted_on: string; // YYYY-MM-DD
  merchant: string;
  amount: number; // purchases positive, refunds/payments negative
  category: string; // grocery | dining | fuel | travel | online | pharmacy | other
  merchant_id: string; // matched MERCHANTS id or ""
  note: string;
  source: "manual" | "csv" | "plaid";
  external_id: string;
  created_at: string;
  /** 1 = ignored in analysis (docs/23) */
  excluded?: number;
  /** 1 = the user confirmed the category */
  reviewed?: number;
};

/** What GET /api/wallet returns for each owned card. */
export type WalletCard = UserCard & {
  /** display name: nickname || catalog name || custom name */
  display_name: string;
  bank: string;
  /** effective annual fee for this holder */
  effective_fee: number;
  /** catalog row when card_id is set */
  card: CardRow | null;
  /** catalog benefits (empty for a custom card) */
  benefits: BenefitRow[];
  user_benefits: UserBenefit[];
  open_offers: number;
  /** progress of the sign-up bonus, null when none is tracked */
  bonus: import("./signup-bonus").BonusProgress | null;
  /** live / announced bonus-category cycle of this catalog card, null when none is on file (docs/24) */
  cycle: WalletCycleInfo | null;
};

/** The cycle that is live today and the next one already announced, plus this holder's activation marks. */
export type WalletCycleInfo = {
  current: import("./cycles").CardCycle | null;
  next: import("./cycles").CardCycle | null;
  /** date the holder marked the current / next cycle activated, "" when not */
  current_activated: string;
  next_activated: string;
};

export type WalletSummary = {
  cards: number;
  active: number;
  annual_fees: number;
  balance: number;
  open_offers: number;
  open_offer_value: number;
};

export type UserRole = "user" | "admin";

export const CATEGORY_IDS = ["grocery", "dining", "fuel", "travel", "online", "pharmacy", "shopping", "utilities", "transit", "entertainment", "other"] as const;
export const PLACE_IDS = [
  "any", "supermarkets", "grocery", "wholesale", "online", "airlines", "target", "whole foods", "kroger",
  "streaming", "fastfood", "home", "department", "electronics", "clothing", "sporting", "furniture", "phone",
] as const;
