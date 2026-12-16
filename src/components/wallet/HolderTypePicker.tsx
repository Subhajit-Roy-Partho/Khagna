"use client";
import { HOLDER_TYPES, type HolderType } from "@/lib/wallet-types";

/** Radio cards for the holder type, with the help text from HOLDER_TYPES. */
export default function HolderTypePicker({
  value,
  onChange,
  name = "holder_type",
}: {
  value: HolderType;
  onChange: (v: HolderType) => void;
  name?: string;
}) {
  return (
    <fieldset>
      <legend className="field-label">Your role on this card</legend>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2">
        {HOLDER_TYPES.map((h) => (
          <label
            key={h.id}
            className="flex min-h-[56px] cursor-pointer items-start gap-3 rounded-xl border border-line-strong bg-white px-3 py-2.5 transition has-[:checked]:border-brand has-[:checked]:bg-brand-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand"
          >
            <input
              type="radio"
              name={name}
              value={h.id}
              checked={value === h.id}
              onChange={() => onChange(h.id)}
              className="mt-1 h-4 w-4 shrink-0 accent-emerald-600"
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">{h.label}</span>
              <span className="block text-[12.5px] leading-snug text-ink-mute">{h.help}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
