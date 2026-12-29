"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Pencil, RefreshCw, Search, Sprout, Trash2 } from "lucide-react";
import type { AdminCardRow } from "@/lib/admin-server";
import { api, ConfirmDialog, Empty, errMsg, ErrorNotice, Skeletons, Spinner, useLoad } from "./ui";

const FIELD_LABEL: Record<string, string> = {
  customer_care: "customer care",
  fraud_number: "fraud line",
  apply_url: "apply link",
  bank_website: "bank site",
  image_url: "image",
};

type SeedResult = { cardsAdded: number; cardsKept: number; bensAdded: number; bensKept: number; refreshed?: string };

export default function CatalogTab() {
  const { data, error, loading, reload } = useLoad(() => api<{ cards: AdminCardRow[] }>("/api/admin/cards").then((r) => r.cards));
  const [q, setQ] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [flash, setFlash] = useState("");
  const [seeding, setSeeding] = useState(false);
  const [seedErr, setSeedErr] = useState("");
  const [seedAsk, setSeedAsk] = useState(false);
  const [del, setDel] = useState<AdminCardRow | null>(null);
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dlgError, setDlgError] = useState("");

  const cards = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? []).filter((c) => (!needle || `${c.name} ${c.bank}`.toLowerCase().includes(needle)) && (!onlyMissing || c.missing.length > 0));
  }, [data, q, onlyMissing]);

  async function seed() {
    setSeeding(true);
    setSeedErr("");
    try {
      const r = await api<SeedResult>("/api/seed-usa-cards", { method: "POST" });
      setFlash(`USA catalog seeded: ${r.cardsAdded} card(s) added, ${r.cardsKept} already present; ${r.bensAdded} benefit(s) added, ${r.bensKept} already present.`);
      setSeedAsk(false);
      reload();
    } catch (e) {
      setSeedErr(errMsg(e));
    } finally {
      setSeeding(false);
    }
  }

  async function remove() {
    if (!del) return;
    setBusy(true);
    setDlgError("");
    try {
      const r = await api<{ detached: number; benefitsDeleted: number }>("/api/admin/cards", { method: "DELETE", json: { id: del.id, force } });
      setFlash(`Deleted ${del.name}: ${r.benefitsDeleted} benefit(s) removed${r.detached ? `, ${r.detached} wallet card(s) kept as custom cards` : ""}.`);
      setDel(null);
      setForce(false);
      reload();
    } catch (e) {
      setDlgError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="surface surface-pad flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="section-title">Seed USA catalog</h2>
          <p className="page-sub">Adds missing curated cards and benefits and fills blank contact fields. Never overwrites edits. Safe to repeat.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setSeedAsk(true)} disabled={seeding}>
          <Sprout size={16} aria-hidden /> Seed USA catalog
        </button>
      </div>

      {flash && (
        <p className="notice notice-info" role="status">
          {flash}
        </p>
      )}
      {error && <ErrorNotice message={error} onRetry={reload} />}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block w-full sm:max-w-sm">
          <span className="field-label">Filter cards</span>
          <span className="relative block">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 mt-[3px] -translate-y-1/2 text-ink-mute" aria-hidden />
            <input className="input !pl-9" type="search" placeholder="Card or bank" value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </label>
        <button className="chip" aria-pressed={onlyMissing} onClick={() => setOnlyMissing((v) => !v)}>
          Missing info only
        </button>
        <button className="btn btn-ghost btn-sm" onClick={reload} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden /> Refresh
        </button>
        <p className="tnum ml-auto text-sm text-ink-mute" aria-live="polite">
          {cards.length} of {data?.length ?? 0} cards
        </p>
      </div>

      {loading && !data ? (
        <Skeletons rows={5} />
      ) : cards.length === 0 && !error ? (
        <Empty title={data?.length ? "No cards match this filter" : "The catalog is empty"}>{data?.length ? "Clear the filter to see every card." : "Use Seed USA catalog to add the curated list."}</Empty>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {cards.map((c) => (
            <li key={c.id} className="surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{c.name}</p>
                <p className="truncate text-xs text-ink-mute">
                  {c.bank || "(no bank)"} · fee <span className="tnum">${c.annual_fee}</span> · <span className="tnum">{c.benefits}</span> benefit{c.benefits === 1 ? "" : "s"} · in <span className="tnum">{c.inWallets}</span> wallet{c.inWallets === 1 ? "" : "s"}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {c.missing.length === 0 ? (
                    <span className="badge badge-brand">Complete</span>
                  ) : (
                    c.missing.map((m) => (
                      <span key={m} className="badge badge-amber">
                        No {FIELD_LABEL[m] ?? m}
                      </span>
                    ))
                  )}
                  {c.benefits === 0 && <span className="badge badge-red">No benefits</span>}
                </div>
              </div>
              <div className="flex gap-2">
                <Link href={`/cards/${c.id}`} className="btn btn-secondary btn-sm">
                  <Pencil size={14} aria-hidden /> Edit
                </Link>
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    setDel(c);
                    setForce(false);
                    setDlgError("");
                  }}
                >
                  <Trash2 size={14} aria-hidden /> Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {seedAsk && (
        <ConfirmDialog
          title="Seed the USA catalog?"
          body="This writes to the shared catalog that every user sees. Existing cards are kept; only missing cards, benefits and blank contact fields are added."
          confirmLabel="Seed catalog"
          busy={seeding}
          error={seedErr}
          onConfirm={seed}
          onCancel={() => {
            setSeedAsk(false);
            setSeedErr("");
          }}
        />
      )}

      {del && (
        <ConfirmDialog
          title="Delete this catalog card?"
          body={
            <>
              <b>{del.name}</b> and its {del.benefits} benefit{del.benefits === 1 ? "" : "s"} will be removed for everyone, together with its bonus-category cycles and community offers. Its extras are marked removed (kept in the database, hidden from users). Wallet cards are never deleted. This cannot be undone.
            </>
          }
          confirmLabel="Delete card"
          danger
          busy={busy}
          error={dlgError}
          disabled={del.inWallets > 0 && !force}
          onConfirm={remove}
          onCancel={() => {
            setDel(null);
            setForce(false);
            setDlgError("");
          }}
        >
          {del.inWallets > 0 ? (
            <label className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <input type="checkbox" className="mt-1 h-4 w-4" checked={force} onChange={(e) => setForce(e.target.checked)} />
              <span>
                <b>
                  {del.inWallets} user wallet card{del.inWallets === 1 ? " uses" : "s use"} this card.
                </b>{" "}
                Tick to force the delete: those wallet cards are detached from the catalog and keep the card name, bank and annual fee as custom cards, so nobody loses a card. Catalog-only benefits stop applying to them.
              </span>
            </label>
          ) : (
            <p className="flex items-center gap-2 text-xs text-ink-mute">
              {busy && <Spinner />} No wallet uses this card.
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
