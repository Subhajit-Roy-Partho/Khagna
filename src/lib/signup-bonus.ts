// Sign-up (welcome) bonus helpers: progress toward a spend target within a window.
// Pure functions: no database access, so they are easy to test.
import type { CardRow } from "./card-match";
import type { UserCard } from "./wallet-types";

export type BonusStatus = "active" | "done" | "expired" | "upcoming";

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
  /** where the numbers came from: your own entry, or the catalog offer */
  source: "mine" | "catalog";
  spentAuto: boolean; // spent was computed from imported/entered transactions
};

const DAY = 86_400_000;

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() + days * DAY).toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((new Date(`${toIso}T00:00:00Z`).getTime() - new Date(`${fromIso}T00:00:00Z`).getTime()) / DAY);
}

/** True when a catalog row advertises a sign-up bonus that is not past its end date. */
export function hasActiveSignup(card: Pick<CardRow, "signup_text" | "signup_expires"> | null | undefined, today = new Date().toISOString().slice(0, 10)): boolean {
  if (!card || !card.signup_text) return false;
  return !card.signup_expires || card.signup_expires >= today;
}

/**
 * Progress for the holder's tracked bonus. Returns null when nothing is tracked.
 * Uses the holder's own fields first; when they only set `opened_on`, the catalog's
 * target and window fill the gaps. `autoSpent` = purchases since opened_on.
 */
export function bonusProgress(
  uc: Pick<UserCard, "bonus_text" | "bonus_reward" | "bonus_target_spend" | "bonus_deadline" | "bonus_spent" | "bonus_done" | "opened_on">,
  catalog: Pick<CardRow, "signup_text" | "signup_amount" | "signup_type" | "signup_spend" | "signup_days"> | null,
  autoSpent: number,
  today = new Date().toISOString().slice(0, 10)
): BonusProgress | null {
  const mine = !!(uc.bonus_text || uc.bonus_target_spend !== null || uc.bonus_deadline);
  const fromCatalog = !mine && !!uc.opened_on && !!catalog?.signup_text && (catalog.signup_spend ?? 0) > 0 && (catalog.signup_days ?? 0) > 0;
  if (!mine && !fromCatalog) return null;

  const target = mine ? uc.bonus_target_spend ?? 0 : catalog?.signup_spend ?? 0;
  const deadline = mine ? uc.bonus_deadline : addDays(uc.opened_on, catalog?.signup_days ?? 0);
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
  else if (daysLeft !== null && daysLeft < 0) status = "expired";
  else if (uc.opened_on && uc.opened_on > today) status = "upcoming";
  const live = status === "active" && daysLeft !== null && daysLeft > 0;
  return {
    text, reward, target, spent, remaining, pct, deadline, daysLeft,
    perDayNeeded: live && remaining > 0 ? Math.round((remaining / daysLeft!) * 100) / 100 : null,
    perMonthNeeded: live && remaining > 0 ? Math.round((remaining / daysLeft!) * 30 * 100) / 100 : null,
    status, source: mine ? "mine" : "catalog", spentAuto,
  };
}
