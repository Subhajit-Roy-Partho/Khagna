"use client";
// Editor for one custom reward benefit (e.g. "5% on groceries"). Used for custom cards
// in the add flow and for "Add custom benefit" on a card.
import { useState } from "react";
import { CATEGORIES } from "@/lib/card-match";
import { CATEGORY_IDS, PLACE_IDS } from "@/lib/wallet-types";
import Sheet from "./Sheet";
import { Field, numOrNull } from "./CardDetailsForm";

export type BenefitDraft = {
  category: string;
  merchant_place: string;
  reward_rate: string;
  reward_type: "cashback" | "points" | "miles";
  description: string;
  cap: string;
  valid_to: string;
};

export const emptyBenefit = (): BenefitDraft => ({
  category: "grocery", merchant_place: "any", reward_rate: "5", reward_type: "cashback", description: "", cap: "", valid_to: "",
});

export const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
export const placeLabel = (id: string) => (id === "any" ? "Anywhere" : id.charAt(0).toUpperCase() + id.slice(1));

export function validateBenefit(b: BenefitDraft): string {
  const r = numOrNull(b.reward_rate);
  if (r === null || Number.isNaN(r) || r <= 0 || r > 100) return "Enter a reward rate above 0 (for example 5).";
  return "";
}

export function benefitPayload(b: BenefitDraft) {
  const rate = Number(numOrNull(b.reward_rate));
  const unit = b.reward_type === "cashback" ? "%" : "x";
  return {
    category: b.category,
    merchant_place: b.merchant_place,
    reward_rate: rate,
    reward_type: b.reward_type,
    cap: b.cap.trim(),
    description: b.description.trim() || `${rate}${unit} on ${categoryLabel(b.category).toLowerCase()}`,
    ...(b.valid_to ? { valid_to: b.valid_to } : {}),
  };
}

export default function BenefitForm({
  value, onChange, showValidTo = true, idPrefix = "ben",
}: { value: BenefitDraft; onChange: (v: BenefitDraft) => void; showValidTo?: boolean; idPrefix?: string }) {
  const set = <K extends keyof BenefitDraft>(k: K, v: BenefitDraft[K]) => onChange({ ...value, [k]: v });
  const rateErr = validateBenefit(value);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category">
          <select className="input" value={value.category} onChange={(e) => set("category", e.target.value)}>
            {CATEGORY_IDS.map((c) => (<option key={c} value={c}>{categoryLabel(c)}</option>))}
          </select>
        </Field>
        <Field label="Where">
          <select className="input" value={value.merchant_place} onChange={(e) => set("merchant_place", e.target.value)}>
            {PLACE_IDS.map((p) => (<option key={p} value={p}>{placeLabel(p)}</option>))}
          </select>
        </Field>
        <Field label="Reward rate" error={value.reward_rate !== "" ? rateErr : ""}>
          <input className="input tnum" inputMode="decimal" value={value.reward_rate} onChange={(e) => set("reward_rate", e.target.value)} placeholder="5" autoComplete="off" />
        </Field>
        <div>
          <span className="field-label" id={`${idPrefix}-type`}>Reward type</span>
          <div role="group" aria-labelledby={`${idPrefix}-type`} className="segmented mt-1.5 w-full">
            {(["cashback", "points", "miles"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={value.reward_type === t}
                onClick={() => set("reward_type", t)}
                className="min-h-[44px] flex-1 !px-1 capitalize"
              >
                {t === "cashback" ? "Cash" : t}
              </button>
            ))}
          </div>
        </div>
      </div>
      <Field label="Description (optional)">
        <input className="input" value={value.description} maxLength={160} onChange={(e) => set("description", e.target.value)} placeholder="5% on groceries with PayPal card" autoComplete="off" />
      </Field>
      <div className={`grid gap-3 ${showValidTo ? "grid-cols-2" : ""}`}>
        <Field label="Cap or limit (optional)">
          <input className="input" value={value.cap} maxLength={120} onChange={(e) => set("cap", e.target.value)} placeholder="$1,500 per quarter" autoComplete="off" />
        </Field>
        {showValidTo && (
          <Field label="Valid until (optional)">
            <input type="date" className="input" value={value.valid_to} onChange={(e) => set("valid_to", e.target.value)} />
          </Field>
        )}
      </div>
    </div>
  );
}

/** Sheet with a single BenefitForm; `onSubmit` returns an error string or "" on success. */
export function BenefitSheet({
  open, onClose, onSubmit, title = "Add custom benefit",
}: { open: boolean; onClose: () => void; onSubmit: (payload: ReturnType<typeof benefitPayload>) => Promise<string>; title?: string }) {
  const [draft, setDraft] = useState<BenefitDraft>(emptyBenefit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const invalid = validateBenefit(draft) !== "";
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (invalid || busy) return;
    setBusy(true);
    setError("");
    const err = await onSubmit(benefitPayload(draft));
    setBusy(false);
    if (err) setError(err);
    else {
      setDraft(emptyBenefit());
      onClose();
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      description="Rewards the catalog does not list, such as a 5% groceries offer on a PayPal card."
      dismissible={!busy}
      footer={
        <div className="flex gap-2 sm:justify-end">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="benefit-sheet-form" className="btn btn-primary flex-1 sm:flex-none" disabled={invalid || busy}>{busy ? "Saving…" : "Save benefit"}</button>
        </div>
      }
    >
      <form id="benefit-sheet-form" onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <BenefitForm value={draft} onChange={setDraft} idPrefix="sheet-ben" />
        {error && <p role="alert" className="notice notice-error">{error}</p>}
      </form>
    </Sheet>
  );
}
