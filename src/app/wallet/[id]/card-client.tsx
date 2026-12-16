"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowLeft, CreditCard } from "lucide-react";
import type { ChoiceSlot } from "@/lib/card-options";
import { HOLDER_TYPES, type WalletCard } from "@/lib/wallet-types";
import { NoticeBar, useNotice } from "@/components/wallet/Notice";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import TransactionsPanel from "@/components/wallet/TransactionsPanel";
import { api, feeText, slotsFor } from "@/components/wallet/wallet-utils";
import OverviewTab from "./overview-tab";
import OffersTab from "./offers-tab";
import SettingsTab from "./settings-tab";

const fetchCard = (id: number) => api<{ card: WalletCard; slots: ChoiceSlot[] }>(`/api/wallet/${id}`);

type Tab = "overview" | "transactions" | "offers" | "settings";
const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "transactions", label: "Transactions" },
  { id: "offers", label: "Offers" },
  { id: "settings", label: "Settings" },
];

function tabFromHash(): Tab {
  if (typeof window === "undefined") return "overview";
  const h = window.location.hash.replace("#", "");
  return TABS.some((t) => t.id === h) ? (h as Tab) : "overview";
}

export default function CardClient({ id }: { id: number }) {
  const { status } = useSession();
  if (status === "loading") return <div className="skeleton h-40" aria-busy="true" aria-label="Loading card" />;
  if (status === "unauthenticated") return <SignInPrompt text="Sign in to see this card." />;
  return <CardView id={id} />;
}

function BackLink() {
  return (
    <Link href="/wallet" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink">
      <ArrowLeft size={15} aria-hidden /> Wallet
    </Link>
  );
}

function CardView({ id }: { id: number }) {
  const [card, setCard] = useState<WalletCard | null>(null);
  const [slots, setSlots] = useState<ChoiceSlot[]>([]);
  const [error, setError] = useState<{ status: number; text: string } | null>(null);
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const { notice, show, clear } = useNotice();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchCard>>) => {
    if (r.ok) {
      setCard(r.data.card);
      setSlots(r.data.slots ?? slotsFor(r.data.card));
      setError(null);
    } else setError({ status: r.status, text: r.error });
  }, []);
  const load = useCallback(async () => apply(await fetchCard(id)), [apply, id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await fetchCard(id);
      if (!cancelled) apply(r);
    })();
    return () => { cancelled = true; };
  }, [apply, id]);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function go(t: Tab) {
    setTab(t);
    window.history.replaceState(null, "", `#${t}`);
  }
  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = TABS.findIndex((t) => t.id === tab);
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % TABS.length;
    else if (e.key === "ArrowLeft") n = (i + TABS.length - 1) % TABS.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = TABS.length - 1;
    if (n < 0) return;
    e.preventDefault();
    go(TABS[n].id);
    tabRefs.current[TABS[n].id]?.focus();
  }

  if (error && !card) {
    if (error.status === 401) return <SignInPrompt text="Your session has ended. Sign in again to see this card." />;
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <BackLink />
        <div className="surface surface-pad mx-auto flex max-w-md flex-col items-center text-center">
          <span className="grid grid-cols-[minmax(0,1fr)] h-12 w-12 place-items-center rounded-lg border border-line bg-canvas text-ink-mute" aria-hidden><CreditCard size={22} /></span>
          <p className="section-title mt-3">{error.status === 404 ? "Card not found" : "Could not load this card"}</p>
          <p className="page-sub">{error.status === 404 ? "It may have been removed from your wallet." : error.text}</p>
          {error.status !== 404 && <button type="button" className="btn btn-secondary btn-sm mt-4" onClick={() => void load()}>Try again</button>}
          <Link href="/wallet" className="btn btn-secondary btn-sm mt-4">Back to wallet</Link>
        </div>
      </div>
    );
  }
  if (!card) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4" aria-busy="true" aria-label="Loading card">
        <BackLink />
        <div className="skeleton h-24" />
        <div className="skeleton h-10" />
        <div className="skeleton h-48" />
      </div>
    );
  }

  const holder = HOLDER_TYPES.find((h) => h.id === card.holder_type);
  const update = (fn: (c: WalletCard) => WalletCard) => setCard((c) => (c ? fn(c) : c));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <BackLink />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="page-title break-words">{card.display_name}</h1>
          <p className="page-sub flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{card.bank}</span>
            {card.last4 && <span className="tnum rounded bg-slate-100 px-1.5 py-px text-[11px] font-semibold text-ink-soft">•••• {card.last4}</span>}
            <span className="tnum">{feeText(card)}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {card.holder_type !== "primary" && holder && <span className="badge badge-blue">{holder.label}</span>}
          {card.status !== "active" && <span className="badge badge-red capitalize">{card.status}</span>}
        </div>
      </div>

      <NoticeBar notice={notice} onClose={clear} />

      <div
        role="tablist"
        aria-label="Card sections"
        onKeyDown={onTabKey}
        className="segmented w-full overflow-x-auto no-scrollbar"
      >
        {TABS.map((t) => {
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              ref={(el) => { tabRefs.current[t.id] = el; }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={on}
              aria-controls={`panel-${t.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => go(t.id)}
              className={`min-h-[44px] flex-1 !px-2 ${on ? "!bg-white !text-ink !shadow-sm" : ""}`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} tabIndex={0} className="min-w-0 outline-none">
        {tab === "overview" && <OverviewTab card={card} slots={slots} reload={load} update={update} notify={show} />}
        {tab === "transactions" && <TransactionsPanel cardId={card.id} cardName={card.display_name} />}
        {tab === "offers" && <OffersTab cardId={card.id} catalogId={card.card_id} notify={show} onChanged={load} />}
        {tab === "settings" && <SettingsTab key={card.updated_at} card={card} reload={load} notify={show} />}
      </div>
    </div>
  );
}
