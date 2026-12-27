"use client";
// Bonus-category calendar (docs/24): list, add the next quarter, edit, delete. Admin only.
import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import type { CardRow } from "@/lib/card-match";
import { CATEGORIES } from "@/lib/card-match";
import { CYCLE_PRESETS, cycleLabel, periodBounds, type CardCycle, type CycleCategory } from "@/lib/cycles";
import Sheet from "@/components/wallet/Sheet";
import { api, ConfirmDialog, Empty, errMsg, ErrorNotice, Skeletons } from "./ui";

type Row = CardCycle & { card_name: string };
type Draft = {
  id: number | null;
  card_id: string;
  year: string;
  period: string;
  rate: string;
  cap: string;
  activation_required: boolean;
  activate_by: string;
  categories: CycleCategory[];
  status: "announced" | "confirmed";
  confidence: string;
  source_url: string;
  source_quote: string;
};

function emptyDraft(): Draft {
  const d = new Date();
  return {
    id: null, card_id: "", year: String(d.getFullYear()), period: String(Math.floor(d.getMonth() / 3) + 1), rate: "5",
    cap: "$1,500/qtr combined, then 1%", activation_required: true, activate_by: "", categories: [],
    status: "confirmed", confidence: "official", source_url: "", source_quote: "",
  };
}

export default function CyclesTab() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [cards, setCards] = useState<{ id: number; label: string }[]>([]);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [removing, setRemoving] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");

  const load = useCallback(async () => {
    try {
      const [c, k] = await Promise.all([
        api<{ cycles: Row[] }>("/api/admin/cycles"),
        api<{ results: { card: CardRow }[] }>("/api/cards"),
      ]);
      setRows(c.cycles);
      setCards(k.results.map((x) => ({ id: Number(x.card.id), label: `${x.card.bank} ${x.card.name}`.trim() })).sort((a, b) => a.label.localeCompare(b.label)));
      setError("");
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void load();
  }, [load]);

  function edit(r: Row) {
    setFormError("");
    setDraft({
      id: r.id, card_id: String(r.card_id), year: String(r.year), period: String(r.period), rate: String(r.rate), cap: r.cap,
      activation_required: !!r.activation_required, activate_by: r.activate_by, categories: r.categories.map((c) => ({ ...c })),
      status: r.status, confidence: r.confidence || "official", source_url: r.source_url, source_quote: r.source_quote,
    });
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    setFormError("");
    const kind = "quarter";
    const b = periodBounds(kind, Number(draft.year), Number(draft.period));
    const body = {
      card_id: Number(draft.card_id), slot_key: "rotating", period_kind: kind, year: Number(draft.year), period: Number(draft.period),
      starts_on: b.starts, ends_on: b.ends, rate: Number(draft.rate), reward_type: "cashback", cap: draft.cap,
      activation_required: draft.activation_required, activate_by: draft.activate_by, categories: draft.categories,
      status: draft.status, confidence: draft.confidence, source_url: draft.source_url, source_quote: draft.source_quote,
    };
    try {
      await api(draft.id ? `/api/admin/cycles/${draft.id}` : "/api/admin/cycles", { method: draft.id ? "PATCH" : "POST", json: body });
      setFlash(`${draft.id ? "Updated" : "Added"} ${cycleLabel({ period_kind: kind, year: body.year, period: body.period })}.`);
      setDraft(null);
      await load();
    } catch (e) {
      setFormError(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    try {
      await api(`/api/admin/cycles/${removing.id}`, { method: "DELETE" });
      setFlash(`Deleted ${cycleLabel(removing)} of ${removing.card_name}.`);
      setRemoving(null);
      await load();
    } catch (e) {
      setError(errMsg(e));
      setRemoving(null);
    } finally {
      setBusy(false);
    }
  }

  const shown = (rows ?? []).filter((r) => !filter || r.card_name.toLowerCase().includes(filter.toLowerCase()));

  function setCat(i: number, patch: Partial<CycleCategory>) {
    setDraft((d) => (d ? { ...d, categories: d.categories.map((c, j) => (j === i ? { ...c, ...patch } : c)) } : d));
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block w-full sm:max-w-sm">
          <span className="field-label">Filter by card</span>
          <input className="input" type="search" placeholder="Freedom Flex, Discover…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </label>
        <button type="button" className="btn btn-primary" onClick={() => { setFormError(""); setDraft(emptyDraft()); }}>
          <Plus size={16} aria-hidden /> Add cycle
        </button>
      </div>
      <p className="text-[13px] text-ink-mute">
        One row per card per quarter. The live quarter replaces the generic “rotating categories” rate on that card everywhere (finder, wallet, comparisons) and old quarters stay for year-over-year comparison. Add the next quarter when the issuer announces it.
      </p>

      {flash && <p className="notice notice-info" role="status">{flash}</p>}
      {error && <ErrorNotice message={error} onRetry={load} />}

      {rows === null && !error ? (
        <Skeletons rows={3} h="h-24" />
      ) : shown.length === 0 && !error ? (
        <Empty title="No cycles yet">Add the first quarter with the button above.</Empty>
      ) : (
        <ul className="grid gap-2.5">
          {shown.map((r) => (
            <li key={r.id} className="surface p-3.5" data-testid="cycle-row">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold text-ink">{r.card_name} · {cycleLabel(r)}</p>
                  <p className="text-[12.5px] text-ink-mute">
                    {r.rate}% · {r.cap || "no cap text"} · {r.activation_required ? `activate${r.activate_by ? ` by ${r.activate_by}` : ""}` : "no activation"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className={`badge ${r.status === "announced" ? "badge-amber" : "badge-brand"}`}>{r.status}</span>
                  {r.confidence && <span className="badge">{r.confidence}</span>}
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => edit(r)} aria-label={`Edit ${r.card_name} ${cycleLabel(r)}`}><Pencil size={14} aria-hidden /></button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRemoving(r)} aria-label={`Delete ${r.card_name} ${cycleLabel(r)}`}><Trash2 size={14} aria-hidden /></button>
                </div>
              </div>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {r.categories.map((c) => <li key={c.label} className="chip cursor-default" title={c.notes || undefined}>{c.label}</li>)}
              </ul>
            </li>
          ))}
        </ul>
      )}

      <Sheet
        open={!!draft}
        onClose={() => !saving && setDraft(null)}
        title={draft?.id ? "Edit cycle" : "Add cycle"}
        description="The categories the issuer announced for one quarter."
        dismissible={!saving}
        footer={
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn btn-secondary" onClick={() => setDraft(null)} disabled={saving}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving || !draft?.card_id || !draft?.categories.length}>{saving ? "Saving…" : "Save cycle"}</button>
          </div>
        }
      >
        {draft && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
            <label className="block"><span className="field-label">Card</span>
              <select className="input" value={draft.card_id} onChange={(e) => setDraft({ ...draft, card_id: e.target.value })} disabled={!!draft.id}>
                <option value="">Choose a card…</option>
                {cards.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block"><span className="field-label">Year</span><input className="input tnum" inputMode="numeric" value={draft.year} onChange={(e) => setDraft({ ...draft, year: e.target.value })} /></label>
              <label className="block"><span className="field-label">Quarter</span>
                <select className="input" value={draft.period} onChange={(e) => setDraft({ ...draft, period: e.target.value })}>
                  {[1, 2, 3, 4].map((q) => <option key={q} value={q}>Q{q}</option>)}
                </select>
              </label>
              <label className="block"><span className="field-label">Rate (%)</span><input className="input tnum" inputMode="decimal" value={draft.rate} onChange={(e) => setDraft({ ...draft, rate: e.target.value })} /></label>
            </div>
            <label className="block"><span className="field-label">Cap text</span><input className="input" value={draft.cap} onChange={(e) => setDraft({ ...draft, cap: e.target.value })} placeholder="$1,500/qtr combined, then 1%" /></label>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
              <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={draft.activation_required} onChange={(e) => setDraft({ ...draft, activation_required: e.target.checked })} /> Activation required</label>
              <label className="block"><span className="field-label">Activate by (optional)</span><input className="input" type="date" value={draft.activate_by} onChange={(e) => setDraft({ ...draft, activate_by: e.target.value })} /></label>
            </div>

            <fieldset>
              <legend className="field-label">Categories ({draft.categories.length})</legend>
              <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Add a preset category">
                {CYCLE_PRESETS.map((p) => (
                  <button key={p.label} type="button" className="chip" disabled={draft.categories.some((c) => c.label === p.label)} onClick={() => setDraft({ ...draft, categories: [...draft.categories, { ...p }] })}>+ {p.label}</button>
                ))}
                <button type="button" className="chip" onClick={() => setDraft({ ...draft, categories: [...draft.categories, { label: "", category: "other", place: "any" }] })}>+ Custom</button>
              </div>
              <ul className="grid gap-2">
                {draft.categories.map((c, i) => (
                  <li key={i} className="grid gap-2 rounded-lg border border-line p-2.5 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto] sm:items-end">
                    <label className="block"><span className="field-label">Label (issuer wording)</span><input className="input" value={c.label} onChange={(e) => setCat(i, { label: e.target.value })} /></label>
                    <label className="block"><span className="field-label">Engine category</span>
                      <select className="input" value={c.category} onChange={(e) => setCat(i, { category: e.target.value as CycleCategory["category"] })}>
                        {CATEGORIES.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                      </select>
                    </label>
                    <label className="block"><span className="field-label">Place tag</span><input className="input" value={c.place} onChange={(e) => setCat(i, { place: e.target.value })} /></label>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDraft({ ...draft, categories: draft.categories.filter((_, j) => j !== i) })} aria-label={`Remove ${c.label || "category"}`}><X size={14} aria-hidden /></button>
                    <label className="block sm:col-span-4"><span className="field-label">Fine print (optional)</span><input className="input" value={c.notes ?? ""} onChange={(e) => setCat(i, { notes: e.target.value })} placeholder="e.g. Walmart and Target excluded" /></label>
                  </li>
                ))}
              </ul>
            </fieldset>

            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="field-label">Status</span>
                <select className="input" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Draft["status"] })}>
                  <option value="confirmed">Confirmed</option><option value="announced">Announced</option>
                </select>
              </label>
              <label className="block"><span className="field-label">Source confidence</span>
                <select className="input" value={draft.confidence} onChange={(e) => setDraft({ ...draft, confidence: e.target.value })}>
                  {["official", "secondary", "single", "conflict"].map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
            </div>
            <label className="block"><span className="field-label">Source URL (https)</span><input className="input" type="url" value={draft.source_url} onChange={(e) => setDraft({ ...draft, source_url: e.target.value })} /></label>
            <label className="block"><span className="field-label">Short quote from the source</span><input className="input" value={draft.source_quote} maxLength={300} onChange={(e) => setDraft({ ...draft, source_quote: e.target.value })} /></label>
            {formError && <p role="alert" className="notice notice-error">{formError}</p>}
          </div>
        )}
      </Sheet>

      {removing && (
        <ConfirmDialog
          title="Delete this cycle?"
          body={<>{removing.card_name} · {cycleLabel(removing)} will disappear from the calendar and from every holder&apos;s activation history. Holders&apos; own picks are not affected.</>}
          confirmLabel="Delete cycle"
          danger
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
