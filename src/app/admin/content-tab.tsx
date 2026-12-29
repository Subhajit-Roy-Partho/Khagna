"use client";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, RefreshCw, Search, Trash2 } from "lucide-react";
import { api, ConfirmDialog, Empty, errMsg, ErrorNotice, fmtTime, Skeletons } from "./ui";

type Kind = "stores" | "items" | "comments" | "corrections";
type Row = Record<string, unknown>;
type Target = { kind: "store" | "item" | "comment"; id: number; label: string; detail: string };

const KINDS: { id: Kind; label: string }[] = [
  { id: "stores", label: "Stores" },
  { id: "items", label: "Items" },
  { id: "comments", label: "Comments" },
  { id: "corrections", label: "Corrections log" },
];
const DELETE_KIND: Record<"stores" | "items" | "comments", Target["kind"]> = { stores: "store", items: "item", comments: "comment" };

const s = (v: unknown) => String(v ?? "");
const n = (v: unknown) => Number(v) || 0;
const money = (v: unknown) => (Number.isFinite(Number(v)) ? `$${Number(v).toFixed(2)}` : s(v));

/** Prices of one store or item, loaded when the row is expanded. */
function PriceList({ param, id }: { param: "store_id" | "item_id"; id: number }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    api<{ rows: Row[] }>(`/api/admin/content?kind=prices&${param}=${id}&limit=200`)
      .then((r) => alive && setRows(r.rows))
      .catch((e) => alive && setErr(errMsg(e)));
    return () => {
      alive = false;
    };
  }, [param, id]);
  if (err) return <p className="notice notice-error text-sm" role="alert">{err}</p>;
  if (!rows) return <Skeletons rows={2} h="h-10" />;
  if (rows.length === 0) return <p className="text-sm text-ink-mute">No prices.</p>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line text-sm">
      {rows.map((p) => (
        <li key={s(p.id)} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2">
          <span className="w-full break-words font-medium">{param === "store_id" ? s(p.item_name) : s(p.store_name)}</span>
          <span className="tnum font-medium">
            {money(p.price)} / {s(p.unit)}
          </span>
          <span className="badge">{s(p.source) || "manual"}</span>
          <time className="text-xs text-ink-mute">{fmtTime(s(p.updated_at))}</time>
        </li>
      ))}
    </ul>
  );
}

export default function ContentTab() {
  const [kind, setKind] = useState<Kind>("stores");
  const [q, setQ] = useState("");
  const [needle, setNeedle] = useState("");
  const [data, setData] = useState<{ rows: Row[]; total: number } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [flash, setFlash] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  const [dlgError, setDlgError] = useState("");

  // debounce the search box
  useEffect(() => {
    const t = setTimeout(() => setNeedle(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let alive = true;
    api<{ rows: Row[]; total: number }>(`/api/admin/content?kind=${kind}&q=${encodeURIComponent(needle)}&limit=100`)
      .then((r) => {
        if (!alive) return;
        setData({ rows: r.rows, total: r.total });
        setError("");
      })
      .catch((e) => alive && setError(errMsg(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [kind, needle, nonce]);

  function pickKind(k: Kind) {
    setKind(k);
    setOpenId(null);
    setLoading(true);
    setData(null);
    setError("");
  }

  function reload() {
    setLoading(true);
    setNonce((x) => x + 1);
  }

  async function remove() {
    if (!target) return;
    setBusy(true);
    setDlgError("");
    try {
      const r = await api<{ removed: { prices: number; comments: number; correctionsDetached: number } }>(
        `/api/admin/content?kind=${target.kind}&id=${target.id}`,
        { method: "DELETE" }
      );
      const parts = [
        r.removed.prices ? `${r.removed.prices} price${r.removed.prices === 1 ? "" : "s"}` : "",
        r.removed.comments ? `${r.removed.comments} comment${r.removed.comments === 1 ? "" : "s"}` : "",
        r.removed.correctionsDetached ? `${r.removed.correctionsDetached} correction${r.removed.correctionsDetached === 1 ? "" : "s"} kept in the log` : "",
      ].filter(Boolean);
      setFlash(`Deleted ${target.label}${parts.length ? ` (also removed ${parts.join(", ")})` : ""}.`);
      setTarget(null);
      setOpenId(null);
      reload();
    } catch (e) {
      setDlgError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const rows = data?.rows ?? [];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div>
        <h2 className="section-title">Content</h2>
        <p className="page-sub">Stores, items, comments and the price-correction log. Deleting a store or an item also removes its prices and comments.</p>
      </div>

      <div className="no-scrollbar -mx-4 overflow-x-auto px-4">
        <div className="segmented" role="group" aria-label="Content lists">
          {KINDS.map((k) => (
            <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => pickKind(k.id)} className="whitespace-nowrap">
              {k.label}
            </button>
          ))}
        </div>
      </div>

      {flash && (
        <p className="notice notice-info" role="status">
          {flash}
        </p>
      )}
      {error && <ErrorNotice message={error} onRetry={reload} />}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block w-full sm:max-w-sm">
          <span className="field-label">Search</span>
          <span className="relative block">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 mt-[3px] -translate-y-1/2 text-ink-mute" aria-hidden />
            <input className="input !pl-9" type="search" placeholder={kind === "comments" ? "Text or author" : kind === "corrections" ? "Comment, author, item or store" : "Name or city"} value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </label>
        <button className="btn btn-ghost btn-sm" onClick={reload} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden /> Refresh
        </button>
        <p className="tnum ml-auto text-sm text-ink-mute" aria-live="polite">
          {data ? `${rows.length} of ${data.total}` : ""}
        </p>
      </div>

      {loading && !data ? (
        <Skeletons rows={5} />
      ) : rows.length === 0 && !error ? (
        <Empty title={needle ? "Nothing matches this search" : "Nothing here yet"}>{needle ? "Clear the search to see every row." : ""}</Empty>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {rows.map((r) => {
            const id = n(r.id);
            const key = `${kind}:${id}`;
            const open = openId === key;
            if (kind === "stores" || kind === "items") {
              const title = kind === "stores" ? s(r.name) : s(r.name_en);
              const sub = kind === "stores" ? [s(r.city), s(r.address)].filter(Boolean).join(" · ") : [s(r.name_bn), s(r.category), s(r.base_unit)].filter(Boolean).join(" · ");
              const prices = n(r.price_count);
              const comments = n(r.comment_count);
              return (
                <li key={key} className="surface flex flex-col gap-3 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold">{title || "(no name)"}</p>
                      <p className="break-words text-xs text-ink-mute">
                        {sub || "—"} · <span className="tnum">{prices}</span> price{prices === 1 ? "" : "s"} · <span className="tnum">{comments}</span> comment{comments === 1 ? "" : "s"}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-secondary btn-sm" aria-expanded={open} onClick={() => setOpenId(open ? null : key)}>
                        {open ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />} Prices
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          setDlgError("");
                          setTarget({
                            kind: DELETE_KIND[kind],
                            id,
                            label: `${kind === "stores" ? "store" : "item"} "${title}"`,
                            detail: `${prices} price${prices === 1 ? "" : "s"} and ${comments} comment${comments === 1 ? "" : "s"}`,
                          });
                        }}
                      >
                        <Trash2 size={14} aria-hidden /> Delete
                      </button>
                    </div>
                  </div>
                  {open && <PriceList param={kind === "stores" ? "store_id" : "item_id"} id={id} />}
                </li>
              );
            }
            if (kind === "comments") {
              return (
                <li key={key} className="surface flex flex-col gap-2 p-4 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <p className="whitespace-pre-wrap break-words text-sm">{s(r.text)}</p>
                    <p className="mt-1 break-words text-xs text-ink-mute">
                      <span className="font-medium text-ink-soft">{s(r.author_name) || "unknown"}</span> · {s(r.tag)}
                      {s(r.store_name) && <> · store {s(r.store_name)}</>}
                      {s(r.item_name) && <> · item {s(r.item_name)}</>} · <time>{fmtTime(s(r.created_at))}</time>
                    </p>
                  </div>
                  <button
                    className="btn btn-danger btn-sm shrink-0"
                    onClick={() => {
                      setDlgError("");
                      setTarget({ kind: "comment", id, label: `the comment by ${s(r.author_name) || "unknown"}`, detail: "" });
                    }}
                  >
                    <Trash2 size={14} aria-hidden /> Delete
                  </button>
                </li>
              );
            }
            // corrections (read-only log)
            return (
              <li key={key} className="surface flex flex-col gap-1.5 p-4">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="tnum text-xs text-ink-mute">#{id}</span>
                  <span className="break-words">{s(r.item_name) || (r.item_id ? `item ${s(r.item_id)}` : "item removed")}</span>
                  <span className="text-ink-mute">at {s(r.store_name) || (r.store_id ? `store ${s(r.store_id)}` : "store removed")}</span>
                  <span className="badge ml-auto">{s(r.status) || "pending"}</span>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2 text-sm text-ink-soft">
                  <span className="tnum line-through">{s(r.old_price)}</span>
                  <span aria-hidden="true">→</span>
                  <span className="tnum font-semibold text-ink">{s(r.new_price)}</span>
                  {s(r.comment) && <span className="break-words text-ink-mute">· {s(r.comment)}</span>}
                </div>
                <p className="text-xs text-ink-mute">
                  {s(r.author_name) ? `by ${s(r.author_name)} · ` : ""}
                  <time>{fmtTime(s(r.created_at))}</time>
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {target && (
        <ConfirmDialog
          title={`Delete ${target.kind}?`}
          body={
            <>
              This removes <b>{target.label}</b>
              {target.detail ? (
                <>
                  {" "}
                  and its {target.detail}
                </>
              ) : null}
              . Corrections that pointed at it stay in the log without the link. This cannot be undone.
            </>
          }
          confirmLabel={`Delete ${target.kind}`}
          danger
          busy={busy}
          error={dlgError}
          onConfirm={remove}
          onCancel={() => {
            setTarget(null);
            setDlgError("");
          }}
        />
      )}
    </div>
  );
}
