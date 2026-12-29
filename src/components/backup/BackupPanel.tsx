"use client";
// Backup & restore (docs/26). Create a backup file or a copy in the holder's own Google Drive, and restore from either.
// Everything is assembled and read in the browser. The only network calls are: Khagna's own wallet routes (export on backup,
// import on restore, the same ones the Wallet page uses) and Google's endpoints from drive.ts. Nothing is logged.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ArchiveRestore, Check, Cloud, CloudUpload, Download, FileUp, Link2, Lock, RefreshCw, ShieldCheck, Trash2, Unplug } from "lucide-react";
import { api } from "@/components/wallet/wallet-utils";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import { importDocs, listDocs } from "@/lib/device-vault";
import { loadSettings, saveSettings } from "@/lib/ai/settings";
import { PROVIDERS } from "@/lib/ai/providers";
import {
  MAX_BACKUP_BYTES, MIN_PASSPHRASE, ageText, backupFileName, buildBundle, chunk, parseBackup, serialize, summarize, transactionRestoreRows,
  type BackupBundle, type BundleSummary,
} from "@/lib/backup/bundle";
import { restoreAccounts } from "@/lib/backup/restore-accounts";
import {
  DriveError, disconnect, driveDelete, driveDownload, driveList, driveUpload, getClientId, hasToken, isValidClientId, loadGis, pruneOld, requestToken, setClientId, type DriveFile,
} from "@/lib/backup/drive";

const LAST_KEY = "khagna:backup:last";
const KEEP_ON_DRIVE = 5;
type Conflict = "skip" | "merge" | "replace";
type Msg = { kind: "ok" | "error" | "info"; text: string } | null;

type PlanCounts = Record<"cards" | "offers" | "benefits" | "choices", { create: number; update: number; skip: number; error: number }>;
type PlanView = {
  has_errors: boolean;
  warnings: string[];
  counts: PlanCounts;
  wallet_cards_before: number;
  wallet_cards_after: number;
  cards: { label: string; action: string; messages: string[]; offers: { title: string; action: string; messages: string[] }[] }[];
};

function readLast(): string {
  try {
    return localStorage.getItem(LAST_KEY) ?? "";
  } catch {
    return "";
  }
}
function writeLast(iso: string) {
  try {
    localStorage.setItem(LAST_KEY, iso);
  } catch {
    /* storage blocked */
  }
}
const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const fmtBytes = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
};

function Status({ msg }: { msg: Msg }) {
  // the live region stays mounted so screen readers announce changes
  const cls = !msg ? "" : msg.kind === "error" ? "notice notice-error" : msg.kind === "ok" ? "notice notice-info" : "notice notice-info";
  return (
    <div role={msg?.kind === "error" ? "alert" : "status"} aria-live={msg?.kind === "error" ? "assertive" : "polite"} className={msg ? `${cls} mt-3 flex items-start gap-2` : "sr-only"}>
      {msg && (msg.kind === "error" ? <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> : <Check size={16} className="mt-0.5 shrink-0" aria-hidden />)}
      {msg && <p className="min-w-0 flex-1 whitespace-pre-line break-words">{msg.text}</p>}
    </div>
  );
}

function Check1({ checked, onChange, disabled, children }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <label className={`flex min-h-11 items-start gap-3 rounded-xl border border-line px-3 py-2.5 text-sm ${disabled ? "opacity-50" : "cursor-pointer"}`}>
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

function SectionHead({ icon, title, sub, id }: { icon: ReactNode; title: string; sub: string; id: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="icon-tile shrink-0">{icon}</span>
      <div className="min-w-0">
        <h2 className="section-title" id={id}>{title}</h2>
        <p className="mt-0.5 text-sm text-ink-mute">{sub}</p>
      </div>
    </div>
  );
}

export default function BackupPanel() {
  const uid = useId();
  // ---- shared
  const [busy, setBusy] = useState("");
  const [last, setLast] = useState(readLast);
  // ---- create
  const [inclWallet, setInclWallet] = useState(true);
  const [inclDocs, setInclDocs] = useState(true);
  const [docCount, setDocCount] = useState<number | null>(null);
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [createMsg, setCreateMsg] = useState<Msg>(null);
  // ---- drive
  const [clientId, setClientIdState] = useState(getClientId);
  const [clientDraft, setClientDraft] = useState(getClientId);
  const [connected, setConnected] = useState(false);
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [driveMsg, setDriveMsg] = useState<Msg>(null);
  const [delFile, setDelFile] = useState<DriveFile | null>(null);
  const [origin] = useState(() => (typeof window === "undefined" ? "" : window.location.origin));
  const [nowMs] = useState(() => Date.now());
  // ---- restore
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ text: string; source: string } | null>(null);
  const [restorePass, setRestorePass] = useState("");
  const [needPass, setNeedPass] = useState(false);
  const [parsed, setParsed] = useState<{ bundle: BackupBundle; sum: BundleSummary; source: string; encrypted: boolean } | null>(null);
  const [restMsg, setRestMsg] = useState<Msg>(null);
  const [doWallet, setDoWallet] = useState(true);
  const [doTxns, setDoTxns] = useState(true);
  const [doDocs, setDoDocs] = useState(true);
  const [doAccounts, setDoAccounts] = useState(true);
  const [doAi, setDoAi] = useState(true);
  const [conflict, setConflict] = useState<Conflict>("skip");
  const [skipErrors, setSkipErrors] = useState(false);
  const [planResult, setPlanResult] = useState<{ key: string; view?: PlanView; error?: string } | null>(null);
  const [report, setReport] = useState<string[] | null>(null);

  useEffect(() => {
    listDocs().then((d) => setDocCount(d.length)).catch(() => setDocCount(null));
    if (getClientId()) void loadGis().catch(() => undefined); // preload so a later tap can open the Google window at once
  }, []);

  // ------------------------------------------------------------ Google Drive
  const ensureToken = useCallback(async (): Promise<string> => {
    const t = await requestToken(clientId, true);
    setConnected(true);
    return t;
  }, [clientId]);

  const refreshFiles = useCallback(async (t?: string) => {
    const access = t ?? (await ensureToken());
    setFiles(await driveList(access));
  }, [ensureToken]);

  function driveFail(e: unknown, set: (m: Msg) => void) {
    if (e instanceof DriveError && (e.code === "auth" || e.code === "permission")) setConnected(hasToken());
    set({ kind: "error", text: errText(e, "Google Drive did not respond. Try again.") });
  }

  function saveClient() {
    const v = clientDraft.trim();
    if (v && !isValidClientId(v)) return setDriveMsg({ kind: "error", text: "That does not look like a Google OAuth client ID. It ends in .apps.googleusercontent.com." });
    setClientId(v);
    setClientIdState(v);
    setDriveMsg({ kind: "ok", text: v ? "Client ID saved on this device." : "Client ID removed." });
    if (v) void loadGis().catch(() => undefined);
  }

  async function connect() {
    setBusy("connect");
    setDriveMsg(null);
    try {
      const t = await ensureToken();
      await refreshFiles(t);
      setDriveMsg({ kind: "ok", text: "Connected to Google Drive." });
    } catch (e) {
      driveFail(e, setDriveMsg);
    } finally {
      setBusy("");
    }
  }

  async function doDisconnect() {
    setBusy("disconnect");
    await disconnect();
    setConnected(false);
    setFiles(null);
    setBusy("");
    setDriveMsg({ kind: "ok", text: "Disconnected. Access was revoked at Google. Your backups stay in Drive until you delete them." });
  }

  async function refreshClick() {
    setBusy("refresh");
    setDriveMsg(null);
    try {
      await refreshFiles();
    } catch (e) {
      driveFail(e, setDriveMsg);
    } finally {
      setBusy("");
    }
  }

  async function confirmDelete() {
    if (!delFile) return;
    setBusy("delete");
    try {
      const t = await ensureToken();
      await driveDelete(t, delFile.id);
      setFiles((f) => (f ?? []).filter((x) => x.id !== delFile.id));
      setDriveMsg({ kind: "ok", text: "Backup deleted from Google Drive." });
      setDelFile(null);
    } catch (e) {
      driveFail(e, setDriveMsg);
      setDelFile(null);
    } finally {
      setBusy("");
    }
  }

  // ------------------------------------------------------------ create
  const passProblem = useMemo(() => {
    if (!pass && !pass2) return "";
    if (pass.length < MIN_PASSPHRASE) return `Use a passphrase of at least ${MIN_PASSPHRASE} characters.`;
    if (pass !== pass2) return "The two passphrases do not match.";
    return "";
  }, [pass, pass2]);

  async function collect(): Promise<string> {
    let wallet: unknown = null;
    let walletYaml: string | null = null;
    if (inclWallet) {
      const get = async (fmt: "json" | "yaml") => {
        let res: Response;
        try {
          res = await fetch(`/api/wallet/export?format=${fmt}`, { credentials: "same-origin", cache: "no-store" });
        } catch {
          throw new Error("Could not reach Khagna. Check your connection and try again.");
        }
        if (res.status === 401) throw new Error("Sign in to back up your wallet.");
        if (!res.ok) throw new Error(`Khagna could not export your wallet (${res.status}).`);
        return res.text();
      };
      wallet = JSON.parse(await get("json"));
      walletYaml = await get("yaml");
    }
    const deviceDocs = inclDocs ? await listDocs().catch(() => { throw new Error("Could not read the documents saved on this device."); }) : [];
    const s = loadSettings();
    const bundle = buildBundle({ wallet, walletYaml, deviceDocs, ai: { provider: s.provider, model: s.model, baseUrl: s.baseUrl } });
    return serialize(bundle, pass || undefined);
  }

  function precheck(): string {
    if (!inclWallet && !inclDocs) return "Tick at least one thing to include.";
    if (passProblem) return passProblem;
    return "";
  }

  async function downloadFile() {
    setCreateMsg(null);
    const p = precheck();
    if (p) return setCreateMsg({ kind: "error", text: p });
    setBusy("download");
    try {
      const text = await collect();
      const name = backupFileName(!!pass);
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const now = new Date().toISOString();
      writeLast(now);
      setLast(now);
      setCreateMsg({ kind: "ok", text: `Backup file created (${fmtBytes(text.length)}${pass ? ", encrypted" : ", NOT encrypted"}). Keep it somewhere only you can open.` });
    } catch (e) {
      setCreateMsg({ kind: "error", text: errText(e, "Could not create the backup.") });
    } finally {
      setBusy("");
    }
  }

  async function saveToDrive() {
    setCreateMsg(null);
    const p = precheck();
    if (p) return setCreateMsg({ kind: "error", text: p });
    if (!isValidClientId(clientId)) return setCreateMsg({ kind: "error", text: "Add your Google client ID first (see Google Drive connection below)." });
    setBusy("drive");
    try {
      const access = await ensureToken(); // first, so the Google window opens from this tap
      const text = await collect();
      const f = await driveUpload(access, backupFileName(!!pass), text);
      let pruned = 0;
      try {
        pruned = await pruneOld(access, KEEP_ON_DRIVE);
      } catch {
        /* the new backup is saved; old ones are tidied next time */
      }
      setFiles(await driveList(access).catch(() => files));
      const now = new Date().toISOString();
      writeLast(now);
      setLast(now);
      setCreateMsg({ kind: "ok", text: `Saved to your Google Drive (${fmtBytes(f.size || text.length)}${pass ? ", encrypted" : ", NOT encrypted"}).${pruned ? ` Removed ${pruned} older backup${pruned === 1 ? "" : "s"}; the newest ${KEEP_ON_DRIVE} are kept.` : ""}` });
    } catch (e) {
      driveFail(e, setCreateMsg);
    } finally {
      setBusy("");
    }
  }

  // ------------------------------------------------------------ restore
  function resetRestore() {
    setPending(null);
    setParsed(null);
    setNeedPass(false);
    setRestorePass("");
    setRestMsg(null);
    setReport(null);
    setSkipErrors(false);
  }

  async function open(text: string, source: string, passphrase?: string) {
    setRestMsg(null);
    setReport(null);
    const r = await parseBackup(text, passphrase);
    if (!r.ok) {
      if (r.needsPassphrase) {
        setPending({ text, source });
        setNeedPass(true);
        setParsed(null);
        setRestMsg(passphrase ? { kind: "error", text: r.error } : { kind: "info", text: r.error });
      } else {
        resetRestore();
        setRestMsg({ kind: "error", text: r.error });
      }
      return;
    }
    const sum = summarize(r.bundle);
    setPending(null); // drop the file text and passphrase from memory once read
    setNeedPass(false);
    setRestorePass("");
    setSkipErrors(false);
    setDoWallet(sum.has_wallet_file);
    setDoTxns(sum.transactions > 0);
    setDoDocs(sum.device_docs > 0);
    setDoAccounts(sum.accounts > 0 || sum.card_statements > 0);
    setDoAi(sum.has_ai);
    setParsed({ bundle: r.bundle, sum, source, encrypted: r.wasEncrypted });
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    resetRestore();
    if (f.size > MAX_BACKUP_BYTES) return setRestMsg({ kind: "error", text: "That file is larger than 20 MB, so it is not a Khagna backup." });
    setBusy("read");
    try {
      await open(await f.text(), f.name);
    } catch {
      setRestMsg({ kind: "error", text: "Could not read that file." });
    } finally {
      setBusy("");
    }
  }

  async function restoreFromDrive(f: DriveFile) {
    resetRestore();
    setBusy(`dl-${f.id}`);
    try {
      const t = await ensureToken();
      await open(await driveDownload(t, f.id), `Google Drive: ${f.name}`);
      document.getElementById(`${uid}-restore`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      driveFail(e, setRestMsg);
    } finally {
      setBusy("");
    }
  }

  // wallet preview: run as soon as a backup with a wallet file is open, and again when the conflict policy changes
  const walletYaml = parsed?.bundle.wallet_yaml ?? null;
  const planKey = walletYaml && doWallet && parsed ? `${parsed.source}|${parsed.bundle.created_at}|${conflict}` : "";
  useEffect(() => {
    if (!planKey || !walletYaml) return;
    let stale = false;
    void api<{ plan: PlanView }>("/api/wallet/import", { method: "POST", body: { content: walletYaml, format: "yaml", mode: "preview", on_conflict: conflict } }).then((r) => {
      if (!stale) setPlanResult(r.ok ? { key: planKey, view: r.data.plan } : { key: planKey, error: r.error });
    });
    return () => {
      stale = true;
    };
  }, [planKey, walletYaml, conflict]);
  const plan: { state: "idle" | "loading" | "ready" | "error"; view?: PlanView; error?: string } = !planKey
    ? { state: "idle" }
    : planResult?.key !== planKey ? { state: "loading" } : planResult.view ? { state: "ready", view: planResult.view } : { state: "error", error: planResult.error };

  const planBlocked = doWallet && walletYaml && (plan.state !== "ready" || (plan.view?.has_errors && !skipErrors));
  const hasAccounts = !!parsed && (parsed.sum.accounts > 0 || parsed.sum.card_statements > 0);
  const nothingChosen = !(doAccounts && hasAccounts) && !(doWallet && walletYaml) && !(doTxns && (parsed?.sum.transactions ?? 0) > 0) && !(doDocs && (parsed?.sum.device_docs ?? 0) > 0) && !(doAi && parsed?.sum.has_ai);

  async function applyRestore() {
    if (!parsed) return;
    setBusy("restore");
    setRestMsg(null);
    setReport(null);
    const lines: string[] = [];
    try {
      const b = parsed.bundle;
      if (doWallet && walletYaml) {
        const r = await api<{ applied?: boolean; message?: string; counts?: PlanCounts }>("/api/wallet/import", {
          method: "POST",
          body: { content: walletYaml, format: "yaml", mode: "apply", on_conflict: conflict, skip_errors: skipErrors },
        });
        if (!r.ok) throw new Error(`Nothing was restored. ${r.error}`);
        const c = r.data.counts;
        lines.push(r.data.applied && c
          ? `Wallet: cards ${c.cards.create} added, ${c.cards.update} updated, ${c.cards.skip} already there; offers ${c.offers.create} added, ${c.offers.update} updated, ${c.offers.skip} already there.`
          : r.data.message || "Wallet: nothing to add, everything was already in your wallet.");
      }
      if (doTxns && b.wallet && b.wallet.transactions.length) {
        const { rows, skipped } = transactionRestoreRows(b);
        let added = 0;
        let dup = 0;
        let unmatched = 0;
        let done = 0;
        for (const part of chunk(rows, 500)) {
          const r = await api<{ added: number; skipped: number; unmatched_count: number }>("/api/wallet/transactions/import", { method: "POST", body: { rows: part } });
          if (!r.ok) {
            lines.push(`Transactions: stopped after ${done} of ${rows.length} (${r.error}). Tap Restore again to continue; rows already restored are skipped.`);
            throw Object.assign(new Error(lines.join("\n")), { partial: true });
          }
          added += r.data.added;
          dup += r.data.skipped;
          unmatched += r.data.unmatched_count;
          done += part.length;
        }
        lines.push(`Transactions: ${added} added, ${dup} already there${unmatched ? `, ${unmatched} not matched to a card in your wallet` : ""}${skipped ? `, ${skipped} in the file could not be used` : ""}.`);
      }
      if (doAccounts && b.wallet && (b.wallet.accounts.length || b.wallet.card_statements.length)) {
        lines.push(...(await restoreAccounts(b.wallet, api)));
      }
      if (doDocs && b.device_docs.length) {
        const n = await importDocs(b.device_docs);
        setDocCount((await listDocs().catch(() => [])).length);
        lines.push(`Device documents: ${n} added, ${b.device_docs.length - n} already on this device.`);
      }
      if (doAi && b.ai && PROVIDERS.some((p) => p.id === b.ai!.provider)) {
        saveSettings({ ...loadSettings(), provider: b.ai.provider as ReturnType<typeof loadSettings>["provider"], model: b.ai.model, baseUrl: b.ai.baseUrl });
        lines.push("AI connection settings restored. Enter your API key again: keys are never part of a backup.");
      }
      setReport(lines);
      setRestMsg({ kind: "ok", text: "Restore finished." });
      setParsed(null);
    } catch (e) {
      const partial = e instanceof Error && "partial" in e;
      setRestMsg({ kind: "error", text: partial ? (e as Error).message : errText(e, "The restore did not finish.") });
      if (lines.length && !partial) setReport(lines);
    } finally {
      setBusy("");
    }
  }

  const lastText = last ? ageText(last) : "";
  const stale = !last || nowMs - Date.parse(last) > 30 * 86400000;
  const s = parsed?.sum;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className={`notice ${stale ? "" : "notice-info"} flex items-start gap-2`} role="status">
        <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden />
        <p className="min-w-0">
          <b>{last ? `Last backup: ${lastText}` : "No backup made yet"}</b>
          {last && <span className="text-ink-mute"> ({fmtWhen(last)})</span>}
          {" "}Backups are built in this browser and go only to a file you keep or to your own Google Drive, never to Khagna&apos;s server. Your AI key is never included.
        </p>
      </div>

      {/* ------------------------------------------------ create */}
      <section className="surface surface-pad" aria-labelledby={`${uid}-create`}>
        <SectionHead icon={<Download size={16} aria-hidden />} title="Create a backup" sub="Save your wallet and the documents kept on this device." id={`${uid}-create`} />
        <fieldset className="mt-4 grid gap-2">
          <legend className="field-label mb-1">What to include</legend>
          <Check1 checked={inclWallet} onChange={setInclWallet}>
            <b>Wallet data from my account</b>
            <span className="block text-ink-mute">Cards, offers, sign-up bonuses, picks, transactions, labels, rules, statements and bank accounts.</span>
          </Check1>
          <Check1 checked={inclDocs} onChange={setInclDocs}>
            <b>Documents saved on this device</b>
            <span className="block text-ink-mute">{docCount === null ? "Read by the AI importer; stored only in this browser." : `${docCount} document${docCount === 1 ? "" : "s"} stored only in this browser.`}</span>
          </Check1>
        </fieldset>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${uid}-p1`} className="field-label">Passphrase (strongly recommended)</label>
            <input id={`${uid}-p1`} type="password" autoComplete="new-password" className="input" value={pass} onChange={(e) => setPass(e.target.value)} aria-describedby={`${uid}-pnote`} />
          </div>
          <div>
            <label htmlFor={`${uid}-p2`} className="field-label">Repeat passphrase</label>
            <input id={`${uid}-p2`} type="password" autoComplete="new-password" className="input" value={pass2} onChange={(e) => setPass2(e.target.value)} />
          </div>
        </div>
        <div id={`${uid}-pnote`} className="mt-3">
          {!pass ? (
            <p className="notice flex items-start gap-2"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /><span>With no passphrase the file holds your cards, balances and transactions as plain readable text. Anyone who gets the file can read it.</span></p>
          ) : passProblem ? (
            <p className="notice notice-error" role="alert">{passProblem}</p>
          ) : (
            <p className="notice notice-info flex items-start gap-2"><Lock size={16} className="mt-0.5 shrink-0" aria-hidden /><span>The file will be encrypted. Khagna cannot recover a forgotten passphrase, so the backup could not be opened without it.</span></p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary min-h-11" onClick={downloadFile} disabled={!!busy}>
            <Download size={14} aria-hidden /> {busy === "download" ? "Creating…" : "Download file"}
          </button>
          <button type="button" className="btn btn-secondary min-h-11" onClick={saveToDrive} disabled={!!busy || !isValidClientId(clientId)} aria-describedby={isValidClientId(clientId) ? undefined : `${uid}-needid`}>
            <CloudUpload size={14} aria-hidden /> {busy === "drive" ? "Saving…" : "Save to Google Drive"}
          </button>
        </div>
        {!isValidClientId(clientId) && <p id={`${uid}-needid`} className="mt-2 text-sm text-ink-mute">To save to Google Drive, add your Google client ID in the Google Drive section below.</p>}
        <Status msg={createMsg} />
      </section>

      {/* ------------------------------------------------ restore */}
      <section className="surface surface-pad" id={`${uid}-restore`} aria-labelledby={`${uid}-rh`}>
        <SectionHead icon={<ArchiveRestore size={16} aria-hidden />} title="Restore" sub="Open a backup file, or pick one from Google Drive below. You see what it holds before anything changes." id={`${uid}-rh`} />
        <div className="mt-4">
          <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" aria-label="Choose a backup file" tabIndex={-1} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className="btn btn-secondary min-h-11 w-full sm:w-auto" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            <FileUp size={14} aria-hidden /> {busy === "read" ? "Reading…" : "Choose a backup file"}
          </button>
        </div>

        {needPass && pending && (
          <form className="mt-4 grid gap-2" onSubmit={(e) => { e.preventDefault(); setBusy("read"); void open(pending.text, pending.source, restorePass).finally(() => setBusy("")); }}>
            <p className="text-sm">This backup is encrypted ({pending.source}).</p>
            <label htmlFor={`${uid}-rp`} className="field-label">Passphrase</label>
            <input id={`${uid}-rp`} type="password" autoComplete="current-password" className="input" value={restorePass} onChange={(e) => setRestorePass(e.target.value)} autoFocus />
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn btn-primary min-h-11" disabled={!!busy || !restorePass}>{busy === "read" ? "Unlocking…" : "Unlock"}</button>
              <button type="button" className="btn btn-secondary min-h-11" onClick={resetRestore} disabled={!!busy}>Cancel</button>
            </div>
          </form>
        )}
        <Status msg={restMsg} />

        {report && (
          <ul className="mt-3 grid gap-1.5 text-sm" aria-label="What was restored">
            {report.map((l, i) => <li key={i} className="rounded-lg border border-line px-3 py-2">{l}</li>)}
          </ul>
        )}

        {parsed && s && (
          <div className="mt-4 grid gap-4">
            <div className="rounded-xl border border-line p-3 text-sm">
              <p className="font-semibold">Backup preview</p>
              <p className="text-ink-mute">{parsed.source}{parsed.encrypted ? " (encrypted)" : ""}{s.created_at ? `, made ${fmtWhen(s.created_at)}` : ""}</p>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
                {([["Cards", s.cards], ["Offers", s.offers], ["Transactions", s.transactions], ["Bank accounts", s.accounts], ["Card statements", s.card_statements], ["Device documents", s.device_docs]] as const).map(([k, v]) => (
                  <div key={k}><dt className="text-ink-mute">{k}</dt><dd className="tnum text-lg font-semibold">{v}</dd></div>
                ))}
              </dl>
              {s.has_wallet && !s.has_wallet_file && <p className="notice mt-3">This backup has wallet data but no importable wallet file, so cards and offers cannot be restored from it.</p>}
            </div>

            <fieldset className="grid gap-2">
              <legend className="field-label mb-1">What to restore</legend>
              <Check1 checked={doWallet && !!walletYaml} onChange={setDoWallet} disabled={!walletYaml}>Cards, offers, bonuses and picks ({s.cards} cards)</Check1>
              <Check1 checked={doTxns && s.transactions > 0} onChange={setDoTxns} disabled={s.transactions === 0}>Transactions ({s.transactions}). Needs the cards to be in your wallet.</Check1>
              <Check1 checked={doAccounts && (s.accounts > 0 || s.card_statements > 0)} onChange={setDoAccounts} disabled={s.accounts === 0 && s.card_statements === 0}>Bank accounts ({s.accounts}, with {s.account_transactions} transactions) and card statements ({s.card_statements}). Card statements need the cards in your wallet.</Check1>
              <Check1 checked={doDocs && s.device_docs > 0} onChange={setDoDocs} disabled={s.device_docs === 0}>Documents on this device ({s.device_docs}). Ones you already have are kept.</Check1>
              <Check1 checked={doAi && s.has_ai} onChange={setDoAi} disabled={!s.has_ai}>AI connection settings (provider, model, endpoint; no key)</Check1>
            </fieldset>

            {doWallet && walletYaml && (
              <fieldset className="grid gap-2">
                <legend className="field-label mb-1">If a card or offer is already in your wallet</legend>
                {([
                  ["skip", "Keep mine (recommended)", "Add what is missing. Nothing you have is changed."],
                  ["merge", "Update from the backup", "Values in the backup overwrite yours. Items you have that the backup lacks stay."],
                  ["replace", "Make it match the backup", "Overwrites, and removes imported offers and custom benefits the backup does not list."],
                ] as [Conflict, string, string][]).map(([v, t, d]) => (
                  <label key={v} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line px-3 py-2.5 text-sm">
                    <input type="radio" name={`${uid}-conf`} className="mt-0.5 h-5 w-5 shrink-0" checked={conflict === v} onChange={() => { setConflict(v); setSkipErrors(false); }} />
                    <span><b>{t}</b><span className="block text-ink-mute">{d}</span></span>
                  </label>
                ))}
              </fieldset>
            )}

            {doWallet && walletYaml && (
              <div aria-live="polite" className="rounded-xl border border-line p-3 text-sm">
                <p className="font-semibold">What the wallet restore would do</p>
                {plan.state === "loading" && <p className="text-ink-mute">Checking…</p>}
                {plan.state === "error" && (
                  <p className="notice notice-error mt-2" role="alert">{plan.error}</p>
                )}
                {plan.state === "ready" && plan.view && <PlanSummary v={plan.view} skipErrors={skipErrors} setSkipErrors={setSkipErrors} />}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary min-h-11" onClick={applyRestore} disabled={!!busy || nothingChosen || !!planBlocked}>
                <ArchiveRestore size={14} aria-hidden /> {busy === "restore" ? "Restoring…" : "Restore"}
              </button>
              <button type="button" className="btn btn-secondary min-h-11" onClick={resetRestore} disabled={!!busy}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      {/* ------------------------------------------------ drive */}
      <section className="surface surface-pad" aria-labelledby={`${uid}-drive`}>
        <SectionHead icon={<Cloud size={16} aria-hidden />} title="Google Drive connection" sub="Optional. Backups go to a hidden folder only this app can see in your own Drive." id={`${uid}-drive`} />
        <details className="mt-4 rounded-xl border border-line px-3 py-2 text-sm">
          <summary className="min-h-11 cursor-pointer py-2 font-medium">How to get a client ID (about 5 minutes, once)</summary>
          <ol className="ml-5 list-decimal space-y-1.5 pb-2 text-ink-soft">
            <li>Open the Google Cloud Console and create a project (or pick one of yours).</li>
            <li>APIs &amp; Services &gt; Library: search for <b>Google Drive API</b> and click Enable.</li>
            <li>APIs &amp; Services &gt; OAuth consent screen: choose External, fill the app name and your email, add yourself under Test users, and add the scope <code>.../auth/drive.appdata</code> if asked.</li>
            <li>Credentials &gt; Create credentials &gt; OAuth client ID &gt; Application type <b>Web application</b>.</li>
            <li>Under <b>Authorized JavaScript origins</b> add <code className="break-all">{origin || "this site's address"}</code>. No redirect URI and no client secret are needed.</li>
            <li>Copy the client ID (it ends in <code>.apps.googleusercontent.com</code>) into the box below and tap Save.</li>
          </ol>
          <p className="pb-1 text-ink-mute">The client ID is a public name, not a secret. It stays in this browser. Khagna never sees your Google sign-in or token.</p>
        </details>

        <div className="mt-4 grid gap-2">
          <label htmlFor={`${uid}-cid`} className="field-label">OAuth client ID</label>
          <div className="flex flex-wrap gap-2">
            <input id={`${uid}-cid`} className="input min-w-0 flex-1 basis-60" value={clientDraft} onChange={(e) => setClientDraft(e.target.value)} placeholder="1234567890-abc123.apps.googleusercontent.com" autoComplete="off" spellCheck={false} inputMode="url" />
            <button type="button" className="btn btn-secondary min-h-11" onClick={saveClient} disabled={!!busy || clientDraft.trim() === clientId}>Save</button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {connected ? (
            <>
              <span className="badge badge-brand"><Link2 size={12} aria-hidden /> Connected</span>
              <button type="button" className="btn btn-secondary min-h-11" onClick={refreshClick} disabled={!!busy}><RefreshCw size={14} aria-hidden /> {busy === "refresh" ? "Loading…" : "Refresh list"}</button>
              <button type="button" className="btn btn-secondary min-h-11" onClick={doDisconnect} disabled={!!busy}><Unplug size={14} aria-hidden /> Disconnect</button>
            </>
          ) : (
            <button type="button" className="btn btn-primary min-h-11" onClick={connect} disabled={!!busy || !isValidClientId(clientId)}>
              <Link2 size={14} aria-hidden /> {busy === "connect" ? "Connecting…" : "Connect Google Drive"}
            </button>
          )}
        </div>
        <Status msg={driveMsg} />

        {files && (
          <div className="mt-4">
            <h3 className="field-label mb-1">Backups in your Google Drive ({files.length})</h3>
            {files.length === 0 ? (
              <p className="text-sm text-ink-mute">None yet. Use Save to Google Drive above.</p>
            ) : (
              <ul className="grid gap-2">
                {files.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="truncate font-medium">{fmtWhen(f.modifiedTime) || f.name}{/-enc\.json$/.test(f.name) && <span className="badge badge-blue ml-2 align-middle"><Lock size={11} aria-hidden /> encrypted</span>}</p>
                      <p className="truncate text-ink-mute">{f.name}{f.size ? `, ${fmtBytes(f.size)}` : ""}</p>
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => restoreFromDrive(f)} disabled={!!busy} aria-label={`Restore from ${f.name}`}>
                      {busy === `dl-${f.id}` ? "Opening…" : "Restore"}
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => setDelFile(f)} disabled={!!busy} aria-label={`Delete ${f.name} from Google Drive`}>
                      <Trash2 size={14} aria-hidden /> Delete
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {!connected && clientId && <p className="mt-3 text-sm text-ink-mute">To list or restore Drive backups, tap Connect. Khagna asks Google again each visit and never stores the access token.</p>}
      </section>

      <ConfirmDialog
        open={!!delFile}
        title="Delete this backup from Google Drive?"
        message={delFile ? `${delFile.name} will be removed from your Drive. This cannot be undone.` : ""}
        confirmLabel="Delete"
        busy={busy === "delete"}
        onConfirm={confirmDelete}
        onCancel={() => setDelFile(null)}
      />
    </div>
  );
}

function PlanSummary({ v, skipErrors, setSkipErrors }: { v: PlanView; skipErrors: boolean; setSkipErrors: (b: boolean) => void }) {
  const row = (label: string, c: { create: number; update: number; skip: number; error: number }) => (
    <tr key={label}>
      <th scope="row" className="py-1 pr-3 text-left font-medium">{label}</th>
      <td className="tnum px-2 text-right">{c.create}</td>
      <td className="tnum px-2 text-right">{c.update}</td>
      <td className="tnum px-2 text-right">{c.skip}</td>
      <td className={`tnum pl-2 text-right ${c.error ? "font-semibold text-red-700" : ""}`}>{c.error}</td>
    </tr>
  );
  const problems: string[] = [];
  for (const c of v.cards) {
    for (const m of c.messages) if (c.action === "error") problems.push(`${c.label}: ${m}`);
    for (const o of c.offers) for (const m of o.messages) if (o.action === "error") problems.push(`${c.label} / ${o.title}: ${m}`);
  }
  return (
    <div className="mt-2 grid gap-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-72 text-sm">
          <caption className="sr-only">Planned changes by kind</caption>
          <thead className="text-ink-mute">
            <tr><th scope="col" className="text-left font-medium"><span className="sr-only">Kind</span></th><th scope="col" className="px-2 text-right font-medium">Add</th><th scope="col" className="px-2 text-right font-medium">Update</th><th scope="col" className="px-2 text-right font-medium">Keep</th><th scope="col" className="pl-2 text-right font-medium">Errors</th></tr>
          </thead>
          <tbody>{row("Cards", v.counts.cards)}{row("Offers", v.counts.offers)}{row("Benefits", v.counts.benefits)}{row("Picks", v.counts.choices)}</tbody>
        </table>
      </div>
      <p className="text-ink-mute">Cards in your wallet: {v.wallet_cards_before} now, {v.wallet_cards_after} after the restore.</p>
      {v.warnings.slice(0, 5).map((w, i) => <p key={i} className="notice">{w}</p>)}
      {v.has_errors && (
        <div className="grid gap-2">
          <ul className="notice notice-error grid gap-1">
            {problems.slice(0, 8).map((p, i) => <li key={i} className="break-words">{p}</li>)}
            {problems.length > 8 && <li>and {problems.length - 8} more.</li>}
          </ul>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-red-800">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={skipErrors} onChange={(e) => setSkipErrors(e.target.checked)} />
            <span>Restore everything else and skip the items with errors.</span>
          </label>
        </div>
      )}
    </div>
  );
}
