"use client";
// Drop zone and auto analyzer (docs/29): drop several bank / card downloads, check what was recognised, press once.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { AlertTriangle, Check, Loader2, Upload, X } from "lucide-react";
import type { WalletCard } from "@/lib/wallet-types";
import type { BankAccount } from "@/lib/accounts-types";
import { parseCsvRecords, type CsvMapping } from "@/lib/txn-csv";
import type { GroupResult } from "@/lib/import/upload";
import { useReader } from "@/components/ai/reader";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { api, fmtDate, usd } from "@/components/wallet/wallet-utils";
import ImportAnalysisView from "./ImportAnalysisView";
import ExportGuides from "./ExportGuides";

type Choice = { target: string; mapping?: CsvMapping; flip?: boolean };
type Entry = { id: string; key: string; fileName: string; content: string; result: GroupResult; choice: Choice; busy: boolean };
type Upload = { results: GroupResult[]; card_ids: number[]; account_ids: number[] };

const MAX_FILE = 2_000_000;

export default function FileImport() {
  const { status } = useSession();
  if (status === "loading") return <div className="skeleton h-40" aria-busy="true" />;
  if (status === "unauthenticated") return <SignInPrompt text="Sign in to import your files." />;
  return <Importer />;
}

/** The request item for one group, from what the user chose. */
function item(e: Pick<Entry, "fileName" | "content" | "choice" | "result">) {
  const { target, mapping, flip } = e.choice;
  const [type, id] = target.split(":");
  const base = { name: e.fileName, content: e.content, group: e.result.group, mapping, flip };
  if (type === "card") return { ...base, card_id: Number(id) };
  if (type === "account") return { ...base, account_id: Number(id) };
  if (type === "new-card" || type === "new-account") {
    const kind = type === "new-card" ? "card" : "account";
    const s = e.result.suggested;
    const bank = s?.bank || e.result.institution || (kind === "account" ? "My bank" : "");
    const tail = e.result.last4 ? ` ${e.result.last4}` : "";
    const name = s?.name || (kind === "account" ? `Checking${tail}` : `${bank ? `${bank} ` : ""}card${tail}`);
    return { ...base, kind, create: { bank, name, type: s?.type ?? e.result.account_type, last4: e.result.last4 ?? "" } };
  }
  return base;
}

const firstChoice = (r: GroupResult): string => {
  if (r.target) return `${r.target.type}:${r.target.id}`;
  if (r.last4 && r.kind !== "unknown") return r.kind === "card" ? "new-card" : "new-account";
  return "";
};

function Importer() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [wallet, setWallet] = useState<{ cards: WalletCard[]; accounts: BankAccount[] }>({ cards: [], accounts: [] });
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState<{ lines: string[]; cards: number[]; accounts: number[] } | null>(null);
  const [over, setOver] = useState(false);
  const [round, setRound] = useState(0);
  const seq = useRef(0);
  const reader = useReader();

  useEffect(() => {
    let live = true;
    void Promise.all([api<{ cards: WalletCard[] }>("/api/wallet"), api<{ accounts: BankAccount[] }>("/api/wallet/accounts")]).then(([c, a]) => {
      if (live) setWallet({ cards: c.ok ? c.data.cards : [], accounts: a.ok ? a.data.accounts : [] });
    });
    return () => { live = false; };
  }, [round]);

  const update = (id: string, p: Partial<Entry>) => setEntries((cur) => cur.map((e) => (e.id === id ? { ...e, ...p } : e)));

  async function add(list: FileList | File[]) {
    setReading(true);
    setDone(null);
    const bad: string[] = [];
    for (const f of Array.from(list).slice(0, 20)) {
      if (f.size > MAX_FILE) { bad.push(`${f.name}: larger than 2 MB. Export a shorter date range.`); continue; }
      const content = await f.text();
      const r = await api<Upload>("/api/wallet/upload", { method: "POST", body: { dry_run: true, files: [{ name: f.name, content }] } });
      if (!r.ok) { bad.push(`${f.name}: ${r.error}`); continue; }
      const fresh: Entry[] = [];
      for (const result of r.data.results) {
        if (result.status === "error" && !result.rows) { bad.push(`${f.name}: ${result.error}`); continue; }
        const e: Entry = { id: `f${++seq.current}`, key: `${f.name}|${result.group}`, fileName: f.name, content, result, choice: { target: firstChoice(result) }, busy: false };
        fresh.push(e);
      }
      setEntries((cur) => [...cur.filter((x) => !fresh.some((n) => n.key === x.key)), ...fresh]);
    }
    setProblems(bad);
    setReading(false);
  }

  /** Re-run the preview after the user changed where a file goes or how its columns are read. */
  async function choose(e: Entry, choice: Choice) {
    update(e.id, { choice, busy: true });
    const r = await api<Upload>("/api/wallet/upload", { method: "POST", body: { dry_run: true, files: [item({ ...e, choice })] } });
    const result = r.ok ? r.data.results[0] : undefined;
    update(e.id, { busy: false, result: result ?? { ...e.result, ok: false, status: "error", error: r.ok ? "No rows." : r.error } });
  }

  async function suggestColumns(e: Entry) {
    update(e.id, { busy: true });
    const headers = e.result.headers ?? [];
    // the rows are read in the browser; the server masks long numbers again before they go to the model
    const rows = parseCsvRecords(e.content).slice(1, 4);
    const r = await api<{ mapping: CsvMapping }>("/api/wallet/upload/columns", { method: "POST", body: { headers, rows, ...reader.body() } });
    reader.refresh();
    if (!r.ok) { update(e.id, { busy: false }); setProblems([`${e.fileName}: ${r.error}`]); return; }
    await choose(e, { ...e.choice, mapping: r.data.mapping });
  }

  const ready = entries.filter((e) => e.choice.target && e.result.status !== "error" && !e.busy);

  async function importAll() {
    setImporting(true);
    setProblems([]);
    const lines: string[] = [];
    const cards = new Set<number>(), accounts = new Set<number>();
    const imported = new Set<string>();
    const failed: string[] = [];
    for (const e of ready) {
      // the columns on screen are the ones the user accepted
      const choice = { ...e.choice, mapping: e.choice.mapping ?? (e.result.format === "unknown" ? e.result.mapping ?? undefined : undefined) };
      const r = await api<Upload>("/api/wallet/upload", { method: "POST", body: { files: [item({ ...e, choice })] } });
      const x = r.ok ? r.data.results[0] : undefined;
      if (!r.ok || !x || x.status !== "imported") { failed.push(`${e.fileName}: ${r.ok ? x?.error ?? "nothing was imported" : r.error}`); continue; }
      r.data.card_ids.forEach((i) => cards.add(i));
      r.data.account_ids.forEach((i) => accounts.add(i));
      imported.add(e.id);
      lines.push(`${x.target?.name ?? e.fileName}: ${x.new} added${x.duplicates ? `, ${x.duplicates} already there` : ""}${x.created ? " (new)" : ""}.`);
    }
    setEntries((cur) => cur.filter((e) => !imported.has(e.id)));
    setProblems(failed);
    setImporting(false);
    setRound((n) => n + 1);
    if (imported.size) setDone({ lines, cards: [...cards], accounts: [...accounts] });
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <label
        className={`surface grid min-h-40 cursor-pointer place-items-center gap-2 border-2 border-dashed p-6 text-center ${over ? "border-brand bg-brand-soft" : "border-line-strong"}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) void add(e.dataTransfer.files); }}
        data-testid="drop-zone"
      >
        <input type="file" className="sr-only" multiple accept=".csv,.ofx,.qfx,.qif,.txt,text/csv" onChange={(e) => { if (e.target.files?.length) void add(Array.from(e.target.files)); e.target.value = ""; }} disabled={reading || importing} />
        {reading ? <Loader2 size={24} className="animate-spin" aria-hidden /> : <Upload size={24} aria-hidden />}
        <span className="text-[15px] font-semibold text-ink">{reading ? "Reading your files…" : "Drop files here, or tap to choose"}</span>
        <span className="text-[12.5px] text-ink-mute">CSV, OFX, QFX or QIF, several at once. Card and bank account files can be mixed.</span>
      </label>
      <p className="text-[13px]"><Link href="/wallet/ai-import" className="inline-flex min-h-11 items-center font-semibold text-brand-strong underline">No file? Paste a bank page or a screenshot instead</Link></p>

      {problems.map((p) => <p key={p} role="alert" className="notice notice-error break-words text-[13px]">{p}</p>)}

      {entries.map((e) => {
        const r = e.result;
        const map = e.choice.mapping ?? r.mapping ?? null;
        const showColumns = !!r.headers?.length && !!map && (r.format === "unknown" || !!e.choice.mapping);
        return (
          <section key={e.id} className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3" data-testid="import-file">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="break-all text-[15px] font-semibold text-ink">{e.fileName}</h2>
                <p className="text-[12.5px] text-ink-mute">{r.format_name}{r.last4 ? ` · •••• ${r.last4}` : ""}</p>
              </div>
              <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-ink-mute hover:text-ink" aria-label={`Remove ${e.fileName}`} onClick={() => setEntries((c) => c.filter((x) => x.id !== e.id))}><X size={16} aria-hidden /></button>
            </div>
            <p className="text-[13px] text-ink-soft" data-testid="import-counts">
              <strong className="text-ink">{r.rows}</strong> rows{r.from ? `, ${fmtDate(r.from)} to ${fmtDate(r.to ?? r.from)}` : ""}
              {r.new !== undefined && <> · <strong className="text-ink">{r.new}</strong> new, {r.duplicates} already saved</>}
              {r.skipped ? ` · ${r.skipped} skipped (${r.reasons?.join(", ")})` : ""}
            </p>
            {r.error && <p role="alert" className="notice notice-error text-[13px]">{r.error}</p>}
            <label className="block"><span className="field-label">Import into</span>
              <select className="input" value={e.choice.target} onChange={(x) => void choose(e, { ...e.choice, target: x.target.value })} data-testid="import-target">
                <option value="">Choose a card or account…</option>
                {r.kind !== "account" && <option value="new-card">Create a new card{r.last4 ? ` •••• ${r.last4}` : ""}</option>}
                {r.kind !== "card" && <option value="new-account">Create a new bank account{r.last4 ? ` •••• ${r.last4}` : ""}</option>}
                <optgroup label="Cards">{wallet.cards.map((c) => <option key={c.id} value={`card:${c.id}`}>{c.display_name}{c.last4 ? ` •••• ${c.last4}` : ""}</option>)}</optgroup>
                <optgroup label="Bank accounts">{wallet.accounts.map((a) => <option key={a.id} value={`account:${a.id}`}>{a.bank} {a.name}{a.last4 ? ` •••• ${a.last4}` : ""}</option>)}</optgroup>
              </select>
            </label>

            {showColumns && map && (
              <fieldset className="grid gap-2 rounded-lg border border-line bg-canvas p-3">
                <legend className="field-label">Check the columns</legend>
                <p className="flex items-start gap-2 text-[12.5px] text-ink-soft"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden /> This layout is not one Khagna knows. The columns below are a guess.</p>
                <div className="grid grid-cols-2 gap-2">
                  {(["date", "description", "amount", "debit", "credit"] as const).map((k) => (
                    <label key={k} className="block min-w-0"><span className="field-label capitalize">{k}</span>
                      <select className="input" value={map[k]} onChange={(x) => void choose(e, { ...e.choice, mapping: { ...map, [k]: Number(x.target.value) } })}>
                        <option value={-1}>None</option>
                        {r.headers!.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                {reader.ready && (
                  <div className="grid gap-1">
                    <button type="button" className="btn btn-secondary btn-sm justify-self-start" disabled={e.busy} onClick={() => void suggestColumns(e)}>Suggest with AI</button>
                    <p className="text-[12px] text-ink-mute">Sends the column names and 3 rows (long numbers masked) to {reader.label}.</p>
                  </div>
                )}
              </fieldset>
            )}

            {!!r.preview?.length && (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center text-[13px] font-semibold text-ink">Preview</summary>
                <ul className="grid gap-1">
                  {r.preview.map((p, i) => (
                    <li key={i} className="flex justify-between gap-2 text-[12.5px]">
                      <span className="min-w-0 break-words text-ink">{p.description} <span className="text-ink-mute">· {fmtDate(p.date)}{p.kind ? ` · ${p.kind}` : ""}</span></span>
                      <span className="tnum shrink-0 font-semibold">{usd(p.amount)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-[12px] text-ink-mute">{r.kind === "account" ? "Money in positive, money out negative." : "Purchases positive; payments and refunds negative. Card payments are not counted as spending."}</p>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[12.5px]"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={!!e.choice.flip} onChange={() => void choose(e, { ...e.choice, flip: !e.choice.flip })} /> The signs are the wrong way round</label>
              </details>
            )}
          </section>
        );
      })}

      {entries.length > 0 && (
        <button type="button" className="btn btn-primary" disabled={!ready.length || importing || reading} onClick={() => void importAll()} data-testid="import-go">
          {importing ? <><Loader2 size={15} className="animate-spin" aria-hidden /> Importing…</> : `Import ${ready.length} of ${entries.length}`}
        </button>
      )}

      {done && (
        <>
          <section className="surface surface-pad grid gap-2" role="status" data-testid="import-done">
            <p className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Check size={16} className="text-emerald-600" aria-hidden /> Imported</p>
            <ul className="grid gap-1 text-[13px] text-ink-soft">{done.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
            <div className="flex flex-wrap gap-2">
              <Link href="/wallet/transactions" className="btn btn-secondary btn-sm">Card transactions</Link>
              <Link href="/wallet/accounts" className="btn btn-secondary btn-sm">Bank accounts</Link>
              <Link href="/wallet/analysis" className="btn btn-secondary btn-sm">Card analysis</Link>
            </div>
          </section>
          <ImportAnalysisView key={`${done.cards.join()}|${done.accounts.join()}|${done.lines.join()}`} cards={done.cards} accounts={done.accounts} />
        </>
      )}

      <ExportGuides />
    </div>
  );
}
