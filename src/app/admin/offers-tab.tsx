"use client";
// Moderation of community offers (card-linked deals shared anonymously by members).
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BadgeCheck, ChevronLeft, ChevronRight, EyeOff, RotateCcw, Search, Trash2, XCircle } from "lucide-react";
import type { CommunityOffer } from "@/lib/community-offers";
import { api, ConfirmDialog, Empty, errMsg, ErrorNotice, fmtTime, Skeletons } from "./ui";

const PAGE = 25;
type Status = "unverified" | "verified" | "rejected" | "hidden";
type Counts = { total: number; unverified: number; verified: number; rejected: number; hidden: number; conflicts: number };
type Pending = { kind: "status"; offer: CommunityOffer; status: Status } | { kind: "delete"; offer: CommunityOffer } | null;

const FILTERS: { id: "" | Status | "conflicts"; label: string }[] = [
  { id: "", label: "All" },
  { id: "unverified", label: "Unverified" },
  { id: "conflicts", label: "Conflicts" },
  { id: "verified", label: "Verified" },
  { id: "rejected", label: "Rejected" },
  { id: "hidden", label: "Hidden" },
];

const STATUS_VERB: Record<Status, string> = { verified: "Verify", rejected: "Reject", hidden: "Hide", unverified: "Reset to unverified" };

function StatusBadge({ o }: { o: CommunityOffer }) {
  if (o.status === "verified") return <span className="badge !border-emerald-200 !bg-emerald-50 !text-emerald-800">Verified</span>;
  if (o.status === "rejected") return <span className="badge badge-red">Rejected</span>;
  if (o.status === "hidden") return <span className="badge">Hidden</span>;
  return <span className="badge">Unverified</span>;
}

export default function OffersTab() {
  const [filter, setFilter] = useState<"" | Status | "conflicts">("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState(""); // debounced
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<{ offers: CommunityOffer[]; total: number; counts: Counts } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [dlgError, setDlgError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      if (query) sp.set("search", query);
      if (filter === "conflicts") sp.set("conflicts", "1");
      else if (filter) sp.set("status", filter);
      setData(await api<{ offers: CommunityOffer[]; total: number; counts: Counts }>(`/api/admin/offers?${sp}`));
      setError("");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [query, filter, offset]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter/page change
    void load();
  }, [load]);

  function open(p: Pending) {
    setNote(p && p.kind === "status" ? p.offer.admin_note ?? "" : "");
    setDlgError("");
    setPending(p);
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setDlgError("");
    try {
      if (pending.kind === "status") {
        await api("/api/admin/offers", { method: "PATCH", json: { id: pending.offer.id, status: pending.status, admin_note: note } });
        setFlash(`Offer #${pending.offer.id} is now ${pending.status}.`);
      } else {
        await api("/api/admin/offers", { method: "DELETE", json: { id: pending.offer.id } });
        setFlash(`Deleted offer #${pending.offer.id} and its reports.`);
      }
      setPending(null);
      await load();
    } catch (e) {
      setDlgError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const offers = data?.offers ?? [];
  const total = data?.total ?? 0;
  const counts = data?.counts;

  const actions = (o: CommunityOffer) => (
    <div className="flex flex-wrap gap-2">
      {o.status !== "verified" && (
        <button className="btn btn-secondary btn-sm" onClick={() => open({ kind: "status", offer: o, status: "verified" })}>
          <BadgeCheck size={14} aria-hidden /> Verify
        </button>
      )}
      {o.status !== "rejected" && (
        <button className="btn btn-secondary btn-sm" onClick={() => open({ kind: "status", offer: o, status: "rejected" })}>
          <XCircle size={14} aria-hidden /> Reject
        </button>
      )}
      {o.status !== "hidden" && (
        <button className="btn btn-secondary btn-sm" onClick={() => open({ kind: "status", offer: o, status: "hidden" })}>
          <EyeOff size={14} aria-hidden /> Hide
        </button>
      )}
      {o.status !== "unverified" && (
        <button className="btn btn-secondary btn-sm" onClick={() => open({ kind: "status", offer: o, status: "unverified" })}>
          <RotateCcw size={14} aria-hidden /> Reset
        </button>
      )}
      <button className="btn btn-danger btn-sm" onClick={() => open({ kind: "delete", offer: o })}>
        <Trash2 size={14} aria-hidden /> Delete
      </button>
    </div>
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block w-full sm:max-w-sm">
          <span className="field-label">Search offers</span>
          <span className="relative block">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 mt-[3px] -translate-y-1/2 text-ink-mute" aria-hidden />
            <input className="input !pl-9" type="search" placeholder="Merchant, title or card" value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </label>
        <p className="tnum text-sm text-ink-mute" aria-live="polite">
          {total.toLocaleString()} offer{total === 1 ? "" : "s"}
        </p>
      </div>

      <div className="no-scrollbar -mx-4 overflow-x-auto px-4">
        <div className="flex gap-2" role="group" aria-label="Filter offers">
          {FILTERS.map((f) => {
            const n = counts ? (f.id === "" ? counts.total : counts[f.id]) : null;
            return (
              <button key={f.id || "all"} type="button" className="chip whitespace-nowrap" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); setOffset(0); }}>
                {f.label}
                {n !== null && <span className="tnum ml-1 text-ink-mute">{n}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {flash && (
        <p className="notice notice-info" role="status">
          {flash}
        </p>
      )}
      {error && <ErrorNotice message={error} onRetry={load} />}

      {loading && !data ? (
        <Skeletons rows={4} />
      ) : offers.length === 0 && !error ? (
        <Empty title={query || filter ? "No offers match" : "No community offers yet"}>
          {query || filter ? "Try another filter or search." : "Offers appear here when members share them from their wallet."}
        </Empty>
      ) : (
        <ul className={`grid gap-3 ${loading ? "opacity-60" : ""}`}>
          {offers.map((o) => (
            <li key={o.id} className="surface grid gap-2 p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge o={o} />
                {o.conflict && (
                  <span className="badge badge-amber">
                    <AlertTriangle size={12} aria-hidden /> Conflict with {o.conflict_with.map((i) => `#${i}`).join(", ")}
                  </span>
                )}
                <span className="badge badge-blue tnum">{o.report_count} report{o.report_count === 1 ? "" : "s"}</span>
                {o.activation_required ? <span className="badge badge-brand">Activation</span> : null}
                {o.expired && <span className="badge badge-red">Expired</span>}
                <span className="ml-auto text-xs text-ink-mute tnum">#{o.id}</span>
              </div>
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold">{o.title}</p>
                <p className="break-words text-xs text-ink-mute">
                  {o.card_name || `Card #${o.card_id}`}
                  {o.card_bank ? ` (${o.card_bank})` : ""} · {o.merchant || "no merchant"} · {o.kind}
                </p>
                <p className="tnum mt-1 text-xs text-ink-soft">
                  ${o.amount}
                  {o.min_spend > 0 ? ` · min spend $${o.min_spend}` : ""}
                  {o.max_reward > 0 ? ` · max reward $${o.max_reward}` : ""} · {o.expires_on ? `expires ${o.expires_on}` : "no expiry"}
                </p>
                <p className="mt-0.5 text-xs text-ink-mute">
                  First seen {fmtTime(o.first_seen)} · last seen {fmtTime(o.last_seen)}
                </p>
                {o.admin_note && <p className="mt-1 break-words text-xs italic text-ink-soft">Note: {o.admin_note}</p>}
              </div>
              {actions(o)}
            </li>
          ))}
        </ul>
      )}

      {total > PAGE && (
        <div className="flex items-center justify-between">
          <button className="btn btn-secondary btn-sm" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
            <ChevronLeft size={14} aria-hidden /> Previous
          </button>
          <span className="tnum text-xs text-ink-mute">
            {offset + 1}-{Math.min(offset + PAGE, total)} of {total}
          </span>
          <button className="btn btn-secondary btn-sm" disabled={offset + PAGE >= total || loading} onClick={() => setOffset(offset + PAGE)}>
            Next <ChevronRight size={14} aria-hidden />
          </button>
        </div>
      )}

      {pending?.kind === "status" && (
        <ConfirmDialog
          title={`${STATUS_VERB[pending.status]} this offer?`}
          body={
            pending.status === "verified" ? (
              <>Members will see the green Verified badge on <b>{pending.offer.title}</b>.</>
            ) : pending.status === "unverified" ? (
              <>The offer returns to the normal unverified / reported / conflict badges.</>
            ) : (
              <><b>{pending.offer.title}</b> will disappear from the public list and later reports of the same terms will be ignored.</>
            )
          }
          confirmLabel={STATUS_VERB[pending.status]}
          danger={pending.status === "rejected" || pending.status === "hidden"}
          busy={busy}
          error={dlgError}
          onConfirm={confirm}
          onCancel={() => setPending(null)}
        >
          <label className="block">
            <span className="field-label">Admin note (optional, internal)</span>
            <textarea className="input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </ConfirmDialog>
      )}
      {pending?.kind === "delete" && (
        <ConfirmDialog
          title="Delete this offer?"
          body={<>This permanently deletes <b>{pending.offer.title}</b> and its {pending.offer.report_count} report(s). Members can submit it again.</>}
          confirmLabel="Delete offer"
          danger
          busy={busy}
          error={dlgError}
          onConfirm={confirm}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}
