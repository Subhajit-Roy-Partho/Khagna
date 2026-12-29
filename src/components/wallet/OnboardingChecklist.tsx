"use client";
// Wallet onboarding checklist: what is still missing for the wallet to be useful. Everything is derived from the
// data the wallet page already loaded (cards and "my extras"): no network request. Dismissal is remembered in
// localStorage; a power user (more than 8 cards) who dismisses it never sees it again.
import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, ListChecks, X } from "lucide-react";
import type { WalletCard } from "@/lib/wallet-types";
import { drawsOwnFunds } from "@/lib/card-fields";
import { on, type Extra } from "@/components/extras/types";

const DISMISS_KEY = "khagna:onboardingDismissed";
const TXN_KEY = "khagna:onboardingTxnDone";
export const POWER_USER_CARDS = 8;

export type ChecklistStep = {
  id: string;
  title: string;
  /** what is missing, or what is done */
  detail: string;
  done: boolean;
  /** where to fix it (undefined when nothing can be done yet) */
  href?: string;
  /** step 1 opens the add-card sheet instead of a link */
  action?: "add";
};

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Pure: the six steps for these cards. `extras` = the user's extras (GET /api/extras?mine=1), null while loading. */
export function buildChecklist(cards: WalletCard[], extras: Extra[] | null, txnMarked: boolean): ChecklistStep[] {
  const active = cards.filter((c) => c.status === "active");
  const first = active[0];
  const card = (c: WalletCard | undefined, tab: string) => (c ? `/wallet/${c.id}#${tab}` : undefined);
  const noCards = "Add a card first.";

  const feeMissing = active.filter((c) => (c.effective_fee > 0 && !c.fee_month) || (!c.due_day && !drawsOwnFunds(c.card_kind)));
  const openedMissing = active.filter((c) => !c.opened_on);
  const hasBonus = cards.some((c) => !!c.bonus);
  // a catalog card with a current offer is the best one to start tracking
  const bonusCandidate = active.find((c) => !c.bonus && !!c.card?.signup_text) ?? first;
  const hasOfferOrExtra = cards.some((c) => c.open_offers > 0) || (extras ?? []).some((e) => on(e.mine_state?.activated));
  // transactions exist when a bonus is being measured from them; otherwise the user ticks it off themselves
  const hasTxns = cards.some((c) => !!c.bonus && c.bonus.spentAuto && c.bonus.spent > 0) || txnMarked;

  return [
    {
      id: "card", title: "Add your first card", done: cards.length > 0, action: "add",
      detail: cards.length > 0 ? `${plural(cards.length, "card")} in your wallet.` : "Pick it from the catalog or enter your own.",
    },
    {
      id: "fee", title: "Set the fee month and due day",
      done: active.length > 0 && feeMissing.length === 0,
      detail: active.length === 0 ? noCards : feeMissing.length === 0 ? "Every active card has them." : `${plural(feeMissing.length, "card")} still need the annual-fee month or the due day, so reminders can work.`,
      href: card(feeMissing[0], "settings"),
    },
    {
      id: "opened", title: "Add opening dates",
      done: active.length > 0 && openedMissing.length === 0,
      detail: active.length === 0 ? noCards : openedMissing.length === 0 ? "Every active card has one." : `${plural(openedMissing.length, "card")} have no opening date. It sets the sign-up bonus window.`,
      href: card(openedMissing[0], "settings"),
    },
    {
      id: "bonus", title: "Track a sign-up bonus", done: hasBonus,
      detail: hasBonus ? "A bonus is being tracked." : active.length === 0 ? noCards : "Follow the spend needed and the deadline on a new card.",
      href: card(bonusCandidate, "overview"),
    },
    {
      id: "offer", title: "Add an offer or extra", done: hasOfferOrExtra,
      detail: hasOfferOrExtra ? "You have an offer or an activated extra." : active.length === 0 ? noCards : "Statement credits, store offers and portal bonuses expire if forgotten.",
      href: card(first, "offers"),
    },
    {
      id: "txn", title: "Import transactions", done: hasTxns,
      detail: hasTxns ? "Spending is flowing in." : active.length === 0 ? noCards : "Import a CSV from your issuer to see rewards earned and bonus progress.",
      href: card(first, "transactions"),
    },
  ];
}

function Ring({ done, total }: { done: number; total: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? done / total : 0;
  return (
    <div className="relative grid h-14 w-14 shrink-0 place-items-center" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} of ${total} steps done`}>
      <svg viewBox="0 0 48 48" className="h-14 w-14 -rotate-90" aria-hidden>
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="5" className="stroke-line" />
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} className="stroke-brand transition-[stroke-dashoffset] duration-500" />
      </svg>
      <span className="tnum absolute text-[13px] font-semibold text-ink" aria-hidden>{done}/{total}</span>
    </div>
  );
}

export default function OnboardingChecklist({ cards, extras, onAdd }: { cards: WalletCard[]; extras: Extra[] | null; onAdd: () => void }) {
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
  });
  const [txnMarked, setTxnMarked] = useState(() => {
    try { return localStorage.getItem(TXN_KEY) === "1"; } catch { return false; }
  });
  const steps = useMemo(() => buildChecklist(cards, extras, txnMarked), [cards, extras, txnMarked]);
  const done = steps.filter((s) => s.done).length;

  if (done === steps.length) return null;
  if (dismissed && cards.length > POWER_USER_CARDS) return null;

  function save(key: string, v: boolean) {
    try { if (v) localStorage.setItem(key, "1"); else localStorage.removeItem(key); } catch { /* ignore */ }
  }

  if (dismissed) {
    return (
      <div className="surface flex min-h-14 items-center justify-between gap-3 px-4 py-2" data-testid="onboarding-collapsed">
        <p className="flex min-w-0 items-center gap-2 text-sm text-ink-soft">
          <ListChecks size={16} className="shrink-0 text-ink-mute" aria-hidden /> Setup checklist <span className="tnum text-ink-mute">{done} of {steps.length} done</span>
        </p>
        <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => { setDismissed(false); save(DISMISS_KEY, false); }}>Show</button>
      </div>
    );
  }

  const next = steps.find((s) => !s.done);
  return (
    <section className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3" aria-labelledby="onboarding-h" data-testid="onboarding">
      <div className="flex items-center gap-3">
        <Ring done={done} total={steps.length} />
        <div className="min-w-0 flex-1">
          <h2 id="onboarding-h" className="section-title">Get your wallet set up</h2>
          <p className="text-[13px] text-ink-mute">{next ? `Next: ${next.title.toLowerCase()}.` : ""}</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm shrink-0 !px-2.5"
          aria-label="Dismiss the setup checklist"
          onClick={() => { setDismissed(true); save(DISMISS_KEY, true); }}
        >
          <X size={17} aria-hidden />
        </button>
      </div>
      <ol className="grid gap-1.5">
        {steps.map((s) => (
          <li key={s.id}>
            <Step step={s} onAdd={onAdd} />
            {s.id === "txn" && !s.done && s.href && (
              <button
                type="button"
                className="ml-11 inline-flex min-h-11 items-center text-[12.5px] font-semibold text-ink-soft underline"
                onClick={() => { setTxnMarked(true); save(TXN_KEY, true); }}
              >
                I already did this
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Step({ step: s, onAdd }: { step: ChecklistStep; onAdd: () => void }) {
  const body = (
    <>
      <span
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs ${s.done ? "border-brand bg-brand text-white" : "border-line-strong bg-white text-transparent"}`}
        aria-hidden
      >
        <Check size={14} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[14.5px] font-semibold ${s.done ? "text-ink-mute" : "text-ink"}`}>
          {s.title}
          <span className="sr-only">{s.done ? " (done)" : " (to do)"}</span>
        </span>
        <span className="block text-[12.5px] text-ink-mute">{s.detail}</span>
      </span>
    </>
  );
  const row = "flex min-h-11 items-start gap-3 rounded-lg px-1 py-1.5 text-left";
  if (s.done) return <div className={row}>{body}</div>;
  if (s.action === "add") {
    return (
      <button type="button" onClick={onAdd} className={`${row} w-full hover:bg-canvas`}>
        {body}
        <ChevronRight size={16} className="mt-1 shrink-0 text-ink-mute" aria-hidden />
      </button>
    );
  }
  if (s.href) {
    return (
      <Link href={s.href} className={`${row} hover:bg-canvas`}>
        {body}
        <ChevronRight size={16} className="mt-1 shrink-0 text-ink-mute" aria-hidden />
      </Link>
    );
  }
  return <div className={`${row} opacity-70`}>{body}</div>;
}
