// Sign-up (welcome) bonus helpers: progress toward a spend target within a window.
// Pure functions: no database access, so they are easy to test.
import type { CardRow } from "./card-match";
import type { UserCard } from "./wallet-types";
import { lenientToday } from "./wallet-engine";

export type BonusStatus = "active" | "done" | "expired" | "upcoming" | "skipped";

export type BonusProgress = {
  text: string;
  reward: string;
  target: number; // 0 = no spend requirement
  spent: number;
  remaining: number;
  pct: number; // 0..100
  deadline: string; // YYYY-MM-DD or ""
  daysLeft: number | null; // null when no deadline; negative once expired
  perDayNeeded: number | null; // dollars/day to still make it
  perMonthNeeded: number | null;
  status: BonusStatus;
  /** true when the deadline is our guess (not typed by the holder): users are asked to pick the real date */
  deadlineAssumed: boolean;
  /** where the numbers came from: your own entry, or the catalog offer */
  source: "mine" | "catalog";
  spentAuto: boolean; // spent was computed from imported/entered transactions
  /** the holder confirmed the bonus arrived (status "done" can also mean only that the spend target was met) */
  received: boolean;
};

const DAY = 86_400_000;

/** Anything without a known end date is assumed to end this many days out (never "no expiry"). */
export const DEFAULT_ASSUMED_DAYS = 90;

/** Server default for "today" when the caller gives none: never ahead of the holder's own calendar day (see lenientToday). */
const todayIso = () => lenientToday();

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() + days * DAY).toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((new Date(`${toIso}T00:00:00Z`).getTime() - new Date(`${fromIso}T00:00:00Z`).getTime()) / DAY);
}

/**
 * When a catalog sign-up bonus ends. `signup_expires` when published (assumed=false); otherwise we assume
 * the offer lasts DEFAULT_ASSUMED_DAYS after it was last checked (assumed=true). No bonus text = no date.
 */
export function effectiveSignupExpiry(
  card: Pick<CardRow, "signup_text" | "signup_expires" | "signup_checked"> | null | undefined,
  today = todayIso()
): { date: string; assumed: boolean } {
  if (!card || !card.signup_text) return { date: "", assumed: false };
  if (card.signup_expires) return { date: card.signup_expires, assumed: false };
  const base = card.signup_checked && /^\d{4}-\d{2}-\d{2}$/.test(card.signup_checked) ? card.signup_checked : today;
  return { date: addDays(base, DEFAULT_ASSUMED_DAYS) || addDays(today, DEFAULT_ASSUMED_DAYS), assumed: true };
}

/** True when a catalog row advertises a sign-up bonus that is not past its (published or assumed) end date. */
export function hasActiveSignup(card: Pick<CardRow, "signup_text" | "signup_expires" | "signup_checked"> | null | undefined, today = todayIso()): boolean {
  const e = effectiveSignupExpiry(card, today);
  return !!e.date && e.date >= today;
}

type BonusFieldValues = {
  bonus_text?: unknown;
  bonus_reward?: unknown;
  bonus_target_spend?: unknown;
  bonus_deadline?: unknown;
  opened_on?: unknown;
  bonus_deadline_assumed?: unknown;
};
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** True when the holder tracks a bonus (any of text, reward or a spend target). */
export function hasUserBonus(v: BonusFieldValues): boolean {
  return !!String(v.bonus_text ?? "").trim() || !!String(v.bonus_reward ?? "").trim() || (v.bonus_target_spend !== null && v.bonus_target_spend !== undefined && v.bonus_target_spend !== "");
}

/** Default end date of a bonus: opened_on + the catalog window when both are known, else today + DEFAULT_ASSUMED_DAYS. */
export function defaultBonusDeadline(openedOn: unknown, signupDays: number | null | undefined, today = todayIso()): string {
  const days = Number(signupDays);
  if (isDate(openedOn) && Number.isFinite(days) && days > 0) {
    const d = addDays(openedOn, Math.round(days));
    if (d) return d;
  }
  return addDays(today, DEFAULT_ASSUMED_DAYS);
}

/**
 * Server rule: a holder's bonus never has a blank deadline. `fields` are the user_cards columns about to be
 * written (full set on create, only the changed ones on update; `base` = the current row, null on create).
 * Returns `fields` plus bonus_deadline / bonus_deadline_assumed when they have to change:
 *  - a date the holder typed -> assumed = 0
 *  - bonus present and no date -> opened_on + signup_days (or today + 90 days), assumed = 1
 * An assumed date is kept stable on later edits (it only moves when opened_on changes and the window is known).
 */
export function withBonusDeadlineDefault<T extends Record<string, unknown>>(
  base: BonusFieldValues | null,
  fields: T,
  signupDays: number | null | undefined,
  today = todayIso()
): T & { bonus_deadline?: string; bonus_deadline_assumed?: number } {
  const out: Record<string, unknown> = { ...fields };
  const merged: BonusFieldValues = { ...(base ?? {}), ...fields };
  const touched = ["bonus_text", "bonus_reward", "bonus_target_spend", "bonus_deadline", "opened_on"].some((k) => has(fields, k));
  if (base && !touched) return out as T;
  const typed = has(fields, "bonus_deadline") && String(fields.bonus_deadline ?? "") !== "";
  if (typed) {
    out.bonus_deadline_assumed = 0;
    return out as T;
  }
  if (!hasUserBonus(merged)) {
    if (!base || has(fields, "bonus_deadline") || has(fields, "bonus_text")) out.bonus_deadline_assumed = 0;
    return out as T;
  }
  const baseDeadline = isDate(base?.bonus_deadline) ? base!.bonus_deadline : "";
  const baseAssumed = Number(base?.bonus_deadline_assumed ?? 0) === 1 || base?.bonus_deadline_assumed === true;
  const windowKnown = isDate(merged.opened_on) && Number(signupDays) > 0;
  if (!has(fields, "bonus_deadline") && baseDeadline) {
    // untouched deadline: only an assumed one follows a changed opening date
    if (baseAssumed && has(fields, "opened_on") && windowKnown) {
      const d = defaultBonusDeadline(merged.opened_on, signupDays, today);
      if (d !== baseDeadline) {
        out.bonus_deadline = d;
        out.bonus_deadline_assumed = 1;
      }
    }
    return out as T;
  }
  // blank (cleared, new or legacy): keep a stable assumed date when we cannot derive a better one
  if (baseAssumed && baseDeadline && !windowKnown) {
    out.bonus_deadline = baseDeadline;
    out.bonus_deadline_assumed = 1;
    return out as T;
  }
  out.bonus_deadline = defaultBonusDeadline(merged.opened_on, signupDays, today);
  out.bonus_deadline_assumed = 1;
  return out as T;
}

/**
 * Progress for the holder's tracked bonus. Returns null when nothing is tracked.
 * Uses the holder's own fields first; when they only set `opened_on`, the catalog's
 * target and window fill the gaps. `autoSpent` = purchases since opened_on.
 */
export function bonusProgress(
  uc: Pick<UserCard, "bonus_text" | "bonus_reward" | "bonus_target_spend" | "bonus_deadline" | "bonus_spent" | "bonus_done" | "opened_on"> & { bonus_deadline_assumed?: boolean; bonus_skipped?: number; created_at?: string },
  catalog: Pick<CardRow, "signup_text" | "signup_amount" | "signup_type" | "signup_spend" | "signup_days"> | null,
  autoSpent: number,
  today = lenientToday()
): BonusProgress | null {
  const mine = !!(uc.bonus_text || uc.bonus_target_spend !== null || uc.bonus_deadline);
  const fromCatalog = !mine && !!uc.opened_on && !!catalog?.signup_text && (catalog.signup_spend ?? 0) > 0 && (catalog.signup_days ?? 0) > 0;
  if (!mine && !fromCatalog) return null;
  // a card opened long ago is not chasing today's welcome offer
  if (!mine && fromCatalog && !uc.bonus_done && daysBetween(addDays(uc.opened_on, catalog!.signup_days ?? 0), today) > 60) return null;

  const target = mine ? uc.bonus_target_spend ?? 0 : catalog?.signup_spend ?? 0;
  // a tracked bonus always ends somewhere: legacy rows without a date get the default window from when they were added
  let deadline = mine ? uc.bonus_deadline : addDays(uc.opened_on, catalog?.signup_days ?? 0);
  let deadlineAssumed = mine ? !!uc.bonus_deadline_assumed : true;
  if (mine && !deadline) {
    const created = isDate(String(uc.created_at ?? "").slice(0, 10)) ? String(uc.created_at).slice(0, 10) : today;
    deadline = defaultBonusDeadline(uc.opened_on, catalog?.signup_days, created);
    deadlineAssumed = true;
  }
  const text = mine ? uc.bonus_text : catalog?.signup_text ?? "";
  const reward = mine ? uc.bonus_reward : catalog?.signup_amount ? `${Number(catalog.signup_amount).toLocaleString("en-US")} ${catalog.signup_type ?? ""}`.trim() : "";
  const spentAuto = uc.bonus_spent === null;
  const spent = Math.max(0, uc.bonus_spent ?? autoSpent);
  const remaining = Math.max(0, target - spent);
  const pct = target > 0 ? Math.min(100, Math.round((spent / target) * 100)) : uc.bonus_done ? 100 : 0;
  const daysLeft = deadline ? daysBetween(today, deadline) : null;
  const done = !!uc.bonus_done || (target > 0 && spent >= target);
  let status: BonusStatus = "active";
  if (done) status = "done";
  else if (uc.bonus_skipped) status = "skipped";
  else if (daysLeft !== null && daysLeft < 0) status = "expired";
  else if (uc.opened_on && uc.opened_on > today) status = "upcoming";
  const live = status === "active" && daysLeft !== null && daysLeft > 0;
  return {
    text, reward, target, spent, remaining, pct, deadline, daysLeft, deadlineAssumed,
    perDayNeeded: live && remaining > 0 ? Math.round((remaining / daysLeft!) * 100) / 100 : null,
    perMonthNeeded: live && remaining > 0 ? Math.round((remaining / daysLeft!) * 30 * 100) / 100 : null,
    status, source: mine ? "mine" : "catalog", spentAuto, received: !!uc.bonus_done,
  };
}

/**
 * SQL for the sign-up bonus spend of every card of one user (one row per user_card_id, `s` = net spend).
 *  - net: purchases minus refunds (SUM of signed amounts; refunds are negative). Never below 0 (clamped by the caller).
 *  - excluded rows (transfers, card payments, reimbursed: docs/23) are ignored.
 *  - payments, fees and interest are ignored too: a payment is a negative row (docs/10) and is normally excluded;
 *    a fee or interest charge is a positive row, so its merchant text is matched (heuristic, no category exists).
 *  - window start: opened_on when known. With no opening date: deadline minus the catalog's signup_days
 *    (the window implied by the deadline and the required days); when signup_days is unknown, deadline minus 90 days;
 *    when there is no deadline either, today minus 90 days.
 *  - window end: the deadline when set (no end when blank).
 */
export const BONUS_NON_SPEND_PATTERNS = ["%autopay%", "%payment thank%", "%payment - thank%", "%interest charge%", "%finance charge%", "%late fee%", "%annual fee%", "%annual membership fee%", "%transaction fee%", "%cash advance%"] as const;

export function bonusSpendQuery(email: string): { sql: string; args: (string | number)[] } {
  const excl = BONUS_NON_SPEND_PATTERNS.map(() => "LOWER(COALESCE(t.merchant,'')) NOT LIKE ?").join(" AND ");
  const start = `CASE
      WHEN COALESCE(u.opened_on,'') <> '' THEN u.opened_on
      WHEN COALESCE(u.bonus_deadline,'') <> '' AND CAST(COALESCE(c.signup_days,0) AS INTEGER) > 0 THEN date(u.bonus_deadline, '-' || CAST(c.signup_days AS INTEGER) || ' days')
      WHEN COALESCE(u.bonus_deadline,'') <> '' THEN date(u.bonus_deadline, '-90 days')
      ELSE date('now', '-90 days')
    END`;
  const sql = `SELECT t.user_card_id, COALESCE(SUM(t.amount),0) s
    FROM card_transactions t
    JOIN user_cards u ON u.id = t.user_card_id
    LEFT JOIN cards c ON c.id = u.card_id
    WHERE u.user_email = ?
      AND COALESCE(t.excluded,0) = 0
      AND ${excl}
      AND NOT (t.amount < 0 AND LOWER(COALESCE(t.merchant,'')) LIKE '%payment%')
      AND t.posted_on >= ${start}
      AND (COALESCE(u.bonus_deadline,'') = '' OR t.posted_on <= u.bonus_deadline)
    GROUP BY t.user_card_id`;
  return { sql, args: [email, ...BONUS_NON_SPEND_PATTERNS] };
}
