"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Gift,
  AlertTriangle, BarChart3, ChevronRight, ClipboardList, CreditCard, Download, FileSpreadsheet, ListChecks, Plus, Search, Smartphone, Trash2, Upload, Wallet,
  ScanText, Landmark,
} from "lucide-react";
import { nextDayOfMonth, type Deadline } from "@/lib/deadlines";
import { rule524 } from "@/lib/issuer-rules";
import { getOwned } from "@/lib/owned-cards";
import { HOLDER_TYPES, type WalletCard, type WalletSummary } from "@/lib/wallet-types";
import AddCardSheet from "@/components/wallet/AddCardSheet";
import BonusProgress, { BonusStatusBadge } from "@/components/wallet/BonusProgress";
import ImportSheet from "@/components/wallet/ImportSheet";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import { NoticeBar, useNotice } from "@/components/wallet/Notice";
import InsightsPanel from "@/components/wallet/InsightsPanel";
import AgentInbox from "@/components/agents/AgentInbox";
import OnboardingChecklist from "@/components/wallet/OnboardingChecklist";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { UpcomingPanel } from "@/components/wallet/Upcoming";
import { fetchDeadlines, publishCounts } from "@/components/wallet/deadlines-client";
import WalletExtras, { useMyExtras } from "@/components/extras/WalletExtras";
import { api, daysToNextDay, feeText, fmtDate, pendingPickSlots, rewardLines, todayISO, usd } from "@/components/wallet/wallet-utils";

const IMPORT_DISMISS_KEY = "khagna:importDismissed";
const fetchWallet = () => api<{ cards: WalletCard[]; summary: WalletSummary }>("/api/wallet");
type Filter = "all" | "active" | "closed";

export default function WalletClient() {
  const { status } = useSession();
  if (status === "loading") return <WalletSkeleton />;
  if (status === "unauthenticated") {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Header />
        <SignInPrompt text="Sign in to keep every card you own in one private wallet: fees, due dates, offers, custom categories and spending." />
      </div>
    );
  }
  return <WalletView />;
}

function Header({ onAdd, onImport }: { onAdd?: () => void; onImport?: () => void }) {
  return (
    <div className="page-header">
      <div>
        <h1 className="page-title">Wallet</h1>
        <p className="page-sub">Your cards, fees, offers and spending. Only you can see this.</p>
      </div>
      {onAdd && (
        <div className="flex gap-2">
          {onImport && (
            <button type="button" className="btn btn-secondary" onClick={onImport}>
              <Upload size={16} aria-hidden /> Import
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onAdd}>
            <Plus size={16} aria-hidden /> Add card
          </button>
        </div>
      )}
    </div>
  );
}

function WalletSkeleton() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6" aria-busy="true" aria-label="Loading wallet">
      <Header />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (<div key={i} className="skeleton h-20" />))}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (<div key={i} className="skeleton h-36" />))}
      </div>
    </div>
  );
}

function WalletView() {
  const { data: session } = useSession();
  const email = session?.user?.email ?? "";
  const [deadlines, setDeadlines] = useState<{ list: Deadline[]; urgent: number } | null>(null);
  const [deadlinesFailed, setDeadlinesFailed] = useState(false);
  const [cards, setCards] = useState<WalletCard[] | null>(null);
  const [summary, setSummary] = useState<WalletSummary | null>(null);
  const [loadError, setLoadError] = useState("");
  const [unauth, setUnauth] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [importing, setImporting] = useState(false);
  const [today] = useState(todayISO);
  const [localIds] = useState<number[]>(() => getOwned());
  const [importDismissed, setImportDismissed] = useState(() => {
    try { return localStorage.getItem(IMPORT_DISMISS_KEY) === "1"; } catch { return false; }
  });
  const { notice, show, clear } = useNotice();
  // started here (not in the section) so it runs in parallel with /api/wallet
  const myExtras = useMyExtras();

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchWallet>>) => {
    if (r.ok) {
      setCards(r.data.cards);
      setSummary(r.data.summary);
      setLoadError("");
    } else if (r.status === 401) setUnauth(true);
    else setLoadError(r.error);
  }, []);
  // one extra request, started next to /api/wallet; a failure only hides the panel
  const applyDeadlines = useCallback((r: Awaited<ReturnType<typeof fetchDeadlines>>) => {
    if (r.ok) {
      setDeadlines({ list: r.data.deadlines, urgent: r.data.counts.overdue + r.data.counts.urgent });
      setDeadlinesFailed(false);
      if (email) publishCounts(email, r.data.counts);
    } else setDeadlinesFailed(true);
  }, [email]);
  const load = useCallback(async () => {
    const [w, d] = await Promise.all([fetchWallet(), fetchDeadlines()]);
    apply(w);
    applyDeadlines(d);
  }, [apply, applyDeadlines]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [r, d] = await Promise.all([fetchWallet(), fetchDeadlines()]);
      if (cancelled) return;
      apply(r);
      applyDeadlines(d);
    })();
    return () => { cancelled = true; };
  }, [apply, applyDeadlines]);

  const visible = useMemo(() => {
    if (!cards) return [];
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    return cards.filter((c) => {
      if (filter === "active" && c.status !== "active") return false;
      if (filter === "closed" && c.status !== "closed") return false;
      const hay = `${c.display_name} ${c.bank} ${c.last4} ${c.nickname} ${c.primary_holder} ${HOLDER_TYPES.find((h) => h.id === c.holder_type)?.label ?? ""}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [cards, filter, query]);

  if (unauth) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Header />
        <SignInPrompt text="Your session has ended. Sign in again to see your wallet." />
      </div>
    );
  }

  const loading = cards === null && !loadError;
  const walletCatalogIds = (cards ?? []).map((c) => c.card_id).filter((x): x is number => x !== null);
  const showImport = !!cards && localIds.length > 0 && !importDismissed && !localIds.some((id) => walletCatalogIds.includes(id));
  const counts = {
    all: cards?.length ?? 0,
    active: cards?.filter((c) => c.status === "active").length ?? 0,
    closed: cards?.filter((c) => c.status === "closed").length ?? 0,
  };

  async function importLocal() {
    setImporting(true);
    const r = await api<{ added: number }>("/api/wallet/import-local", { method: "POST", body: { owned: localIds } });
    setImporting(false);
    if (r.ok) {
      show("ok", r.data.added > 0 ? `Imported ${r.data.added} card${r.data.added === 1 ? "" : "s"} from this device.` : "Those cards are already in your wallet.");
      void load();
    } else show("error", r.error);
  }
  function dismissImport() {
    try { localStorage.setItem(IMPORT_DISMISS_KEY, "1"); } catch { /* ignore */ }
    setImportDismissed(true);
  }
  async function deleteAll() {
    setDeleting(true);
    setDeleteError("");
    const r = await api("/api/wallet", { method: "DELETE", body: { confirm: "DELETE" } });
    setDeleting(false);
    if (r.ok) {
      setDeleteOpen(false);
      show("ok", "All wallet data was deleted.");
      void load();
    } else setDeleteError(r.error);
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Header onAdd={() => setAddOpen(true)} onImport={() => setImportOpen(true)} />
      <NoticeBar notice={notice} onClose={clear} />
      <AgentInbox compact onApplied={() => void load()} />

      {showImport && (
        <div className="surface surface-pad flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="icon-tile shrink-0" aria-hidden><Smartphone size={17} /></span>
            <div className="min-w-0">
              <p className="section-title">Import my cards from this device</p>
              <p className="text-[13px] text-ink-mute">
                This device remembers {localIds.length} card{localIds.length === 1 ? "" : "s"} you marked as owned. Copy {localIds.length === 1 ? "it" : "them"} into your wallet.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" className="btn btn-ghost" onClick={dismissImport} disabled={importing}>Not now</button>
            <button type="button" className="btn btn-primary" onClick={importLocal} disabled={importing}>{importing ? "Importing…" : "Import cards"}</button>
          </div>
        </div>
      )}

      {deadlines === null && !deadlinesFailed && !unauth ? (
        <div className="skeleton h-40" aria-hidden />
      ) : (
        deadlines && <UpcomingPanel deadlines={deadlines.list} urgent={deadlines.urgent} />
      )}

      <SummaryStrip loading={loading} summary={summary} cards={cards ?? []} />
      {cards && !loadError && <OnboardingChecklist cards={cards} extras={myExtras.extras} onAdd={() => setAddOpen(true)} />}

      {cards && <QuickLinks cards={cards} today={today} />}

      {loadError && (
        <div role="alert" className="notice notice-error flex flex-wrap items-center justify-between gap-2">
          <span>{loadError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Try again</button>
        </div>
      )}

      {cards && cards.length === 0 && !loadError ? (
        <div className="surface surface-pad mx-auto flex w-full max-w-md flex-col items-center text-center">
          <span className="icon-tile h-12 w-12" aria-hidden><Wallet size={22} /></span>
          <h2 className="section-title mt-3">No cards yet</h2>
          <p className="page-sub max-w-xs">Add the cards you own, including ones where you are an authorized user, to track fees, offers and the best card to use.</p>
          <button type="button" className="btn btn-primary mt-4" onClick={() => setAddOpen(true)}>
            <Plus size={16} aria-hidden /> Add your first card
          </button>
        </div>
      ) : (
        <section aria-label="Your cards" className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div role="group" aria-label="Filter cards" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              {(["all", "active", "closed"] as Filter[]).map((f) => (
                <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === "all" ? "All" : f === "active" ? "Active" : "Closed"} <span className="tnum opacity-70">{counts[f]}</span>
                </button>
              ))}
            </div>
            <div className="relative sm:w-72">
              <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-mute" aria-hidden />
              <input
                type="search"
                className="input !mt-0 !pl-9"
                placeholder="Search your cards"
                aria-label="Search your cards"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
              />
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
              {[0, 1, 2].map((i) => (<div key={i} className="skeleton h-36" />))}
            </div>
          ) : visible.length === 0 ? (
            <p className="surface surface-pad text-center text-sm text-ink-mute">No cards match your filter.</p>
          ) : (
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((c) => (
                <li key={c.id}><CardTile c={c} today={today} /></li>
              ))}
            </ul>
          )}
        </section>
      )}

      {cards && cards.length > 0 && (
        <WalletExtras extras={myExtras.extras} setExtras={myExtras.setExtras} error={myExtras.error} onRetry={() => void myExtras.reload()} cards={cards} />
      )}

      {cards && cards.length > 0 && (
        <section aria-label="Transactions and analysis" className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          <Link href="/wallet/transactions" className="surface surface-hover flex min-h-[72px] items-center gap-3 p-3.5">
            <span className="icon-tile shrink-0" aria-hidden><ListChecks size={17} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Transactions</span>
              <span className="block text-[13px] text-ink-mute">Upload statements, label and fix every card&apos;s spending.</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
          </Link>
          <Link href="/wallet/ai-import" data-testid="ai-import-link" className="surface surface-hover flex min-h-[72px] items-center gap-3 p-3.5">
            <span className="icon-tile shrink-0" aria-hidden><ScanText size={17} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Scan a page or screenshot</span>
              <span className="block text-[13px] text-ink-mute">Paste a bank page or add a screenshot; review and save.</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
          </Link>
          <Link href="/wallet/offers" data-testid="offers-link" className="surface surface-hover flex min-h-[72px] items-center gap-3 p-3.5">
            <span className="icon-tile shrink-0" aria-hidden><Gift size={17} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Offers</span>
              <span className="block text-[13px] text-ink-mute">Shopping offers and credits on your cards, and ones shared by others.</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
          </Link>
          <Link href="/wallet/analysis" className="surface surface-hover flex min-h-[72px] items-center gap-3 p-3.5">
            <span className="icon-tile shrink-0" aria-hidden><BarChart3 size={17} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Analysis</span>
              <span className="block text-[13px] text-ink-mute">Categories, merchants, subscriptions, caps, fees versus rewards.</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
          </Link>
        </section>
      )}

      {cards && cards.length > 0 && <InsightsPanel />}

      <section aria-labelledby="your-data" className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3">
        <div>
          <h2 id="your-data" className="section-title">Your data</h2>
          <p className="text-[13px] text-ink-mute">Your wallet is stored only against your account. Download a copy any time, or delete it all.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <a href="/api/wallet/export?format=json" download className="btn btn-secondary"><Download size={15} aria-hidden /> Export JSON</a>
          <a href="/api/wallet/export?format=csv" download className="btn btn-secondary"><FileSpreadsheet size={15} aria-hidden /> Export CSV</a>
          <button type="button" className="btn btn-danger sm:ml-auto" onClick={() => { setDeleteError(""); setDeleteOpen(true); }}>
            <Trash2 size={15} aria-hidden /> Delete all wallet data
          </button>
        </div>
      </section>

      <ImportSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onDone={() => {
          setImportOpen(false);
          show("ok", "Import finished.");
          void load();
        }}
      />
      {addOpen && (
        <AddCardSheet
          onClose={() => setAddOpen(false)}
          onChanged={() => void load()}
          onCreated={(name) => show("ok", `${name} was added to your wallet.`)}
          ownedCatalogIds={walletCatalogIds}
        />
      )}
      {deleteOpen && (
        <ConfirmDialog
          open
          title="Delete all wallet data?"
          message="This permanently deletes every card, benefit, offer and transaction in your wallet. Export a copy first if you may want it. This cannot be undone."
          confirmLabel="Delete everything"
          typed="DELETE"
          busy={deleting}
          error={deleteError}
          onConfirm={deleteAll}
          onCancel={() => setDeleteOpen(false)}
        />
      )}
    </div>
  );
}

function QuickLinks({ cards, today }: { cards: WalletCard[]; today: string }) {
  const r = rule524(cards, today);
  return (
    <nav aria-label="More tools" className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
      <Link href="/wallet/import" data-testid="import-link" className="surface surface-hover flex min-h-[52px] items-center gap-3 px-3.5 py-2 sm:col-span-2">
        <span className="icon-tile h-9 w-9 shrink-0" aria-hidden><Upload size={17} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-ink">Import bank and card files</span>
          <span className="block truncate text-[12.5px] text-ink-mute">Drop CSV, OFX or QIF downloads; no typing</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
      </Link>
      <Link href="/wallet/accounts" data-testid="accounts-link" className="surface surface-hover flex min-h-[52px] items-center gap-3 px-3.5 py-2 sm:col-span-2">
        <span className="icon-tile h-9 w-9 shrink-0" aria-hidden><Landmark size={17} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-ink">Bank accounts</span>
          <span className="block truncate text-[12.5px] text-ink-mute">Checking and savings, statements, transactions</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
      </Link>
      {cards.length > 0 && <>
      <Link href="/wallet/cheatsheet" className="surface surface-hover flex min-h-[52px] items-center gap-3 px-3.5 py-2">
        <span className="icon-tile h-9 w-9 shrink-0" aria-hidden><ClipboardList size={17} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-ink">Cheat sheet</span>
          <span className="block truncate text-[12.5px] text-ink-mute">Which of my cards to use, per category</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
      </Link>
      <Link href="/wallet/upcoming#524" data-testid="rule524-link" className="surface surface-hover flex min-h-[52px] items-center gap-3 px-3.5 py-2">
        <span className="icon-tile h-9 w-9 shrink-0" aria-hidden><CreditCard size={17} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-ink">Chase 5/24: {r.count} of 5</span>
          <span className="block truncate text-[12.5px] text-ink-mute">{r.unknownDates > 0 ? `${r.unknownDates} card${r.unknownDates === 1 ? " has" : "s have"} no opening date` : "Community rule of thumb"}</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
      </Link>
      </>}
    </nav>
  );
}

function SummaryStrip({ loading, summary, cards }: { loading: boolean; summary: WalletSummary | null; cards: WalletCard[] }) {
  if (loading || !summary) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-busy="true" aria-label="Loading summary">
        {[0, 1, 2, 3].map((i) => (<div key={i} className="skeleton h-20" />))}
      </div>
    );
  }
  const inProgress = cards.filter((c) => c.bonus && c.bonus.status === "active");
  const remaining = inProgress.reduce((s, c) => s + (c.bonus?.remaining ?? 0), 0);
  const tiles = [
    { label: "Active cards", value: String(summary.active), sub: `${summary.cards} in total` },
    { label: "Annual fees", value: usd(summary.annual_fees), sub: "per year, what you pay" },
    { label: "Balance", value: usd(summary.balance), sub: "outstanding" },
    { label: "Open offers", value: String(summary.open_offers), sub: summary.open_offer_value > 0 ? `${usd(summary.open_offer_value)} to use` : "nothing to use" },
    ...(inProgress.length > 0
      ? [{ label: "Bonuses in progress", value: String(inProgress.length), sub: remaining > 0 ? `${usd(remaining)} spend to go` : "no spend left", wide: true }]
      : []),
  ];
  return (
    <dl className={`grid grid-cols-2 gap-3 sm:grid-cols-4 ${tiles.length > 4 ? "lg:grid-cols-5" : ""}`}>
      {tiles.map((t) => (
        <div key={t.label} className={`surface min-w-0 p-3.5 ${"wide" in t && t.wide ? "col-span-2 sm:col-span-4 lg:col-span-1" : ""}`}>
          <dt className="eyebrow">{t.label}</dt>
          <dd className="tnum mt-1 truncate text-xl font-semibold tracking-tight text-ink">{t.value}</dd>
          <dd className="truncate text-[12px] text-ink-mute">{t.sub}</dd>
        </div>
      ))}
    </dl>
  );
}

function CardTile({ c, today }: { c: WalletCard; today: string }) {
  const pending = pendingPickSlots(c, today);
  const needsPick = pending.length > 0;
  const pickWhen = pending[0]?.period === "monthly" ? "month" : pending[0]?.period === "quarterly" ? "quarter" : "";
  const rewards = rewardLines(c, today).slice(0, 2);
  const dueIn = c.due_day ? daysToNextDay(c.due_day) : null;
  const dueSoon = dueIn !== null && dueIn <= 5 && c.status === "active";
  const holder = HOLDER_TYPES.find((h) => h.id === c.holder_type);
  const img = c.card?.image_url;

  return (
    <Link
      href={`/wallet/${c.id}`}
      className={`surface surface-hover flex h-full min-h-[132px] flex-col gap-2.5 p-3.5 ${c.status !== "active" ? "opacity-75" : ""}`}
    >
      <div className="flex items-start gap-3">
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element -- catalog images come from arbitrary hosts
          <img src={img} alt="" className="h-10 w-16 shrink-0 rounded-md border border-line object-cover" />
        ) : (
          <span className="icon-tile h-10 w-10 shrink-0" aria-hidden><CreditCard size={18} /></span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-ink">{c.display_name}</p>
          <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-ink-mute">
            <span className="truncate">{c.bank}</span>
            {c.last4 && <span className="tnum shrink-0 rounded bg-slate-100 px-1.5 py-px text-[11px] font-semibold text-ink-soft">•••• {c.last4}</span>}
          </p>
        </div>
        <ChevronRight size={16} className="mt-1 shrink-0 text-ink-mute" aria-hidden />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {c.holder_type !== "primary" && holder && <span className="badge badge-blue">{holder.id === "authorized_user" ? "AU" : holder.id === "joint_holder" ? "Joint" : holder.id === "additional_card" ? "Additional" : "Employee"}</span>}
        {c.status !== "active" && <span className="badge badge-red capitalize">{c.status}</span>}
        {needsPick && (
          <span className="badge badge-amber"><AlertTriangle size={11} aria-hidden /> {pickWhen ? `Pick this ${pickWhen}'s category` : "Choose your categories"}</span>
        )}
        {dueSoon && <span className="badge badge-amber">Due {dueIn === 0 ? "today" : `in ${dueIn} day${dueIn === 1 ? "" : "s"}`}</span>}
      </div>

      {c.bonus && c.bonus.status !== "skipped" && (
        <div className={`rounded-lg border p-2.5 ${c.bonus.status === "done" ? "border-emerald-200 bg-emerald-50/60" : c.bonus.status === "expired" ? "border-line bg-slate-50" : "border-amber-200 bg-amber-50/60"}`}>
          <p className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[12px] font-semibold text-ink">
            <span className="truncate">{c.bonus.reward ? `${c.bonus.reward} sign-up bonus` : "Sign-up bonus"}</span>
            <BonusStatusBadge b={c.bonus} />
          </p>
          <BonusProgress bonus={c.bonus} />
        </div>
      )}

      <div className="mt-auto grid grid-cols-[minmax(0,1fr)] gap-0.5 text-[12.5px] text-ink-soft">
        <p className="tnum font-medium text-ink">{feeText(c)}</p>
        {rewards.length > 0 && <p className="truncate" title={rewards.map((r) => r.text).join(", ")}>{rewards.map((r) => r.text).join(" · ")}</p>}
        {(c.statement_day || c.due_day) && (
          <p className="tnum text-ink-mute">
            {c.statement_day ? `Closes ${fmtDate(nextDayOfMonth(c.statement_day, today))}` : ""}
            {c.statement_day && c.due_day ? " · " : ""}
            {c.due_day ? `Due ${fmtDate(nextDayOfMonth(c.due_day, today))}` : ""}
          </p>
        )}
      </div>
    </Link>
  );
}
