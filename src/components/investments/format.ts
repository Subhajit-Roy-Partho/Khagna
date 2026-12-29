// Display helpers for the investments screen. Money and dates reuse the wallet helpers.
import { fmtDate, usd } from "@/components/wallet/wallet-utils";
import type { FlowType, Frequency } from "@/lib/investments";

export { fmtDate, usd };

export const FLOW_LABELS: Record<FlowType, string> = { buy: "Bought", sell: "Sold", dividend: "Dividend", fee: "Fee" };
export const FREQ_LABELS: Record<Frequency, string> = { weekly: "Weekly", biweekly: "Every 2 weeks", monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" };

/** Percentage with one decimal, e.g. 12.3%. Signed when `signed` is true. */
export function pct(x: number | null, signed = false): string {
  if (x === null || !Number.isFinite(x)) return "—";
  const v = (x * 100).toFixed(1);
  return `${signed && x > 0 ? "+" : ""}${v}%`;
}

/** Money with an explicit plus sign for gains. */
export function signedUsd(n: number | null): string {
  if (n === null) return "—";
  return `${n > 0 ? "+" : ""}${usd(n)}`;
}

export function monthShort(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "short" });
}

/** Local "today" as YYYY-MM-DD. Never toISOString(): that is UTC and can be a day off. */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
