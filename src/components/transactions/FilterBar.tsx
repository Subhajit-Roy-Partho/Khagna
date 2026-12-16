"use client";
import { useEffect, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { CATEGORIES } from "@/lib/card-match";
import { EMPTY_FILTERS, RANGES, rangeDates } from "./format";
import type { CardLite, Filters, LabelInfo } from "./types";

/** Number of non-default filters inside the collapsible part (for the badge). */
function advancedCount(f: Filters): number {
  return [f.card, f.category, f.label, f.min, f.max].filter(Boolean).length + (f.review ? 1 : 0) + (f.excluded !== "0" ? 1 : 0);
}

export default function FilterBar({
  filters, onChange, cards, labels, showCard = true,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  cards: CardLite[];
  labels: { id: number; name: string }[] | LabelInfo[];
  showCard?: boolean;
}) {
  const [q, setQ] = useState(filters.q);
  const [more, setMore] = useState(() => advancedCount(filters) > 0);
  // debounce the search box into the filters
  useEffect(() => {
    if (q === filters.q) return;
    const t = setTimeout(() => onChange({ ...filters, q }), 300);
    return () => clearTimeout(t);
  }, [q, filters, onChange]);

  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const adv = advancedCount(filters);
  const dirty = adv > 0 || filters.q || filters.range !== EMPTY_FILTERS.range;

  return (
    <div className="surface surface-pad space-y-3 !p-3 sm:!p-4">
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-mute" aria-hidden />
        <input type="search" className="input !mt-0 !pl-9" placeholder="Search merchant or note" aria-label="Search merchant or note" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div role="group" aria-label="Date range" className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0">
        {RANGES.map((r) => (
          <button key={r.id} type="button" className="chip !px-3" aria-pressed={filters.range === r.id} onClick={() => set({ range: r.id, ...rangeDates(r.id) })}>{r.label}</button>
        ))}
        <button type="button" className="chip !px-3" aria-pressed={filters.range === "custom"} onClick={() => set({ range: "custom" })}>Custom</button>
      </div>

      {filters.range === "custom" && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="field-label" htmlFor="f-from">From</label>
            <input id="f-from" type="date" className="input" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} />
          </div>
          <div>
            <label className="field-label" htmlFor="f-to">To</label>
            <input id="f-to" type="date" className="input" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="chip !px-3" aria-pressed={filters.review} onClick={() => set({ review: !filters.review })}>Needs review</button>
        <button type="button" className="chip !px-3" aria-expanded={more} aria-controls="f-more" onClick={() => setMore(!more)}>
          More filters{adv > 0 ? ` (${adv})` : ""} <ChevronDown size={14} aria-hidden className={more ? "rotate-180" : ""} />
        </button>
        {dirty && (
          <button type="button" className="chip !border-transparent !px-3 text-ink-mute" onClick={() => { setQ(""); onChange({ ...EMPTY_FILTERS }); }}>
            <X size={14} aria-hidden /> Clear
          </button>
        )}
      </div>

      {more && (
        <div id="f-more" className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {showCard && (
            <div>
              <label className="field-label" htmlFor="f-card">Card</label>
              <select id="f-card" className="input" value={filters.card} onChange={(e) => set({ card: e.target.value })}>
                <option value="">All cards</option>
                {cards.map((c) => <option key={c.id} value={c.id}>{c.display_name}{c.last4 ? ` ${c.last4}` : ""}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="field-label" htmlFor="f-cat">Category</label>
            <select id="f-cat" className="input" value={filters.category} onChange={(e) => set({ category: e.target.value })}>
              <option value="">All categories</option>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="f-label">Label</label>
            <select id="f-label" className="input" value={filters.label} onChange={(e) => set({ label: e.target.value })}>
              <option value="">Any label</option>
              {labels.map((l) => <option key={l.id} value={String(l.id)}>{l.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="field-label" htmlFor="f-min">Min amount</label>
              <input id="f-min" type="number" inputMode="decimal" className="input" value={filters.min} placeholder="0" onChange={(e) => set({ min: e.target.value })} />
            </div>
            <div>
              <label className="field-label" htmlFor="f-max">Max amount</label>
              <input id="f-max" type="number" inputMode="decimal" className="input" value={filters.max} placeholder="any" onChange={(e) => set({ max: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="f-ex">Excluded rows</label>
            <select id="f-ex" className="input" value={filters.excluded} onChange={(e) => set({ excluded: e.target.value as Filters["excluded"] })}>
              <option value="0">Hide excluded</option>
              <option value="1">Only excluded</option>
              <option value="all">Show all</option>
            </select>
          </div>
        </div>
      )}
    </div>
  );
}
