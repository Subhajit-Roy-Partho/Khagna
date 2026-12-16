"use client";
import { memo, useMemo } from "react";
import { Ban, Check } from "lucide-react";
import type { TxRow } from "./types";
import { catLabel, dayLabel, isOn, money } from "./format";
import { LabelDot } from "./LabelPicker";

const Row = memo(function Row({ t, selecting, selected, onOpen, onToggle }: {
  t: TxRow; selecting: boolean; selected: boolean; onOpen: (t: TxRow) => void; onToggle: (id: number) => void;
}) {
  const ex = isOn(t.excluded);
  const needs = t.category === "other" && !isOn(t.reviewed);
  return (
    <li>
      <button
        type="button"
        className={`flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 focus-visible:bg-slate-50 ${selected ? "bg-brand-soft hover:bg-brand-soft" : ""}`}
        aria-pressed={selecting ? selected : undefined}
        aria-label={selecting ? `${selected ? "Deselect" : "Select"} ${t.merchant}, ${money(t.amount)}` : `Edit ${t.merchant}, ${money(t.amount)}`}
        onClick={() => (selecting ? onToggle(t.id) : onOpen(t))}
      >
        {selecting && (
          <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 ${selected ? "border-brand bg-brand text-white" : "border-line-strong bg-white"}`}>
            {selected && <Check size={14} strokeWidth={3} />}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-medium ${ex ? "text-ink-mute line-through decoration-1" : ""}`}>{t.merchant}</span>
          <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-mute">
            <span className={`badge ${needs ? "badge-amber" : ""}`}>{catLabel(t.category)}{needs ? " - review" : ""}</span>
            {ex && <span className="badge badge-red"><Ban size={10} aria-hidden /> Excluded</span>}
            {t.labels.map((l) => (
              <span key={l.id} className="inline-flex max-w-[8rem] items-center gap-1 rounded-full border border-line px-2 py-px text-[11px] font-medium text-ink-soft">
                <LabelDot label={l} /><span className="truncate">{l.name}</span>
              </span>
            ))}
            <span className="max-w-[9rem] truncate">{t.card_name}</span>
            {t.note && <span className="max-w-[10rem] truncate italic">{t.note}</span>}
          </span>
        </span>
        <span className={`tnum shrink-0 whitespace-nowrap font-medium ${t.amount < 0 ? "text-brand-strong" : "text-ink"} ${ex ? "opacity-60" : ""}`}>{money(t.amount)}</span>
      </button>
    </li>
  );
});

type Group = { day: string; rows: TxRow[]; sum: number };

export default function TxnList({ rows, selecting, selected, onOpen, onToggle }: {
  rows: TxRow[]; selecting: boolean; selected: Set<number>; onOpen: (t: TxRow) => void; onToggle: (id: number) => void;
}) {
  const groups = useMemo(() => {
    const out: Group[] = [];
    for (const t of rows) {
      const last = out[out.length - 1];
      if (last && last.day === t.posted_on) { last.rows.push(t); if (!isOn(t.excluded)) last.sum += t.amount; }
      else out.push({ day: t.posted_on, rows: [t], sum: isOn(t.excluded) ? 0 : t.amount });
    }
    return out;
  }, [rows]);

  return (
    <div className="surface overflow-hidden">
      {groups.map((g) => (
        // content-visibility keeps long lists cheap: off-screen days are not laid out or painted
        <section key={g.day} aria-label={dayLabel(g.day)} className="border-b border-line last:border-b-0" style={{ contentVisibility: "auto", containIntrinsicSize: `auto ${44 + g.rows.length * 58}px` }}>
          <div className="flex items-center justify-between bg-canvas px-4 py-2">
            <h3 className="eyebrow">{dayLabel(g.day)}</h3>
            <span className="tnum text-xs text-ink-mute">{money(g.sum)}</span>
          </div>
          <ul className="divide-y divide-line">
            {g.rows.map((t) => (
              <Row key={t.id} t={t} selecting={selecting} selected={selected.has(t.id)} onOpen={onOpen} onToggle={onToggle} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
