"use client";
// Read a bank page (pasted or saved), screenshots or a statement PDF into cards and accounts, review, then save
// (docs/25, docs/29). Nothing is saved without the review. Two destinations: the Khagna account, or only this device.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Camera, Check, FileText, Loader2, Trash2, X } from "lucide-react";
import { batchImages, prepareFiles, type PreparedImage } from "@/lib/ai/files";
import { mergeScans, splitText, toExtraction, type Scan, type ScanAccount, type ScanTxn } from "@/lib/ai/scan";
import { fileText, prepareText } from "@/lib/ai/page-text";
import { newDocId, putDoc } from "@/lib/device-vault";
import type { WalletCard } from "@/lib/wallet-types";
import type { BankAccount } from "@/lib/accounts-types";
import { ACCOUNT_TYPES } from "@/lib/accounts-types";
import { api } from "@/components/wallet/wallet-utils";
import ReaderChoice, { useReader } from "./reader";
import SendHelper from "./SendHelper";

type Entry = ScanAccount & { key: number; on: boolean; target: string; off: Set<number> };
type Dest = "account" | "device";
type Applied = { index: number; ok: boolean; error?: string; type?: "card" | "account"; id?: number; created?: boolean; name?: string; added?: number; skipped?: number };

const NUMBER_FIELDS: Record<ScanAccount["type"], [keyof ScanAccount, string][]> = {
  card: [["balance", "Current balance"], ["credit_limit", "Credit limit"], ["available_credit", "Available credit"], ["apr", "Purchase APR %"], ["annual_fee", "Annual fee"], ["statement_balance", "Statement balance"], ["minimum_payment", "Minimum payment"], ["rewards_balance", "Rewards balance"]],
  bank: [["balance", "Balance"], ["apy", "APY %"], ["statement_balance", "Statement closing balance"]],
};
const DATE_FIELDS: Record<ScanAccount["type"], [keyof ScanAccount, string][]> = {
  card: [["due_date", "Payment due date"], ["statement_date", "Statement closing date"], ["balance_as_of", "Balance as of"]],
  bank: [["balance_as_of", "Balance as of"], ["statement_date", "Statement closing date"]],
};

export default function ScanReader() {
  const reader = useReader();
  const [consent, setConsent] = useState(false);
  const [images, setImages] = useState<PreparedImage[]>([]);
  const [text, setText] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [scan, setScan] = useState<Scan | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [wallet, setWallet] = useState<{ cards: WalletCard[]; accounts: BankAccount[] }>({ cards: [], accounts: [] });
  const [dest, setDest] = useState<Dest>("account");
  const [offerOn, setOfferOn] = useState<boolean[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string[] | null>(null);
  const abort = useRef(false);

  async function loadWallet() {
    const [c, a] = await Promise.all([api<{ cards: WalletCard[] }>("/api/wallet"), api<{ accounts: BankAccount[] }>("/api/wallet/accounts")]);
    const w = { cards: c.ok ? c.data.cards : [], accounts: a.ok ? a.data.accounts : [] };
    setWallet(w);
    return w;
  }
  useEffect(() => {
    let live = true;
    void Promise.all([api<{ cards: WalletCard[] }>("/api/wallet"), api<{ accounts: BankAccount[] }>("/api/wallet/accounts")]).then(([c, a]) => {
      if (live) setWallet({ cards: c.ok ? c.data.cards : [], accounts: a.ok ? a.data.accounts : [] });
    });
    return () => { live = false; };
  }, []);

  async function onFiles(list: FileList | File[] | null) {
    if (!list || !list.length) return;
    setError("");
    setPreparing(true);
    const extraNotes: string[] = [];
    try {
      const all = Array.from(list);
      const texts = all.filter((f) => /\.(txt|html?|mhtml)$/i.test(f.name) || f.type.startsWith("text/"));
      for (const f of texts) {
        if (f.size > 8_000_000) throw new Error(`"${f.name}" is larger than 8 MB.`);
        const t = fileText(await f.text());
        setText((cur) => (cur ? `${cur}\n\n${t}` : t));
      }
      const pictures = all.filter((f) => !texts.includes(f));
      if (pictures.length) {
        const more = await prepareFiles(pictures, (m) => extraNotes.push(m));
        setImages((cur) => [...cur, ...more].slice(0, 24));
      }
      setNotes((cur) => [...cur, ...extraNotes]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not prepare the files.");
    } finally {
      setPreparing(false);
    }
  }

  async function read() {
    setError("");
    setScan(null);
    setSaved(null);
    abort.current = false;
    const parts: Record<string, unknown>[] = [
      ...splitText(prepareText(text)).map((t) => ({ text: t })),
      ...batchImages(images).map((b) => ({ images: b.map((i) => ({ mime: i.mime, base64: i.base64 })) })),
    ];
    setReading({ done: 0, total: parts.length });
    const found: Scan[] = [];
    const warn: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      if (abort.current) break;
      const r = await api<{ scan: Scan; warnings: string[] }>("/api/ai/extract", { method: "POST", body: { mode: "extract", ...reader.body(), ...parts[i] } });
      if (!r.ok) {
        // a part without any account (a footer, say) is not a failure when other parts have data
        setError(parts.length > 1 ? `Part ${i + 1} of ${parts.length}: ${r.error}` : r.error);
        if (r.status !== 422) break;
      } else {
        found.push(r.data.scan);
        warn.push(...r.data.warnings);
      }
      setReading({ done: i + 1, total: parts.length });
    }
    setReading(null);
    reader.refresh();
    if (!found.length) return;
    const merged = mergeScans(found);
    const w = await loadWallet();
    setScan(merged);
    setWarnings([...new Set(warn)]);
    setOfferOn(merged.offers.map(() => true));
    setEntries(merged.accounts.map((a, key) => {
      const list = a.type === "card" ? w.cards : w.accounts;
      const hits = a.last4 ? list.filter((x) => x.last4 === a.last4) : [];
      return { ...a, key, on: true, off: new Set<number>(), target: hits.length === 1 ? String(hits[0].id) : a.last4 && !hits.length ? "0" : "" };
    }));
  }

  const patch = (key: number, p: Partial<Entry>) => setEntries((cur) => cur.map((e) => (e.key === key ? { ...e, ...p } : e)));
  const patchTxn = (key: number, i: number, p: Partial<ScanTxn>) => setEntries((cur) => cur.map((e) => (e.key === key ? { ...e, transactions: e.transactions.map((t, j) => (j === i ? { ...t, ...p } : t)) } : e)));

  const chosen = entries.filter((e) => e.on);
  const clean = (e: Entry): ScanAccount => {
    const { key: _key, on: _on, target: _target, off, ...account } = e;
    void _key; void _on; void _target;
    return { ...account, transactions: account.transactions.filter((_, i) => !off.has(i)) };
  };

  async function save() {
    if (!scan) return;
    setSaving(true);
    setError("");
    const done: string[] = [];
    try {
      const offers = scan.offers.filter((_, i) => offerOn[i]);
      if (dest === "device") {
        for (const e of chosen) {
          const a = clean(e);
          const label = [a.bank, a.name, a.last4 && `•••• ${a.last4}`].filter(Boolean).join(" ") || "Unassigned";
          await putDoc({ id: newDocId(), title: `${label} · ${new Date().toLocaleDateString("en-US")}`, created_at: new Date().toISOString(), card_label: label, extraction: toExtraction(a, offers.filter((o) => !o.last4 || o.last4 === a.last4), scan.notes) });
          done.push(`${label}: saved on this device.`);
        }
      } else {
        const r = await api<{ results: Applied[] }>("/api/wallet/scan", { method: "POST", body: { accounts: chosen.map((e) => ({ ...clean(e), target_id: Number(e.target) })) } });
        if (!r.ok) throw new Error(r.error);
        for (const x of r.data.results) {
          const e = chosen[x.index];
          if (!x.ok) done.push(`${e.name || e.bank || "Account"}: not saved. ${x.error}`);
          else done.push(`${x.name}: ${x.created ? "added" : "updated"}${x.added !== undefined ? `, ${x.added} transaction${x.added === 1 ? "" : "s"} added${x.skipped ? `, ${x.skipped} already there` : ""}` : ""}.`);
        }
        const cardResults = r.data.results.filter((x) => x.ok && x.type === "card");
        for (const o of offers) {
          const hit = o.last4 ? cardResults.find((x) => chosen[x.index].last4 === o.last4) : cardResults.length === 1 ? cardResults[0] : undefined;
          if (!hit) { done.push(`Offer "${o.title}": not saved, no single card to attach it to.`); continue; }
          const res = await api(`/api/wallet/${hit.id}/offers`, { method: "POST", body: { title: o.title, kind: "offer", amount: o.amount, cadence: "once", expires_on: o.expires_on, merchant: o.merchant, activation_required: o.activation_required, share: false } });
          done.push(res.ok ? `Offer "${o.title}" added.` : `Offer "${o.title}": ${res.error}`);
        }
      }
      setSaved(done.length ? done : ["Nothing to save."]);
      setScan(null);
      setEntries([]);
      setImages([]);
      setText("");
      void loadWallet();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  const hasInput = images.length > 0 || text.trim().length > 0;
  const undecided = dest === "account" && chosen.some((e) => e.target === "");

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <ReaderChoice reader={reader} />

      <section className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3" aria-labelledby="files-h">
        <h2 id="files-h" className="section-title flex items-center gap-2"><Camera size={16} aria-hidden /> Page text, screenshots or a PDF statement</h2>
        <SendHelper />
        <label className="block">
          <span className="field-label">Paste the page text</span>
          <textarea className="input" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste an overview, account or card page here" data-testid="ai-text" />
          <span className="mt-1 block text-[12px] text-ink-mute">Long account and card numbers are cut to their last 4 digits before anything is sent.</span>
        </label>
        {text.trim() && (
          <details className="text-[12px] text-ink-mute">
            <summary className="flex min-h-11 cursor-pointer items-center">Show exactly what will be sent</summary>
            <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-canvas p-2" data-testid="ai-sent">{prepareText(text)}</pre>
          </details>
        )}
        <label className="btn btn-secondary cursor-pointer justify-center">
          <input type="file" className="sr-only" accept="image/*,application/pdf,.txt,.html,.htm,text/plain,text/html" multiple onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} disabled={preparing || !!reading} />
          {preparing ? <><Loader2 size={15} className="animate-spin" aria-hidden /> Preparing…</> : <><FileText size={15} aria-hidden /> Screenshots, PDF or a saved page</>}
        </label>
        {notes.map((n) => <p key={n} className="notice notice-info text-[13px]">{n}</p>)}

        {images.length > 0 && (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Pictures to read" data-testid="ai-previews">
            {images.map((im, i) => (
              <li key={i} className="relative overflow-hidden rounded-lg border border-line bg-canvas">
                {/* eslint-disable-next-line @next/next/no-img-element -- local data URL preview */}
                <img src={im.preview} alt={`${im.name}${im.page ? ` page ${im.page}` : ""}`} className="h-24 w-full object-cover object-top" />
                <button type="button" className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-white/90 text-ink shadow" onClick={() => setImages((c) => c.filter((_, j) => j !== i))} aria-label={`Remove ${im.name}${im.page ? ` page ${im.page}` : ""}`}><X size={14} aria-hidden /></button>
                <p className="truncate px-1.5 py-1 text-[11px] text-ink-mute">{im.name}{im.page ? ` · p${im.page}` : ""}</p>
              </li>
            ))}
          </ul>
        )}

        <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border border-line bg-canvas px-3 py-2 text-[13px] leading-snug text-ink-soft">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} data-testid="ai-consent" />
          <span>I agree that this text and these pictures (with names, balances and transactions on them) are sent through Khagna&apos;s server to <strong className="text-ink">{reader.label}</strong> to be read. Khagna does not keep them. Pictures are sent as they are, so I covered any full card number, and I am allowed to share this with that provider.</span>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" onClick={() => void read()} disabled={!reader.ready || !hasInput || !consent || !!reading || preparing} data-testid="ai-read">
            {reading ? <><Loader2 size={15} className="animate-spin" aria-hidden /> Reading {Math.min(reading.done + 1, reading.total)} of {reading.total}…</> : "Read"}
          </button>
          {reading && <button type="button" className="btn btn-secondary" onClick={() => { abort.current = true; }}>Stop</button>}
          {!reader.ready && !reader.loading && <span className="text-[12.5px] text-ink-mute">Set up the AI connection first.</span>}
        </div>
      </section>

      {error && <p role="alert" className="notice notice-error text-[13px]" data-testid="ai-error">{error}</p>}

      {saved && (
        <section className="surface surface-pad grid gap-2" role="status" data-testid="ai-saved">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Check size={16} className="text-emerald-600" aria-hidden /> Done</p>
          <ul className="grid gap-1 text-[13px] text-ink-soft">{saved.map((s) => <li key={s} className="break-words">{s}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <Link href="/wallet" className="btn btn-secondary btn-sm">My wallet</Link>
            <Link href="/wallet/accounts" className="btn btn-secondary btn-sm">Bank accounts</Link>
            <Link href="/wallet/transactions" className="btn btn-secondary btn-sm">Card transactions</Link>
          </div>
        </section>
      )}

      {scan && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-3" aria-labelledby="review-h" data-testid="ai-review">
          <div className="surface surface-pad grid gap-2">
            <h2 id="review-h" className="section-title">Check what was read</h2>
            <p className="text-[13px] text-ink-soft">{entries.length} account{entries.length === 1 ? "" : "s"} found. AI can misread numbers: compare with the original. A blank field changes nothing.</p>
            {[...warnings, ...scan.notes].map((w) => <p key={w} className="notice notice-info flex items-start gap-2 text-[13px]"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden /> {w}</p>)}
            <fieldset className="grid gap-1.5">
              <legend className="field-label">Save to</legend>
              {([["account", "My Khagna account", "Cards, accounts, statements and transactions."], ["device", "This device only", "Kept in this browser. Not sent to Khagna."]] as [Dest, string, string][]).map(([id, t, d]) => (
                <label key={id} className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${dest === id ? "border-brand bg-brand-soft" : "border-line bg-white"}`}>
                  <input type="radio" name="dest" className="mt-1 h-4 w-4 accent-emerald-600" checked={dest === id} onChange={() => setDest(id)} />
                  <span><span className="block font-medium text-ink">{t}</span><span className="block text-[12px] text-ink-mute">{d}</span></span>
                </label>
              ))}
            </fieldset>
          </div>

          {entries.map((e) => (
            <div key={e.key} className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3" data-testid="ai-account">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-semibold text-ink">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-emerald-600" checked={e.on} onChange={(x) => patch(e.key, { on: x.target.checked })} />
                <span className="min-w-0 break-words">{e.type === "card" ? "Credit card" : "Bank account"}: {[e.bank, e.name].filter(Boolean).join(" ") || "unnamed"}{e.last4 ? ` •••• ${e.last4}` : ""}</span>
              </label>
              {dest === "account" && (
                <label className="block"><span className="field-label">Save into</span>
                  <select className="input" value={e.target} onChange={(x) => patch(e.key, { target: x.target.value })} data-testid="ai-target">
                    <option value="">Choose…</option>
                    <option value="0">Add as a new {e.type === "card" ? "card" : "account"}</option>
                    {e.type === "card"
                      ? wallet.cards.map((c) => <option key={c.id} value={c.id}>{c.display_name}{c.last4 ? ` •••• ${c.last4}` : ""}</option>)
                      : wallet.accounts.map((a) => <option key={a.id} value={a.id}>{a.bank} {a.name}{a.last4 ? ` •••• ${a.last4}` : ""}</option>)}
                  </select>
                </label>
              )}
              <div className="grid grid-cols-2 gap-2">
                {([["bank", "Bank"], ["name", e.type === "card" ? "Card name" : "Account name"]] as const).map(([k, label]) => (
                  <label key={k} className="block min-w-0"><span className="field-label">{label}</span><input className="input" value={e[k]} maxLength={80} onChange={(x) => patch(e.key, { [k]: x.target.value })} /></label>
                ))}
                <label className="block min-w-0"><span className="field-label">Last 4</span><input className="input tnum" inputMode="numeric" maxLength={4} value={e.last4} onChange={(x) => patch(e.key, { last4: x.target.value.replace(/\D/g, "").slice(0, 4) })} /></label>
                {e.type === "bank" && (
                  <label className="block min-w-0"><span className="field-label">Type</span>
                    <select className="input" value={e.account_type} onChange={(x) => patch(e.key, { account_type: x.target.value as ScanAccount["account_type"] })}>
                      {ACCOUNT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                  </label>
                )}
                {NUMBER_FIELDS[e.type].map(([k, label]) => (
                  <label key={k} className="block min-w-0"><span className="field-label">{label}</span>
                    <input className="input tnum" inputMode="decimal" defaultValue={(e[k] as number | null) ?? ""} onChange={(x) => { const v = x.target.value.replace(/[$,%\s]/g, ""); patch(e.key, { [k]: v === "" || !Number.isFinite(Number(v)) ? null : Number(v) }); }} />
                  </label>
                ))}
                {DATE_FIELDS[e.type].map(([k, label]) => (
                  <label key={k} className="block min-w-0"><span className="field-label">{label}</span><input className="input" type="date" value={e[k] as string} onChange={(x) => patch(e.key, { [k]: x.target.value })} /></label>
                ))}
                {e.type === "card" && (
                  <label className="block min-w-0"><span className="field-label">Autopay</span><input className="input" value={e.autopay} maxLength={60} onChange={(x) => patch(e.key, { autopay: x.target.value })} /></label>
                )}
              </div>
              {e.transactions.length > 0 && (
                <details>
                  <summary className="flex min-h-11 cursor-pointer items-center text-[13px] font-semibold text-ink">{e.transactions.length - e.off.size} of {e.transactions.length} transactions selected</summary>
                  <p className="text-[12px] text-ink-mute">{e.type === "card" ? "Purchases positive, payments and refunds negative." : "Money in positive, money out negative."}</p>
                  <ul className="mt-2 grid gap-2">
                    {e.transactions.map((t, i) => (
                      <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)_6.5rem] items-center gap-2 rounded-lg border border-line p-2">
                        <input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={!e.off.has(i)} aria-label={`Include ${t.description}`}
                          onChange={() => { const off = new Set(e.off); if (off.has(i)) off.delete(i); else off.add(i); patch(e.key, { off }); }} />
                        <input className="input min-w-0" value={t.description} aria-label="Description" onChange={(x) => patchTxn(e.key, i, { description: x.target.value })} />
                        <input className="input tnum text-right" inputMode="decimal" defaultValue={t.amount} aria-label="Amount" onChange={(x) => { const n = Number(x.target.value.replace(/[$,\s]/g, "")); if (Number.isFinite(n) && n !== 0) patchTxn(e.key, i, { amount: n }); }} />
                        <input className="input col-start-2" type="date" value={t.date} aria-label="Date" onChange={(x) => patchTxn(e.key, i, { date: x.target.value })} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ))}

          {scan.offers.length > 0 && (
            <div className="surface surface-pad">
              <h3 className="text-[13px] font-semibold text-ink">Offers found</h3>
              <ul className="mt-1.5 grid gap-1.5">
                {scan.offers.map((o, i) => (
                  <li key={i}>
                    <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2 text-[13px]">
                      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" checked={offerOn[i] ?? false} onChange={(x) => setOfferOn((c) => c.map((v, j) => (j === i ? x.target.checked : v)))} />
                      <span className="text-ink-soft"><strong className="text-ink">{o.title}</strong>{o.merchant ? ` · ${o.merchant}` : ""}{o.last4 ? ` · card ${o.last4}` : ""}{o.expires_on ? ` · ends ${o.expires_on}` : ""}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {undecided && <p className="notice notice-info text-[13px]">Choose where to save each ticked account.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving || !chosen.length || undecided} data-testid="ai-save">
              {saving ? <><Loader2 size={15} className="animate-spin" aria-hidden /> Saving…</> : "Save"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { setScan(null); setEntries([]); }} disabled={saving}><Trash2 size={14} aria-hidden /> Discard</button>
          </div>
        </section>
      )}
    </div>
  );
}
