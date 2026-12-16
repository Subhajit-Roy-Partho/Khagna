"use client";
// "Bonus ends on": a sign-up bonus always has an end date. We prefill an assumed one, say so, and offer quick picks.
import { useState } from "react";
import { DEFAULT_ASSUMED_DAYS, addDays } from "@/lib/signup-bonus";
import { todayISO } from "./wallet-utils";

/** `months` calendar months after an ISO date (day clamped to the end of shorter months). */
export function addMonths(iso: string, months: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1 + months;
  const day = Number(m[3]);
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, mo, Math.min(day, last))).toISOString().slice(0, 10);
}

/** The date we assume when the user has not picked one: opened + window when both are known, else today + 90 days. */
export function assumedBonusDeadline(openedOn: string, windowDays: number, today = todayISO()): string {
  if (openedOn && windowDays > 0) return addDays(openedOn, windowDays);
  return addDays(today, DEFAULT_ASSUMED_DAYS);
}

/**
 * State for the field. The value is `picked ?? saved ?? fallback`, so it is never blank and the fallback
 * follows the opening date until the user picks a date. `assumed` is true while nothing was picked and the
 * date is a guess (`saved` carries its own flag; a fallback is a guess unless `fallbackIsReal`).
 */
export function useBonusDeadline(saved: string, savedAssumed: boolean, fallback: string, fallbackIsReal = false) {
  const [picked, setPicked] = useState<string | null>(null);
  const value = picked ?? (saved || fallback);
  const assumed = picked !== null ? false : saved ? savedAssumed : !fallbackIsReal;
  return { value, assumed, picked, set: setPicked };
}

export default function BonusEndsField({
  value,
  assumed,
  onChange,
  openedOn,
  idPrefix = "bonus-ends",
}: {
  value: string;
  assumed: boolean;
  onChange: (v: string) => void;
  /** card opening date, when known: base for the quick picks */
  openedOn?: string;
  idPrefix?: string;
}) {
  const base = openedOn || todayISO();
  const from = openedOn ? "opening" : "today";
  const quick = [30, 60, 90];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`${idPrefix}-date`} className="field-label">Bonus ends on</label>
        {assumed && <span className="badge badge-amber" data-testid="assumed-badge">Assumed</span>}
      </div>
      <input
        id={`${idPrefix}-date`}
        type="date"
        className="input !mt-0"
        value={value}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        required
        aria-describedby={`${idPrefix}-help`}
      />
      <p id={`${idPrefix}-help`} className="text-[11.5px] leading-snug text-ink-mute">
        We assume bonuses expire. Pick the real date from your offer terms.
      </p>
      <div role="group" aria-label="Quick picks for the bonus end date" className="flex flex-wrap gap-2">
        {quick.map((d) => (
          <button key={d} type="button" className="chip" onClick={() => onChange(addDays(base, d))} title={`${d} days after ${from}`}>
            +{d} d
          </button>
        ))}
        <button type="button" className="chip disabled:cursor-not-allowed disabled:opacity-50" disabled={!openedOn} onClick={() => openedOn && onChange(addMonths(openedOn, 3))} title={openedOn ? undefined : "Set the card opening date first"}>
          3 months after opening
        </button>
      </div>
    </div>
  );
}
