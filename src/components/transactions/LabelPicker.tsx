"use client";
// Label chips with create-on-type. Value is a list of label NAMES (the API creates unknown names).
import { useId, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import type { LabelInfo } from "./types";
import { labelColor } from "./format";

export function LabelDot({ label }: { label: { id: number; color: string } }) {
  return <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: labelColor(label) }} />;
}

export default function LabelPicker({
  value, onChange, all, label = "Labels", max = 20, placeholder = "Add a label",
}: {
  value: string[];
  onChange: (v: string[]) => void;
  all: LabelInfo[];
  label?: string;
  max?: number;
  placeholder?: string;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const id = useId();
  const lower = useMemo(() => new Set(value.map((v) => v.toLowerCase())), [value]);
  const byName = useMemo(() => new Map(all.map((l) => [l.name.toLowerCase(), l])), [all]);
  const t = text.trim();
  const suggestions = all.filter((l) => !lower.has(l.name.toLowerCase()) && (!t || l.name.toLowerCase().includes(t.toLowerCase()))).slice(0, 8);
  const exact = t && (byName.has(t.toLowerCase()) || lower.has(t.toLowerCase()));

  function add(name: string) {
    const n = name.trim().slice(0, 40);
    if (!n || lower.has(n.toLowerCase()) || value.length >= max) return;
    const known = byName.get(n.toLowerCase());
    onChange([...value, known ? known.name : n]);
    setText("");
  }

  return (
    <div>
      <label className="field-label" htmlFor={`${id}-in`}>{label}</label>
      {value.length > 0 && (
        <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label={`Selected ${label.toLowerCase()}`}>
          {value.map((n) => {
            const l = byName.get(n.toLowerCase());
            return (
              <li key={n} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-white py-0.5 pr-0.5 pl-2.5 text-[13px] font-medium text-ink">
                {l ? <LabelDot label={l} /> : <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-ink-mute" />}
                <span className="max-w-[10rem] truncate">{n}</span>
                <button type="button" aria-label={`Remove label ${n}`} className="grid h-8 w-8 place-items-center rounded-full text-ink-mute hover:bg-slate-100 hover:text-ink" onClick={() => onChange(value.filter((x) => x !== n))}>
                  <X size={14} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="relative">
        <input
          id={`${id}-in`}
          className="input w-full"
          value={text}
          maxLength={40}
          autoComplete="off"
          placeholder={value.length >= max ? "Label limit reached" : placeholder}
          disabled={value.length >= max}
          role="combobox"
          aria-expanded={open && (suggestions.length > 0 || Boolean(t && !exact))}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              if (t) add(t);
            } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
          }}
        />
        {open && (suggestions.length > 0 || (t && !exact)) && (
          <ul id={`${id}-list`} role="listbox" aria-label="Label suggestions" className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-line-strong bg-white shadow-md">
            {suggestions.map((l) => (
              <li key={l.id} role="option" aria-selected={false}>
                <button type="button" className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm hover:bg-slate-50" onMouseDown={(e) => e.preventDefault()} onClick={() => add(l.name)}>
                  <LabelDot label={l} /> <span className="truncate">{l.name}</span>
                  <span className="tnum ml-auto text-xs text-ink-mute">{l.usage}</span>
                </button>
              </li>
            ))}
            {t && !exact && (
              <li role="option" aria-selected={false}>
                <button type="button" className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm font-medium text-brand-strong hover:bg-brand-soft" onMouseDown={(e) => e.preventDefault()} onClick={() => add(t)}>
                  <Plus size={15} aria-hidden /> Create label &ldquo;{t}&rdquo;
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
