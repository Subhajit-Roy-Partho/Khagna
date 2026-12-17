"use client";
// Sign-up bonus on the card Overview: tracked progress, an edit sheet, and "Track this bonus"
// for catalog cards that advertise one. Fields map to bonus_* on PATCH /api/wallet/[id].
import { useState } from "react";
import { EyeOff, Gift, Pencil, Plus, RotateCcw } from "lucide-react";
import { hasActiveSignup } from "@/lib/signup-bonus";
import type { WalletCard } from "@/lib/wallet-types";
import BonusProgress, { BonusStatusBadge } from "@/components/wallet/BonusProgress";
import BonusEndsField, { assumedBonusDeadline, useBonusDeadline } from "@/components/wallet/BonusEndsField";
import { Field, numOrNull } from "@/components/wallet/CardDetailsForm";
import Sheet from "@/components/wallet/Sheet";
import CatalogBonusText, { catalogReward } from "@/components/wallet/SignupOffer";
import { api, fmtDate, todayISO, usd } from "@/components/wallet/wallet-utils";

type Notify = (kind: "ok" | "error", text: string) => void;

export default function BonusSection({ card, reload, notify }: { card: WalletCard; reload: () => Promise<void>; notify: Notify }) {
  const b = card.bonus;
  const cat = card.card;
  const [editOpen, setEditOpen] = useState(false);
  const [trackOpen, setTrackOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [today] = useState(todayISO);
  const offer = cat && hasActiveSignup(cat, today) ? cat : null;

  async function patch(body: Record<string, unknown>, ok: string) {
    setBusy(true);
    const r = await api(`/api/wallet/${card.id}`, { method: "PATCH", body });
    setBusy(false);
    if (r.ok) {
      notify("ok", ok);
      void reload();
    } else notify("error", r.error);
    return r.ok;
  }

  if (!b && !offer) {
    return (
      <div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditOpen(true)}>
          <Plus size={14} aria-hidden /> Track a sign-up bonus
        </button>
        {editOpen && <BonusEditSheet card={card} onClose={() => setEditOpen(false)} reload={reload} notify={notify} />}
      </div>
    );
  }

  if (card.bonus_skipped) {
    const reward = b?.reward || (offer ? catalogReward(offer) : "");
    return (
      <section aria-labelledby="bonus-h" className="rounded-xl border border-line bg-slate-50 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 id="bonus-h" className="section-title flex items-center gap-2 text-ink-soft"><Gift size={16} className="text-slate-500" aria-hidden /> Sign-up bonus</h2>
          <span className="badge">Not pursuing</span>
        </div>
        <p className="mt-2 text-sm text-ink-soft">
          {reward ? `${reward}: ` : ""}you chose not to pursue this bonus. It is hidden from highlights and deadlines, and your progress is kept.
        </p>
        <div className="mt-3">
          <button type="button" className="btn btn-secondary btn-sm min-h-11" disabled={busy} onClick={() => void patch({ bonus_skipped: 0 }, "Pursuing this bonus again.")}>
            <RotateCcw size={14} aria-hidden /> Pursue it again
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="bonus-h" className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="bonus-h" className="section-title flex items-center gap-2"><Gift size={16} className="text-amber-700" aria-hidden /> Sign-up bonus</h2>
        {b && <BonusStatusBadge b={b} />}
      </div>

      {b ? (
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-3">
          <div className="min-w-0">
            {b.reward && <p className="text-lg font-semibold tracking-tight text-ink">{b.reward}</p>}
            {b.text && <p className="break-words text-sm text-ink-soft">{b.text}</p>}
          </div>
          <BonusProgress bonus={b} />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
            {b.target > 0 && b.status === "active" && (
              <div><dt className="eyebrow">Spend to go</dt><dd className="tnum font-medium text-ink">{usd(b.remaining)}</dd></div>
            )}
            {b.perDayNeeded !== null && (
              <div><dt className="eyebrow">Per day</dt><dd className="tnum font-medium text-ink">{usd(Math.ceil(b.perDayNeeded))}</dd></div>
            )}
            {b.perMonthNeeded !== null && (
              <div><dt className="eyebrow">Per month</dt><dd className="tnum font-medium text-ink">{usd(Math.ceil(b.perMonthNeeded))}</dd></div>
            )}
            {b.deadline && (
              <div>
                <dt className="eyebrow">Deadline</dt>
                <dd className="tnum flex flex-wrap items-center gap-1.5 font-medium text-ink">
                  {fmtDate(b.deadline)}
                  {b.deadlineAssumed && <span className="badge badge-amber" data-testid="assumed-badge">Assumed</span>}
                </dd>
              </div>
            )}
            <div className="col-span-2">
              <dt className="eyebrow">Spent so far</dt>
              <dd className="text-[13px] text-ink-soft">
                {b.spentAuto ? (card.opened_on ? `Counted from your transactions since ${fmtDate(card.opened_on)}.` : "Counted from your transactions. Set the opened-on date in Settings.") : "Entered by you."}
                {b.source === "catalog" && " Terms come from the catalog offer."}
              </dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditOpen(true)} disabled={busy}>
              <Pencil size={14} aria-hidden /> Edit
            </button>
            {b.status === "done" ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void patch({ bonus_done: 0 }, "Marked as not received.")}>Mark as not received</button>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void patch({ bonus_done: 1 }, "Bonus marked as received.")}>Mark as received</button>
            )}
            <button type="button" className="btn btn-ghost btn-sm min-h-11" disabled={busy} onClick={() => void patch({ bonus_skipped: 1 }, "Marked as not pursuing.")}>
            <EyeOff size={14} aria-hidden /> Not pursuing
            </button>
          </div>
        </div>
      ) : (
        offer && (
          <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-3">
            <CatalogBonusText c={offer} />
            <div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setTrackOpen(true)}>Track this bonus</button>
                <button type="button" className="btn btn-ghost btn-sm min-h-11" disabled={busy} onClick={() => void patch({ bonus_skipped: 1 }, "Marked as not pursuing.")}>
                <EyeOff size={14} aria-hidden /> Not pursuing
            </button>
              </div>
            </div>
          </div>
        )
      )}

      {editOpen && <BonusEditSheet card={card} onClose={() => setEditOpen(false)} reload={reload} notify={notify} />}
      {trackOpen && offer && <TrackSheet card={card} offer={offer} onClose={() => setTrackOpen(false)} reload={reload} notify={notify} />}
    </section>
  );
}

function TrackSheet({ card, offer, onClose, reload, notify }: { card: WalletCard; offer: NonNullable<WalletCard["card"]>; onClose: () => void; reload: () => Promise<void>; notify: Notify }) {
  const [opened, setOpened] = useState(card.opened_on || todayISO());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const win = Number(offer.signup_days ?? 0);
  // the catalog window gives a real date; without one we assume
  const dl = useBonusDeadline("", false, assumedBonusDeadline(opened, win), win > 0);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!opened || busy) return;
    setBusy(true);
    setError("");
    const spend = Number(offer.signup_spend ?? 0);
    const r = await api(`/api/wallet/${card.id}`, {
      method: "PATCH",
      body: {
        opened_on: opened,
        bonus_text: offer.signup_text ?? "",
        bonus_reward: catalogReward(offer),
        bonus_target_spend: spend > 0 ? spend : null,
        // an untouched, assumed date is left to the server: it keeps (or computes) the same date and flags it as assumed
        ...(dl.assumed ? {} : { bonus_deadline: dl.value }),
        bonus_spent: null,
        bonus_done: 0,
      },
    });
    setBusy(false);
    if (r.ok) {
      notify("ok", "Tracking the sign-up bonus.");
      void reload();
      onClose();
    } else setError(r.error);
  }
  return (
    <Sheet
      open
      onClose={onClose}
      title="Track this bonus"
      description="Progress is counted from the transactions on this card since the date it was opened."
      size="sm"
      dismissible={!busy}
      footer={
        <div className="flex gap-2 sm:justify-end">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="track-bonus-form" className="btn btn-primary flex-1 sm:flex-none" disabled={busy || !opened}>{busy ? "Saving…" : "Start tracking"}</button>
        </div>
      }
    >
      <form id="track-bonus-form" onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <CatalogBonusText c={offer} />
        <Field label="Card opened on" hint={win > 0 ? `The ${win}-day window starts on this date.` : undefined}>
          <input type="date" className="input" value={opened} onChange={(e) => setOpened(e.target.value)} required />
        </Field>
        <BonusEndsField value={dl.value} assumed={dl.assumed} onChange={dl.set} openedOn={opened} idPrefix="track-ends" />
        {error && <p role="alert" className="notice notice-error">{error}</p>}
      </form>
    </Sheet>
  );
}

function BonusEditSheet({ card, onClose, reload, notify }: { card: WalletCard; onClose: () => void; reload: () => Promise<void>; notify: Notify }) {
  const b = card.bonus;
  const [text, setText] = useState(b?.text ?? "");
  const [reward, setReward] = useState(b?.reward ?? "");
  const [target, setTarget] = useState(b && b.target > 0 ? String(b.target) : "");
  const dl = useBonusDeadline(b?.deadline ?? "", b?.deadlineAssumed ?? false, assumedBonusDeadline(card.opened_on, Number(card.card?.signup_days ?? 0)));
  const [spent, setSpent] = useState(b && !b.spentAuto ? String(b.spent) : "");
  const [done, setDone] = useState(b?.status === "done");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const t = numOrNull(target);
  const s = numOrNull(spent);
  const errs: Record<string, string> = {};
  if (t !== null && (Number.isNaN(t) || t < 0)) errs.target = "Enter $0 or more, or leave empty.";
  if (s !== null && (Number.isNaN(s) || s < 0)) errs.spent = "Enter $0 or more, or leave empty.";
  const valid = Object.keys(errs).length === 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    const r = await api(`/api/wallet/${card.id}`, {
      method: "PATCH",
      body: {
        bonus_text: text.trim(),
        bonus_reward: reward.trim(),
        bonus_target_spend: t,
        // an untouched, assumed date is left to the server: it keeps (or computes) the same date and flags it as assumed
        ...(dl.assumed ? {} : { bonus_deadline: dl.value }),
        bonus_spent: s,
        bonus_done: done ? 1 : 0,
      },
    });
    setBusy(false);
    if (r.ok) {
      notify("ok", "Sign-up bonus saved.");
      void reload();
      onClose();
    } else setError(r.error);
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={b ? "Edit sign-up bonus" : "Track a sign-up bonus"}
      description="Your own numbers always win over the catalog offer."
      dismissible={!busy}
      footer={
        <div className="flex gap-2 sm:justify-end">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="bonus-edit-form" className="btn btn-primary flex-1 sm:flex-none" disabled={!valid || busy}>{busy ? "Saving…" : "Save bonus"}</button>
        </div>
      }
    >
      <form id="bonus-edit-form" onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <Field label="Offer text">
          <input className="input" value={text} maxLength={160} onChange={(e) => setText(e.target.value)} placeholder="Earn 60,000 points after $4,000 in 3 months" autoComplete="off" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Reward">
            <input className="input" value={reward} maxLength={80} onChange={(e) => setReward(e.target.value)} placeholder="60,000 points" autoComplete="off" />
          </Field>
          <Field label="Target spend ($)" error={errs.target}>
            <input className="input tnum" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="4000" autoComplete="off" />
          </Field>
        </div>
        <BonusEndsField value={dl.value} assumed={dl.assumed} onChange={dl.set} openedOn={card.opened_on} idPrefix="edit-ends" />
        <div>
          <Field
            label="Spent so far ($)"
            error={errs.spent}
            hint={spent.trim() === "" ? (card.opened_on ? `Empty: counted from transactions since ${fmtDate(card.opened_on)}.` : "Empty: counted from transactions. Set the opened-on date in Settings first.") : "Entered by you."}
          >
            <input className="input tnum" inputMode="decimal" value={spent} onChange={(e) => setSpent(e.target.value)} placeholder="Auto" autoComplete="off" />
          </Field>
          {spent.trim() !== "" && (
            <button type="button" className="chip mt-2" onClick={() => setSpent("")}>Use transactions instead</button>
          )}
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-line px-3 text-sm">
          <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
          <span className="font-medium text-ink">Mark as received</span>
        </label>
        {error && <p role="alert" className="notice notice-error">{error}</p>}
      </form>
    </Sheet>
  );
}
