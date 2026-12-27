"use client";
// Pick-list editor for one choice slot (rotating 5% categories, top category, ...).
// Saves with PUT /api/wallet/[id]/choices. Reused in the add-card flow and on the card Overview tab.
import { useState } from "react";
import { AlertTriangle, Check, Info } from "lucide-react";
import type { ChoiceSlot } from "@/lib/card-options";
import type { UserBenefit } from "@/lib/wallet-types";
import { formatRate } from "@/lib/card-match";
import { api, currentPicks, fmtDate, monthEnd, quarterEnd, todayISO } from "./wallet-utils";
import ChoiceHistory from "./ChoiceHistory";

export default function ChoiceEditor({
  cardId,
  slot,
  benefits,
  activateUrl,
  bankName,
  onSaved,
}: {
  cardId: number;
  slot: ChoiceSlot;
  /** the card's current user benefits (used for the initial picks) */
  benefits: UserBenefit[];
  activateUrl?: string;
  bankName?: string;
  /** called after a successful save so the parent can refetch */
  onSaved?: () => void;
}) {
  const [today] = useState(todayISO);
  const slotBens = benefits.filter((b) => b.kind === "choice" && b.choice_key.startsWith(`${slot.key}:`));
  const live = currentPicks(benefits, slot.key, today);
  const expiredOn = live.length === 0 ? slotBens.map((b) => b.valid_to).filter((d) => d && d < today).sort().pop() : undefined;

  const [picks, setPicks] = useState<string[]>(live);
  const [validTo, setValidTo] = useState(() => slotBens.find((b) => b.valid_to && b.valid_to >= today)?.valid_to || (slot.period === "quarterly" ? quarterEnd() : slot.period === "monthly" ? monthEnd() : ""));
  const [savedTick, setSavedTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const full = picks.length >= slot.picks;
  const needsDate = slot.period === "quarterly" && picks.length > 0 && !validTo;

  function toggle(id: string) {
    setMsg(null);
    setPicks((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= slot.picks ? cur : [...cur, id]));
  }

  async function save() {
    if (busy || needsDate) return;
    setBusy(true);
    setMsg(null);
    const r = await api(`/api/wallet/${cardId}/choices`, {
      method: "PUT",
      body: { slot_key: slot.key, picks, ...(validTo ? { valid_to: validTo } : {}) },
    });
    setBusy(false);
    if (r.ok) {
      setMsg({ kind: "ok", text: picks.length ? "Picks saved." : "Picks cleared." });
      setSavedTick((n) => n + 1);
      onSaved?.();
    } else setMsg({ kind: "error", text: r.error });
  }

  const legendId = `slot-${cardId}-${slot.key}`;
  return (
    <section className="rounded-xl border border-line bg-white p-3.5 sm:p-4" aria-labelledby={legendId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={legendId} className="section-title">{slot.label}</h3>
          <p className="mt-0.5 text-[13px] leading-snug text-ink-mute">{slot.help}</p>
        </div>
        <span className="badge badge-brand shrink-0">{formatRate(slot.rate, slot.reward_type)} on picks</span>
      </div>

      {expiredOn && (
        <p className="notice mt-3 flex items-start gap-2 text-[13px]">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
          Your previous picks ended {fmtDate(expiredOn)}. Choose the new ones.
        </p>
      )}
      {slot.activation && (
        <p className="notice notice-info mt-3 flex items-start gap-2 text-[13px]">
          <Info size={15} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            Remember to activate these with {bankName || "the issuer"} before you spend; the bonus does not apply until you do.
            {activateUrl && (
              <> <a href={activateUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Open the issuer site</a>.</>
            )}
          </span>
        </p>
      )}

      <fieldset className="mt-3">
        <legend className="flex w-full items-center justify-between text-[12px] font-semibold text-ink-soft">
          <span>Choose up to {slot.picks}</span>
          <span className="tnum text-ink-mute" aria-live="polite">{picks.length} of {slot.picks} selected</span>
        </legend>
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-1.5">
          {slot.options.map((o) => {
            const on = picks.includes(o.id);
            const off = !on && full;
            return (
              <label
                key={o.id}
                className={`flex min-h-[48px] items-center gap-3 rounded-lg border px-3 py-2 text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand ${
                  on ? "border-brand bg-brand-soft" : "border-line bg-white"
                } ${off ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:border-line-strong"}`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  disabled={off}
                  onChange={() => toggle(o.id)}
                  className="h-4 w-4 shrink-0 accent-emerald-600"
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink">{o.label}</span>
                  {o.note && <span className="block text-[12px] text-ink-mute">{o.note}</span>}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="block">
          <span className="field-label">Valid until{slot.period === "quarterly" ? "" : " (optional)"}</span>
          <input type="date" className="input" value={validTo} onChange={(e) => setValidTo(e.target.value)} />
          {needsDate && <span role="alert" className="mt-1 block text-[12px] font-medium text-red-700">Set the date these categories end.</span>}
        </label>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy || needsDate}>
          {busy ? "Saving…" : <><Check size={15} aria-hidden /> Save picks</>}
        </button>
      </div>
      <ChoiceHistory cardId={cardId} slotKey={slot.key} refreshKey={savedTick} />
      <p className="mt-2 text-[11.5px] text-ink-mute">Lists change over time. Confirm the current categories with your issuer. Not listed? Add it as a custom benefit.</p>
      {msg && (
        <p role={msg.kind === "error" ? "alert" : "status"} className={`notice mt-3 text-[13px] ${msg.kind === "error" ? "notice-error" : "notice-info"}`}>{msg.text}</p>
      )}
    </section>
  );
}
