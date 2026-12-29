"use client";
// A small config-driven add / edit dialog for the statement and bank-account forms.
import { useId, useState, type FormEvent, type ReactNode } from "react";
import Sheet from "@/components/wallet/Sheet";

export type FieldDef = {
  key: string;
  label: string;
  type?: "text" | "number" | "date" | "select" | "textarea";
  options?: readonly { id: string; label: string }[];
  required?: boolean;
  readOnly?: boolean;
  hint?: string;
  maxLength?: number;
  /** takes the whole row */
  wide?: boolean;
};

export type Values = Record<string, string>;

export const toValues = (fields: FieldDef[], source?: object | null, defaults: Values = {}): Values =>
  Object.fromEntries(fields.map((f) => {
    const v = (source as Record<string, unknown> | null | undefined)?.[f.key];
    return [f.key, v === null || v === undefined ? defaults[f.key] ?? "" : String(v)];
  }));

const toNumber = (v: string) => Number(v.trim().replace(/[$,%\s]/g, ""));

/** Request body: numbers parsed; blanks are omitted when creating, sent as null / "" when editing (so they clear). */
export function toPayload(fields: FieldDef[], values: Values, edit: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = (values[f.key] ?? "").trim();
    if (!v) {
      if (edit) out[f.key] = f.type === "number" ? null : "";
    } else out[f.key] = f.type === "number" ? toNumber(v) : v;
  }
  return out;
}

export default function FormSheet({
  title, description, fields, initial, submitLabel = "Save", onSubmit, onClose, extra,
}: {
  title: string;
  description?: string;
  fields: FieldDef[];
  initial: Values;
  submitLabel?: string;
  /** resolve with "" on success, or the error to show */
  onSubmit: (values: Values) => Promise<string>;
  onClose: () => void;
  /** shown above the fields, e.g. "Scan to fill"; it may set values */
  extra?: (values: Values, fill: (v: Values) => void) => ReactNode;
}) {
  const formId = useId();
  const [values, setValues] = useState<Values>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);

  const problem = (f: FieldDef): string => {
    const v = (values[f.key] ?? "").trim();
    if (!v) return f.required ? "Required." : "";
    return f.type === "number" && !Number.isFinite(toNumber(v)) ? "Enter a number." : "";
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (busy || fields.some(problem)) return;
    setBusy(true);
    setError("");
    const err = await onSubmit(values);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      description={description}
      dismissible={!busy}
      footer={
        <div className="flex gap-2 sm:justify-end">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className="btn btn-primary flex-1 sm:flex-none" disabled={busy}>{busy ? "Saving…" : submitLabel}</button>
        </div>
      }
    >
      {extra && <div className="mb-3">{extra(values, (v) => setValues((s) => ({ ...s, ...v })))}</div>}
      <form id={formId} onSubmit={submit} noValidate className="grid grid-cols-2 gap-3">
        {fields.map((f) => {
          const err = tried ? problem(f) : "";
          const set = (v: string) => setValues((s) => ({ ...s, [f.key]: v }));
          const common = { className: "input", value: values[f.key] ?? "", "aria-invalid": !!err };
          return (
            <label key={f.key} className={`block min-w-0 ${f.wide || f.type === "textarea" ? "col-span-2" : "col-span-2 sm:col-span-1"}`}>
              <span className="field-label">{f.label}{f.required ? " *" : ""}</span>
              {f.type === "select" ? (
                <select {...common} disabled={f.readOnly} onChange={(e) => set(e.target.value)}>
                  {f.options?.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              ) : f.type === "textarea" ? (
                <textarea {...common} rows={3} maxLength={f.maxLength ?? 1000} onChange={(e) => set(e.target.value)} />
              ) : (
                <input
                  {...common}
                  type={f.type === "date" ? "date" : "text"}
                  inputMode={f.type === "number" ? "decimal" : undefined}
                  readOnly={f.readOnly}
                  maxLength={f.maxLength}
                  autoComplete="off"
                  onChange={(e) => set(e.target.value)}
                />
              )}
              {err ? <span role="alert" className="mt-1 block text-[11.5px] text-red-700">{err}</span>
                : f.hint ? <span className="mt-1 block text-[11.5px] leading-snug text-ink-mute">{f.hint}</span> : null}
            </label>
          );
        })}
        {error && <p role="alert" className="notice notice-error col-span-2">{error}</p>}
      </form>
    </Sheet>
  );
}
