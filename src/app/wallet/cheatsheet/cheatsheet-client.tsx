"use client";
// "Which card at the register?": the best of MY active cards per category and for popular stores.
// Built from /api/wallet in the browser; the last result is kept in localStorage so it still opens offline.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ChevronLeft, ClipboardList, Printer, WifiOff } from "lucide-react";
import { buildCheatSheet, type CheatSheet, type SheetRow } from "@/lib/cheatsheet";
import { CHEATSHEET_KEY } from "@/lib/local-private";
import type { WalletCard } from "@/lib/wallet-types";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { api, todayISO } from "@/components/wallet/wallet-utils";

type Snapshot = { v: 1; email: string; saved: string; sheets: { off: CheatSheet; on: CheatSheet } };

function readSnapshot(email: string): Snapshot | null {
  try {
    const j = JSON.parse(localStorage.getItem(CHEATSHEET_KEY) ?? "null") as Snapshot | null;
    if (j && j.v === 1 && j.email === email && j.sheets?.off && j.sheets?.on) return j;
  } catch { /* ignore */ }
  return null;
}
/** Offline the session cannot be checked (the browser reports "signed out"), so the saved sheet is shown as it is. */
function readAnySnapshot(): Snapshot | null {
  try {
    const j = JSON.parse(localStorage.getItem(CHEATSHEET_KEY) ?? "null") as Snapshot | null;
    if (j && j.v === 1 && j.sheets?.off && j.sheets?.on) return j;
  } catch { /* ignore */ }
  return null;
}
function writeSnapshot(s: Snapshot): void {
  try { localStorage.setItem(CHEATSHEET_KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
}
const savedText = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

function Header({ children }: { children?: React.ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <Link href="/wallet" className="no-print -ml-2 inline-flex min-h-11 items-center gap-1 px-2 text-[13px] font-medium text-ink-mute hover:text-ink">
          <ChevronLeft size={15} aria-hidden /> Wallet
        </Link>
        <h1 className="page-title">Cheat sheet</h1>
        <p className="page-sub">The best card from your own wallet for each kind of purchase.</p>
      </div>
      {children}
    </div>
  );
}

export default function CheatSheetClient() {
  const { status, data: session } = useSession();
  if (status === "loading") return <div className="grid grid-cols-[minmax(0,1fr)] gap-4" aria-busy="true"><Header /><div className="skeleton h-20" /><div className="skeleton h-20" /></div>;
  if (status === "unauthenticated") return <SignedOut />;
  return <SheetView email={(session?.user?.email ?? "").toLowerCase()} />;
}

function SignedOut() {
  const [offlineEmail, setOfflineEmail] = useState<string | null>(null);
  useEffect(() => {
    if (!navigator.onLine) {
      const old = readAnySnapshot();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time check of the saved copy when offline
      if (old) setOfflineEmail(old.email);
    }
  }, []);
  if (offlineEmail) return <SheetView email={offlineEmail} />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Header />
      <SignInPrompt text="Sign in to get a one-page cheat sheet of the best card in your wallet for each category." />
    </div>
  );
}

function SheetView({ email }: { email: string }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [unauth, setUnauth] = useState(false);
  const [loading, setLoading] = useState(true);
  const [include, setInclude] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await api<{ cards: WalletCard[] }>("/api/wallet");
    if (r.ok) {
      const today = todayISO();
      const next: Snapshot = {
        v: 1, email, saved: new Date().toISOString(),
        sheets: { off: buildCheatSheet(r.data.cards, today, false), on: buildCheatSheet(r.data.cards, today, true) },
      };
      writeSnapshot(next);
      setSnap(next);
      setOffline(false);
      setError("");
    } else if (r.status === 401) {
      setUnauth(true);
    } else {
      // offline or a server problem: fall back to the last saved sheet
      const old = readSnapshot(email);
      if (old) { setSnap(old); setOffline(true); setError(""); }
      else setError(r.error);
    }
    setLoading(false);
  }, [email]);

  useEffect(() => {
    // show the saved copy immediately, then refresh it
    const old = readSnapshot(email);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydrate from localStorage, then refresh
    if (old) setSnap(old);
    void load();
    // ask the service worker to keep this page for offline use (client-side navigation does not fetch the HTML)
    try { navigator.serviceWorker?.controller?.postMessage({ type: "CACHE_PAGE", path: "/wallet/cheatsheet" }); } catch { /* ignore */ }
  }, [email, load]);

  if (unauth) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Header />
        <SignInPrompt text="Your session has ended. Sign in again to see your cheat sheet." />
      </div>
    );
  }

  const sheet = snap ? (include ? snap.sheets.on : snap.sheets.off) : null;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 cheatsheet">
      <Header>
        {sheet && sheet.cardCount > 0 && (
          <button type="button" className="btn btn-secondary no-print" onClick={() => window.print()}>
            <Printer size={16} aria-hidden /> Print
          </button>
        )}
      </Header>

      {offline && snap && (
        <div role="status" data-testid="offline-note" className="notice notice-info flex items-start gap-2">
          <WifiOff size={16} className="mt-0.5 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">You are offline. Showing the sheet saved {savedText(snap.saved)}.</p>
        </div>
      )}
      {error && (
        <div role="alert" className="notice notice-error flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Try again</button>
        </div>
      )}

      {!sheet && loading && !error && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3" aria-busy="true" aria-label="Loading">
          {[0, 1, 2, 3].map((i) => (<div key={i} className="skeleton h-20" />))}
        </div>
      )}

      {sheet && sheet.cardCount === 0 && (
        <div className="surface surface-pad mx-auto flex w-full max-w-md flex-col items-center text-center">
          <span className="icon-tile h-12 w-12" aria-hidden><ClipboardList size={22} /></span>
          <h2 className="section-title mt-3">No active cards</h2>
          <p className="page-sub max-w-xs">Add the cards you carry to your wallet and this page will say which one to use where.</p>
          <Link href="/wallet" className="btn btn-primary mt-4">Go to wallet</Link>
        </div>
      )}

      {sheet && sheet.cardCount > 0 && (
        <>
          <label className="no-print surface flex min-h-[52px] cursor-pointer items-center gap-3 px-3.5 py-2">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--color-brand)]" checked={include} onChange={(e) => setInclude(e.target.checked)} data-testid="include-conditional" />
            <span className="min-w-0">
              <span className="block text-[14px] font-medium text-ink">Include rotating / choice categories</span>
              <span className="block text-[12.5px] text-ink-mute">Counts rates that only apply if you picked the category or it is the quarter&apos;s bonus.</span>
            </span>
          </label>

          <p className="print-only hidden text-[11px] text-ink-mute">
            Khagna cheat sheet · {sheet.cardCount} active card{sheet.cardCount === 1 ? "" : "s"} · {include ? "includes rotating / choice categories" : "guaranteed rates only"} · {sheet.generated}
          </p>

          <Section title="Categories" rows={sheet.categories} />
          {sheet.stores.length > 0 && <Section title="Popular stores" rows={sheet.stores} />}

          <p className="text-[12.5px] text-ink-mute">
            Based on {sheet.cardCount} active card{sheet.cardCount === 1 ? "" : "s"} in your wallet. Rates change: check the issuer before a big purchase.
            {!offline && snap && <span className="no-print"> Saved on this device {savedText(snap.saved)} for offline use.</span>}
          </p>
        </>
      )}
    </div>
  );
}

function Section({ title, rows }: { title: string; rows: SheetRow[] }) {
  const id = `sheet-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <h2 id={id} className="section-title">{title}</h2>
      <ul className="sheet-grid grid grid-cols-[minmax(0,1fr)] gap-2 md:grid-cols-2">
        {rows.map((r) => (
          <li key={r.key} data-testid="sheet-row" data-key={r.key} className="surface flex min-h-[64px] items-center gap-3 px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-semibold tracking-wide text-ink-soft uppercase">{r.label}</p>
              <p className="truncate text-[15px] font-semibold text-ink">{r.cardName}</p>
              <p className="truncate text-[12.5px] text-ink-mute">
                {r.bank}
                {r.second ? ` · then ${r.second.cardName} ${r.second.rate}` : ""}
              </p>
              {r.note && <p className="text-[12px] text-amber-800">{r.note}</p>}
            </div>
            <p className="shrink-0 text-right leading-none">
              <span className="tnum block text-[28px] font-bold tracking-tight text-brand-strong">{r.rate}</span>
              <span className="mt-1 block text-[11px] text-ink-mute">{r.rewardLabel}</span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
