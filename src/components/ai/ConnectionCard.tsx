"use client";
// The holder's AI provider + key. Everything here lives on THIS device (docs/25); Khagna's server only relays a request.
import { useEffect, useState } from "react";
import { Check, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { PROVIDERS, presetOf, type ProviderId } from "@/lib/ai/providers";
import {
  DEFAULT_SETTINGS, clearKey, hasStoredEncryptedKey, loadSettings, readKey, saveSettings, storeKey, unlockKey,
  type AiSettings, type KeyMode,
} from "@/lib/ai/settings";
import { api } from "@/components/wallet/wallet-utils";

export type Connection = { settings: AiSettings; apiKey: string };

const MODE_HELP: Record<KeyMode, string> = {
  session: "Forgotten when you close this tab. Safest.",
  device: "Kept in this browser until you remove it. Anyone using this browser profile can read it.",
  encrypted: "Kept encrypted on this device. You type a passphrase once per visit.",
};

export default function ConnectionCard({ onReady }: { onReady: (c: Connection | null) => void }) {
  const [s, setS] = useState<AiSettings>(DEFAULT_SETTINGS);
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [pass, setPass] = useState("");
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [open, setOpen] = useState(true);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    // read device storage once after mount (never during render: it differs from the server's empty render)
    const st = loadSettings();
    const k = readKey(st.keyMode);
    /* eslint-disable react-hooks/set-state-in-effect -- one-time hydration from device storage */
    setS(st);
    setKey(k);
    setLocked(!k && hasStoredEncryptedKey());
    setOpen(!k);
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    onReady(k ? { settings: st, apiKey: k } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only
  }, []);

  const preset = presetOf(s.provider);
  const isCustom = s.provider === "custom";

  function update(p: Partial<AiSettings>) {
    const next = { ...s, ...p };
    setS(next);
    saveSettings(next);
    setMsg(null);
  }

  function changeProvider(id: ProviderId) {
    const p = presetOf(id);
    update({ provider: id, model: p?.models[0] ?? "", baseUrl: id === "custom" ? s.baseUrl : "" });
  }

  const ready = !!key && !!s.model && (!isCustom || !!s.baseUrl);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await storeKey(key.trim(), s.keyMode, pass);
      saveSettings(s);
      onReady(key.trim() ? { settings: s, apiKey: key.trim() } : null);
      setMsg({ kind: "ok", text: s.keyMode === "session" ? "Saved for this tab." : s.keyMode === "device" ? "Saved on this device." : "Saved encrypted on this device." });
      setPass("");
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof Error ? e.message : "Could not save." });
    } finally {
      setBusy(false);
    }
  }

  async function unlock() {
    setBusy(true);
    setMsg(null);
    try {
      const k = await unlockKey(pass);
      setKey(k);
      setLocked(false);
      setPass("");
      onReady({ settings: s, apiKey: k });
      setOpen(false);
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof Error ? e.message : "Could not unlock." });
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setMsg(null);
    const r = await api<{ ms: number }>("/api/ai/extract", { method: "POST", body: { mode: "test", provider: s.provider, baseUrl: s.baseUrl, model: s.model, apiKey: key.trim() } });
    setBusy(false);
    setMsg(r.ok ? { kind: "ok", text: `Connected. ${preset?.label ?? "Provider"} answered in ${(r.data.ms / 1000).toFixed(1)} s.` } : { kind: "error", text: r.error });
    if (r.ok) onReady({ settings: s, apiKey: key.trim() });
  }

  function remove() {
    clearKey();
    setKey("");
    setLocked(false);
    onReady(null);
    setMsg({ kind: "ok", text: "The key was removed from this device." });
    setOpen(true);
  }

  if (!loaded) return <div className="skeleton h-20 w-full" aria-busy="true" aria-label="Loading connection" />;

  return (
    <section className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3" aria-labelledby="conn-h" data-testid="ai-connection">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="conn-h" className="section-title flex items-center gap-2"><KeyRound size={16} aria-hidden /> AI connection</h2>
        {ready && !locked ? (
          <span className="badge badge-brand"><Check size={11} aria-hidden /> {preset?.label} · {s.model}</span>
        ) : locked ? (
          <span className="badge badge-amber"><Lock size={11} aria-hidden /> Locked</span>
        ) : (
          <span className="badge badge-amber">Not set up</span>
        )}
      </div>

      {locked ? (
        <div className="grid gap-2">
          <p className="text-[13px] text-ink-soft">Your key is stored encrypted on this device. Enter the passphrase to use it.</p>
          <label className="block"><span className="field-label">Passphrase</span>
            <input className="input" type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => e.key === "Enter" && pass && void unlock()} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={() => void unlock()} disabled={busy || !pass}>Unlock</button>
            <button type="button" className="btn btn-secondary" onClick={remove}>Forget the key</button>
          </div>
        </div>
      ) : !open ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>Change connection</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={remove}>Remove key</button>
        </div>
      ) : (
        <div className="grid gap-3">
          <label className="block"><span className="field-label">Provider</span>
            <select className="input" value={s.provider} onChange={(e) => changeProvider(e.target.value as ProviderId)}>
              {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            {preset && <span className="mt-1 block text-[12px] text-ink-mute">{preset.help}</span>}
          </label>
          {isCustom && (
            <label className="block"><span className="field-label">Endpoint address (https)</span>
              <input className="input" inputMode="url" placeholder="https://api.example.com/v1" value={s.baseUrl} onChange={(e) => update({ baseUrl: e.target.value })} />
              <span className="mt-1 block text-[12px] text-ink-mute">The part before /chat/completions.</span>
            </label>
          )}
          <label className="block"><span className="field-label">Model (must accept images)</span>
            <input className="input" list="ai-models" value={s.model} onChange={(e) => update({ model: e.target.value.trim() })} autoCapitalize="none" spellCheck={false} />
            <datalist id="ai-models">{(preset?.models ?? []).map((m) => <option key={m} value={m} />)}</datalist>
          </label>
          <label className="block"><span className="field-label">API key</span>
            <span className="flex gap-2">
              <input className="input min-w-0 flex-1" type={show ? "text" : "password"} autoComplete="off" autoCapitalize="none" spellCheck={false} value={key} onChange={(e) => { setKey(e.target.value); setMsg(null); }} placeholder="Paste your key" />
              <button type="button" className="btn btn-secondary" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide key" : "Show key"}>{show ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}</button>
            </span>
            {preset && <span className="mt-1 block text-[12px] text-ink-mute">{preset.keyHelp}</span>}
          </label>

          <fieldset>
            <legend className="field-label">Where to keep the key</legend>
            <div className="grid gap-1.5">
              {(["session", "device", "encrypted"] as KeyMode[]).map((m) => (
                <label key={m} className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${s.keyMode === m ? "border-brand bg-brand-soft" : "border-line bg-white"}`}>
                  <input type="radio" name="keymode" className="mt-1 h-4 w-4 accent-emerald-600" checked={s.keyMode === m} onChange={() => update({ keyMode: m })} />
                  <span><span className="block font-medium text-ink">{m === "session" ? "This tab only" : m === "device" ? "This device" : "This device, encrypted"}</span><span className="block text-[12px] text-ink-mute">{MODE_HELP[m]}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          {s.keyMode === "encrypted" && (
            <label className="block"><span className="field-label">Passphrase (8+ characters, not recoverable)</span>
              <input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />
            </label>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy || !ready || (s.keyMode === "encrypted" && pass.length < 8)}>Save connection</button>
            <button type="button" className="btn btn-secondary" onClick={() => void test()} disabled={busy || !ready}>{busy ? "Working…" : "Test connection"}</button>
          </div>
          <p className="flex items-start gap-2 text-[12px] leading-snug text-ink-mute">
            <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />
            Khagna never stores your key. It is sent with each request through Khagna&apos;s server to the provider and then forgotten. You pay the provider directly.
          </p>
        </div>
      )}

      {msg && <p role={msg.kind === "error" ? "alert" : "status"} className={`notice text-[13px] ${msg.kind === "error" ? "notice-error" : "notice-info"}`}>{msg.text}</p>}
    </section>
  );
}
