// Input validation for wallet routes. Throws ValidationError (-> HTTP 400).
import { CATEGORY_IDS, PLACE_IDS, HOLDER_TYPES } from "./wallet-types";
import { isRealDate } from "./deadlines";
import { AUTOPAY_MODES, CARD_KINDS, MOBILE_WALLETS } from "./card-fields";

export class ValidationError extends Error {}

const bad = (m: string): never => {
  throw new ValidationError(m);
};

export function str(v: unknown, max = 200): string {
  return String(v ?? "").trim().slice(0, max);
}

export function requiredStr(v: unknown, label: string, max = 200): string {
  const s = str(v, max);
  if (!s) bad(`${label} is required.`);
  return s;
}

export function num(v: unknown, label: string, min: number, max: number): number {
  const n = Number(v);
  if (v === "" || v === null || v === undefined || !Number.isFinite(n)) return bad(`${label} must be a number.`);
  if (n < min || n > max) return bad(`${label} must be between ${min} and ${max}.`);
  return n;
}

export function nullableNum(v: unknown, label: string, min: number, max: number): number | null {
  if (v === null || v === "" || v === undefined) return null;
  return num(v, label, min, max);
}

export function nullableInt(v: unknown, label: string, min: number, max: number): number | null {
  const n = nullableNum(v, label, min, max);
  return n === null ? null : Math.round(n);
}

/** YYYY-MM-DD, and a real day: 2027-02-30 is rejected (same rule as the import path). Not truncated: "2027-02-300" is an error. */
export function dateStr(v: unknown, label: string): string {
  const s = str(v, 64);
  if (!s) return "";
  if (!isRealDate(s)) bad(`${label} must be a real calendar date (YYYY-MM-DD).`);
  return s;
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[], label: string): T {
  const s = String(v ?? "");
  if (!(allowed as readonly string[]).includes(s)) bad(`${label} must be one of: ${allowed.join(", ")}.`);
  return s as T;
}

const PAN_LIKE = /(?:\d[ -]?){13,19}/;
/** Reject free text that looks like a full card number (privacy guard). */
export function noCardNumber(s: string, label: string): string {
  if (PAN_LIKE.test(s)) bad(`${label} looks like it contains a full card number. Only enter the last 4 digits anywhere in Khagna.`);
  return s;
}

const PAN_RUN = /\b(?:\d[ -]?){12,18}\d\b/g;
const luhnOk = (digits: string) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
};
/** Bulk text (statement lines): a card-number-like run that passes the Luhn check becomes ****last4 instead of being stored. */
export function redactCardNumbers(s: string): string {
  return s.replace(PAN_RUN, (run) => {
    const digits = run.replace(/\D/g, "");
    return digits.length >= 13 && digits.length <= 19 && luhnOk(digits) ? `****${digits.slice(-4)}` : run;
  });
}

export function last4(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (!/^\d{1,4}$/.test(s)) return bad("Enter only the last 4 digits of the card number (never the full number).");
  return s;
}

const HOLDER_IDS = HOLDER_TYPES.map((h) => h.id);
const STATUSES = ["active", "closed", "frozen"] as const;

/** Columns of user_cards a client may set. `partial` = PATCH (only keys present). */
export function parseUserCardFields(b: Record<string, unknown>, partial: boolean): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  const has = (k: string) => b[k] !== undefined;
  const take = (k: string, f: () => string | number | null) => {
    if (!partial || has(k)) out[k] = f();
  };
  take("nickname", () => noCardNumber(str(b.nickname, 60), "Nickname"));
  take("last4", () => last4(b.last4));
  take("holder_type", () => oneOf(b.holder_type ?? "primary", HOLDER_IDS, "Holder type"));
  take("primary_holder", () => noCardNumber(str(b.primary_holder, 80), "Primary holder"));
  take("annual_fee_override", () => nullableNum(b.annual_fee_override, "Fee override", 0, 5000));
  take("fee_month", () => nullableInt(b.fee_month, "Fee month", 1, 12));
  take("opened_on", () => dateStr(b.opened_on, "Opened date"));
  take("credit_limit", () => nullableNum(b.credit_limit, "Credit limit", 0, 10_000_000));
  take("statement_day", () => nullableInt(b.statement_day, "Statement day", 1, 31));
  take("due_day", () => nullableInt(b.due_day, "Due day", 1, 31));
  take("balance", () => nullableNum(b.balance, "Balance", -100_000_000, 100_000_000));
  take("balance_as_of", () => dateStr(b.balance_as_of, "Balance date"));
  take("status", () => oneOf(b.status ?? "active", STATUSES, "Status"));
  take("notes", () => noCardNumber(str(b.notes, 1000), "Notes"));
  take("bonus_text", () => noCardNumber(str(b.bonus_text, 160), "Bonus"));
  take("bonus_reward", () => noCardNumber(str(b.bonus_reward, 80), "Bonus reward"));
  take("bonus_target_spend", () => nullableNum(b.bonus_target_spend, "Bonus target spend", 0, 1_000_000));
  take("bonus_deadline", () => dateStr(b.bonus_deadline, "Bonus deadline"));
  take("bonus_spent", () => nullableNum(b.bonus_spent, "Bonus spent", 0, 10_000_000));
  take("bonus_done", () => (b.bonus_done === true || b.bonus_done === 1 || b.bonus_done === "1" || b.bonus_done === "true" ? 1 : 0));
  take("bonus_skipped", () => (b.bonus_skipped === true || b.bonus_skipped === 1 || b.bonus_skipped === "1" || b.bonus_skipped === "true" ? 1 : 0));
  take("card_kind", () => oneOf(orDefault(b.card_kind, "credit"), CARD_KINDS, "Card type"));
  take("is_business", () => strictFlag(b.is_business, "Business card"));
  take("virtual_card", () => strictFlag(b.virtual_card, "Virtual card"));
  take("mobile_wallets", () => walletList(b.mobile_wallets));
  take("apr", () => nullableNum(b.apr, "APR", 0, 100));
  take("promo_apr", () => nullableNum(b.promo_apr, "Promo APR", 0, 100));
  take("promo_apr_ends", () => dateStr(b.promo_apr_ends, "Promo APR end date"));
  take("autopay", () => oneOf(orDefault(b.autopay, "none"), AUTOPAY_MODES, "Autopay"));
  take("foreign_fee_pct", () => nullableNum(b.foreign_fee_pct, "Foreign transaction fee", 0, 10));
  take("closed_on", () => dateStr(b.closed_on, "Closed date"));
  take("annual_fee_day", () => nullableInt(b.annual_fee_day, "Annual fee day", 1, 31));
  if (has("custom_name")) out.custom_name = noCardNumber(str(b.custom_name, 80), "Name");
  if (has("custom_bank")) out.custom_bank = str(b.custom_bank, 80);
  if (has("custom_fee")) out.custom_fee = num(b.custom_fee, "Annual fee", 0, 5000);
  return out;
}

const orDefault = (v: unknown, d: string): string => (v === undefined || v === null || v === "" ? d : String(v));

/** A true/false field: true, false, 1, 0, "1", "0", "true", "false" (or missing = false). Anything else is a 400. */
export function strictFlag(v: unknown, label: string): 0 | 1 {
  if (v === undefined || v === null || v === "") return 0;
  if (v === true || v === 1 || v === "1" || v === "true") return 1;
  if (v === false || v === 0 || v === "0" || v === "false") return 0;
  return bad(`${label} must be true or false.`);
}

/** Mobile wallets: an array or a comma list of apple, google, samsung, paypal. Stored as a comma list in canonical order. */
export function walletList(v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  const parts = Array.isArray(v) ? v : String(v).split(",");
  const ids = new Set<string>();
  for (const p of parts) {
    const id = String(p ?? "").trim().toLowerCase();
    if (!id) continue;
    if (!(MOBILE_WALLETS as readonly string[]).includes(id)) bad(`Mobile wallet must be one of: ${MOBILE_WALLETS.join(", ")}.`);
    ids.add(id);
  }
  return MOBILE_WALLETS.filter((w) => ids.has(w)).join(",");
}

/** Closed on must not be before opened on. Either date may be "" (unknown): then nothing to check. */
export function assertCardDates(openedOn: string | null | undefined, closedOn: string | null | undefined): void {
  if (openedOn && closedOn && closedOn < openedOn) bad("Closed on cannot be before Opened on.");
}

export type BenefitInput = {
  category: string; merchant_place: string; reward_rate: number; reward_type: string; cap: string; description: string; valid_to: string;
};

export function parseBenefit(b: Record<string, unknown>): BenefitInput {
  return {
    category: oneOf(b.category, CATEGORY_IDS, "Category"),
    merchant_place: oneOf(b.merchant_place ?? "any", PLACE_IDS, "Place"),
    reward_rate: num(b.reward_rate, "Reward rate", 0, 100),
    reward_type: oneOf(b.reward_type ?? "cashback", ["cashback", "points", "miles"] as const, "Reward type"),
    cap: noCardNumber(str(b.cap, 200), "Cap"),
    description: noCardNumber(requiredStr(b.description, "Description", 200), "Description"),
    valid_to: dateStr(b.valid_to, "Valid until"),
  };
}

export const OFFER_KINDS = ["credit", "offer", "perk"] as const;
export const OFFER_CADENCES = ["once", "monthly", "quarterly", "semiannual", "annual"] as const;

export function parseOffer(b: Record<string, unknown>, partial: boolean) {
  const out: Record<string, string | number> = {};
  const has = (k: string) => b[k] !== undefined;
  if (!partial || has("title")) out.title = noCardNumber(requiredStr(b.title, "Title", 120), "Title");
  if (!partial || has("kind")) out.kind = oneOf(b.kind ?? "credit", OFFER_KINDS, "Kind");
  if (!partial || has("amount")) out.amount = num(b.amount ?? 0, "Amount", 0, 100_000);
  if (!partial || has("cadence")) out.cadence = oneOf(b.cadence ?? "once", OFFER_CADENCES, "Cadence");
  if (!partial || has("expires_on")) out.expires_on = dateStr(b.expires_on, "Expiry");
  if (!partial || has("notes")) out.notes = noCardNumber(str(b.notes, 500), "Notes");
  if (!partial || has("merchant")) out.merchant = noCardNumber(str(b.merchant, 80), "Merchant");
  const flag = (v: unknown) => (v === true || v === 1 || v === "1" || v === "true" ? 1 : 0);
  if (!partial || has("activation_required")) out.activation_required = flag(b.activation_required);
  if (!partial || has("activated")) out.activated = flag(b.activated);
  if (has("activated_on")) out.activated_on = dateStr(b.activated_on, "Activated on");
  if (!partial || has("share")) out.share = b.share === undefined ? 0 : flag(b.share);
  return out;
}

export function errorResponse(e: unknown): Response {
  if (e instanceof ValidationError) return Response.json({ ok: false, error: e.message }, { status: 400 });
  const msg = e instanceof Error ? e.message : String(e);
  return Response.json({ ok: false, error: msg }, { status: 500 });
}
