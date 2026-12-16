"use client";
// Settings > Agent access: create / revoke tokens for AI assistants and scripts, approve what they propose,
// and see what they did. Contract: docs/21. A token's secret is shown exactly once.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { AlertTriangle, ArrowLeft, Bot, Check, Copy, KeyRound, Plus, ShieldCheck } from "lucide-react";
import { AGENT_LIMITS, AGENT_SCOPES, AGENT_SCOPE_INFO, type AgentActivity, type AgentMode, type AgentProposal, type AgentScope, type AgentTokenInfo } from "@/lib/agent-types";
import { api } from "@/components/wallet/wallet-utils";
import Sheet from "@/components/wallet/Sheet";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { NoticeBar, useNotice } from "@/components/wallet/Notice";
import AgentInbox, { ProposalItem, fmtWhen, useProposals } from "@/components/agents/AgentInbox";

type Overview = { tokens: AgentTokenInfo[]; pending: number; activity: AgentActivity[] };
type Created = { token: AgentTokenInfo; secret: string };

const DAYS = [7, 30, 90];

function agentPrompt(origin: string, c: Created): string {
  const modeText = c.token.mode === "propose"
    ? "Every change you make is queued for my approval (HTTP 202 with a proposal_id). Do not retry or re-send a queued change; I will approve or reject it in Khagna."
    : "Changes apply immediately, except deletions, which are always queued for my approval (HTTP 202).";
  return [
    "You can act for me in Khagna (my credit-card wallet app) through its agent API.",
    `API spec (machine readable): ${origin}/api/agent/spec`,
    `Base URL: ${origin}`,
    `Authentication: send the header  Authorization: Bearer ${c.secret}  on every request.`,
    `This token is named "${c.token.name}", has the scopes ${c.token.scopes.join(", ")} and expires on ${c.token.expires_at}.`,
    modeText,
    "Send an X-Agent-Note header (max 300 characters) saying why you make each change.",
    "Use only the endpoints in the spec. Never ask me for, or send, bank logins, full card numbers, CVV or PINs: Khagna keeps the last four digits only.",
    "Stay within the rate limit (60 requests per minute).",
  ].join("\n");
}

export default function AgentsPage() {
  const { status } = useSession();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="page-header">
        <div>
          <Link href="/settings" className="mb-1 inline-flex items-center gap-1 text-[13px] font-medium text-brand-strong hover:underline"><ArrowLeft size={13} aria-hidden /> Settings</Link>
          <h1 className="page-title">Agent access</h1>
          <p className="page-sub">Let an AI assistant or script work in your wallet, with limits you control.</p>
        </div>
      </div>
      {status === "loading" ? <div className="skeleton h-40" aria-busy="true" /> : status === "unauthenticated" ? <SignInPrompt text="Sign in to manage agent access to your wallet." /> : <AgentsView />}
    </div>
  );
}

function AgentsView() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [revoking, setRevoking] = useState<AgentTokenInfo | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState("");
  const { notice, show, clear } = useNotice();
  const history = useProposals("all");

  const load = useCallback(async () => {
    const r = await api<Overview>("/api/account/agents");
    if (r.ok) {
      setData({ tokens: r.data.tokens, pending: r.data.pending, activity: r.data.activity });
      setError("");
    } else setError(r.error);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);

  async function revoke() {
    if (!revoking) return;
    setRevokeBusy(true);
    setRevokeError("");
    const r = await api(`/api/account/agents/${revoking.id}`, { method: "DELETE" });
    setRevokeBusy(false);
    if (!r.ok) return setRevokeError(r.error);
    show("ok", `"${revoking.name}" was revoked. It can no longer be used.`);
    setRevoking(null);
    await Promise.all([load(), history.load()]);
  }

  const tokens = data?.tokens ?? [];
  const active = tokens.filter((t) => t.status === "active");
  const decided: AgentProposal[] = (history.items ?? []).filter((p) => p.status !== "pending").slice(0, 10);

  return (
    <>
      <NoticeBar notice={notice} onClose={clear} />

      <div className="notice notice-error flex items-start gap-2" role="note">
        <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden />
        <p className="min-w-0 text-sm">
          <strong>Give agents the least access that works.</strong> Never put bank logins, card numbers or PINs in an agent. A token can be revoked at any time, and
          by default every change an agent makes waits for your approval.
        </p>
      </div>

      <AgentInbox onApplied={() => { void load(); void history.load(); }} />

      <section className="surface surface-pad" aria-label="Agent tokens">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="icon-tile shrink-0"><KeyRound size={16} aria-hidden /></span>
            <div className="min-w-0">
              <h2 className="section-title">Tokens</h2>
              <p className="mt-0.5 text-sm text-ink-mute">One token per agent. {active.length} of {AGENT_LIMITS.maxActiveTokens} active.</p>
            </div>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)} disabled={active.length >= AGENT_LIMITS.maxActiveTokens}>
            <Plus size={16} aria-hidden /> Create token
          </button>
        </div>
        {error && <p role="alert" className="notice notice-error mt-3">{error}</p>}
        {!data && !error && <div className="skeleton mt-4 h-20" aria-busy="true" />}
        {data && tokens.length === 0 && <p className="mt-4 text-sm text-ink-mute">No tokens yet. Create one to connect an agent.</p>}
        <ul className="mt-4 grid gap-2">
          {tokens.map((t) => (
            <li key={t.id} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink">{t.name}</span>
                <span className={`badge ${t.status === "active" ? "!border-emerald-200 !bg-emerald-50 !text-emerald-800" : t.status === "expired" ? "badge-amber" : "badge-red"}`}>{t.status}</span>
                <span className="badge">{t.mode === "propose" ? "Asks me first" : "Applies directly"}</span>
                <code className="ml-auto text-[12px] text-ink-mute">{t.prefix}…</code>
              </div>
              <p className="mt-1.5 text-[13px] text-ink-soft">{t.scopes.map((s) => AGENT_SCOPE_INFO[s].label).join(" · ")}</p>
              <p className="mt-1 text-[12px] text-ink-mute">
                Expires {t.expires_at} · {t.use_count} request{t.use_count === 1 ? "" : "s"} · last used {t.last_used_at ? fmtWhen(t.last_used_at) : "never"}
              </p>
              {t.status === "active" && (
                <button type="button" className="btn btn-danger btn-sm mt-2" onClick={() => { setRevokeError(""); setRevoking(t); }}>Revoke</button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {decided.length > 0 && (
        <section className="surface surface-pad" aria-label="Recent decisions">
          <h2 className="section-title">Recent proposals</h2>
          <ul className="mt-3 grid gap-2">
            {decided.map((p) => <ProposalItem key={p.id} p={p} busy={false} />)}
          </ul>
        </section>
      )}

      <section className="surface surface-pad" aria-label="Agent activity">
        <div className="flex items-start gap-3">
          <span className="icon-tile shrink-0"><Bot size={16} aria-hidden /></span>
          <div className="min-w-0">
            <h2 className="section-title">Activity</h2>
            <p className="mt-0.5 text-sm text-ink-mute">The last 20 things agents did with your tokens.</p>
          </div>
        </div>
        {data && data.activity.length === 0 && <p className="mt-3 text-sm text-ink-mute">Nothing yet.</p>}
        <ul className="mt-3 divide-y divide-line">
          {(data?.activity ?? []).map((a) => (
            <li key={a.id} className="py-2">
              <p className="break-all text-[13px] font-medium text-ink">{a.action}</p>
              <p className="break-words text-[12px] text-ink-mute">{fmtWhen(a.created_at)}{a.detail ? ` · ${a.detail}` : ""}</p>
            </li>
          ))}
        </ul>
      </section>

      {createOpen && (
        <CreateSheet
          onClose={() => setCreateOpen(false)}
          onCreated={(c) => {
            setCreateOpen(false);
            setCreated(c);
            void load();
          }}
        />
      )}
      {created && <SecretSheet created={created} onClose={() => setCreated(null)} />}
      {revoking && (
        <ConfirmDialog
          open
          title={`Revoke "${revoking.name}"?`}
          message="The agent stops working immediately and its waiting proposals are discarded. You can create a new token later."
          confirmLabel="Revoke token"
          busy={revokeBusy}
          error={revokeError}
          onConfirm={revoke}
          onCancel={() => setRevoking(null)}
        />
      )}
    </>
  );
}

function CreateSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (c: Created) => void }) {
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<AgentScope[]>(["wallet:read"]);
  const [mode, setMode] = useState<AgentMode>("propose");
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggle = (s: AgentScope) => setScopes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  async function submit() {
    setBusy(true);
    setError("");
    const r = await api<Created>("/api/account/agents", { method: "POST", body: { name: name.trim(), scopes, mode, days } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onCreated({ token: r.data.token, secret: r.data.secret });
  }

  const writes = scopes.includes("wallet:write") || scopes.includes("suggest");
  return (
    <Sheet
      open
      onClose={onClose}
      title="Create an agent token"
      description="Choose what the agent may do. You can revoke it at any time."
      dismissible={!busy}
      footer={
        <div className="flex gap-2 sm:justify-end">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="btn btn-primary flex-1 sm:flex-none" onClick={submit} disabled={busy || !name.trim() || !scopes.length}>{busy ? "Creating…" : "Create token"}</button>
        </div>
      }
    >
      <div className="grid gap-5">
        <label className="block">
          <span className="field-label">Name</span>
          <input className="input" value={name} maxLength={AGENT_LIMITS.nameMax} onChange={(e) => setName(e.target.value)} placeholder="e.g. My assistant" autoComplete="off" />
        </label>

        <fieldset className="grid gap-2">
          <legend className="field-label">What may it do?</legend>
          {AGENT_SCOPES.map((s) => (
            <label key={s} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-line has-[:checked]:bg-brand-soft/40">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-brand" checked={scopes.includes(s)} onChange={() => toggle(s)} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink">{AGENT_SCOPE_INFO[s].label}</span>
                <span className="block text-[13px] text-ink-mute">{AGENT_SCOPE_INFO[s].desc}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset className="grid gap-2" disabled={!writes}>
          <legend className="field-label">When it wants to change something</legend>
          {([
            ["propose", "Ask me first (recommended)", "Every change waits in your approval inbox until you approve it."],
            ["direct", "Apply directly", "Changes apply at once and are logged. Deletions still always need your approval."],
          ] as const).map(([m, label, desc]) => (
            <label key={m} className={`flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-line has-[:checked]:bg-brand-soft/40 ${writes ? "" : "opacity-50"}`}>
              <input type="radio" name="agent-mode" className="mt-1 h-4 w-4 accent-brand" checked={mode === m} onChange={() => setMode(m)} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink">{label}</span>
                <span className="block text-[13px] text-ink-mute">{desc}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset>
          <legend className="field-label">Valid for</legend>
          <div className="mt-1 flex gap-2" role="group" aria-label="Expiry">
            {DAYS.map((d) => (
              <button key={d} type="button" className="chip" aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>
            ))}
          </div>
        </fieldset>

        {error && <p role="alert" className="notice notice-error">{error}</p>}
      </div>
    </Sheet>
  );
}

function SecretSheet({ created, onClose }: { created: Created; onClose: () => void }) {
  const [copied, setCopied] = useState<"" | "token" | "prompt">("");
  const [saved, setSaved] = useState(false);
  const prompt = agentPrompt(typeof window !== "undefined" ? window.location.origin : "", created);

  async function copy(what: "token" | "prompt") {
    try {
      await navigator.clipboard.writeText(what === "token" ? created.secret : prompt);
      setCopied(what);
    } catch {
      setCopied("");
    }
  }

  return (
    <Sheet
      open
      onClose={() => saved && onClose()}
      dismissible={saved}
      title="Copy your token now"
      description="This is the only time it is shown. Khagna keeps just a fingerprint."
      footer={
        <div className="grid gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I copied it somewhere safe
          </label>
          <button type="button" className="btn btn-primary" onClick={onClose} disabled={!saved}>Done</button>
        </div>
      }
    >
      <div className="grid gap-4">
        <div>
          <span className="field-label">Token for “{created.token.name}”</span>
          <code className="block break-all rounded-lg border border-line bg-slate-50 p-3 text-[13px] text-ink" data-testid="agent-secret">{created.secret}</code>
          <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={() => copy("token")}>
            {copied === "token" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied === "token" ? "Copied" : "Copy token"}
          </button>
        </div>
        <div>
          <span className="field-label">Ready-made prompt for your agent</span>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-slate-50 p-3 text-[12px] leading-relaxed text-ink-soft">{prompt}</pre>
          <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={() => copy("prompt")}>
            {copied === "prompt" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied === "prompt" ? "Copied" : "Copy prompt (contains the token)"}
          </button>
        </div>
        <p className="notice notice-error flex items-start gap-2 text-[13px]">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden /> Treat the token like a password. Anyone who has it can do what you allowed until it expires or you revoke it.
        </p>
      </div>
    </Sheet>
  );
}
