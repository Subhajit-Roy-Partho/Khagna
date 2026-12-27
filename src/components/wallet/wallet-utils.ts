// Client-side helpers shared by the wallet screens (fetch wrapper, dates, money).
import type { HolderType, UserBenefit, WalletCard } from "@/lib/wallet-types";
import { getCardOptions } from "@/lib/card-options";
import { CATEGORIES, formatRate, isConditionalBenefit } from "@/lib/card-match";

export type ApiOk<T> = { ok: true; data: T & { ok: true } };
export type ApiErr = { ok: false; status: number; error: string };
export type ApiResult<T> = ApiOk<T> | ApiErr;

/** Same-origin JSON fetch. Never throws: network and API errors come back as {ok:false}. */
export async function api<T = Record<string, unknown>>(url: string, init?: { method?: string; body?: unknown }): Promise<ApiResult<T>> {
  try {
    const hasBody = init?.body !== undefined;
    const res = await fetch(url, {
      method: init?.method ?? "GET",
      credentials: "same-origin",
      headers: hasBody ? { "Content-Type": "application/json" } : undefined,
      body: hasBody ? JSON.stringify(init?.body) : undefined,
    });
    let j: { ok?: boolean; error?: string } | null = null;
    try {
      j = (await res.json()) as { ok?: boolean; error?: string };
    } catch {
      j = null;
    }
    if (!res.ok || !j || j.ok === false) {
      return { ok: false, status: res.status, error: j?.error || (res.status === 401 ? "Sign in to continue." : `Request failed (${res.status}).`) };
    }
    return { ok: true, data: j as T & { ok: true } };
  } catch {
    return { ok: false, status: 0, error: "Network error. Check your connection and try again." };
  }
}

// ---------------------------------------------------------------- dates
const pad = (n: number) => String(n).padStart(2, "0");

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function todayISO(): string {
  return isoDate(new Date());
}
/** Last day of the calendar quarter that contains `d` (default: today), as YYYY-MM-DD. */
export function quarterEnd(d: Date = new Date()): string {
  const qEndMonth = Math.floor(d.getMonth() / 3) * 3 + 2; // 2, 5, 8, 11
  return isoDate(new Date(d.getFullYear(), qEndMonth + 1, 0));
}
export function monthEnd(d: Date = new Date()): string {
  return isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}
function parseISO(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
/** Whole days from today to the date (negative = past). null when the date is empty/invalid. */
export function daysUntil(iso: string): number | null {
  const d = parseISO(iso);
  if (!d) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}
export function fmtDate(iso: string): string {
  const d = parseISO(iso);
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
}
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10] ?? "th"}`;
}

// ---------------------------------------------------------------- money
/** $1,234 or $1,234.50 (cents only when needed). */
export function usd(n: number): string {
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  const whole = Math.abs(a - Math.round(a)) < 0.005;
  return `${sign}$${a.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}

// ---------------------------------------------------------------- wallet helpers
/** Choice slots exist only for catalog cards (the API refuses picks on custom cards). */
export function slotsFor(c: Pick<WalletCard, "card">) {
  return c.card ? getCardOptions(c.card.bank, c.card.name) : [];
}

/** Choice slots that still need the holder's pick this period (none when official cycle categories cover the slot). */
export function pendingPickSlots(c: Pick<WalletCard, "card" | "cycle" | "user_benefits" | "status">, today = todayISO()) {
  if (c.status !== "active") return [];
  return slotsFor(c).filter(
    (s) =>
      s.remind !== false &&
      !(s.key === "rotating" && c.cycle?.current) &&
      currentPicks(c.user_benefits, s.key, today).length === 0
  );
}

/** The user's current (not expired) picks for a slot, as option ids. */
export function currentPicks(benefits: UserBenefit[], slotKey: string, today = todayISO()): string[] {
  return benefits
    .filter((b) => b.kind === "choice" && b.choice_key.startsWith(`${slotKey}:`) && (!b.valid_to || b.valid_to >= today))
    .map((b) => b.choice_key.slice(slotKey.length + 1));
}

export const HOLDER_SHORT: Record<string, string> = {
  authorized_user: "Authorized user",
  additional_card: "Additional card",
  joint_holder: "Joint holder",
  employee: "Employee card",
};

/** Days until the next occurrence of a day-of-month (0 = today). Short months clamp to their last day. */
export function daysToNextDay(day: number): number {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const today = new Date(y, m, now.getDate());
  const clamp = (yy: number, mm: number) => Math.min(day, new Date(yy, mm + 1, 0).getDate());
  let target = new Date(y, m, clamp(y, m));
  if (target < today) target = new Date(y, m + 1, clamp(y, m + 1));
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export type RewardLine = { rate: number; type: string; label: string; text: string; pick: boolean };

const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
const placeSuffix = (p: string, cat: string) => (p && p !== "any" && p !== "anywhere" && p !== cat ? ` (${p})` : "");

/** Benefits of a wallet card as short lines: catalog + the user's current picks + custom ones, best first. */
export function rewardLines(c: Pick<WalletCard, "benefits" | "user_benefits">, today = todayISO()): RewardLine[] {
  const lines: RewardLine[] = [];
  for (const b of c.benefits) {
    if (isConditionalBenefit(b)) continue;
    lines.push({ rate: b.reward_rate, type: b.reward_type, label: catLabel(b.category) + placeSuffix(b.merchant_place, b.category), text: "", pick: false });
  }
  for (const b of c.user_benefits) {
    if (b.valid_to && b.valid_to < today) continue;
    lines.push({ rate: b.reward_rate, type: b.reward_type, label: catLabel(b.category) + placeSuffix(b.merchant_place, b.category), text: "", pick: true });
  }
  const seen = new Set<string>();
  return lines
    .sort((a, b) => b.rate - a.rate || Number(b.pick) - Number(a.pick))
    .map((l) => ({ ...l, text: `${formatRate(l.rate, l.type)} ${l.label.toLowerCase()}` }))
    .filter((l) => (seen.has(l.text) ? false : (seen.add(l.text), true)));
}

export const ROLE_WORD: Record<HolderType, string> = {
  primary: "primary holder",
  authorized_user: "authorized user",
  additional_card: "additional card member",
  joint_holder: "joint holder",
  employee: "employee",
};

/** "$0 as authorized user", "$95/yr", "No annual fee" ... */
export function feeText(c: Pick<WalletCard, "effective_fee" | "annual_fee_override" | "holder_type">): string {
  const fee = usd(c.effective_fee);
  if (c.annual_fee_override !== null) {
    return c.holder_type === "primary" ? `${fee}/yr (your fee)` : `${fee} as ${ROLE_WORD[c.holder_type]}`;
  }
  return c.effective_fee > 0 ? `${fee}/yr` : "No annual fee";
}

/** tel: link from a free-text phone number, or "" when it does not look like one. */
export function telHref(v: string): string {
  const digits = v.replace(/[^\d+]/g, "");
  return digits.replace(/\D/g, "").length >= 7 ? `tel:${digits}` : "";
}
/** https URL from a free-text website, or "" when it is not http(s). */
export function webHref(v: string): string {
  const s = v.trim();
  if (!s) return "";
  const u = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  return /^https?:\/\//i.test(u) ? u : "";
}
