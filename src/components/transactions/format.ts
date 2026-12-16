import { CATEGORIES } from "@/lib/card-match";
import { isoDate } from "@/components/wallet/wallet-utils";
import type { Filters } from "./types";

export const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
/** Whole dollars for big numbers, cents for small ones. */
export function money(n: number): string {
  return Math.abs(n) >= 1000 ? usd0.format(n) : usd2.format(n);
}
export const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? (id ? id.charAt(0).toUpperCase() + id.slice(1) : "Other");

export function dayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}
export function shortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
export function monthLabel(ym: string, withYear = false): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", withYear ? { month: "short", year: "2-digit" } : { month: "short" });
}

export type RangeId = Filters["range"];
export const RANGES: { id: Exclude<RangeId, "custom">; label: string }[] = [
  { id: "this_month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "3m", label: "3 mo" },
  { id: "12m", label: "12 mo" },
  { id: "all", label: "All time" },
];

/** Date bounds of a preset (inclusive, YYYY-MM-DD). "all" = no bounds. */
export function rangeDates(id: Exclude<RangeId, "custom">, now = new Date()): { from: string; to: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (id) {
    case "this_month": return { from: isoDate(new Date(y, m, 1)), to: isoDate(new Date(y, m + 1, 0)) };
    case "last_month": return { from: isoDate(new Date(y, m - 1, 1)), to: isoDate(new Date(y, m, 0)) };
    case "3m": return { from: isoDate(new Date(y, m - 2, 1)), to: isoDate(new Date(y, m + 1, 0)) };
    case "12m": return { from: isoDate(new Date(y, m - 11, 1)), to: isoDate(new Date(y, m + 1, 0)) };
    default: return { from: "", to: "" };
  }
}

export const EMPTY_FILTERS: Filters = {
  range: "3m", ...rangeDates("3m"), card: "", category: "", label: "", q: "", min: "", max: "", review: false, excluded: "0",
};

/** Query string for the list / export endpoints (no paging). */
export function filterParams(f: Filters): URLSearchParams {
  const sp = new URLSearchParams();
  if (f.from) sp.set("from", f.from);
  if (f.to) sp.set("to", f.to);
  if (f.card) sp.set("card", f.card);
  if (f.category) sp.set("category", f.category);
  if (f.label) sp.set("label", f.label);
  if (f.q.trim()) sp.set("q", f.q.trim());
  if (f.min.trim()) sp.set("min", f.min.trim());
  if (f.max.trim()) sp.set("max", f.max.trim());
  if (f.review) sp.set("review", "1");
  if (f.excluded !== "0") sp.set("excluded", f.excluded);
  return sp;
}

/** Label colour presets (the colour-blind safe categorical slots of the analysis page). */
export const LABEL_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export function labelColor(l: { id: number; color: string }): string {
  return /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : LABEL_COLORS[l.id % LABEL_COLORS.length];
}
export const isOn = (v: number | boolean | undefined | null) => v === true || v === 1;
