"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, ExternalLink, FileUp, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { CATEGORIES } from "@/lib/card-match";
import { analyzeCsv, toTransactions, type CsvFormat, type CsvMapping } from "@/lib/txn-csv";
import type { Txn } from "@/lib/wallet-types";
import { api } from "./wallet-utils";

type Props = { cardId: number; cardName: string };

const PAGE = 200;
const CHUNK = 500;
const MAX_FILE = 5 * 1024 * 1024;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const thisMonth = () => todayISO().slice(0, 7);

function monthRange(month: string): { from: string; to: string } {
  if (!/^\d{4}-\d{2}$/.test(month)) return { from: "", to: "" };
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const last = new Date(y, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

function dayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

function Amount({ value }: { value: number }) {
  return <span className={`tnum whitespace-nowrap font-medium ${value < 0 ? "text-brand-strong" : "text-ink"}`}>{usd.format(value)}</span>;
}

type Loaded = { key: string; rows: Txn[]; total: number; sum: number };
type Failed = { key: string; message: string };
type ImportState = { fileName: string; headers: string[]; rows: string[][]; mapping: CsvMapping; flip: boolean; format: CsvFormat };

export default function TransactionsPanel({ cardId, cardName }: Props) {
  const [month, setMonth] = useState(thisMonth());
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [panel, setPanel] = useState<"" | "add" | "import">("");
  const [confirmAll, setConfirmAll] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { from, to } = useMemo(() => monthRange(month), [month]);
  const key = `${cardId}|${from}|${to}|${dq}|${reload}`;

  useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let cancelled = false;
    const sp = new URLSearchParams({ limit: String(PAGE), offset: "0" });
    if (from) sp.set("from", from);
    if (to) sp.set("to", to);
    if (dq) sp.set("q", dq);
    void (async () => {
      const r = await api<{ transactions: Txn[]; total: number; sum: number }>(`/api/wallet/${cardId}/transactions?${sp}`);
      if (cancelled) return;
      if (r.ok) { setData({ key, rows: r.data.transactions, total: r.data.total, sum: r.data.sum }); setFailed(null); }
      else setFailed({ key, message: r.error });
    })();
    return () => { cancelled = true; };
  }, [key, cardId, from, to, dq]);

  const loading = !(data?.key === key) && !(failed?.key === key);
  const error = failed?.key === key ? failed.message : "";
  const current = data?.key === key ? data : null;
  const filtersActive = Boolean(month || dq);

  const refresh = useCallback(() => setReload((n) => n + 1), []);

  async function loadMore() {
    if (!current) return;
    setMoreBusy(true);
    const sp = new URLSearchParams({ limit: String(PAGE), offset: String(current.rows.length) });
    if (from) sp.set("from", from);
    if (to) sp.set("to", to);
    if (dq) sp.set("q", dq);
    const r = await api<{ transactions: Txn[]; total: number; sum: number }>(`/api/wallet/${cardId}/transactions?${sp}`);
    setMoreBusy(false);
    if (!r.ok) { setStatus({ kind: "error", text: r.error }); return; }
    setData((d) => (d && d.key === key ? { ...d, rows: [...d.rows, ...r.data.transactions], total: r.data.total, sum: r.data.sum } : d));
  }

  async function remove(id: number) {
    const r = await api(`/api/wallet/${cardId}/transactions?txn_id=${id}`, { method: "DELETE" });
    if (!r.ok) { setStatus({ kind: "error", text: r.error }); return; }
    refresh();
  }

  async function deleteAll() {
    if (!confirmAll) {
      setConfirmAll(true);
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      confirmTimer.current = setTimeout(() => setConfirmAll(false), 4000);
      return;
    }
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    setConfirmAll(false);
    const r = await api<{ deleted: number }>(`/api/wallet/${cardId}/transactions?all=1`, { method: "DELETE" });
    if (!r.ok) { setStatus({ kind: "error", text: r.error }); return; }
    setStatus({ kind: "ok", text: `Deleted ${r.data.deleted} transactions.` });
    refresh();
  }

  const groups = useMemo(() => {
    const out: { day: string; rows: Txn[]; sum: number }[] = [];
    for (const t of current?.rows ?? []) {
      const last = out[out.length - 1];
      if (last && last.day === t.posted_on) { last.rows.push(t); last.sum += t.amount; }
      else out.push({ day: t.posted_on, rows: [t], sum: t.amount });
    }
    return out;
  }, [current]);

  return (
    <section className="space-y-4" aria-label={`Transactions for ${cardName}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="section-title">Transactions</h2>
          <p className="truncate text-sm text-ink-mute">{cardName}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary btn-sm" aria-expanded={panel === "add"} onClick={() => setPanel(panel === "add" ? "" : "add")}>
            <Plus size={16} aria-hidden /> Add transaction
          </button>
          <button type="button" className="btn btn-secondary btn-sm" aria-expanded={panel === "import"} onClick={() => setPanel(panel === "import" ? "" : "import")}>
            <FileUp size={16} aria-hidden /> Import CSV
          </button>
          <Link href={`/wallet/transactions?card=${cardId}&range=all`} className="btn btn-secondary btn-sm"><ExternalLink size={16} aria-hidden /> Open in all transactions</Link>
          <button type="button" className={`btn btn-sm ${confirmAll ? "btn-danger" : "btn-ghost"}`} onClick={deleteAll} disabled={!current?.total && !confirmAll}>
            <Trash2 size={16} aria-hidden /> {confirmAll ? "Confirm delete all" : "Delete all"}
          </button>
        </div>
      </div>

      <div aria-live="polite">
        {status && (
          <div className={`notice ${status.kind === "error" ? "notice-error" : "notice-info"} flex items-start gap-2`} role={status.kind === "error" ? "alert" : "status"}>
            {status.kind === "error" ? <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> : <Check size={16} className="mt-0.5 shrink-0" aria-hidden />}
            <p className="min-w-0 flex-1 break-words">{status.text}</p>
            <button type="button" aria-label="Dismiss" onClick={() => setStatus(null)} className="-m-2 grid grid-cols-[minmax(0,1fr)] h-10 w-10 shrink-0 place-items-center rounded-lg opacity-70 hover:opacity-100">
              <X size={15} aria-hidden />
            </button>
          </div>
        )}
      </div>

      {panel === "add" && <AddForm cardId={cardId} onDone={(text) => { setStatus({ kind: "ok", text }); refresh(); }} onError={(text) => setStatus({ kind: "error", text })} />}
      {panel === "import" && (
        <ImportFlow
          cardId={cardId}
          onDone={(text) => { setStatus({ kind: "ok", text }); refresh(); }}
          onClose={() => setPanel("")}
        />
      )}

      <div className="surface surface-pad space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="field-label" htmlFor={`txn-month-${cardId}`}>Month</label>
            <div className="flex items-center gap-2">
              <input id={`txn-month-${cardId}`} type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} />
              <button type="button" className="chip" aria-pressed={month === ""} onClick={() => setMonth(month === "" ? thisMonth() : "")}>All time</button>
            </div>
          </div>
          <div className="min-w-0 flex-1" style={{ minWidth: "12rem" }}>
            <label className="field-label" htmlFor={`txn-q-${cardId}`}>Search</label>
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" aria-hidden />
              <input id={`txn-q-${cardId}`} type="search" className="input w-full pl-9" placeholder="Merchant or note" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
        </div>
        {current && (
          <dl className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
            <div className="flex gap-2"><dt className="text-ink-mute">Transactions</dt><dd className="tnum font-medium">{current.total}</dd></div>
            <div className="flex gap-2"><dt className="text-ink-mute">Net spend</dt><dd className="tnum font-medium">{usd.format(current.sum)}</dd></div>
          </dl>
        )}
      </div>

      {loading && (
        <div className="space-y-2" aria-busy="true" aria-label="Loading transactions">
          {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-14 rounded-lg" />)}
        </div>
      )}

      {error && (
        <div className="notice notice-error flex flex-wrap items-center gap-3" role="alert">
          <AlertTriangle size={16} aria-hidden />
          <p className="min-w-0 flex-1">{error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={refresh}><RefreshCw size={14} aria-hidden /> Retry</button>
        </div>
      )}

      {current && current.rows.length === 0 && (
        <div className="surface surface-pad space-y-3 text-center">
          <p className="text-ink-soft">
            {filtersActive ? "No transactions match these filters." : "No transactions yet. Add one or import a CSV from your card issuer."}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setPanel("add")}><Plus size={16} aria-hidden /> Add transaction</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPanel("import")}><FileUp size={16} aria-hidden /> Import CSV</button>
          </div>
        </div>
      )}

      {groups.length > 0 && (
        <div className="surface overflow-hidden">
          {groups.map((g) => (
            <div key={g.day} className="border-b border-line last:border-b-0">
              <div className="flex items-center justify-between bg-canvas px-4 py-2">
                <h3 className="eyebrow">{dayLabel(g.day)}</h3>
                <span className="tnum text-xs text-ink-mute">{usd.format(g.sum)}</span>
              </div>
              {/* mobile: stacked rows */}
              <ul className="divide-y divide-line md:hidden">
                {g.rows.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{t.merchant}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-mute">
                        <span className="badge">{catLabel(t.category)}</span>
                        {t.note && <span className="truncate">{t.note}</span>}
                      </p>
                    </div>
                    <Amount value={t.amount} />
                    <button type="button" aria-label={`Delete ${t.merchant}`} className="btn btn-ghost btn-sm !px-2" onClick={() => remove(t.id)}><Trash2 size={16} aria-hidden /></button>
                  </li>
                ))}
              </ul>
              {/* desktop: table */}
              <table className="hidden w-full text-sm md:table">
                <thead className="sr-only">
                  <tr><th>Date</th><th>Merchant</th><th>Category</th><th>Note</th><th>Amount</th><th>Delete</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {g.rows.map((t) => (
                    <tr key={t.id}>
                      <td className="tnum w-28 px-4 py-2.5 text-ink-mute">{t.posted_on}</td>
                      <td className="max-w-xs truncate px-2 py-2.5 font-medium">{t.merchant}</td>
                      <td className="px-2 py-2.5"><span className="badge">{catLabel(t.category)}</span></td>
                      <td className="max-w-[14rem] truncate px-2 py-2.5 text-ink-mute">{t.note}</td>
                      <td className="px-2 py-2.5 text-right"><Amount value={t.amount} /></td>
                      <td className="w-14 px-2 py-1 text-right">
                        <button type="button" aria-label={`Delete ${t.merchant}`} className="btn btn-ghost btn-sm !px-2" onClick={() => remove(t.id)}><Trash2 size={16} aria-hidden /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {current && current.rows.length < current.total && (
        <div className="text-center">
          <button type="button" className="btn btn-secondary" disabled={moreBusy} onClick={loadMore}>
            {moreBusy ? "Loading..." : `Load more (${current.total - current.rows.length} left)`}
          </button>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

function AddForm({ cardId, onDone, onError }: { cardId: number; onDone: (msg: string) => void; onError: (msg: string) => void }) {
  const [date, setDate] = useState(todayISO());
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const id = `txn-add-${cardId}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const amt = Number(amount);
    if (!date) return setErr("Pick a date.");
    if (!merchant.trim()) return setErr("Enter the merchant.");
    if (!amount.trim() || !Number.isFinite(amt) || amt === 0) return setErr("Enter a non-zero amount.");
    setBusy(true);
    const row: Record<string, unknown> = { posted_on: date, merchant: merchant.trim(), amount: amt };
    if (category) row.category = category;
    if (note.trim()) row.note = note.trim();
    const r = await api<{ added: number; skipped: number }>(`/api/wallet/${cardId}/transactions`, { method: "POST", body: { transactions: [row], source: "manual" } });
    setBusy(false);
    if (!r.ok) { setErr(r.error); onError(r.error); return; }
    setMerchant(""); setAmount(""); setNote("");
    onDone("Transaction added.");
  }

  return (
    <form onSubmit={submit} className="surface surface-pad space-y-3" aria-label="Add transaction">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        <div>
          <label className="field-label" htmlFor={`${id}-date`}>Date</label>
          <input id={`${id}-date`} type="date" className="input w-full" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-merchant`}>Merchant</label>
          <input id={`${id}-merchant`} className="input w-full" value={merchant} maxLength={200} onChange={(e) => setMerchant(e.target.value)} placeholder="Costco" required />
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-amount`}>Amount</label>
          <input id={`${id}-amount`} type="number" inputMode="decimal" step="0.01" className="input w-full" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="84.00" required />
          <p className="mt-1 text-xs text-ink-mute">Use a negative amount for a refund.</p>
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-cat`}>Category</label>
          <select id={`${id}-cat`} className="input w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Auto-detect</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className="field-label" htmlFor={`${id}-note`}>Note (optional)</label>
        <input id={`${id}-note`} className="input w-full" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </div>
      {err && <p className="text-sm text-red-700" role="alert">{err}</p>}
      <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving..." : "Save transaction"}</button>
    </form>
  );
}

// ---------------------------------------------------------------------------

function ImportFlow({ cardId, onDone, onClose }: { cardId: number; onDone: (msg: string) => void; onClose: () => void }) {
  const [imp, setImp] = useState<ImportState | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const id = `txn-imp-${cardId}`;

  const converted = useMemo(() => (imp ? toTransactions(imp.rows, imp.mapping, imp.flip) : null), [imp]);
  const preview = useMemo(() => (imp ? toTransactions(imp.rows.slice(0, 5), imp.mapping, imp.flip).transactions : []), [imp]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    setErr(""); setProgress("");
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > MAX_FILE) { setErr("That file is larger than 5 MB."); e.target.value = ""; return; }
    try {
      const a = analyzeCsv(await f.text());
      if (!a.rows.length) { setErr("No data rows found in that file."); setImp(null); return; }
      setImp({ fileName: f.name, headers: a.headers, rows: a.rows, mapping: a.format.mapping, flip: a.format.flipSign, format: a.format });
    } catch {
      setErr("Could not read that file.");
    }
  }

  function reset() {
    setImp(null); setErr(""); setProgress("");
    if (fileRef.current) fileRef.current.value = "";
  }

  function setCol(field: keyof CsvMapping, value: string) {
    setImp((s) => (s ? { ...s, mapping: { ...s.mapping, [field]: Number(value) } } : s));
  }

  async function confirm() {
    if (!imp || !converted || !converted.transactions.length) return;
    setBusy(true); setErr("");
    const all = converted.transactions;
    let added = 0, skipped = 0;
    for (let i = 0; i < all.length; i += CHUNK) {
      setProgress(`Imported ${i} of ${all.length}`);
      const r = await api<{ added: number; skipped: number }>(`/api/wallet/${cardId}/transactions`, { method: "POST", body: { transactions: all.slice(i, i + CHUNK), source: "csv" } });
      if (!r.ok) {
        setBusy(false);
        setErr(`${r.error} (${added} added before the error; re-importing the same file skips those.)`);
        if (added) onDone(`Added ${added}, skipped ${skipped} duplicates before an error.`);
        return;
      }
      added += r.data.added; skipped += r.data.skipped;
    }
    setBusy(false); setProgress("");
    onDone(`Added ${added}, skipped ${skipped} duplicates.`);
    reset();
  }

  const colSelect = (label: string, field: keyof CsvMapping) => (
    <div>
      <label className="field-label" htmlFor={`${id}-${field}`}>{label}</label>
      <select id={`${id}-${field}`} className="input w-full" value={imp!.mapping[field]} onChange={(e) => setCol(field, e.target.value)}>
        <option value={-1}>(none)</option>
        {imp!.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
      </select>
    </div>
  );

  return (
    <div className="surface surface-pad space-y-4" aria-label="Import CSV">
      <div className="flex items-start justify-between gap-3">
        <div>
          <label className="field-label" htmlFor={`${id}-file`}>CSV file from your card issuer</label>
          <input ref={fileRef} id={`${id}-file`} type="file" accept=".csv,text/csv" onChange={onFile} disabled={busy} className="block w-full text-sm" />
        </div>
        <button type="button" className="btn btn-ghost btn-sm" aria-label="Close import" onClick={() => { reset(); onClose(); }}><X size={16} aria-hidden /></button>
      </div>
      <p className="text-xs text-ink-mute">Only the rows you import are stored. Nothing is shared and you can delete them any time.</p>
      {err && <p className="notice notice-error" role="alert">{err}</p>}

      {imp && converted && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="badge badge-brand">{imp.format.name}</span>
            <span className="text-ink-mute">{imp.fileName} - {imp.rows.length} rows</span>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {colSelect("Date", "date")}
            {colSelect("Description", "description")}
            {colSelect("Amount", "amount")}
            {colSelect("Debit", "debit")}
            {colSelect("Credit", "credit")}
          </div>
          <p className="text-xs text-ink-mute">Use Amount, or Debit and Credit. When Amount is set it wins.</p>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={imp.flip} disabled={imp.mapping.amount < 0} onChange={(e) => setImp({ ...imp, flip: e.target.checked })} />
            Purchases are shown as negative numbers in this file
          </label>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="eyebrow pb-1 text-left">First {preview.length} rows as they will be imported</caption>
              <thead><tr className="text-left text-ink-mute"><th className="py-1 pr-3 font-medium">Date</th><th className="py-1 pr-3 font-medium">Merchant</th><th className="py-1 text-right font-medium">Amount</th></tr></thead>
              <tbody className="divide-y divide-line">
                {preview.map((t, i) => (
                  <tr key={i}><td className="tnum py-1.5 pr-3">{t.posted_on}</td><td className="max-w-[16rem] truncate py-1.5 pr-3">{t.merchant}</td><td className="py-1.5 text-right"><Amount value={t.amount} /></td></tr>
                ))}
                {preview.length === 0 && <tr><td colSpan={3} className="py-2 text-ink-mute">No readable rows with this mapping.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="text-sm" aria-live="polite">
            {converted.transactions.length} transactions will be imported
            {converted.skipped > 0 && `, ${converted.skipped} rows skipped (bad date or amount)`}.
            {progress && <span className="ml-2 text-ink-mute">{progress}</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy || converted.transactions.length === 0} onClick={confirm}>
              {busy ? "Importing..." : `Import ${converted.transactions.length} transactions`}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={reset}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
