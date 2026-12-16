"use client";
// Import a wallet file (YAML or JSON) produced by the user's own AI agent or script:
// choose a file / paste text -> Preview (nothing is written) -> Apply -> summary.
// All parsing and validation happens on the server (POST /api/wallet/import); this component only
// shows the plan it returns. Never type or paste full card numbers, CVV or passwords: they are rejected.
import { useEffect, useRef, useState } from "react";
import { Check, ClipboardCopy, Download, FileUp } from "lucide-react";
import type { publicPlan, ImportCounts, OnConflict } from "@/lib/wallet-import";
import Sheet from "./Sheet";
import ConfirmDialog from "./ConfirmDialog";
import { NoticeBar, useNotice } from "./Notice";

type Plan = ReturnType<typeof publicPlan>;
type Action = "create" | "update" | "skip" | "error";
type Format = "auto" | "yaml" | "json";
type ApplyOut = {
  counts: ImportCounts;
  cards: Array<{ index: number; label: string; action: Action; messages: string[] }>;
  deleted: { offers: number; benefits: number };
  community: { submitted: number; failed: number };
  applied: boolean;
  message?: string;
};

const MAX_BYTES = 512 * 1024;
const BADGE: Record<Action, string> = { create: "badge badge-brand", update: "badge badge-blue", skip: "badge", error: "badge badge-red" };
const WORD: Record<Action, string> = { create: "New", update: "Update", skip: "Skip", error: "Error" };
const POLICIES: { id: OnConflict; label: string; help: string }[] = [
  { id: "skip", label: "Keep what I have", help: "Cards and offers already in your wallet are left alone. Only missing offers, benefits and cards are added." },
  { id: "merge", label: "Update from the file", help: "Values stated in the file overwrite the matching card and offer fields. Nothing is deleted." },
  { id: "replace", label: "Replace from the file", help: "The file is the truth for the cards it lists: omitted fields are cleared, and offers or custom benefits created by an earlier import that are not in the file are removed. Manual offers are never removed." },
];

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  try {
    const res = await fetch("/api/wallet/import", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "Network error. Check your connection and try again." } };
  }
}

function CountLine({ label, c }: { label: string; c: Record<Action, number> }) {
  const parts = (["create", "update", "skip", "error"] as Action[]).filter((a) => c[a] > 0);
  return (
    <p className="text-[13px] text-ink-soft">
      <span className="font-medium text-ink">{label}:</span>{" "}
      {parts.length ? parts.map((a) => `${c[a]} ${WORD[a].toLowerCase()}`).join(", ") : "none"}
    </p>
  );
}

function Item({ action, title, sub, messages }: { action: Action; title: string; sub?: string; messages: string[] }) {
  return (
    <li className="py-2">
      <div className="flex items-start gap-2">
        <span className={`${BADGE[action]} shrink-0`}>{WORD[action]}</span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm text-ink">{title}</p>
          {sub && <p className="break-words text-[12px] text-ink-mute">{sub}</p>}
        </div>
      </div>
      {messages.map((m, i) => (
        <p key={i} className={`mt-1 break-words pl-1 text-[12px] ${action === "error" ? "text-red-700" : "text-ink-mute"}`}>{m}</p>
      ))}
    </li>
  );
}

function ImportBody({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState<"input" | "preview" | "done">("input");
  const [text, setText] = useState("");
  const [format, setFormat] = useState<Format>("auto");
  const [fileName, setFileName] = useState("");
  const [policy, setPolicy] = useState<OnConflict>("skip");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [out, setOut] = useState<ApplyOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [skipErrors, setSkipErrors] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { notice, show, clear } = useNotice();

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  async function onFile(f: File | undefined) {
    if (!f) return;
    clear();
    if (f.size > MAX_BYTES) {
      show("error", `That file is larger than ${MAX_BYTES / 1024} KB.`);
      return;
    }
    setText(await f.text());
    setFileName(f.name);
    const n = f.name.toLowerCase();
    setFormat(n.endsWith(".json") ? "json" : n.endsWith(".yaml") || n.endsWith(".yml") ? "yaml" : "auto");
  }

  async function copyPrompt() {
    clear();
    try {
      const res = await fetch("/api/wallet/import/template?kind=prompt");
      if (!res.ok) throw new Error("fetch");
      await navigator.clipboard.writeText(await res.text());
      setCopied(true);
    } catch {
      show("error", "Could not copy. Open the prompt link below and copy it by hand.");
    }
  }

  async function preview(p: OnConflict = policy) {
    clear();
    setBusy(true);
    const r = await post({ content: text, format, mode: "preview", on_conflict: p });
    setBusy(false);
    if (!r.ok) {
      show("error", String(r.data.error ?? `Preview failed (${r.status}).`));
      return;
    }
    setPlan(r.data.plan as Plan);
    setSkipErrors(false);
    setStep("preview");
  }

  async function changePolicy(p: OnConflict) {
    setPolicy(p);
    await preview(p);
  }

  async function apply() {
    clear();
    setConfirmReplace(false);
    setBusy(true);
    const r = await post({ content: text, format, mode: "apply", on_conflict: policy, skip_errors: skipErrors });
    setBusy(false);
    if (!r.ok) {
      if (r.data.plan) setPlan(r.data.plan as Plan);
      show("error", String(r.data.error ?? `Import failed (${r.status}).`));
      return;
    }
    setOut(r.data as unknown as ApplyOut);
    setStep("done");
    onDone();
  }

  const writable = plan ? plan.cards.filter((c) => c.action === "create" || c.action === "update").length : 0;
  const removes = plan ? plan.cards.reduce((s, c) => s + c.removes.offers + c.removes.benefits, 0) : 0;
  const blocked = !!plan?.has_errors && !skipErrors;

  const footer =
    step === "input" ? (
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy || !text.trim()} onClick={() => preview()}>{busy ? "Checking…" : "Preview"}</button>
      </div>
    ) : step === "preview" ? (
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { clear(); setStep("input"); }}>Back</button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || blocked || !plan || writable === 0}
          onClick={() => (policy === "replace" && removes > 0 ? setConfirmReplace(true) : apply())}
        >
          {busy ? "Importing…" : writable === 0 ? "Nothing to import" : `Import ${writable} ${writable === 1 ? "card" : "cards"}`}
        </button>
      </div>
    ) : (
      <div className="flex justify-end">
        <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
      </div>
    );

  return (
    <>
      <Sheet
        open
        onClose={onClose}
        size="lg"
        title={step === "done" ? "Import finished" : "Import wallet file"}
        description={step === "input" ? "Upload or paste a YAML or JSON file from your own AI agent or script." : step === "preview" ? "Nothing is saved until you press Import." : undefined}
        footer={footer}
        dismissible={!busy}
        scrollKey={step}
      >
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <NoticeBar notice={notice} onClose={clear} />

          {step === "input" && (
            <>
              <p className="text-[13px] text-ink-soft">
                Ask your own AI agent to read your logged-in card pages and write the file. Only offers, credits, reward categories, activation and expiry are needed.
                Full card numbers, CVV, passwords and account numbers are never accepted (the last 4 digits only).
              </p>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
                <a className="btn btn-secondary" href="/api/wallet/import/template?download=1" download>
                  <Download size={16} aria-hidden /> Download template
                </a>
                <button type="button" className="btn btn-secondary" onClick={copyPrompt}>
                  {copied ? <Check size={16} aria-hidden /> : <ClipboardCopy size={16} aria-hidden />} {copied ? "Prompt copied" : "Copy AI agent prompt"}
                </button>
              </div>
              <p className="text-[12px] text-ink-mute">
                <a className="underline" href="/api/wallet/import/template?kind=prompt" target="_blank" rel="noreferrer">Open the prompt as text</a>
                {" · "}
                <a className="underline" href="/api/wallet/export?format=yaml" download>Export my wallet as YAML</a>
              </p>

              <div>
                <input ref={fileRef} type="file" accept=".yaml,.yml,.json,.txt,text/yaml,application/json,text/plain" className="sr-only" aria-label="Choose a wallet file" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
                <button type="button" className="btn btn-secondary w-full" onClick={() => fileRef.current?.click()}>
                  <FileUp size={16} aria-hidden /> {fileName ? `File: ${fileName}` : "Choose a file (.yaml, .yml, .json)"}
                </button>
              </div>

              <label className="block">
                <span className="field-label">Or paste the file text</span>
                <textarea
                  className="input mt-1.5 min-h-[180px] w-full font-mono text-[12px] leading-snug"
                  value={text}
                  onChange={(e) => { setText(e.target.value); setFileName(""); setFormat("auto"); }}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  placeholder={"khagna_wallet: 1\ncards:\n  - card: { bank: \"Chase\", name: \"Freedom Flex\" }\n    last4: \"1234\"\n    offers: []"}
                />
              </label>
            </>
          )}

          {step === "preview" && plan && (
            <>
              <fieldset className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
                <legend className="field-label">If a card or offer is already in your wallet</legend>
                <select className="input" value={policy} disabled={busy} onChange={(e) => void changePolicy(e.target.value as OnConflict)} aria-describedby="imp-policy-help">
                  {POLICIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
                <p id="imp-policy-help" className="text-[12px] text-ink-mute">{POLICIES.find((p) => p.id === policy)?.help}</p>
              </fieldset>

              <div className="grid grid-cols-[minmax(0,1fr)] gap-0.5 rounded-xl border border-line bg-slate-50 px-3 py-2">
                <CountLine label="Cards" c={plan.counts.cards} />
                <CountLine label="Offers" c={plan.counts.offers} />
                {(plan.counts.benefits.create + plan.counts.benefits.update + plan.counts.benefits.error > 0) && <CountLine label="Benefits" c={plan.counts.benefits} />}
                {(plan.counts.choices.create + plan.counts.choices.update + plan.counts.choices.error > 0) && <CountLine label="Category picks" c={plan.counts.choices} />}
                <p className="text-[12px] text-ink-mute">Wallet: {plan.wallet_cards_before} cards now, {plan.wallet_cards_after} after the import.</p>
              </div>
              {removes > 0 && <p role="status" className="notice notice-error">This will remove {removes} older imported {removes === 1 ? "item" : "items"} that are not in the file.</p>}
              {plan.warnings.map((w, i) => <p key={i} className="text-[12px] text-ink-mute">{w}</p>)}

              {plan.has_errors && (
                <label className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={skipErrors} onChange={(e) => setSkipErrors(e.target.checked)} />
                  <span>Some items have errors (shown below). Import everything else and skip the items with errors.</span>
                </label>
              )}

              <ul className="divide-y divide-line rounded-xl border border-line px-3">
                {plan.cards.map((c) => (
                  <li key={c.index} className="py-2">
                    <details open={c.action === "error" || c.offers.some((o) => o.action === "error") || plan.cards.length <= 3}>
                      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2">
                        <span className={`${BADGE[c.action]} shrink-0`}>{WORD[c.action]}</span>
                        <span className="min-w-0 flex-1 break-words text-sm font-medium text-ink">{c.label}</span>
                        <span className="shrink-0 text-[12px] text-ink-mute">{c.offers.length} {c.offers.length === 1 ? "offer" : "offers"}</span>
                      </summary>
                      <div className="pb-1 pl-1">
                        {c.messages.map((m, i) => <p key={i} className={`break-words text-[12px] ${c.action === "error" ? "text-red-700" : "text-ink-mute"}`}>{m}</p>)}
                        {c.action === "error" && c.candidates.length > 0 && (
                          <p className="mt-1 text-[12px] text-ink-soft">Did you mean: {c.candidates.map((x) => `${x.bank} ${x.name}`).join("; ")}?</p>
                        )}
                        {c.existing && c.changed.length > 0 && <p className="text-[12px] text-ink-mute">Changes: {c.changed.join(", ")}.</p>}
                        {c.signup_bonus && (c.signup_bonus.text || c.signup_bonus.reward) && (
                          <p className="text-[12px] text-ink-mute">Sign-up bonus: {c.signup_bonus.text || c.signup_bonus.reward}{c.signup_bonus.deadline ? ` (by ${c.signup_bonus.deadline})` : ""}</p>
                        )}
                        <ul className="divide-y divide-line">
                          {c.choices.map((x) => <Item key={`ch-${x.slot_key}`} action={x.action} title={`${x.label}: ${x.picks.join(", ") || "none"}`} messages={x.messages} />)}
                          {c.benefits.map((b) => <Item key={`b-${b.index}`} action={b.action} title={b.description || `Benefit ${b.index + 1}`} sub={b.description ? `${b.rate}% ${b.category}` : undefined} messages={b.messages} />)}
                          {c.offers.map((o) => (
                            <Item
                              key={`o-${o.index}`}
                              action={o.action}
                              title={o.title || `Offer ${o.index + 1}`}
                              sub={[o.merchant, o.amount ? String(o.amount) : "", o.expires_on ? `until ${o.expires_on}` : ""].filter(Boolean).join(" · ")}
                              messages={o.messages}
                            />
                          ))}
                        </ul>
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
              <p className="text-[12px] text-ink-mute">Offers on catalog cards are shared anonymously with the community list (terms only, no notes or identity) unless the file says <code>share: false</code>.</p>
            </>
          )}

          {step === "done" && out && (
            <>
              <p role="status" className="notice notice-info">
                {out.applied === false ? out.message : `Imported: ${out.counts.cards.create} new, ${out.counts.cards.update} updated and ${out.counts.cards.skip} unchanged cards; ${out.counts.offers.create} offers added, ${out.counts.offers.update} updated.`}
              </p>
              {(out.deleted.offers > 0 || out.deleted.benefits > 0) && <p className="text-[13px] text-ink-soft">Removed {out.deleted.offers} offers and {out.deleted.benefits} benefits that the file replaced.</p>}
              {out.community.submitted > 0 && <p className="text-[13px] text-ink-soft">{out.community.submitted} offers were shared anonymously with the community list.</p>}
              <ul className="divide-y divide-line rounded-xl border border-line px-3">
                {out.cards.map((c) => <Item key={c.index} action={c.action} title={c.label} messages={c.messages} />)}
              </ul>
            </>
          )}
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirmReplace}
        title="Replace from the file?"
        message={`This removes ${removes} older imported ${removes === 1 ? "item" : "items"} that are not in the file, and clears fields the file leaves out on the cards it lists. Manual offers are kept.`}
        confirmLabel="Replace and import"
        busy={busy}
        onConfirm={apply}
        onCancel={() => setConfirmReplace(false)}
      />
    </>
  );
}

export default function ImportSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  if (!open) return null;
  return <ImportBody onClose={onClose} onDone={onDone} />;
}
