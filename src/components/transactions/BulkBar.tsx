"use client";
import { useState } from "react";
import { Ban, Tag, Trash2, Layers, X } from "lucide-react";
import Sheet from "@/components/wallet/Sheet";
import { CATEGORIES } from "@/lib/card-match";
import LabelPicker from "./LabelPicker";
import type { LabelInfo } from "./types";

export type BulkAction = { set?: { category?: string; excluded?: boolean }; add_labels?: string[]; remove_labels?: string[]; delete?: boolean };

/** Sticky bar shown while rows are selected; sits above the mobile tab bar. */
export default function BulkBar({
  count, total, labels, busy, onApply, onDelete, onSelectAll, onDone,
}: {
  count: number; total: number; labels: LabelInfo[]; busy: boolean;
  onApply: (a: BulkAction, summary: string) => void; onDelete: () => void; onSelectAll: () => void; onDone: () => void;
}) {
  const [sheet, setSheet] = useState<"" | "category" | "labels">("");
  const [category, setCategory] = useState("grocery");
  const [add, setAdd] = useState<string[]>([]);
  const [rem, setRem] = useState<string[]>([]);
  const n = `${count} transaction${count === 1 ? "" : "s"}`;

  return (
    <>
      <div className="sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-30 md:bottom-4" role="region" aria-label="Bulk actions">
        <div className="surface flex flex-wrap items-center gap-1.5 !rounded-2xl p-2 shadow-lg">
          <p className="tnum px-2 text-sm font-semibold" aria-live="polite">{count} selected</p>
          {count < total && <button type="button" className="btn btn-ghost btn-sm" onClick={onSelectAll}>Select loaded</button>}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button type="button" className="btn btn-secondary btn-sm" disabled={!count || busy} onClick={() => setSheet("category")}><Layers size={15} aria-hidden /> Category</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!count || busy} onClick={() => setSheet("labels")}><Tag size={15} aria-hidden /> Labels</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!count || busy} onClick={() => onApply({ set: { excluded: true } }, `Excluded ${n} from analysis.`)}><Ban size={15} aria-hidden /> Exclude</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!count || busy} onClick={() => onApply({ set: { excluded: false } }, `Included ${n} in analysis.`)}>Include</button>
            <button type="button" className="btn btn-danger btn-sm" disabled={!count || busy} onClick={onDelete}><Trash2 size={15} aria-hidden /> Delete</button>
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Leave selection mode" onClick={onDone}><X size={16} aria-hidden /> Done</button>
          </div>
        </div>
      </div>

      {sheet === "category" && (
        <Sheet open onClose={() => setSheet("")} size="sm" title="Set category" description={`For ${n}. They count as reviewed.`}
          footer={<div className="flex justify-end gap-2"><button type="button" className="btn btn-secondary" onClick={() => setSheet("")}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { onApply({ set: { category } }, `Set category for ${n}.`); setSheet(""); }}>Apply</button></div>}>
          <label className="field-label" htmlFor="bulk-cat">Category</label>
          <select id="bulk-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Sheet>
      )}
      {sheet === "labels" && (
        <Sheet open onClose={() => setSheet("")} size="sm" title="Labels" description={`For ${n}.`}
          footer={<div className="flex justify-end gap-2"><button type="button" className="btn btn-secondary" onClick={() => setSheet("")}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={busy || (!add.length && !rem.length)} onClick={() => {
              onApply({ ...(add.length ? { add_labels: add } : {}), ...(rem.length ? { remove_labels: rem } : {}) }, `Updated labels on ${n}.`);
              setAdd([]); setRem([]); setSheet("");
            }}>Apply</button></div>}>
          <div className="space-y-4">
            <LabelPicker label="Add labels" value={add} onChange={setAdd} all={labels} />
            <LabelPicker label="Remove labels" value={rem} onChange={setRem} all={labels} placeholder="Pick a label to remove" />
          </div>
        </Sheet>
      )}
    </>
  );
}
