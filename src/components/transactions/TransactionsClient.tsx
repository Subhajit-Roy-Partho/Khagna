"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { AlertTriangle, BarChart3, CheckSquare, ChevronLeft, Download, FileUp, Plus, RefreshCw, Scale, Tag } from "lucide-react";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import { NoticeBar, useNotice } from "@/components/wallet/Notice";
import { api } from "@/components/wallet/wallet-utils";
import FilterBar from "./FilterBar";
import TxnList from "./TxnList";
import EditSheet from "./EditSheet";
import BulkBar, { type BulkAction } from "./BulkBar";
import LabelsSheet, { fetchLabels } from "./LabelsSheet";
import RulesSheet from "./RulesSheet";
import UploadSheet from "./UploadSheet";
import AddTransactionSheet from "./AddTransactionSheet";
import { useWalletCards } from "./use-wallet-cards";
import { EMPTY_FILTERS, RANGES, filterParams, money, rangeDates } from "./format";
import type { Filters, LabelInfo, TxRow } from "./types";

const PAGE = 50;
type Initial = Partial<Record<"card" | "category" | "label" | "q" | "from" | "to" | "range" | "review" | "excluded" | "min" | "max", string>>;

function initialFilters(i: Initial): Filters {
  const f: Filters = { ...EMPTY_FILTERS };
  f.card = /^\d+$/.test(i.card ?? "") ? i.card! : "";
  f.category = i.category ?? ""; f.label = i.label ?? ""; f.q = i.q ?? "";
  f.min = i.min ?? ""; f.max = i.max ?? "";
  f.review = i.review === "1";
  if (i.excluded === "1" || i.excluded === "all") f.excluded = i.excluded;
  const preset = RANGES.find((r) => r.id === i.range);
  if (i.from || i.to) { f.range = "custom"; f.from = i.from ?? ""; f.to = i.to ?? ""; }
  else if (preset) { f.range = preset.id; Object.assign(f, rangeDates(preset.id)); }
  else if (f.card || f.category || f.label || f.q || f.review) { f.range = "all"; f.from = ""; f.to = ""; }
  return f;
}

type Page = { rows: TxRow[]; total: number; sum: number };
const readPage = (d: { transactions?: TxRow[]; rows?: TxRow[]; total?: number; sum?: number }): Page => ({
  rows: (d.transactions ?? d.rows ?? []).map((r) => ({ ...r, labels: r.labels ?? [] })),
  total: d.total ?? 0,
  sum: d.sum ?? 0,
});

export default function TransactionsClient({ initial }: { initial: Initial }) {
  const { status } = useSession();
  if (status === "loading") return <div className="space-y-3" aria-busy="true" aria-label="Loading"><div className="skeleton h-10 w-48" /><div className="skeleton h-32" /><div className="skeleton h-64" /></div>;
  if (status === "unauthenticated") {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Head />
        <SignInPrompt text="Sign in to upload statements, label your transactions and see where your money goes." />
      </div>
    );
  }
  return <TransactionsView initial={initial} />;
}

function Head({ children }: { children?: React.ReactNode }) {
  return (
    <div>
      <Link href="/wallet" className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-ink-mute hover:text-ink"><ChevronLeft size={16} aria-hidden /> Wallet</Link>
      <div className="page-header">
        <div>
          <h1 className="page-title">Transactions</h1>
          <p className="page-sub">Every card in one list. Label, fix and analyse your spending. Only you can see this.</p>
        </div>
        {children}
      </div>
    </div>
  );
}

function TransactionsView({ initial }: { initial: Initial }) {
  // Next keeps the old scroll offset when the new page's first element is already in view; start at the top
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, []);
  const [filters, setFilters] = useState<Filters>(() => initialFilters(initial));
  const { cards } = useWalletCards();
  const [labels, setLabels] = useState<LabelInfo[]>([]);
  const [page, setPage] = useState<{ key: string; rows: TxRow[]; total: number; sum: number; next: number } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [filterKey, setFilterKey] = useState(0);
  const { notice, show, clear } = useNotice();

  const [editing, setEditing] = useState<TxRow | null>(null);
  const [sheet, setSheet] = useState<"" | "upload" | "add" | "labels" | "rules">("");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ ids: number[]; one?: TxRow } | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [delErr, setDelErr] = useState("");

  const qs = useMemo(() => filterParams(filters).toString(), [filters]);
  const key = `${qs}|${reload}`;

  const refreshLabels = useCallback(async () => { const l = await fetchLabels(); if (l) setLabels(l); }, []);
  useEffect(() => { let off = false; void fetchLabels().then((l) => { if (!off && l) setLabels(l); }); return () => { off = true; }; }, []);

  // keep the URL shareable / reload-safe without a navigation
  useEffect(() => {
    const sp = filterParams(filters);
    sp.set("range", filters.range);
    window.history.replaceState(null, "", `/wallet/transactions?${sp}`);
  }, [filters]);

  useEffect(() => {
    let off = false;
    void (async () => {
      const r = await api<{ transactions?: TxRow[]; rows?: TxRow[]; total?: number; sum?: number }>(`/api/wallet/transactions?${qs}&page=1&pageSize=${PAGE}`);
      if (off) return;
      if (r.ok) { const p = readPage(r.data); setPage({ key, ...p, next: 2 }); setFailed(null); }
      else setFailed({ key, message: r.error });
    })();
    return () => { off = true; };
  }, [qs, key]);

  const current = page?.key === key ? page : null;
  const loading = !current && failed?.key !== key;
  const error = failed?.key === key ? failed.message : "";
  const filtersActive = Boolean(filters.card || filters.category || filters.label || filters.q.trim() || filters.min || filters.max || filters.review || filters.excluded !== "0");
  const refresh = useCallback(() => { setSelected(new Set()); setReload((n) => n + 1); }, []);

  async function loadMore() {
    if (!current) return;
    setMoreBusy(true);
    const r = await api<{ transactions?: TxRow[]; rows?: TxRow[]; total?: number; sum?: number }>(`/api/wallet/transactions?${qs}&page=${current.next}&pageSize=${PAGE}`);
    setMoreBusy(false);
    if (!r.ok) return show("error", r.error);
    const p = readPage(r.data);
    setPage((s) => {
      if (!s || s.key !== key) return s;
      const have = new Set(s.rows.map((x) => x.id));
      return { ...s, rows: [...s.rows, ...p.rows.filter((x) => !have.has(x.id))], total: p.total, sum: p.sum, next: s.next + 1 };
    });
  }

  /** Total and net sum after a change, without reloading the loaded pages. */
  async function refreshTotals() {
    const r = await api<{ total?: number; sum?: number }>(`/api/wallet/transactions?${qs}&page=1&pageSize=1`);
    if (r.ok) setPage((s) => (s && s.key === key ? { ...s, total: r.data.total ?? s.total, sum: r.data.sum ?? s.sum } : s));
  }

  function onSaved(row: TxRow, message: string) {
    setEditing(null);
    setPage((s) => (s ? { ...s, rows: s.rows.map((x) => (x.id === row.id ? { ...x, ...row, card_name: row.card_name || x.card_name } : x)) } : s));
    show("ok", message);
    void refreshLabels();
    void refreshTotals();
    if (message.includes("Rule created")) setReload((n) => n + 1);
  }

  const toggle = useCallback((id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const open = useCallback((t: TxRow) => setEditing(t), []);

  async function bulk(a: BulkAction, summary: string) {
    const ids = [...selected].slice(0, 500);
    if (!ids.length) return;
    setBulkBusy(true);
    const r = await api("/api/wallet/transactions/bulk", { method: "POST", body: { ids, ...a } });
    setBulkBusy(false);
    if (!r.ok) return show("error", r.error);
    show("ok", selected.size > 500 ? `${summary} (first 500 only)` : summary);
    void refreshLabels();
    refresh();
  }

  async function doDelete() {
    if (!confirm) return;
    setDelBusy(true); setDelErr("");
    const r = await api("/api/wallet/transactions/bulk", { method: "POST", body: { ids: confirm.ids, delete: true } });
    setDelBusy(false);
    if (!r.ok) return setDelErr(r.error);
    const n = confirm.ids.length;
    setConfirm(null); setEditing(null);
    show("ok", `Deleted ${n} transaction${n === 1 ? "" : "s"}.`);
    refresh();
  }

  const exportHref = `/api/wallet/transactions/export?${new URLSearchParams([["format", "csv"], ...filterParams(filters)])}`;
  const empty = current && current.rows.length === 0;
  const neverAny = empty && !filtersActive && filters.range === "all";
  const rangeText = filters.range === "custom" ? "" : RANGES.find((r) => r.id === filters.range)?.label.toLowerCase();

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Head>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => setSheet("add")}><Plus size={16} aria-hidden /> Add transaction</button>
          <button type="button" className="btn btn-secondary" onClick={() => setSheet("upload")}><FileUp size={16} aria-hidden /> Upload</button>
          <Link href="/wallet/analysis" className="btn btn-secondary"><BarChart3 size={16} aria-hidden /> Analysis</Link>
        </div>
      </Head>

      <NoticeBar notice={notice} onClose={clear} />

      <FilterBar key={filterKey} filters={filters} onChange={setFilters} cards={cards} labels={labels} />

      <div className="flex flex-wrap items-center gap-2">
        <dl className="mr-auto flex flex-wrap gap-x-5 gap-y-0.5 text-sm" aria-live="polite">
          <div className="flex gap-1.5"><dt className="text-ink-mute">Transactions</dt><dd className="tnum font-semibold">{current ? current.total.toLocaleString("en-US") : "..."}</dd></div>
          <div className="flex gap-1.5"><dt className="text-ink-mute">Net</dt><dd className="tnum font-semibold">{current ? money(current.sum) : "..."}</dd></div>
        </dl>
        <button type="button" className="btn btn-secondary btn-sm" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setSelected(new Set()); }}><CheckSquare size={15} aria-hidden /> {selecting ? "Cancel select" : "Select"}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSheet("labels")}><Tag size={15} aria-hidden /> Labels</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSheet("rules")}><Scale size={15} aria-hidden /> Rules</button>
        <a href={exportHref} download className="btn btn-secondary btn-sm"><Download size={15} aria-hidden /> Export CSV</a>
      </div>

      {loading && (
        <div className="space-y-2" aria-busy="true" aria-label="Loading transactions">
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-14 rounded-lg" />)}
        </div>
      )}
      {error && (
        <div className="notice notice-error flex flex-wrap items-center gap-3" role="alert">
          <AlertTriangle size={16} aria-hidden />
          <p className="min-w-0 flex-1">{error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={refresh}><RefreshCw size={14} aria-hidden /> Retry</button>
        </div>
      )}

      {empty && (
        <div className="surface surface-pad space-y-3 text-center">
          {neverAny ? (
            <>
              <h2 className="section-title">Upload a statement or paste rows to see where your money goes</h2>
              <p className="mx-auto max-w-md text-sm text-ink-mute">Export a CSV, OFX, QFX or QIF file from your card issuer, or paste copied rows. We keep only the date, merchant, amount and note.</p>
            </>
          ) : (
            <p className="text-ink-soft">No transactions match these filters{rangeText ? ` in ${rangeText}` : ""}.</p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="btn btn-primary" onClick={() => setSheet("upload")}><FileUp size={16} aria-hidden /> Upload or paste</button>
            {!neverAny && <button type="button" className="btn btn-secondary" onClick={() => { setFilterKey((n) => n + 1); setFilters({ ...EMPTY_FILTERS, range: "all", from: "", to: "" }); }}>Show all time</button>}
          </div>
        </div>
      )}

      {current && current.rows.length > 0 && (
        <TxnList rows={current.rows} selecting={selecting} selected={selected} onOpen={open} onToggle={toggle} />
      )}
      {current && current.rows.length > 0 && current.rows.length < current.total && (
        <div className="text-center">
          <button type="button" className="btn btn-secondary" disabled={moreBusy} onClick={loadMore}>
            {moreBusy ? "Loading..." : `Load more (${(current.total - current.rows.length).toLocaleString("en-US")} left)`}
          </button>
        </div>
      )}

      {selecting && (
        <BulkBar
          count={selected.size}
          total={current?.rows.length ?? 0}
          labels={labels}
          busy={bulkBusy}
          onApply={bulk}
          onDelete={() => { setDelErr(""); setConfirm({ ids: [...selected].slice(0, 500) }); }}
          onSelectAll={() => setSelected(new Set((current?.rows ?? []).slice(0, 500).map((r) => r.id)))}
          onDone={() => { setSelecting(false); setSelected(new Set()); }}
        />
      )}

      {editing && (
        <EditSheet
          key={editing.id}
          row={editing}
          labels={labels}
          onClose={() => setEditing(null)}
          onSaved={(r) => onSaved(r.row, r.message)}
          onDelete={(row) => { setDelErr(""); setConfirm({ ids: [row.id], one: row }); }}
        />
      )}
      {sheet === "add" && <AddTransactionSheet cards={cards} onClose={() => setSheet("")} onDone={(msg) => { setSheet(""); show("ok", msg); refresh(); }} />}
      {sheet === "upload" && <UploadSheet cards={cards} onClose={() => setSheet("")} onDone={(msg) => { setSheet(""); show("ok", msg); void refreshLabels(); refresh(); }} />}
      {sheet === "labels" && <LabelsSheet labels={labels} onClose={() => setSheet("")} onChanged={() => { void refreshLabels(); setReload((n) => n + 1); }} />}
      {sheet === "rules" && <RulesSheet labels={labels} onClose={() => setSheet("")} onChanged={(msg) => { void refreshLabels(); setReload((n) => n + 1); if (msg) show("ok", msg); }} />}
      {confirm && (
        <ConfirmDialog
          open
          title={confirm.one ? "Delete this transaction?" : `Delete ${confirm.ids.length} transactions?`}
          message={confirm.one ? `${confirm.one.merchant} (${money(confirm.one.amount)}) will be permanently removed.` : "They are permanently removed from your wallet. Export a copy first if you may want them."}
          confirmLabel="Delete"
          busy={delBusy}
          error={delErr}
          onConfirm={doDelete}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
