"use client";
// "Scan to fill": read pasted page text or a screenshot and put the values into the open add / edit form for review.
import { useState } from "react";
import Link from "next/link";
import { Loader2, ScanText } from "lucide-react";
import { batchImages, prepareFiles } from "@/lib/ai/files";
import { mergeScans, splitText, type Scan, type ScanAccount } from "@/lib/ai/scan";
import { fileText, prepareText } from "@/lib/ai/page-text";
import { api } from "@/components/wallet/wallet-utils";
import { useReader } from "./reader";

export default function ScanFill({ type, last4, onFill }: { type: "card" | "bank"; last4?: string; onFill: (a: ScanAccount) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-2">
      <button type="button" className="btn btn-secondary btn-sm justify-self-start" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-testid="scan-fill">
        <ScanText size={15} aria-hidden /> Scan to fill
      </button>
      {open && <Panel type={type} last4={last4} onFill={(a) => { onFill(a); setOpen(false); }} />}
    </div>
  );
}

function Panel({ type, last4, onFill }: { type: "card" | "bank"; last4?: string; onFill: (a: ScanAccount) => void }) {
  const reader = useReader();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [found, setFound] = useState<ScanAccount[]>([]);

  async function read() {
    setBusy(true);
    setError("");
    setFound([]);
    try {
      let typed = text;
      const pictures: File[] = [];
      for (const f of files) {
        if (/\.(txt|html?)$/i.test(f.name)) typed += `\n${fileText(await f.text())}`;
        else pictures.push(f);
      }
      const images = pictures.length ? await prepareFiles(pictures) : [];
      const parts: Record<string, unknown>[] = [
        ...splitText(prepareText(typed)).map((t) => ({ text: t })),
        ...batchImages(images).map((b) => ({ images: b.map((i) => ({ mime: i.mime, base64: i.base64 })) })),
      ];
      if (!parts.length) throw new Error("Paste some text or choose a picture first.");
      const scans: Scan[] = [];
      for (const p of parts) {
        const r = await api<{ scan: Scan }>("/api/ai/extract", { method: "POST", body: { mode: "extract", ...reader.body(), ...p } });
        if (r.ok) scans.push(r.data.scan);
        else if (r.status !== 422 || parts.length === 1) throw new Error(r.error);
      }
      const all = scans.length ? mergeScans(scans).accounts.filter((a) => a.type === type) : [];
      if (!all.length) throw new Error(type === "card" ? "No credit card was found in that." : "No bank account was found in that.");
      const match = last4 ? all.find((a) => a.last4 === last4) : undefined;
      if (match || all.length === 1) onFill(match ?? all[0]);
      else setFound(all);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that.");
    } finally {
      setBusy(false);
    }
  }

  if (reader.loading) return <div className="skeleton h-16" aria-busy="true" />;
  if (!reader.ready) {
    return <p className="notice notice-info text-[13px]">Set up an AI connection on the <Link href="/wallet/ai-import" className="underline">scan page</Link> first.</p>;
  }
  return (
    <div className="grid gap-2 rounded-lg border border-line bg-canvas p-3">
      <textarea className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the page text here" aria-label="Page text to scan" />
      <input type="file" className="text-[13px]" accept="image/*,application/pdf,.txt,.html,.htm" multiple aria-label="Screenshot or file to scan" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
      <label className="flex min-h-11 cursor-pointer items-start gap-2 text-[12px] leading-snug text-ink-soft">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Send this text and these pictures through Khagna&apos;s server to {reader.label}. Long numbers are cut from text; cover them on pictures.</span>
      </label>
      <button type="button" className="btn btn-primary btn-sm justify-self-start" disabled={busy || !consent || (!text.trim() && !files.length)} onClick={() => void read()}>
        {busy ? <><Loader2 size={14} className="animate-spin" aria-hidden /> Reading…</> : "Read and fill"}
      </button>
      {found.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <span className="w-full text-[12.5px] text-ink-mute">Several found. Which one?</span>
          {found.map((a, i) => <button key={i} type="button" className="chip" onClick={() => onFill(a)}>{a.name || a.bank || "Account"}{a.last4 ? ` •••• ${a.last4}` : ""}</button>)}
        </div>
      )}
      {error && <p role="alert" className="notice notice-error text-[13px]">{error}</p>}
      <p className="text-[12px] text-ink-mute">Check the filled fields before you save.</p>
    </div>
  );
}
