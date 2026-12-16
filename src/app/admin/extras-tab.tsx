"use client";
// Extra benefits: list (with expired / removed filters), add, edit, verify, remove, restore.
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, ChevronLeft, ChevronRight, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import type { CardRow } from "@/lib/card-match";
import AddExtraSheet, { type ScopeCard } from "@/components/extras/AddExtraSheet";
import { ExtraBadges } from "@/components/extras/ExtraCard";
import { expiryText, rateText } from "@/components/extras/extra-utils";
import { on, type Extra } from "@/components/extras/types";
import { api, ConfirmDialog, Empty, errMsg, ErrorNotice, fmtTime, Skeletons } from "./ui";

const PAGE = 25;
type StatusFilter = "" | "active" | "removed";

export default function ExtrasTab() {
  const [status, setStatus] = useState<StatusFilter>("");
  const [includeExpired, setIncludeExpired] = useState(true);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ extras: Extra[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [sheet, setSheet] = useState<{ initial: Extra | null } | null>(null);
  const [cards, setCards] = useState<ScopeCard[] | null>(null);
  const [removing, setRemoving] = useState<Extra | null>(null);
  const [busy, setBusy] = useState(false);
  const [dlgError, setDlgError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ page: String(page), pageSize: String(PAGE) });
      if (status) sp.set("status", status);
      if (query) sp.set("q", query);
      if (includeExpired) sp.set("include_expired", "1");
      setData(await api<{ extras: Extra[]; total: number }>(`/api/admin/extras?${sp}`));
      setError("");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [status, query, includeExpired, page]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter/page change
    void load();
  }, [load]);

  // the card / bank picker of the add sheet needs the catalog: fetched on first use only
  async function openAdd() {
    setSheet({ initial: null });
    if (cards) return;
    try {
      const r = await api<{ results: { card: CardRow }[] }>("/api/cards");
      setCards(r.results.map((x) => ({ id: x.card.id, name: x.card.name, bank: x.card.bank })).sort((a, b) => a.bank.localeCompare(b.bank) || a.name.localeCompare(b.name)));
    } catch (e) {
      setError(errMsg(e));
    }
  }

  async function patch(e: Extra, body: Record<string, unknown>, done: string) {
    setError("");
    try {
      await api(`/api/admin/extras/${e.id}`, { method: "PATCH", json: body });
      setFlash(done);
      await load();
    } catch (err) {
      setError(errMsg(err));
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    setDlgError("");
    try {
      await api(`/api/admin/extras/${removing.id}`, { method: "DELETE" });
      setFlash(`Removed "${removing.title}". It no longer shows publicly.`);
      setRemoving(null);
      await load();
    } catch (e) {
      setDlgError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const extras = data?.extras ?? [];
  const total = data?.total ?? 0;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block w-full sm:max-w-sm">
          <span className="field-label">Search extras</span>
          <span className="relative block">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 mt-[3px] -translate-y-1/2 text-ink-mute" aria-hidden />
            <input className="input !pl-9" type="search" placeholder="Title, store or bank" value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </label>
        <div className="flex items-center gap-3">
          <p className="tnum text-sm text-ink-mute" aria-live="polite">{total.toLocaleString()} extra{total === 1 ? "" : "s"}</p>
          <button type="button" className="btn btn-primary" onClick={() => void openAdd()}>
            <Plus size={16} aria-hidden /> Add extra
          </button>
        </div>
      </div>

      <div className="no-scrollbar -mx-4 overflow-x-auto px-4">
        <div className="flex gap-2" role="group" aria-label="Filter extras">
          {([["", "Any status"], ["active", "Active"], ["removed", "Removed"]] as [StatusFilter, string][]).map(([id, label]) => (
            <button key={id || "any"} type="button" className="chip whitespace-nowrap" aria-pressed={status === id} onClick={() => { setStatus(id); setPage(1); }}>{label}</button>
          ))}
          <button type="button" className="chip whitespace-nowrap" aria-pressed={includeExpired} onClick={() => { setIncludeExpired((v) => !v); setPage(1); }}>Include expired</button>
        </div>
      </div>

      {flash && <p className="notice notice-info" role="status">{flash}</p>}
      {error && <ErrorNotice message={error} onRetry={load} />}

      {loading && !data ? (
        <Skeletons rows={3} h="h-28" />
      ) : extras.length === 0 && !error ? (
        <Empty title={query || status ? "No extras match" : "No extra benefits yet"}>
          {query || status ? "Try another filter or search." : "Add one with its end date, or wait for members to add theirs."}
        </Empty>
      ) : (
        <ul className={`grid gap-3 ${loading ? "opacity-60" : ""}`}>
          {extras.map((e) => {
            const x = expiryText(e);
            const rate = rateText(e);
            const removed = e.status === "removed";
            return (
              <li key={e.id} className={`surface grid grid-cols-[minmax(0,1fr)] gap-2 p-4 ${removed ? "opacity-70" : ""}`} data-testid="admin-extra">
                <div className="flex flex-wrap items-center gap-1.5">
                  {removed && <span className="badge badge-red">Removed</span>}
                  <ExtraBadges e={e} />
                  <span className="badge">{e.source === "admin" ? "Admin" : "Community"}</span>
                  <span className="tnum ml-auto text-xs text-ink-mute">#{e.id}</span>
                </div>
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold">{e.title}{rate && <span className="tnum ml-2 text-brand-strong">{rate}</span>}</p>
                  <p className="break-words text-xs text-ink-mute">
                    {e.card_id ? e.card_name || `Card #${e.card_id}` : `All ${e.bank} cards`} · {e.merchant || "no store"} · {e.kind.replace(/_/g, " ")}
                    {on(e.activation_required) ? " · activation required" : ""}
                  </p>
                  <p className={`mt-1 text-xs ${x.state === "expired" ? "font-medium text-red-700" : x.state === "expiring" ? "font-medium text-amber-800" : "text-ink-soft"}`}>{x.text}</p>
                  <p className="mt-0.5 text-xs text-ink-mute">Added {fmtTime(e.created_at)} · {e.flags} open flag{e.flags === 1 ? "" : "s"}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSheet({ initial: e })}><Pencil size={14} aria-hidden /> Edit</button>
                  {!removed && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void patch(e, { verified: on(e.verified) ? 0 : 1 }, on(e.verified) ? `Unverified "${e.title}".` : `Verified "${e.title}".`)}>
                      <BadgeCheck size={14} aria-hidden /> {on(e.verified) ? "Unverify" : "Verify"}
                    </button>
                  )}
                  {removed ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void patch(e, { status: "active" }, `Restored "${e.title}".`)}><RotateCcw size={14} aria-hidden /> Restore</button>
                  ) : (
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => { setDlgError(""); setRemoving(e); }}><Trash2 size={14} aria-hidden /> Remove</button>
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

      {sheet && (
        <AddExtraSheet
          open
          admin
          initial={sheet.initial}
          scopeCards={cards ?? []}
          onClose={() => setSheet(null)}
          onSaved={(x) => { setFlash(sheet.initial ? `Saved "${x.title}".` : `Added "${x.title}" (verified).`); void load(); }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this extra?"
          body={<><b>{removing.title}</b> disappears from the public lists and wallets. You can restore it later from the Removed filter.</>}
          confirmLabel="Remove"
          danger
          busy={busy}
          error={dlgError}
          onConfirm={remove}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
