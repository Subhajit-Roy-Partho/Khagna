"use client";
// Progress toward a sign-up bonus: bar + "$1,000 of $4,000 · 30 days left" + the pace needed.
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { BonusProgress as Bonus } from "@/lib/signup-bonus";
import { fmtDate, usd } from "./wallet-utils";

export function bonusWarn(b: Bonus): boolean {
  return b.status === "active" && b.daysLeft !== null && b.daysLeft <= 14 && b.remaining > 0;
}

export function daysLeftText(b: Bonus): string {
  if (b.daysLeft === null) return "";
  if (b.daysLeft < 0) return `ended ${fmtDate(b.deadline)}`;
  if (b.daysLeft === 0) return "last day";
  return `${b.daysLeft} day${b.daysLeft === 1 ? "" : "s"} left`;
}

export function paceText(b: Bonus): string {
  if (b.perDayNeeded === null || b.remaining <= 0) return "";
  const perDay = Math.ceil(b.perDayNeeded);
  return `about ${usd(perDay)}/day to go`;
}

export function BonusStatusBadge({ b }: { b: Bonus }) {
  if (b.status === "done" && !b.received) return <span className="badge badge-brand"><CheckCircle2 size={11} aria-hidden /> Spend met, awaiting bonus</span>;
  if (b.status === "done") return <span className="badge badge-brand"><CheckCircle2 size={11} aria-hidden /> Bonus received</span>;
  if (b.status === "skipped") return <span className="badge">Not pursuing</span>;
  if (b.status === "expired") return <span className="badge">Expired</span>;
  if (b.status === "upcoming") return <span className="badge badge-blue">Starts later</span>;
  return bonusWarn(b)
    ? <span className="badge badge-amber"><AlertTriangle size={11} aria-hidden /> {daysLeftText(b)}</span>
    : <span className="badge badge-amber">Sign-up bonus</span>;
}

export default function BonusProgress({ bonus: b, label = "Sign-up bonus progress" }: { bonus: Bonus; label?: string }) {
  const warn = bonusWarn(b);
  const tone = b.status === "done" ? "bg-emerald-600" : b.status === "expired" || b.status === "skipped" ? "bg-slate-400" : warn ? "bg-amber-500" : "bg-brand";
  const spendText = b.target > 0 ? `${usd(b.spent)} of ${usd(b.target)}` : b.status === "done" && b.received ? "Received" : "No spend target";
  const dl = b.status === "active" ? daysLeftText(b) : "";
  const pace = paceText(b);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={b.pct}
        aria-valuetext={`${b.pct} percent. ${spendText}`}
        className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${b.pct}%` }} />
      </div>
      <p className="tnum flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-ink-soft">
        <span className="font-medium text-ink">{spendText}</span>
        {b.status === "done" && <span className="font-medium text-emerald-700">· {b.received ? "Received" : "Spend met"}</span>}
        {b.status === "skipped" && <span>· Not pursuing</span>}
        {b.status === "expired" && <span>· Expired {fmtDate(b.deadline)}</span>}
        {b.status === "upcoming" && <span>· not started yet</span>}
        {dl && <span className={warn ? "font-semibold text-amber-800" : ""}>· {dl}</span>}
      </p>
      {warn && pace && (
        <p role="note" className="flex items-start gap-1.5 text-[12.5px] font-medium text-amber-800">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden /> {pace} to still make it
        </p>
      )}
      {!warn && pace && b.status === "active" && <p className="tnum text-[12px] text-ink-mute">{pace}</p>}
    </div>
  );
}
