"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, FileUp, ClipboardPaste } from "lucide-react";
import Sheet from "@/components/wallet/Sheet";
import { api } from "@/components/wallet/wallet-utils";
import type { CsvMapping } from "@/lib/txn-csv";
import type { SignMode } from "@/lib/txn-ofx";
import type { DateOrder } from "@/lib/txn-qif";
import { MAX_FILE_BYTES } from "@/lib/txn-types";
import type { ImportPreviewRow } from "@/lib/txn-import";
import { catLabel, money } from "./format";
import { csvRows, parseAny, parseCsvText, parseOfxText, parseQifText, type Parsed } from "./parse-upload";
import SkippedRows from "./SkippedRows";
import type { CardLite } from "./types";

const CHUNK = 500;
type Dry = { added: number; duplicates: number; unmatched: number; unmatchedNames: string[]; ruled: number; preview: ImportPreviewRow[] };

type DryResponse = { added?: number; skipped?: number; unmatched_count?: number; unmatched?: { card: string }[]; rules_applied?: number; preview?: ImportPreviewRow[] };
function readDry(d: DryResponse): Dry {
  return {
    added: d.added ?? 0,
    duplicates: d.skipped ?? 0,
    unmatched: d.unmatched_count ?? 0,
    unmatchedNames: [...new Set((d.unmatched ?? []).map((x) => x.card).filter(Boolean))].slice(0, 6),
    ruled: d.rules_applied ?? 0,
    preview: d.preview ?? [],
  };
}

export default function UploadSheet({ cards, onClose, onDone }: { cards: CardLite[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [paste, setPaste] = useState("");
  const [sign, setSign] = useState<SignMode>("auto");
  const [dateOrder, setDateOrder] = useState<DateOrder>("auto");
  const [dflt, setDflt] = useState(cards.length === 1 ? String(cards[0].id) : "");
  const [dry, setDry] = useState<Dry | null>(null);
  const [dryErr, setDryErr] = useState("");
  const [dryBusy, setDryBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const id = "upl";

  const rows = useMemo(() => parsed?.rows ?? [], [parsed]);

  // dry run through the real endpoint (duplicates, unmatched cards)
  useEffect(() => {
    if (!rows.length) return;
    let off = false;
    const t = setTimeout(async () => {
      setDryBusy(true); setDryErr("");
      const tot: Dry = { added: 0, duplicates: 0, unmatched: 0, unmatchedNames: [], ruled: 0, preview: [] };
      for (let i = 0; i < rows.length; i += 1000) {
        const r = await api<DryResponse>("/api/wallet/transactions/import", { method: "POST", body: { rows: rows.slice(i, i + 1000), ...(dflt ? { default_card_id: Number(dflt) } : {}), dry_run: true } });
        if (off) return;
        if (!r.ok) { setDryBusy(false); setDry(null); setDryErr(r.error); return; }
        const d = readDry(r.data);
        tot.added += d.added; tot.duplicates += d.duplicates; tot.unmatched += d.unmatched; tot.ruled += d.ruled;
        if (i === 0) tot.preview = d.preview;
        tot.unmatchedNames = [...new Set([...tot.unmatchedNames, ...d.unmatchedNames])].slice(0, 6);
      }
      if (!off) { setDry(tot); setDryBusy(false); }
    }, 350);
    return () => { off = true; clearTimeout(t); setDry(null); };
  }, [rows, dflt]);

  function take(p: Parsed) {
    setErr("");
    if (p.error) { setErr(p.error); setParsed(null); return; }
    if (!p.rows.length) {
      // keep the list of unreadable rows on screen so the user can see why nothing was readable
      setErr(`No usable rows found${p.reasons.length ? ` (${p.reasons.join(", ")})` : ""}.`);
      setParsed(p.skipped > 0 ? p : null);
      return;
    }
    setParsed(p);
  }
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) { setErr("That file is larger than 5 MB."); e.target.value = ""; return; }
    try { take(parseAny(await f.text(), f.name, { sign, dateOrder })); } catch { setErr("Could not read that file."); }
  }
  function reset() { setParsed(null); setErr(""); setDry(null); if (fileRef.current) fileRef.current.value = ""; }

  function reparse(next: { sign?: SignMode; dateOrder?: DateOrder }) {
    if (!parsed) return;
    const s = next.sign ?? sign, o = next.dateOrder ?? dateOrder;
    if (next.sign) setSign(next.sign);
    if (next.dateOrder) setDateOrder(next.dateOrder);
    if (parsed.kind === "ofx") take(parseOfxText(parsed.text, parsed.fileName, s));
    if (parsed.kind === "qif") take(parseQifText(parsed.text, parsed.fileName, s, o));
  }
  function csvChange(patch: Partial<NonNullable<Parsed["csv"]>>) {
    if (!parsed?.csv) return;
    const csv = { ...parsed.csv, ...patch };
    setParsed({ ...parsed, csv, ...csvRows(csv) });
  }

  async function confirm() {
    if (!parsed) return;
    setBusy(true); setErr("");
    let added = 0, dup = 0, unmatched = 0;
    for (let i = 0; i < rows.length; i += CHUNK) {
      setProgress(`Imported ${i} of ${rows.length}`);
      const r = await api<DryResponse>("/api/wallet/transactions/import", { method: "POST", body: { rows: rows.slice(i, i + CHUNK), ...(dflt ? { default_card_id: Number(dflt) } : {}) } });
      if (!r.ok) {
        setBusy(false); setProgress("");
        setErr(`${r.error} (${added} added before the error. Importing the same file again skips those.)`);
        return;
      }
      const d = readDry(r.data);
      added += d.added; dup += d.duplicates; unmatched += d.unmatched;
    }
    setBusy(false); setProgress("");
    onDone(`Added ${added} transaction${added === 1 ? "" : "s"}${dup ? `, skipped ${dup} duplicate${dup === 1 ? "" : "s"}` : ""}${unmatched ? `, ${unmatched} not matched to a card` : ""}.`);
  }

  const csv = parsed?.csv;
  const importable = dry ? dry.added : 0;
  const colSelect = (label: string, field: keyof CsvMapping) => (
    <div key={field}>
      <label className="field-label" htmlFor={`${id}-${field}`}>{label}</label>
      <select id={`${id}-${field}`} className="input" value={csv!.mapping[field]} onChange={(e) => csvChange({ mapping: { ...csv!.mapping, [field]: Number(e.target.value) } })}>
        <option value={-1}>(none)</option>
        {csv!.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
      </select>
    </div>
  );

  return (
    <Sheet
      open
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      title="Upload transactions"
      description="CSV, OFX / QFX, QIF, a JSON or YAML list, or pasted rows. Read on this device; only date, merchant, amount and note are sent."
      scrollKey={parsed ? "preview" : "pick"}
      footer={parsed && (
        <div className="space-y-1.5">
          {progress && <p className="text-xs text-ink-mute" aria-live="polite">{progress}</p>}
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={reset}>Back</button>
            <button type="button" className="btn btn-primary flex-1 sm:flex-none" disabled={busy || dryBusy || importable <= 0} onClick={confirm}>
              {busy ? "Importing..." : dryBusy ? "Checking..." : `Import ${importable.toLocaleString("en-US")} transaction${importable === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      )}
    >
      {!parsed && (
        <div className="space-y-4">
          <div>
            <label className="field-label" htmlFor={`${id}-file`}>File from your card issuer</label>
            <input ref={fileRef} id={`${id}-file`} type="file" accept=".csv,.ofx,.qfx,.qif,.json,.yaml,.yml,.txt,text/csv,text/plain" onChange={onFile} className="mt-1 block w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-line-strong file:bg-white file:px-4 file:text-sm file:font-semibold" />
            <p className="mt-1 text-xs text-ink-mute">Up to 5 MB. Credentials inside OFX files are ignored unread.</p>
          </div>
          <p className="flex items-center gap-3 text-xs text-ink-mute"><span className="h-px flex-1 bg-line" /> or paste rows <span className="h-px flex-1 bg-line" /></p>
          <div>
            <label className="field-label" htmlFor={`${id}-paste`}>Paste copied statement rows</label>
            <textarea id={`${id}-paste`} className="input min-h-32 font-mono !text-[13px]" rows={6} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"12/03/2026\tCOSTCO WHSE #123\t84.12\n12/04/2026, Netflix, 15.49"} spellCheck={false} />
            <button type="button" className="btn btn-secondary mt-2" disabled={!paste.trim()} onClick={() => take(parseCsvText(paste, "", "paste"))}><ClipboardPaste size={16} aria-hidden /> Read pasted rows</button>
          </div>
          {err && <p className="notice notice-error" role="alert">{err}</p>}
        </div>
      )}

      {parsed && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="badge badge-brand"><FileUp size={12} aria-hidden /> {parsed.label}</span>
            <span className="text-ink-mute">{parsed.fileName || "pasted"} · {rows.length.toLocaleString("en-US")} row{rows.length === 1 ? "" : "s"}{parsed.skipped ? `, ${parsed.skipped} unreadable skipped` : ""}</span>
          </div>
          {parsed.notes.map((n) => <p key={n} className="text-xs text-ink-mute">{n}</p>)}
          <SkippedRows issues={parsed.issues} skipped={parsed.skipped} />
          {parsed.accounts && parsed.accounts.length > 0 && (
            <p className="text-xs text-ink-mute">Accounts in this file: {parsed.accounts.map((a) => `...${a.last4 || "?"} (${a.rows} rows)`).join(", ")}</p>
          )}

          {(parsed.kind === "ofx" || parsed.kind === "qif") && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
              <div>
                <label className="field-label" htmlFor={`${id}-sign`}>Amount signs</label>
                <select id={`${id}-sign`} className="input" value={sign} onChange={(e) => reparse({ sign: e.target.value as SignMode })}>
                  <option value="auto">Detect automatically</option>
                  <option value="flip">Purchases are negative in the file</option>
                  <option value="keep">Purchases are already positive</option>
                </select>
              </div>
              {parsed.kind === "qif" && (
                <div>
                  <label className="field-label" htmlFor={`${id}-do`}>Date order</label>
                  <select id={`${id}-do`} className="input" value={dateOrder} onChange={(e) => reparse({ dateOrder: e.target.value as DateOrder })}>
                    <option value="auto">Detect automatically</option>
                    <option value="mdy">Month / day / year</option>
                    <option value="dmy">Day / month / year</option>
                  </select>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="field-label" htmlFor={`${id}-card`}>Card for rows without a matching card</label>
            <select id={`${id}-card`} className="input" value={dflt} onChange={(e) => setDflt(e.target.value)}>
              <option value="">None (skip those rows)</option>
              {cards.map((c) => <option key={c.id} value={c.id}>{c.display_name}{c.last4 ? ` ${c.last4}` : ""}</option>)}
            </select>
          </div>

          {csv && (
            <div className="space-y-3">
              <details className="group rounded-xl border border-line px-3 group-open:pb-3" open={parsed.notes.length > 0}>
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium">Columns and signs<ChevronDown size={16} aria-hidden className="text-ink-mute transition-transform group-open:rotate-180" /></summary>
                <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
                  {colSelect("Date", "date")}{colSelect("Description", "description")}{colSelect("Amount", "amount")}{colSelect("Debit", "debit")}{colSelect("Credit", "credit")}
                </div>
                <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" className="h-5 w-5" checked={csv.flip} disabled={csv.mapping.amount < 0} onChange={(e) => csvChange({ flip: e.target.checked })} /> Purchases are negative numbers in this file
                </label>
              </details>
              {csv.cardCol >= 0 && (
                <label className="flex min-h-11 items-start gap-2.5 text-sm">
                  <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={csv.routeByCard} onChange={(e) => csvChange({ routeByCard: e.target.checked })} />
                  <span>Route rows to cards by the last 4 digits in &ldquo;{csv.headers[csv.cardCol]}&rdquo;<span className="block text-xs text-ink-mute">Only the last 4 digits are kept.</span></span>
                </label>
              )}
            </div>
          )}

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-live="polite">
            {[
              { l: "New", v: dry ? dry.added : null },
              { l: "Duplicates", v: dry ? dry.duplicates : null },
              { l: "No card match", v: dry ? dry.unmatched : null },
              { l: "Rules will label", v: dry ? dry.ruled : null },
            ].map((x) => (
              <div key={x.l} className="rounded-xl border border-line p-2.5">
                <dt className="eyebrow">{x.l}</dt>
                <dd className="tnum text-lg font-semibold">{x.v === null ? "..." : x.v.toLocaleString("en-US")}</dd>
              </div>
            ))}
          </dl>
          {dryErr && <p className="notice notice-error" role="alert">{dryErr}</p>}
          {dry && dry.unmatched > 0 && (
            <p className="notice flex items-start gap-2"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /><span>{dry.unmatched} row{dry.unmatched === 1 ? " does" : "s do"} not match a card{dry.unmatchedNames.length ? ` (${dry.unmatchedNames.join(", ")})` : ""} and will be skipped. Pick a card above to import them there, or add the missing card to your wallet first.</span></p>
          )}

          {dry && (
            <div>
              <h3 className="eyebrow pb-1">First {dry.preview.length} rows as they will be imported</h3>
              <ul className="divide-y divide-line rounded-xl border border-line">
                {dry.preview.map((r) => (
                  <li key={r.row} className={`px-3 py-2 ${r.duplicate ? "bg-slate-50 text-ink-mute" : ""}`}>
                    <p className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate font-medium">{r.merchant}</span>
                      <span className={`tnum shrink-0 ${r.amount < 0 ? "text-brand-strong" : ""}`}>{money(r.amount)}</span>
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-ink-mute">
                      <span className="tnum">{r.posted_on}</span>
                      {r.duplicate && <span className="badge badge-amber">Duplicate</span>}
                      {r.user_card_id ? <span className="badge max-w-[10rem] truncate">{r.card_name}</span> : <span className="badge badge-amber">No card</span>}
                      {r.category && <span className="badge badge-brand">{catLabel(r.category)}</span>}
                      {r.labels.map((l) => <span key={l} className="badge badge-blue">{l}</span>)}
                      {r.excluded ? <span className="badge badge-red">Excluded</span> : null}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {err && <p className="notice notice-error" role="alert">{err}</p>}
        </div>
      )}
    </Sheet>
  );
}
