import { Globe, Puzzle, Sparkles, Tag, TrendingUp, Zap, type LucideIcon } from "lucide-react";
import { daysUntil, fmtDate } from "@/components/wallet/wallet-utils";
import { EXTRA_KINDS, type Extra, type ExtraKind, type ExtraStateName } from "./types";

export const KIND_ICON: Record<ExtraKind, LucideIcon> = {
  shopping_portal: Globe,
  browser_extension: Puzzle,
  activation: Zap,
  category_boost: TrendingUp,
  perk: Sparkles,
  other: Tag,
};

export const kindLabel = (k: string) => EXTRA_KINDS.find((x) => x.id === k)?.label ?? "Other";

/** "+5%" for cash back, "+5x" for points / miles, "" when the extra has no rate. */
export function rateText(e: Pick<Extra, "reward_rate" | "reward_type">): string {
  const r = Number(e.reward_rate);
  if (!isFinite(r) || r <= 0) return "";
  const n = Number.isInteger(r) ? String(r) : String(Math.round(r * 100) / 100);
  return e.reward_type === "cashback" ? `+${n}%` : `+${n}x`;
}

/** Only absolute https URLs are ever rendered as links. */
export function safeHttps(u: string): string {
  try {
    const p = new URL(String(u ?? "").trim());
    return p.protocol === "https:" ? p.toString() : "";
  } catch {
    return "";
  }
}

export function stateOf(e: Pick<Extra, "expires_on" | "state" | "days_left">): { state: ExtraStateName; days: number | null } {
  const d = daysUntil(e.expires_on);
  if (d === null) return { state: e.state ?? "active", days: typeof e.days_left === "number" ? e.days_left : null };
  return { state: d < 0 ? "expired" : d <= 14 ? "expiring" : "active", days: d };
}

export function expiryText(e: Pick<Extra, "expires_on" | "state" | "days_left">): { text: string; short: string; state: ExtraStateName } {
  const { state, days } = stateOf(e);
  const date = fmtDate(e.expires_on) || e.expires_on;
  if (state === "expired") return { text: `Expired ${date}`, short: "Expired", state };
  if (days === 0) return { text: `Expires ${date} (today)`, short: "Today", state };
  if (days !== null) return { text: `Expires ${date} (${days} day${days === 1 ? "" : "s"} left)`, short: `${days} day${days === 1 ? "" : "s"} left`, state };
  return { text: `Expires ${date}`, short: "", state };
}
