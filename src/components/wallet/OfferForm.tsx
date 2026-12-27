"use client";
// Add / edit one offer, statement credit or perk. The caller performs the request.
import { useState } from "react";
import type { OfferCadence, OfferKind, UserOffer } from "@/lib/wallet-types";
import Sheet from "./Sheet";
import { Field, numOrNull } from "./CardDetailsForm";
import { SHARE_LABEL } from "./CommunityOffers";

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

export type OfferPayload = {
  title: string; kind: OfferKind; amount: number; cadence: OfferCadence; expires_on: string; notes: string;
  merchant: string; activation_required: 0 | 1; activated: 0 | 1; share?: 0 | 1;
};
/** Values to pre-fill the add form with (for example from a community offer). */
export type OfferPrefill = Partial<Pick<OfferPayload, "title" | "kind" | "amount" | "expires_on" | "merchant" | "activation_required">>;

export default function OfferForm({
  formId, initial, prefill, shareable = false, error, onSubmit,
}: {
  formId: string;
  initial?: UserOffer | null;
  prefill?: OfferPrefill | null;
  /** catalog cards only: shows the community share checkbox */
  shareable?: boolean;
  error?: string;
  onSubmit: (p: OfferPayload) => void;
}) {
  const pre = initial ? null : prefill;
  const [title, setTitle] = useState(initial?.title ?? pre?.title ?? "");
  const [kind, setKind] = useState<OfferKind>(initial?.kind ?? pre?.kind ?? "credit");
  const [amount, setAmount] = useState(initial ? String(initial.amount) : pre?.amount ? String(pre.amount) : "");
  const [cadence, setCadence] = useState<OfferCadence>(initial?.cadence ?? "once");
  const [expires, setExpires] = useState(initial?.expires_on ?? pre?.expires_on ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [merchant, setMerchant] = useState(initial?.merchant ?? pre?.merchant ?? "");
  const [needsAct, setNeedsAct] = useState(!!(initial?.activation_required ?? pre?.activation_required));
  const [activated, setActivated] = useState(!!initial?.activated);
  const [share, setShare] = useState(initial ? !!initial.share : false);

  const amt = numOrNull(amount);
  const amountErr = amount !== "" && (amt === null || Number.isNaN(amt) || amt < 0) ? "Enter an amount of $0 or more." : "";
  const valid = title.trim() !== "" && !amountErr;

  return (
    <form
      id={formId}
      className="grid grid-cols-[minmax(0,1fr)] gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onSubmit({
          title: title.trim(), kind, amount: amt ?? 0, cadence, expires_on: expires, notes: notes.trim(),
          merchant: merchant.trim(), activation_required: needsAct ? 1 : 0, activated: needsAct && activated ? 1 : 0,
          ...(shareable ? { share: (share ? 1 : 0) as 0 | 1 } : {}),
        });
      }}
    >
      <div>
        <span className="field-label" id={`${formId}-kind`}>Type</span>
        <div role="group" aria-labelledby={`${formId}-kind`} className="segmented mt-1.5 w-full">
          {OFFER_KINDS.map((k) => (
            <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)} className="min-h-[44px] flex-1 !px-1">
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
      <Field label="Merchant (optional)" hint="Where the offer applies, for example Target. Leave empty for a card-wide credit.">
        <input className="input" value={merchant} maxLength={80} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Target" autoComplete="off" />
      </Field>
      <Field label="Expires on (optional)">
        <input type="date" className="input" value={expires} onChange={(e) => setExpires(e.target.value)} />
      </Field>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-line px-3 text-sm">
          <input type="checkbox" checked={needsAct} onChange={(e) => setNeedsAct(e.target.checked)} className="h-4 w-4 shrink-0 accent-emerald-600" />
          <span className="font-medium text-ink">Needs activation before it counts</span>
        </label>
        {needsAct && (
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-line px-3 text-sm">
            <input type="checkbox" checked={activated} onChange={(e) => setActivated(e.target.checked)} className="h-4 w-4 shrink-0 accent-emerald-600" />
            <span className="font-medium text-ink">I have activated it</span>
          </label>
        )}
      </div>
      <Field label="Notes (optional)">
        <textarea className="input" rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {shareable && (
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-canvas px-3 py-3 text-sm">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" />
          <span className="text-ink-soft">{SHARE_LABEL}</span>
        </label>
      )}
      {error && <p role="alert" className="notice notice-error">{error}</p>}
    </form>
  );
}

/** Sheet wrapper: add (initial = null) or edit. `onSubmit` returns an error string or "" on success. */
export function OfferSheet({
  open, initial, prefill, shareable = false, onClose, onSubmit,
}: {
  open: boolean; initial: UserOffer | null; prefill?: OfferPrefill | null; shareable?: boolean;
  onClose: () => void; onSubmit: (p: OfferPayload) => Promise<string>;
}) {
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
        <div className="flex gap-2 sm:justify-end">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="offer-sheet-form" className="btn btn-primary flex-1 sm:flex-none" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Add offer"}</button>
        </div>
      }
    >
      <OfferForm formId="offer-sheet-form" initial={initial} prefill={prefill} shareable={shareable} error={error} onSubmit={submit} />
    </Sheet>
  );
}
