// Card kind, autopay, mobile-wallet vocabulary and the rules that depend on them. Shared by the client
// (CardDetailsForm, overview) and the server (validation, deadlines). No server imports.

export const CARD_KINDS = ["credit", "charge", "debit", "prepaid", "secured", "store"] as const;
export type CardKind = (typeof CARD_KINDS)[number];

export const CARD_KIND_LABELS: Record<CardKind, string> = {
  credit: "Credit card",
  charge: "Charge card (no preset limit)",
  debit: "Debit card",
  prepaid: "Prepaid card",
  secured: "Secured card",
  store: "Store card",
};

export const AUTOPAY_MODES = ["none", "minimum", "statement", "full"] as const;
export type AutopayMode = (typeof AUTOPAY_MODES)[number];

export const AUTOPAY_LABELS: Record<AutopayMode, string> = {
  none: "Off",
  minimum: "Minimum payment",
  statement: "Statement balance",
  full: "Full balance",
};

export const MOBILE_WALLETS = ["apple", "google", "samsung", "paypal"] as const;
export type MobileWallet = (typeof MOBILE_WALLETS)[number];

export const MOBILE_WALLET_LABELS: Record<MobileWallet, string> = {
  apple: "Apple Pay",
  google: "Google Pay",
  samsung: "Samsung Pay",
  paypal: "PayPal",
};

/** Utilisation warning thresholds, in percent of the credit limit. */
export const UTIL_WATCH_PCT = 30;
export const UTIL_HIGH_PCT = 90;

/** Debit and prepaid cards spend the holder's own money: no statement, due date, limit, APR or autopay. */
export function drawsOwnFunds(kind: string | null | undefined): boolean {
  return kind === "debit" || kind === "prepaid";
}

/** Autopay that pays the statement or full balance: its due-date reminder is only a funds check. */
export function autopayPaysStatement(autopay: string | null | undefined): boolean {
  return autopay === "statement" || autopay === "full";
}

export type Utilisation = { pct: number; level: "ok" | "watch" | "high"; warning: string | null };

/**
 * balance / credit limit, in percent (0 when the balance is negative). Null when there is nothing to measure:
 * debit and prepaid cards, a card with no balance, or no preset limit (charge cards).
 */
export function utilisation(c: { card_kind?: string | null; balance: number | null; credit_limit: number | null }): Utilisation | null {
  if (drawsOwnFunds(c.card_kind)) return null;
  if (c.balance === null || c.credit_limit === null || !(c.credit_limit > 0)) return null;
  const pct = Math.max(0, (c.balance / c.credit_limit) * 100);
  if (pct >= UTIL_HIGH_PCT) {
    return { pct, level: "high", warning: `Utilisation is above ${UTIL_HIGH_PCT}% of the limit. High use can lower your credit score; pay down before the statement closes.` };
  }
  if (pct >= UTIL_WATCH_PCT) {
    return { pct, level: "watch", warning: `Utilisation is above ${UTIL_WATCH_PCT}% of the limit. Paying down the balance before the statement closes usually helps.` };
  }
  return { pct, level: "ok", warning: null };
}
