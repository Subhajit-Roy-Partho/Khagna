"use client";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import Sheet from "@/components/wallet/Sheet";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import { api } from "@/components/wallet/wallet-utils";
import { LABEL_COLORS, labelColor } from "./format";
import type { LabelInfo } from "./types";

type Raw = { id: number; name: string; color?: string; usage?: number; count?: number; uses?: number };
export const toLabelInfo = (l: Raw): LabelInfo => ({ id: l.id, name: l.name, color: l.color ?? "", usage: l.usage ?? l.count ?? l.uses ?? 0 });

export async function fetchLabels(): Promise<LabelInfo[] | null> {
  const r = await api<{ labels: Raw[] }>("/api/wallet/labels");
  return r.ok ? (r.data.labels ?? []).map(toLabelInfo) : null;
}

function Swatches({ value, onPick, name }: { value: string; onPick: (c: string) => void; name: string }) {
  return (
    <div role="radiogroup" aria-label={`Colour for ${name}`} className="flex flex-wrap gap-1">
      {LABEL_COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value.toLowerCase() === c} aria-label={c} onClick={() => onPick(c)} className="grid h-11 w-11 place-items-center">
          <span className={`block h-6 w-6 rounded-full ${value.toLowerCase() === c ? "ring-2 ring-ink ring-offset-2" : ""}`} style={{ background: c }} />
        </button>
      ))}
    </div>
  );
}

export default function LabelsSheet({ labels, onClose, onChanged }: { labels: LabelInfo[]; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(LABEL_COLORS[0]);
  const [editing, setEditing] = useState<number | null>(null);
  const [eName, setEName] = useState("");
  const [eColor, setEColor] = useState("");
  const [del, setDel] = useState<LabelInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true); setErr("");
    const r = await api("/api/wallet/labels", { method: "POST", body: { name: name.trim(), color } });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setName(""); onChanged();
  }
  async function saveEdit(id: number) {
    setBusy(true); setErr("");
    const r = await api(`/api/wallet/labels/${id}`, { method: "PATCH", body: { name: eName.trim(), color: eColor } });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setEditing(null); onChanged();
  }
  async function remove(l: LabelInfo) {
    setBusy(true);
    const r = await api(`/api/wallet/labels/${l.id}`, { method: "DELETE" });
    setBusy(false);
    setDel(null);
    if (!r.ok) return setErr(r.error);
    onChanged();
  }

  return (
    <Sheet open onClose={onClose} title="Labels" description="Tag transactions your own way: trips, tax, reimbursable. Up to 50." size="md">
      <form onSubmit={create} className="space-y-1">
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <label className="field-label" htmlFor="lbl-new">New label</label>
            <input id="lbl-new" className="input" value={name} maxLength={40} placeholder="e.g. Japan trip" onChange={(e) => setName(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}><Plus size={16} aria-hidden /> Add</button>
        </div>
        <Swatches value={color} onPick={setColor} name="the new label" />
      </form>
      {err && <p className="notice notice-error mt-2" role="alert">{err}</p>}
      {labels.length === 0 ? (
        <p className="mt-4 text-sm text-ink-mute">No labels yet. Add one above, or type a new label name while editing a transaction.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
          {labels.map((l) => (
            <li key={l.id} className="p-3">
              {editing === l.id ? (
                <div className="space-y-1">
                  <label className="field-label" htmlFor={`lbl-e-${l.id}`}>Name</label>
                  <input id={`lbl-e-${l.id}`} className="input" value={eName} maxLength={40} onChange={(e) => setEName(e.target.value)} />
                  <Swatches value={eColor} onPick={setEColor} name={l.name} />
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy || !eName.trim()} onClick={() => saveEdit(l.id)}>Save</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: labelColor(l) }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
                  <span className="tnum shrink-0 text-xs text-ink-mute">{l.usage} txn{l.usage === 1 ? "" : "s"}</span>
                  <button type="button" className="btn btn-ghost btn-sm !px-2" aria-label={`Edit label ${l.name}`} onClick={() => { setEditing(l.id); setEName(l.name); setEColor(labelColor(l)); }}><Pencil size={15} aria-hidden /></button>
                  <button type="button" className="btn btn-ghost btn-sm !px-2" aria-label={`Delete label ${l.name}`} onClick={() => setDel(l)}><Trash2 size={15} aria-hidden /></button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {del && (
        <ConfirmDialog
          open
          title={`Delete label "${del.name}"?`}
          message={`It is removed from ${del.usage} transaction${del.usage === 1 ? "" : "s"}. The transactions themselves stay.`}
          confirmLabel="Delete label"
          busy={busy}
          onConfirm={() => remove(del)}
          onCancel={() => setDel(null)}
        />
      )}
    </Sheet>
  );
}
