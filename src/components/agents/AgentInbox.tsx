"use client";
// Approval inbox for changes that an agent proposed (docs/21). Used on /wallet (compact: max 3, nothing when empty)
// and on /settings/agents (all pending). Approving replays the request on the server; the result is shown here.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Check, X } from "lucide-react";
import type { AgentProposal } from "@/lib/agent-types";
import { api } from "@/components/wallet/wallet-utils";

type Outcome = { id: number; ok: boolean; text: string };

export function fmtWhen(s: string): string {
  if (!s) return "";
  const d = new Date(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);
  return isNaN(d.getTime()) ? s : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function prettyBody(body: string): string {
  if (!body) return "(no body)";
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

export function useProposals(status = "pending") {
  const [items, setItems] = useState<AgentProposal[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const r = await api<{ proposals: AgentProposal[] }>(`/api/account/agent-proposals?status=${status}`);
    if (r.ok) {
      setItems(r.data.proposals);
      setError("");
    } else setError(r.error);
  }, [status]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);
  return { items, error, load };
}

/** One proposal with its Approve / Reject buttons (or its decided state). */
export function ProposalItem({ p, busy, onDecide }: { p: AgentProposal; busy: boolean; onDecide?: (id: number, d: "approve" | "reject") => void }) {
  return (
    <li className="rounded-xl border border-line bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="badge badge-blue"><Bot size={11} aria-hidden /> {p.token_name || "agent"}</span>
        <span className="text-[12px] text-ink-mute">{fmtWhen(p.created_at)}</span>
        {p.status !== "pending" && (
          <span className={`badge ${p.status === "approved" ? "!border-emerald-200 !bg-emerald-50 !text-emerald-800" : p.status === "rejected" ? "" : p.status === "expired" ? "badge-amber" : "badge-red"}`}>{p.status}</span>
        )}
      </div>
      <p className="mt-1.5 break-words text-sm font-medium text-ink">{p.summary || `${p.method} ${p.path}`}</p>
      {p.note && <p className="mt-1 break-words text-[13px] text-ink-soft">Agent note: {p.note}</p>}
      {p.result && <p className={`mt-1 break-words text-[13px] ${p.status === "failed" ? "text-red-700" : "text-ink-mute"}`}>{p.result}</p>}
      <details className="mt-2">
        <summary className="cursor-pointer text-[13px] font-medium text-brand-strong">Details</summary>
        <p className="mt-1.5 break-all font-mono text-[12px] text-ink-mute">{p.method} {p.path}</p>
        <pre className="mt-1 max-h-56 overflow-auto rounded-lg bg-slate-50 p-2 text-[12px] leading-relaxed text-ink-soft">{prettyBody(p.body)}</pre>
      </details>
      {onDecide && p.status === "pending" && (
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn btn-primary btn-sm flex-1 sm:flex-none" disabled={busy} onClick={() => onDecide(p.id, "approve")}>
            <Check size={14} aria-hidden /> Approve
          </button>
          <button type="button" className="btn btn-secondary btn-sm flex-1 sm:flex-none" disabled={busy} onClick={() => onDecide(p.id, "reject")}>
            <X size={14} aria-hidden /> Reject
          </button>
        </div>
      )}
    </li>
  );
}

export default function AgentInbox({ compact = false, onApplied }: { compact?: boolean; onApplied?: () => void }) {
  const { items, error, load } = useProposals("pending");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function decide(id: number, decision: "approve" | "reject") {
    setBusyId(id);
    setOutcome(null);
    const r = await api<{ status: string; result: string }>(`/api/account/agent-proposals/${id}`, { method: "POST", body: { decision } });
    setBusyId(null);
    if (!r.ok) setOutcome({ id, ok: false, text: r.error });
    else if (r.data.status === "failed") setOutcome({ id, ok: false, text: `The change could not be applied: ${r.data.result}` });
    else {
      setOutcome({ id, ok: true, text: decision === "approve" ? "Approved and applied." : "Rejected." });
      if (decision === "approve") onApplied?.();
    }
    await load();
  }

  if (!items && !error) return compact ? null : <div className="skeleton h-24" aria-busy="true" />;
  if (error && compact) return null;
  const list = items ?? [];
  if (compact && !list.length && !outcome) return null;
  const shown = compact ? list.slice(0, 3) : list;

  return (
    <section aria-label="Changes proposed by your agents" className={compact ? "surface surface-pad border-amber-200 bg-amber-50/40" : ""}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">
          {list.length ? `${list.length} change${list.length === 1 ? "" : "s"} waiting for your approval` : "Nothing waiting for approval"}
        </h2>
        {compact && <Link href="/settings/agents" className="text-[13px] font-medium text-brand-strong hover:underline">Agent access</Link>}
      </div>
      {compact && <p className="mt-0.5 text-[13px] text-ink-mute">Your agent asked to change your wallet. Nothing happens until you approve.</p>}
      {error && <p role="alert" className="notice notice-error mt-2">{error}</p>}
      {outcome && <p role="status" className={`notice mt-2 ${outcome.ok ? "notice-info" : "notice-error"}`}>{outcome.text}</p>}
      {shown.length > 0 && (
        <ul className="mt-3 grid gap-2">
          {shown.map((p) => (
            <ProposalItem key={p.id} p={p} busy={busyId !== null} onDecide={decide} />
          ))}
        </ul>
      )}
      {compact && list.length > shown.length && (
        <p className="mt-2 text-[13px]"><Link href="/settings/agents" className="font-medium text-brand-strong hover:underline">Review all {list.length}</Link></p>
      )}
    </section>
  );
}
