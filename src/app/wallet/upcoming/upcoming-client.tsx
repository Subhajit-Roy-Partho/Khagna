"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { CalendarPlus, ChevronLeft, CircleDollarSign, ListChecks } from "lucide-react";
import type { Deadline } from "@/lib/deadlines";
import type { WalletCard } from "@/lib/wallet-types";
import Rule524Card from "@/components/wallet/Rule524Card";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { NoticeBar, useNotice } from "@/components/wallet/Notice";
import { DeadlineGroups } from "@/components/wallet/Upcoming";
import { deadlinesUrl, fetchDeadlines, publishCounts } from "@/components/wallet/deadlines-client";
import { api, todayISO } from "@/components/wallet/wallet-utils";

function Header({ children }: { children?: React.ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <Link href="/wallet" className="-ml-2 inline-flex min-h-11 items-center gap-1 px-2 text-[13px] font-medium text-ink-mute hover:text-ink">
          <ChevronLeft size={15} aria-hidden /> Wallet
        </Link>
        <h1 className="page-title">Coming up</h1>
        <p className="page-sub">Bonus deadlines, offers, extra benefits, annual fees and payment dates in one list.</p>
      </div>
      {children}
    </div>
  );
}

export default function UpcomingClient() {
  const { status, data: session } = useSession();
  if (status === "loading") return <div className="grid grid-cols-[minmax(0,1fr)] gap-4" aria-busy="true"><Header /><div className="skeleton h-24" /><div className="skeleton h-24" /></div>;
  if (status === "unauthenticated") {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Header />
        <SignInPrompt text="Sign in to see what is coming up across your cards: bonus deadlines, offers, fees and payment dates." />
      </div>
    );
  }
  return <UpcomingView email={session?.user?.email ?? ""} />;
}

function UpcomingView({ email }: { email: string }) {
  const [deadlines, setDeadlines] = useState<Deadline[] | null>(null);
  const [cards, setCards] = useState<WalletCard[] | null>(null);
  const [error, setError] = useState("");
  const [unauth, setUnauth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [today] = useState(todayISO);
  const { notice, show, clear } = useNotice();

  const load = useCallback(async () => {
    // both requests in parallel: the 5/24 card needs the wallet, the list needs the deadlines
    const [d, w] = await Promise.all([fetchDeadlines(), api<{ cards: WalletCard[] }>("/api/wallet")]);
    if (d.ok) {
      setDeadlines(d.data.deadlines);
      setError("");
      if (email) publishCounts(email, d.data.counts);
    } else if (d.status === 401) setUnauth(true);
    else setError(d.error);
    if (w.ok) setCards(w.data.cards);
  }, [email]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- single load on mount
    void load();
  }, [load]);

  async function addToCalendar() {
    setBusy(true);
    let res: Response | null = null;
    try {
      res = await fetch(deadlinesUrl("&format=ics"), { credentials: "same-origin" });
    } catch {
      res = null;
    }
    setBusy(false);
    if (!res) return show("error", "Network error. Check your connection and try again.");
    if (!res.ok) return show("error", res.status === 401 ? "Sign in again to export your calendar." : "Could not build the calendar file.");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = "khagna-deadlines.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    show("ok", "Calendar file downloaded. Open it to add the dates; each has a reminder 3 days before.");
  }

  if (unauth) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Header />
        <SignInPrompt text="Your session has ended. Sign in again to see what is coming up." />
      </div>
    );
  }
  const future = (deadlines ?? []).filter((d) => d.daysLeft >= 0).length;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Header>
        <div className="flex flex-wrap gap-2">
        <Link href="/wallet/fee-review" className="btn btn-secondary">
          <CircleDollarSign size={16} aria-hidden /> Fee review
        </Link>
        <button type="button" className="btn btn-secondary" onClick={() => void addToCalendar()} disabled={busy || future === 0} data-testid="add-to-calendar">
          <CalendarPlus size={16} aria-hidden /> {busy ? "Preparing…" : "Add to calendar"}
        </button>
        </div>
      </Header>
      <NoticeBar notice={notice} onClose={clear} />

      {error && (
        <div role="alert" className="notice notice-error flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Try again</button>
        </div>
      )}

      {deadlines === null && !error ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3" aria-busy="true" aria-label="Loading">
          {[0, 1, 2].map((i) => (<div key={i} className="skeleton h-20" />))}
        </div>
      ) : deadlines && deadlines.length === 0 ? (
        <div className="surface surface-pad mx-auto flex w-full max-w-md flex-col items-center text-center">
          <span className="icon-tile h-12 w-12" aria-hidden><ListChecks size={22} /></span>
          <h2 className="section-title mt-3">Nothing coming up</h2>
          <p className="page-sub max-w-xs">Add due days, fee months, sign-up bonus deadlines or offer expiry dates to your cards and they will show up here.</p>
          <Link href="/wallet" className="btn btn-primary mt-4">Go to wallet</Link>
        </div>
      ) : (
        deadlines && <DeadlineGroups deadlines={deadlines} />
      )}

      {deadlines && deadlines.length > 0 && (
        <p className="text-[12.5px] text-ink-mute">
          Dates marked Approx. are a guess from the fee month or an assumed bonus window. The calendar file adds one all-day event per upcoming item with a reminder 3 days before; items already overdue are left out.
        </p>
      )}

      {cards && <Rule524Card cards={cards} today={today} />}
    </div>
  );
}
