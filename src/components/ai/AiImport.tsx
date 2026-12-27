"use client";
// Read a card screenshot / statement with an AI model, review what it found, then save it (docs/25).
// Nothing is saved without the holder's review. Two destinations: their Khagna account, or only this device.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Camera, Check, FileText, Loader2, Trash2, X } from "lucide-react";
import { CATEGORIES } from "@/lib/card-match";
import type { WalletCard } from "@/lib/wallet-types";
import type { Extraction, ExtractedTxn } from "@/lib/ai/extract";
import { toImportRows } from "@/lib/ai/extract";
import { batchImages, mergeExtractions, prepareFiles, type PreparedImage } from "@/lib/ai/files";
import { presetOf } from "@/lib/ai/providers";
import { newDocId, putDoc } from "@/lib/device-vault";
import { api, fmtDate, usd } from "@/components/wallet/wallet-utils";
import ConnectionCard, { type Connection } from "./ConnectionCard";

type Row = ExtractedTxn & { on: boolean; key: number };
type Dest = "account" | "device";

const dayOf = (iso: string) => (iso ? Number(iso.slice(8, 10)) : null);

export default function AiImport() {
  const [conn, setConn] = useState<Connection | null>(null);
  const [consent, setConsent] = useState(false);
  const [images, setImages] = useState<PreparedImage[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Extraction | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [wallet, setWallet] = useState<WalletCard[] | null>(null);
  const [cardId, setCardId] = useState("");
  const [dest, setDest] = useState<Dest>("account");
  const [useStatement, setUseStatement] = useState(true);
  const [offerOn, setOfferOn] = useState<boolean[]>([]);
  const [keepCopy, setKeepCopy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string[] | null>(null);
  const abort = useRef(false);

  useEffect(() => {
    let live = true;
    void api<{ cards: WalletCard[] }>("/api/wallet").then((r) => {
      if (live) setWallet(r.ok ? r.data.cards.filter((c) => c.status !== "closed") : []);
    });
    return () => {
      live = false;
    };
  }, []);

  const onConn = useCallback((c: Connection | null) => setConn(c), []);

  async function onFiles(list: FileList | null) {
    if (!list || !list.length) return;
    setError("");
    setPreparing(true);
    const extraNotes: string[] = [];
    try {
      const more = await prepareFiles(Array.from(list), (m) => extraNotes.push(m));
      setImages((cur) => [...cur, ...more].slice(0, 24));
      setNotes((cur) => [...cur, ...extraNotes]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not prepare the files.");
    } finally {
      setPreparing(false);
    }
  }

  const cardName = useMemo(() => wallet?.find((c) => String(c.id) === cardId)?.display_name ?? "", [wallet, cardId]);

  async function read() {
    if (!conn || !images.length) return;
    setError("");
    setResult(null);
    setSaved(null);
    abort.current = false;
    const batches = batchImages(images);
    setReading({ done: 0, total: batches.length });
    const found: Extraction[] = [];
    const warn: string[] = [];
    for (let i = 0; i < batches.length; i++) {
      if (abort.current) break;
      const r = await api<{ extraction: Extraction; warnings: string[] }>("/api/ai/extract", {
        method: "POST",
        body: {
          mode: "extract", provider: conn.settings.provider, baseUrl: conn.settings.baseUrl, model: conn.settings.model, apiKey: conn.apiKey,
          images: batches[i].map((b) => ({ mime: b.mime, base64: b.base64 })), card_hint: cardName,
        },
      });
      if (!r.ok) {
        setError(batches.length > 1 ? `Part ${i + 1} of ${batches.length}: ${r.error}` : r.error);
        if (!found.length) {
          setReading(null);
          return;
        }
        break;
      }
      found.push(r.data.extraction);
      warn.push(...r.data.warnings);
      setReading({ done: i + 1, total: batches.length });
    }
    setReading(null);
    if (!found.length) return;
    const merged = mergeExtractions(found);
    setResult(merged);
    setWarnings([...new Set(warn)]);
    setRows(merged.transactions.map((t, i) => ({ ...t, on: t.kind !== "payment", key: i })));
    setOfferOn(merged.offers.map(() => true));
    setUseStatement(true);
    // suggest the wallet card: same last four, else the same name
    if (!cardId && wallet) {
      const l4 = merged.card.last4;
      const hit = (l4 && wallet.find((c) => c.last4 === l4)) || wallet.find((c) => merged.card.name && c.display_name.toLowerCase().includes(merged.card.name.toLowerCase()));
      if (hit) setCardId(String(hit.id));
    }
  }

  const chosen = rows.filter((r) => r.on);
  const issues = rows.filter((r) => r.on && (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !r.merchant.trim() || !Number.isFinite(r.amount) || r.amount === 0)).length;

  function patchRow(key: number, p: Partial<Row>) {
    setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...p } : r)));
  }

  async function save() {
    if (!result) return;
    setSaving(true);
    setError("");
    const done: string[] = [];
    try {
      const edited: Extraction = { ...result, transactions: chosen.map(({ date, merchant, amount, category, kind }) => ({ date, merchant, amount, category, kind })), offers: result.offers.filter((_, i) => offerOn[i]) };
      if (dest === "device" || keepCopy) {
        const label = cardName || [result.card.issuer, result.card.name, result.card.last4 && `•••• ${result.card.last4}`].filter(Boolean).join(" ") || "Unassigned";
        await putDoc({ id: newDocId(), title: `${label} · ${result.statement.period_end ? fmtDate(result.statement.period_end) : new Date().toLocaleDateString("en-US")}`, created_at: new Date().toISOString(), card_label: label, extraction: edited });
        done.push("Saved on this device.");
      }
      if (dest === "account") {
        const id = Number(cardId);
        if (!id) throw new Error("Choose the wallet card these belong to.");
        if (edited.transactions.length) {
          const tag = result.statement.period_end ? `statement ${result.statement.period_end}` : "";
          const rowsOut = toImportRows(edited.transactions, { statementTag: tag, includePayments: true });
          const r = await api<{ added: number; skipped: number }>("/api/wallet/transactions/import", { method: "POST", body: { rows: rowsOut, default_card_id: id } });
          if (!r.ok) throw new Error(r.error);
          done.push(`${r.data.added} transaction${r.data.added === 1 ? "" : "s"} added${r.data.skipped ? `, ${r.data.skipped} already there` : ""}.`);
        }
        if (useStatement) {
          const s = result.statement;
          const body: Record<string, unknown> = {};
          if (s.new_balance !== null) {
            body.balance = s.new_balance;
            body.balance_as_of = s.period_end || new Date().toISOString().slice(0, 10);
          }
          if (s.credit_limit !== null) body.credit_limit = s.credit_limit;
          if (dayOf(s.due_date)) body.due_day = dayOf(s.due_date);
          if (dayOf(s.period_end)) body.statement_day = dayOf(s.period_end);
          if (Object.keys(body).length) {
            const r = await api(`/api/wallet/${id}`, { method: "PATCH", body });
            if (!r.ok) throw new Error(r.error);
            done.push("Card balance, due date and limit updated.");
          }
        }
        let offerCount = 0;
        for (const o of edited.offers) {
          const r = await api(`/api/wallet/${id}/offers`, {
            method: "POST",
            body: { title: o.title, kind: "offer", amount: o.amount, cadence: "once", expires_on: o.expires_on, merchant: o.merchant, activation_required: o.activation_required, share: false },
          });
          if (!r.ok) throw new Error(`Offer "${o.title}": ${r.error}`);
          offerCount++;
        }
        if (offerCount) done.push(`${offerCount} offer${offerCount === 1 ? "" : "s"} added.`);
      }
      setSaved(done.length ? done : ["Nothing to save."]);
      setResult(null);
      setImages([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      if (done.length) setError((m) => `${m} (Already done: ${done.join(" ")})`);
    } finally {
      setSaving(false);
    }
  }

  const providerLabel = presetOf(conn?.settings.provider ?? "")?.label ?? "your AI provider";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <ConnectionCard onReady={onConn} />

      <section className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3" aria-labelledby="files-h">
        <h2 id="files-h" className="section-title flex items-center gap-2"><Camera size={16} aria-hidden /> Photos, screenshots or a PDF statement</h2>
        <p className="text-[13px] leading-snug text-ink-soft">
          Add a statement, a transactions screen, a card or offers screen. Pictures are shrunk on this device first. Text must be sharp; cover or crop out anything you do not want read.
        </p>
        <label className="btn btn-secondary cursor-pointer justify-center">
          <input type="file" className="sr-only" accept="image/*,application/pdf" multiple onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} disabled={preparing || !!reading} />
          {preparing ? <><Loader2 size={15} className="animate-spin" aria-hidden /> Preparing…</> : <><FileText size={15} aria-hidden /> Choose files or take a photo</>}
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
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I understand these pictures will be sent to <strong className="text-ink">{providerLabel}</strong> through Khagna&apos;s server to be read. Khagna does not keep them. I removed anything I do not want shared, and I am allowed to share this document with that provider.</span>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" onClick={() => void read()} disabled={!conn || !images.length || !consent || !!reading || preparing} data-testid="ai-read">
            {reading ? <><Loader2 size={15} className="animate-spin" aria-hidden /> Reading {reading.done + 1} of {reading.total}…</> : `Read ${images.length || ""} ${images.length === 1 ? "picture" : "pictures"}`.replace("  ", " ")}
          </button>
          {reading && <button type="button" className="btn btn-secondary" onClick={() => { abort.current = true; }}>Stop</button>}
          {!conn && <span className="text-[12.5px] text-ink-mute">Set up the AI connection first.</span>}
        </div>
        <p className="text-[12px] leading-snug text-ink-mute">Never share a picture that shows a full card number or security code. If one is read anyway, Khagna keeps only the last four digits.</p>
      </section>

      {error && <p role="alert" className="notice notice-error text-[13px]" data-testid="ai-error">{error}</p>}

      {saved && (
        <section className="surface surface-pad grid gap-2" role="status" data-testid="ai-saved">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Check size={16} className="text-emerald-600" aria-hidden /> Done</p>
          <ul className="grid gap-1 text-[13px] text-ink-soft">{saved.map((s) => <li key={s}>{s}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <Link href="/wallet/transactions" className="btn btn-secondary btn-sm">Open transactions</Link>
            <Link href="/settings/backup" className="btn btn-secondary btn-sm">Back up my data</Link>
          </div>
        </section>
      )}

      {result && (
        <section className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-4" aria-labelledby="review-h" data-testid="ai-review">
          <div>
            <h2 id="review-h" className="section-title">Check what was read</h2>
            <p className="mt-1 text-[13px] text-ink-soft">
              Read as: <strong className="text-ink">{result.doc_kind}</strong>
              {result.card.issuer || result.card.name ? <> · {[result.card.issuer, result.card.name].filter(Boolean).join(" ")}</> : null}
              {result.card.last4 ? <> · •••• {result.card.last4}</> : null}. AI can misread numbers: compare with the original before saving.
            </p>
            {[...warnings, ...result.notes].map((w) => <p key={w} className="notice notice-info mt-2 flex items-start gap-2 text-[13px]"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden /> {w}</p>)}
          </div>

          <fieldset className="grid gap-1.5">
            <legend className="field-label">Save to</legend>
            {([["account", "My Khagna account", "Transactions join your analysis and rewards insights."], ["device", "This device only", "Kept in this browser. Not sent to Khagna. Back it up from Settings."]] as [Dest, string, string][]).map(([id, t, d]) => (
              <label key={id} className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${dest === id ? "border-brand bg-brand-soft" : "border-line bg-white"}`}>
                <input type="radio" name="dest" className="mt-1 h-4 w-4 accent-emerald-600" checked={dest === id} onChange={() => setDest(id)} />
                <span><span className="block font-medium text-ink">{t}</span><span className="block text-[12px] text-ink-mute">{d}</span></span>
              </label>
            ))}
          </fieldset>

          {dest === "account" && (
            <label className="block"><span className="field-label">Wallet card these belong to</span>
              <select className="input" value={cardId} onChange={(e) => setCardId(e.target.value)} data-testid="ai-card">
                <option value="">Choose a card…</option>
                {(wallet ?? []).map((c) => <option key={c.id} value={c.id}>{c.display_name}{c.last4 ? ` •••• ${c.last4}` : ""}</option>)}
              </select>
              {wallet && wallet.length === 0 && <span className="mt-1 block text-[12px] text-ink-mute">Your wallet is empty. <Link href="/wallet" className="underline">Add the card first</Link>.</span>}
            </label>
          )}

          {(result.statement.new_balance !== null || result.statement.due_date || result.statement.credit_limit !== null) && dest === "account" && (
            <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border border-line bg-canvas px-3 py-2 text-[13px]">
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" checked={useStatement} onChange={(e) => setUseStatement(e.target.checked)} />
              <span className="text-ink-soft">Update the card with the statement:
                {result.statement.new_balance !== null && <> balance <strong className="text-ink">{usd(result.statement.new_balance)}</strong></>}
                {result.statement.due_date && <> · payment due <strong className="text-ink">{fmtDate(result.statement.due_date)}</strong></>}
                {result.statement.credit_limit !== null && <> · limit <strong className="text-ink">{usd(result.statement.credit_limit)}</strong></>}
                {result.statement.minimum_payment !== null && <> · minimum {usd(result.statement.minimum_payment)} (not stored)</>}
              </span>
            </label>
          )}

          {rows.length > 0 && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-ink">{chosen.length} of {rows.length} transactions selected</h3>
                <span className="flex gap-1.5">
                  <button type="button" className="chip" onClick={() => setRows((c) => c.map((r) => ({ ...r, on: true })))}>All</button>
                  <button type="button" className="chip" onClick={() => setRows((c) => c.map((r) => ({ ...r, on: false })))}>None</button>
                  <button type="button" className="chip" onClick={() => setRows((c) => c.map((r) => ({ ...r, on: r.kind !== "payment" })))}>Skip payments</button>
                </span>
              </div>
              <ul className="mt-2 grid gap-2" data-testid="ai-rows">
                {rows.map((r) => (
                  <li key={r.key} className={`grid gap-1.5 rounded-lg border p-2.5 ${r.on ? "border-line bg-white" : "border-line bg-slate-50 opacity-70"}`}>
                    <div className="grid grid-cols-[auto_minmax(0,1fr)_7rem] items-center gap-2">
                      <input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={r.on} onChange={(e) => patchRow(r.key, { on: e.target.checked })} aria-label={`Include ${r.merchant}`} />
                      <input className="input min-w-0" value={r.merchant} onChange={(e) => patchRow(r.key, { merchant: e.target.value })} aria-label="Merchant" />
                      <input className="input tnum text-right" inputMode="decimal" value={Number.isFinite(r.amount) ? String(r.amount) : ""} onChange={(e) => patchRow(r.key, { amount: Number(e.target.value.replace(/[^0-9.-]/g, "")) })} aria-label="Amount" />
                    </div>
                    <div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 pl-7">
                      <span className="badge">{r.kind}</span>
                      <input className="input" type="date" value={r.date} onChange={(e) => patchRow(r.key, { date: e.target.value })} aria-label="Date" />
                      <select className="input" value={r.category} onChange={(e) => patchRow(r.key, { category: e.target.value })} aria-label="Category">
                        <option value="">Auto</option>
                        {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                      </select>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[12px] text-ink-mute">Purchases and fees are positive, payments and refunds negative. Payments are skipped by default because they are not spending. Duplicates of rows you already have are ignored on save.</p>
            </div>
          )}

          {result.offers.length > 0 && dest === "account" && (
            <div>
              <h3 className="text-[13px] font-semibold text-ink">Offers found</h3>
              <ul className="mt-1.5 grid gap-1.5">
                {result.offers.map((o, i) => (
                  <li key={i}>
                    <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2 text-[13px]">
                      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" checked={offerOn[i] ?? false} onChange={(e) => setOfferOn((c) => c.map((v, j) => (j === i ? e.target.checked : v)))} />
                      <span className="text-ink-soft"><strong className="text-ink">{o.title}</strong>{o.merchant ? ` · ${o.merchant}` : ""}{o.amount ? ` · ${usd(o.amount)}` : ""}{o.expires_on ? ` · ends ${fmtDate(o.expires_on)}` : " · no end date shown"}{o.activation_required ? " · needs activation" : ""}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[12px] text-ink-mute">Offers are added privately (not shared with the community).</p>
            </div>
          )}

          {dest === "account" && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[13px] text-ink-soft">
              <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={keepCopy} onChange={(e) => setKeepCopy(e.target.checked)} /> Also keep a copy on this device
            </label>
          )}

          {issues > 0 && <p role="alert" className="notice notice-error text-[13px]">{issues} selected row{issues === 1 ? " has" : "s have"} a missing date, merchant or amount. Fix or untick {issues === 1 ? "it" : "them"}.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving || issues > 0 || (dest === "account" && !cardId) || (!chosen.length && !result.offers.length && !(useStatement && dest === "account"))} data-testid="ai-save">
              {saving ? <><Loader2 size={15} className="animate-spin" aria-hidden /> Saving…</> : "Save"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { setResult(null); setRows([]); }} disabled={saving}><Trash2 size={14} aria-hidden /> Discard</button>
          </div>
        </section>
      )}
    </div>
  );
}
