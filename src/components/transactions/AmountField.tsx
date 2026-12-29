"use client";
import { useId } from "react";

/**
 * Stored sign convention (docs/10): purchases are POSITIVE, refunds and credits/payments are NEGATIVE.
 * The user types a positive amount and picks the kind, so a typed minus sign can never flip the meaning.
 */
export type AmountKind = "purchase" | "refund";
export type AmountResult = { ok: true; value: number } | { ok: false; error: string };

/** Turn the kind and the typed amount into the stored signed amount. Rejects a minus sign and zero. */
export function parseAmountInput(kind: AmountKind, raw: string): AmountResult {
  const s = raw.trim();
  if (!s) return { ok: false, error: "Enter an amount." };
  if (s.includes("-")) return { ok: false, error: "Type the amount without a minus sign. Choose Refund or credit to make it negative." };
  if (!/^\+?(\d+\.?\d*|\.\d+)$/.test(s)) return { ok: false, error: "Enter a plain number, like 54.20." };
  const n = Math.round(Number(s.replace(/^\+/, "")) * 100) / 100;
  if (!Number.isFinite(n) || n === 0) return { ok: false, error: "The amount must be at least 0.01." };
  if (n >= 10_000_000) return { ok: false, error: "The amount is too large." };
  return { ok: true, value: kind === "refund" ? -n : n };
}

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Purchase / Refund-or-credit choice plus a positive amount, with the stored value shown before saving. */
export default function AmountField({ kind, onKind, amount, onAmount, idBase }: {
  kind: AmountKind;
  onKind: (k: AmountKind) => void;
  amount: string;
  onAmount: (v: string) => void;
  idBase: string;
}) {
  const uid = useId();
  const name = `${idBase}-${uid}-kind`;
  const check = amount.trim() ? parseAmountInput(kind, amount) : null;
  const hintId = `${idBase}-amt-hint`;
  return (
    <fieldset className="min-w-0">
      <legend className="field-label">Type</legend>
      <div className="mt-1 grid grid-cols-2 gap-2">
        {([
          ["purchase", "Purchase (spend)"],
          ["refund", "Refund or credit"],
        ] as const).map(([v, label]) => (
          <label key={v} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm font-medium ${kind === v ? "border-brand bg-brand-soft" : "border-line-strong bg-white"}`}>
            <input type="radio" className="sr-only" name={name} value={v} checked={kind === v} onChange={() => onKind(v)} />
            {label}
          </label>
        ))}
      </div>
      <label className="field-label mt-3 block" htmlFor={`${idBase}-amt`}>Amount (positive)</label>
      <input
        id={`${idBase}-amt`}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className="input w-full tnum"
        value={amount}
        placeholder="54.20"
        aria-invalid={check && !check.ok ? true : undefined}
        aria-describedby={hintId}
        onChange={(e) => onAmount(e.target.value)}
      />
      <p id={hintId} aria-live="polite" className={`mt-1 text-xs ${check && !check.ok ? "text-red-700" : "text-ink-mute"}`}>
        {check && !check.ok
          ? check.error
          : check && check.ok
            ? `Saved as ${money(check.value)}. ${check.value < 0 ? "Reduces your spend." : "Counts as spend."}`
            : "Always type a positive number. Purchases count as spend; refunds and credits reduce it."}
      </p>
    </fieldset>
  );
}
