"use client";
// Add an extra benefit (community / admin) or edit one (admin). The expiry date is REQUIRED and prefilled
// with today + DEFAULT_ASSUMED_DAYS: we never list an extra without an end date.
import { useId, useState } from "react";
import { useSession } from "next-auth/react";
import { DEFAULT_ASSUMED_DAYS, addDays } from "@/lib/signup-bonus";
import Sheet from "@/components/wallet/Sheet";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { Field } from "@/components/wallet/CardDetailsForm";
import { api, todayISO } from "@/components/wallet/wallet-utils";
import { EXTRA_KINDS, on, type Extra, type ExtraKind, type RewardType } from "./types";
import { safeHttps } from "./extra-utils";

export type ScopeCard = { id: number; name: string; bank: string };

export default function AddExtraSheet({
  open,
  onClose,
  onSaved,
  cardId = null,
  bank = "",
  initial = null,
  admin = false,
  scopeCards,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (extra: Extra) => void;
  /** fixed card (card page) */
  cardId?: number | null;
  /** that card's bank: offers the "all cards of this bank" scope */
  bank?: string;
  /** edit an existing extra (admin) */
  initial?: Extra | null;
  /** admin: past dates allowed (back-fill), card / bank picker, PATCH on edit */
  admin?: boolean;
  /** admin picker options when no fixed card */
  scopeCards?: ScopeCard[];
}) {
  const { status } = useSession();
  const uid = useId();
  const today = todayISO();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [kind, setKind] = useState<ExtraKind>(initial?.kind ?? "shopping_portal");
  const [merchant, setMerchant] = useState(initial?.merchant ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [rate, setRate] = useState(initial && initial.reward_rate > 0 ? String(initial.reward_rate) : "");
  const [rewardType, setRewardType] = useState<RewardType>(initial?.reward_type ?? "cashback");
  const [needsAct, setNeedsAct] = useState(initial ? on(initial.activation_required) : false);
  const [steps, setSteps] = useState(initial?.activation_steps ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const [expires, setExpires] = useState(initial?.expires_on || addDays(today, DEFAULT_ASSUMED_DAYS));
  const [scope, setScope] = useState<"card" | "bank">(initial ? (initial.card_id ? "card" : "bank") : "card");
  const [pickCard, setPickCard] = useState<string>(initial?.card_id ? String(initial.card_id) : "");
  const [pickBank, setPickBank] = useState(initial?.bank ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const fixed = cardId !== null && !initial;
  const banks = [...new Set((scopeCards ?? []).map((c) => c.bank))].sort();

  const errs: Record<string, string> = {};
  if (!title.trim()) errs.title = "Give it a short title.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expires)) errs.expires = "An expiry date is required.";
  else if (!admin && expires < today) errs.expires = "Pick a date that is not in the past.";
  const r = rate.trim() === "" ? 0 : Number(rate);
  if (!isFinite(r) || r < 0 || r > 1000) errs.rate = "Enter a number of 0 or more, or leave empty.";
  if (url.trim() && !safeHttps(url)) errs.url = "Use a full https:// link.";
  if (needsAct && steps.length > 600) errs.steps = "Keep the steps under 600 characters.";
  if (!fixed && !initial && admin) {
    if (scope === "card" && !pickCard) errs.scope = "Pick a card.";
    if (scope === "bank" && !pickBank) errs.scope = "Pick a bank.";
  }
  const valid = Object.keys(errs).length === 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    const body: Record<string, unknown> = {
      title: title.trim(),
      kind,
      merchant: merchant.trim(),
      description: description.trim(),
      reward_rate: r,
      reward_type: rewardType,
      activation_required: needsAct ? 1 : 0,
      activation_steps: needsAct ? steps.trim() : "",
      url: url.trim(),
      expires_on: expires,
    };
    if (!initial) {
      if (fixed) {
        if (scope === "bank" && bank) body.bank = bank;
        else body.card_id = cardId;
      } else if (scope === "bank") body.bank = pickBank;
      else body.card_id = Number(pickCard);
    }
    const res = initial
      ? await api<{ extra: Extra }>(`/api/admin/extras/${initial.id}`, { method: "PATCH", body })
      : await api<{ extra: Extra }>("/api/extras", { method: "POST", body });
    setBusy(false);
    if (res.ok) {
      onSaved(res.data.extra);
      onClose();
    } else setError(res.error);
  }

  const signedOut = status === "unauthenticated";
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={initial ? "Edit extra benefit" : "Add an extra benefit"}
      description={initial ? undefined : "Shopping portals, browser extensions, activate-for-more-cash-back perks. Every extra needs an end date."}
      dismissible={!busy}
      footer={
        signedOut ? undefined : (
          <div className="flex gap-2 sm:justify-end">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" form={`${uid}-form`} className="btn btn-primary flex-1 sm:flex-none" disabled={!valid || busy}>
              {busy ? "Saving…" : initial ? "Save changes" : "Add extra"}
            </button>
          </div>
        )
      }
    >
      {signedOut ? (
        <SignInPrompt text="Sign in to add an extra benefit for other members." />
      ) : (
        <form id={`${uid}-form`} onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {fixed && bank && (
            <div>
              <span className="field-label" id={`${uid}-scope`}>Applies to</span>
              <div role="group" aria-labelledby={`${uid}-scope`} className="segmented mt-1.5 w-full">
                <button type="button" aria-pressed={scope === "card"} onClick={() => setScope("card")} className="min-h-[44px] flex-1 !px-1">This card</button>
                <button type="button" aria-pressed={scope === "bank"} onClick={() => setScope("bank")} className="min-h-[44px] flex-1 !px-1">All {bank} cards</button>
              </div>
            </div>
          )}
          {!fixed && !initial && admin && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
              <div role="group" aria-label="Applies to" className="segmented w-full">
                <button type="button" aria-pressed={scope === "card"} onClick={() => setScope("card")} className="min-h-[44px] flex-1 !px-1">One card</button>
                <button type="button" aria-pressed={scope === "bank"} onClick={() => setScope("bank")} className="min-h-[44px] flex-1 !px-1">Whole bank</button>
              </div>
              {scope === "card" ? (
                <Field label="Card" error={errs.scope}>
                  <select className="input" value={pickCard} onChange={(e) => setPickCard(e.target.value)}>
                    <option value="">Select a card…</option>
                    {(scopeCards ?? []).map((c) => (<option key={c.id} value={c.id}>{c.bank}: {c.name}</option>))}
                  </select>
                </Field>
              ) : (
                <Field label="Bank" error={errs.scope}>
                  <select className="input" value={pickBank} onChange={(e) => setPickBank(e.target.value)}>
                    <option value="">Select a bank…</option>
                    {banks.map((b) => (<option key={b} value={b}>{b}</option>))}
                  </select>
                </Field>
              )}
            </div>
          )}
          <Field label="Title" error={title === "" ? undefined : errs.title}>
            <input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Extra 5% via the shopping portal" autoComplete="off" required />
          </Field>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            <Field label="Type">
              <select className="input" value={kind} onChange={(e) => setKind(e.target.value as ExtraKind)}>
                {EXTRA_KINDS.map((k) => (<option key={k.id} value={k.id}>{k.label}</option>))}
              </select>
            </Field>
            <Field label="Store (optional)" hint="Leave empty if it is not store-specific.">
              <input className="input" value={merchant} maxLength={80} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Target" autoComplete="off" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Extra rate (optional)" error={errs.rate}>
              <input className="input tnum" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="5" autoComplete="off" />
            </Field>
            <Field label="Reward type">
              <select className="input" value={rewardType} onChange={(e) => setRewardType(e.target.value as RewardType)}>
                <option value="cashback">Cash back (%)</option>
                <option value="points">Points (x)</option>
                <option value="miles">Miles (x)</option>
              </select>
            </Field>
          </div>
          <Field label="Expires on" error={errs.expires} hint={initial ? undefined : `Required. We prefilled ${DEFAULT_ASSUMED_DAYS} days from today. Use the real end date if you know it.`}>
            <input type="date" className="input" value={expires} min={admin ? undefined : today} onChange={(e) => setExpires(e.target.value)} required />
          </Field>
          <Field label="Details (optional)">
            <textarea className="input" rows={2} value={description} maxLength={600} onChange={(e) => setDescription(e.target.value)} placeholder="Caps, exclusions, who qualifies" />
          </Field>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-line px-3 text-sm">
              <input type="checkbox" checked={needsAct} onChange={(e) => setNeedsAct(e.target.checked)} className="h-4 w-4 shrink-0 accent-emerald-600" />
              <span className="font-medium text-ink">Needs activation first</span>
            </label>
            {needsAct && (
              <Field label="How to activate" error={errs.steps}>
                <textarea className="input" rows={3} value={steps} maxLength={600} onChange={(e) => setSteps(e.target.value)} placeholder={"1. Log in to the portal\n2. Tap Activate on the store"} />
              </Field>
            )}
          </div>
          <Field label="Link (optional)" error={errs.url} hint="https only.">
            <input className="input" type="url" inputMode="url" value={url} maxLength={300} onChange={(e) => setUrl(e.target.value)} placeholder="https://" autoComplete="off" />
          </Field>
          {!admin && <p className="text-[12px] leading-snug text-ink-mute">Shared with everyone as unverified until an admin checks it. Do not include account numbers or personal details.</p>}
          {error && <p role="alert" className="notice notice-error">{error}</p>}
        </form>
      )}
    </Sheet>
  );
}
