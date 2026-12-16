"use client";
// Moderation queue for user suggestions / flags (extras, benefit rows, sign-up bonuses, community offers).
// One card per (target, kind) group with the report count and every message. Accept / reject / apply with a note.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCheck, ChevronLeft, ChevronRight, Check, ExternalLink, X } from "lucide-react";
import {
  SUGGESTION_KIND_LABELS, SUGGESTION_TARGETS,
  type AdminSuggestionGroup, type SuggestionStatus, type SuggestionTarget,
} from "@/lib/extras-types";
import { api, ConfirmDialog, Empty, errMsg, ErrorNotice, fmtTime, Skeletons } from "./ui";

const PAGE = 25;
type StatusFilter = SuggestionStatus | "all";
const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "accepted", label: "Accepted" },
  { id: "rejected", label: "Rejected" },
  { id: "applied", label: "Applied" },
  { id: "all", label: "All" },
];
const TARGET_LABEL: Record<SuggestionTarget, string> = { extra: "Extra", benefit: "Benefit", signup: "Sign-up bonus", offer: "Community offer", card: "Card", other: "Other" };

type Action = { group: AdminSuggestionGroup; status: "accepted" | "rejected"; apply: boolean };

function parseProposed(p: string): Record<string, unknown> | null {
  if (!p) return null;
  try {
    const j = JSON.parse(p);
    return j && typeof j === "object" ? (j as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** What "Apply" would do for this group, or "" when it is a status-only change (the admin edits manually). */
function applyEffect(g: AdminSuggestionGroup): string {
  const removal = g.kind === "expired" || g.kind === "remove";
  const proposedExpiry = typeof parseProposed(g.proposed)?.expires_on === "string" ? String(parseProposed(g.proposed)?.expires_on) : "";
  if (g.target_type === "extra") {
    if (removal) return "Removes this extra from the public lists.";
    if (g.kind === "change" && proposedExpiry) return `Sets its expiry to ${proposedExpiry}.`;
  }
  if (g.target_type === "signup") {
    if (removal) return "Clears the sign-up bonus text on this card.";
    if (g.kind === "change" && proposedExpiry) return `Sets the sign-up bonus end date to ${proposedExpiry}.`;
  }
  if (g.target_type === "offer" && removal) return "Removes this community offer from the public list.";
  if (g.target_type === "card" && g.kind === "add") {
    const p = parseProposed(g.proposed);
    const parts = [p?.add_benefit ? "a benefit row to the catalog card" : "", p?.add_offer ? "an unverified community offer on the card" : ""].filter(Boolean);
    if (parts.length) return `Adds ${parts.join(" and ")}.`;
  }
  if (g.target_type === "card" && g.kind === "change") {
    const set = parseProposed(g.proposed)?.set;
    if (set && typeof set === "object") return `Updates the card: ${Object.entries(set as Record<string, unknown>).map(([k, v]) => `${k.replace(/_/g, " ")} = ${String(v)}`).join(", ")}.`;
  }
  return "";
}

function StatusBadge({ s }: { s: SuggestionStatus }) {
  if (s === "open") return <span className="badge badge-amber">Open</span>;
  if (s === "accepted") return <span className="badge badge-blue">Accepted</span>;
  if (s === "applied") return <span className="badge !border-emerald-200 !bg-emerald-50 !text-emerald-800">Applied</span>;
  return <span className="badge badge-red">Rejected</span>;
}

export default function SuggestionsTab() {
  const [status, setStatus] = useState<StatusFilter>("open");
  const [target, setTarget] = useState<SuggestionTarget | "">("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ suggestions: AdminSuggestionGroup[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [dlgError, setDlgError] = useState("");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ status, page: String(page), pageSize: String(PAGE) });
      if (target) sp.set("target_type", target);
      setData(await api<{ suggestions: AdminSuggestionGroup[]; total: number }>(`/api/admin/suggestions?${sp}`));
      setError("");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [status, target, page]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter/page change
    void load();
  }, [load]);

  function open(a: Action) {
    setNote(a.group.admin_note ?? "");
    setDlgError("");
    setAction(a);
  }

  async function confirm() {
    if (!action) return;
    setBusy(true);
    setDlgError("");
    try {
      await api(`/api/admin/suggestions/${action.group.id}`, {
        method: "PATCH",
        json: { status: action.status, admin_note: note.trim(), ...(action.apply ? { apply: true } : {}) },
      });
      setFlash(`${action.apply ? "Applied" : action.status === "accepted" ? "Accepted" : "Rejected"}: ${action.group.target_summary || TARGET_LABEL[action.group.target_type]} (${SUGGESTION_KIND_LABELS[action.group.kind]}).`);
      setAction(null);
      await load();
    } catch (e) {
      setDlgError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const rows = data?.suggestions ?? [];
  const total = data?.total ?? 0;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="section-title">Suggestions and flags</h2>
          <p className="text-[13px] text-ink-mute">Grouped by what was flagged and why. Accepting or applying resolves every open report in the group.</p>
        </div>
        <p className="tnum text-sm text-ink-mute" aria-live="polite">{total.toLocaleString()} group{total === 1 ? "" : "s"}</p>
      </div>

      <div className="grid gap-2">
        <div className="no-scrollbar -mx-4 overflow-x-auto px-4">
          <div className="flex gap-2" role="group" aria-label="Filter by status">
            {STATUS_FILTERS.map((f) => (
              <button key={f.id} type="button" className="chip whitespace-nowrap" aria-pressed={status === f.id} onClick={() => { setStatus(f.id); setPage(1); }}>{f.label}</button>
            ))}
          </div>
        </div>
        <div className="no-scrollbar -mx-4 overflow-x-auto px-4">
          <div className="flex gap-2" role="group" aria-label="Filter by target type">
            <button type="button" className="chip whitespace-nowrap" aria-pressed={target === ""} onClick={() => { setTarget(""); setPage(1); }}>Any target</button>
            {SUGGESTION_TARGETS.map((t) => (
              <button key={t} type="button" className="chip whitespace-nowrap" aria-pressed={target === t} onClick={() => { setTarget(t); setPage(1); }}>{TARGET_LABEL[t]}</button>
            ))}
          </div>
        </div>
      </div>

      {flash && <p className="notice notice-info" role="status">{flash}</p>}
      {error && <ErrorNotice message={error} onRetry={load} />}

      {loading && !data ? (
        <Skeletons rows={3} h="h-28" />
      ) : rows.length === 0 && !error ? (
        <Empty title={status === "open" ? "The queue is empty" : "Nothing matches"}>
          {status === "open" ? "New flags and suggestions from members show up here." : "Try another status or target filter."}
        </Empty>
      ) : (
        <ul className={`grid gap-3 ${loading ? "opacity-60" : ""}`}>
          {rows.map((g) => {
            const key = g.id;
            const effect = applyEffect(g);
            const proposed = parseProposed(g.proposed);
            const all = expanded.has(key);
            const msgs = all ? g.messages : g.messages.slice(0, 3);
            return (
              <li key={key} className="surface grid grid-cols-[minmax(0,1fr)] gap-2.5 p-4" data-testid="suggestion-group">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge s={g.status} />
                  <span className="badge">{TARGET_LABEL[g.target_type]}</span>
                  <span className="badge badge-blue">{SUGGESTION_KIND_LABELS[g.kind]}</span>
                  {g.via_agent && <span className="badge badge-brand" title="Submitted by an agent acting for a member">via agent: {g.via_agent}</span>}
                  <span className="badge badge-amber tnum">{g.reports} report{g.reports === 1 ? "" : "s"}</span>
                  {!g.target_exists && <span className="badge badge-red">Target gone</span>}
                  <span className="tnum ml-auto text-xs text-ink-mute">#{g.id}</span>
                </div>
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold">{g.target_summary || `${TARGET_LABEL[g.target_type]}${g.target_id ? ` #${g.target_id}` : ""}`}</p>
                  <p className="break-words text-xs text-ink-mute">
                    {g.card_name || (g.card_id ? `Card #${g.card_id}` : "No card")} · first {fmtTime(g.first_at)} · last {fmtTime(g.last_at)}
                  </p>
                </div>
                <ul className="grid gap-1.5" aria-label="Messages">
                  {msgs.map((m) => (
                    <li key={m.id} className="break-words rounded-lg bg-canvas px-3 py-2 text-[13px] text-ink-soft">
                      {m.message || <span className="italic text-ink-mute">(no message)</span>}
                    </li>
                  ))}
                </ul>
                {g.messages.length > 3 && (
                  <button type="button" className="btn btn-ghost btn-sm w-fit" onClick={() => setExpanded((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; })}>
                    {all ? "Show fewer messages" : `Show all ${g.messages.length} messages`}
                  </button>
                )}
                {proposed && (
                  <p className="tnum text-[13px] text-ink">
                    Proposed: {Object.entries(proposed).map(([k, v]) => `${k.replace(/_/g, " ")} = ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(", ")}
                  </p>
                )}
                {g.admin_note && <p className="break-words text-xs italic text-ink-soft">Note: {g.admin_note}</p>}
                <div className="flex flex-wrap gap-2">
                  {g.status === "open" && (
                    <>
                      {effect && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => open({ group: g, status: "accepted", apply: true })}>
                          <CheckCheck size={14} aria-hidden /> Apply
                        </button>
                      )}
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => open({ group: g, status: "accepted", apply: false })}>
                        <Check size={14} aria-hidden /> Accept
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => open({ group: g, status: "rejected", apply: false })}>
                        <X size={14} aria-hidden /> Reject
                      </button>
                    </>
                  )}
                  {g.card_id && (
                    <Link href={`/cards/${g.card_id}`} className="btn btn-ghost btn-sm" target="_blank" rel="noopener">
                      Open card <ExternalLink size={13} aria-hidden />
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {total > PAGE && (
        <div className="flex items-center justify-between">
          <button className="btn btn-secondary btn-sm" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}><ChevronLeft size={14} aria-hidden /> Previous</button>
          <span className="tnum text-xs text-ink-mute">{(page - 1) * PAGE + 1}-{Math.min(page * PAGE, total)} of {total}</span>
          <button className="btn btn-secondary btn-sm" disabled={page * PAGE >= total || loading} onClick={() => setPage(page + 1)}>Next <ChevronRight size={14} aria-hidden /></button>
        </div>
      )}

      {action && (
        <ConfirmDialog
          title={action.apply ? "Apply this suggestion?" : action.status === "accepted" ? "Accept this suggestion?" : "Reject this suggestion?"}
          body={
            action.apply ? (
              <>{applyEffect(action.group)} {action.group.kind === "add" ? "This addition is marked as applied." : "Every open report in this group is resolved as applied."}</>
            ) : action.status === "accepted" ? (
              <>Marks all {action.group.reports} report(s) as accepted. Nothing changes in the data: edit it yourself if needed.</>
            ) : (
              <>Marks all {action.group.reports} report(s) as rejected. The data stays as it is.</>
            )
          }
          confirmLabel={action.apply ? "Apply" : action.status === "accepted" ? "Accept" : "Reject"}
          danger={action.status === "rejected"}
          busy={busy}
          error={dlgError}
          onConfirm={confirm}
          onCancel={() => setAction(null)}
        >
          <label className="block">
            <span className="field-label">Admin note (optional, internal)</span>
            <textarea className="input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </ConfirmDialog>
      )}
    </div>
  );
}
