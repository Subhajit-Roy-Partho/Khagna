"use client";
// Add / edit one offer, statement credit or perk. The caller performs the request.
import { useState } from "react";
import type { OfferCadence, OfferKind, UserOffer } from "@/lib/wallet-types";
import Sheet from "./Sheet";
import { Field, numOrNull } from "./CardDetailsForm";

export const OFFER_KINDS: { id: OfferKind; label: string; help: string }[] = [
  { id: "credit", label: "Credit", help: "Statement credit, e.g. $10 monthly dining" },
  { id: "offer", label: "Offer", help: "Merchant offer, e.g. 10% back at a store" },
  { id: "perk", label: "Perk", help: "Benefit, e.g. lounge access" },
];
export const CADENCES: { id: OfferCadence; label: string }[] = [
  { id: "once", label: "One time" },
  { id: "monthly", label: "Monthly" },
  { id: "quarterly", label: "Quarterly" },
  { id: "semiannual", label: "Twice a year" },
  { id: "annual", label: "Annual" },
];

export type OfferPayload = { title: string; kind: OfferKind; amount: number; cadence: OfferCadence; expires_on: string; notes: string };

export default function OfferForm({
  formId, initial, error, onSubmit,
}: {
  formId: string;
  initial?: UserOffer | null;
  error?: string;
  onSubmit: (p: OfferPayload) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [kind, setKind] = useState<OfferKind>(initial?.kind ?? "credit");
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [cadence, setCadence] = useState<OfferCadence>(initial?.cadence ?? "once");
  const [expires, setExpires] = useState(initial?.expires_on ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");

  const amt = numOrNull(amount);
  const amountErr = amount !== "" && (amt === null || Number.isNaN(amt) || amt < 0) ? "Enter an amount of $0 or more." : "";
  const valid = title.trim() !== "" && !amountErr;

  return (
    <form
      id={formId}
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onSubmit({ title: title.trim(), kind, amount: amt ?? 0, cadence, expires_on: expires, notes: notes.trim() });
      }}
    >
      <div>
        <span className="field-label" id={`${formId}-kind`}>Type</span>
        <div role="group" aria-labelledby={`${formId}-kind`} className="segmented mt-1.5 w-full">
          {OFFER_KINDS.map((k) => (
            <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)} className="min-h-[40px] flex-1 !px-1">
              {k.label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11.5px] text-ink-mute">{OFFER_KINDS.find((k) => k.id === kind)?.help}</p>
      </div>
      <Field label="Title">
        <input className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. $10 monthly dining credit" autoComplete="off" required pattern=".*\S.*" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Value ($)" error={amountErr}>
          <input className="input tnum" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="10" autoComplete="off" />
        </Field>
        <Field label="Repeats">
          <select className="input" value={cadence} onChange={(e) => setCadence(e.target.value as OfferCadence)}>
            {CADENCES.map((c) => (<option key={c.id} value={c.id}>{c.label}</option>))}
          </select>
        </Field>
      </div>
      <Field label="Expires on (optional)">
        <input type="date" className="input" value={expires} onChange={(e) => setExpires(e.target.value)} />
      </Field>
      <Field label="Notes (optional)">
        <textarea className="input" rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {error && <p role="alert" className="notice notice-error">{error}</p>}
    </form>
  );
}

/** Sheet wrapper: add (initial = null) or edit. `onSubmit` returns an error string or "" on success. */
export function OfferSheet({
  open, initial, onClose, onSubmit,
}: { open: boolean; initial: UserOffer | null; onClose: () => void; onSubmit: (p: OfferPayload) => Promise<string> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(p: OfferPayload) {
    setBusy(true);
    setError("");
    const err = await onSubmit(p);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={initial ? "Edit offer" : "Add offer or credit"}
      dismissible={!busy}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="offer-sheet-form" className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Add offer"}</button>
        </div>
      }
    >
      <OfferForm formId="offer-sheet-form" initial={initial} error={error} onSubmit={submit} />
    </Sheet>
  );
}
