"use client";
// The per-card detail fields, shared by the add-card flow (step 2) and the card Settings tab.
import type { CardStatus, HolderType, UserCard } from "@/lib/wallet-types";
import ScanFill from "@/components/ai/ScanFill";
import type { ScanAccount } from "@/lib/ai/scan";
import HolderTypePicker from "./HolderTypePicker";
import { MONTHS, todayISO, usd } from "./wallet-utils";

export type CardForm = {
  nickname: string;
  last4: string;
  holder_type: HolderType;
  primary_holder: string;
  fee_override: string; // "" = use the catalog fee
  fee_month: string;
  opened_on: string;
  credit_limit: string;
  statement_day: string;
  due_day: string;
  balance: string;
  balance_as_of: string;
  apr: string;
  status: CardStatus;
  notes: string;
};

export const EMPTY_CARD_FORM: CardForm = {
  nickname: "", last4: "", holder_type: "primary", primary_holder: "", fee_override: "", fee_month: "",
  opened_on: "", credit_limit: "", statement_day: "", due_day: "", balance: "", balance_as_of: "", apr: "", status: "active", notes: "",
};

const s = (n: number | null) => (n === null || n === undefined ? "" : String(n));

export function cardToForm(c: UserCard): CardForm {
  return {
    nickname: c.nickname, last4: c.last4, holder_type: c.holder_type, primary_holder: c.primary_holder,
    fee_override: s(c.annual_fee_override), fee_month: s(c.fee_month), opened_on: c.opened_on,
    credit_limit: s(c.credit_limit), statement_day: s(c.statement_day), due_day: s(c.due_day),
    balance: s(c.balance), balance_as_of: c.balance_as_of, apr: s(c.apr), status: c.status, notes: c.notes,
  };
}

/** "" -> null, number -> number, garbage -> NaN */
export function numOrNull(v: string): number | null {
  const t = v.trim().replace(/^\$/, "").replace(/,/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const isDay = (v: string) => {
  const n = numOrNull(v);
  return n === null || (Number.isInteger(n) && n >= 1 && n <= 31);
};

export function validateCardForm(f: CardForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (f.last4 && !/^\d{4}$/.test(f.last4)) e.last4 = "Enter exactly the last 4 digits, or leave it empty.";
  const fee = numOrNull(f.fee_override);
  if (fee !== null && (Number.isNaN(fee) || fee < 0)) e.fee_override = "Enter a fee of $0 or more.";
  const lim = numOrNull(f.credit_limit);
  if (lim !== null && (Number.isNaN(lim) || lim < 0)) e.credit_limit = "Enter a limit of $0 or more.";
  const bal = numOrNull(f.balance);
  if (bal !== null && Number.isNaN(bal)) e.balance = "Enter a number.";
  const apr = numOrNull(f.apr);
  if (apr !== null && (Number.isNaN(apr) || apr < 0 || apr > 100)) e.apr = "Enter an APR from 0 to 100.";
  if (!isDay(f.statement_day)) e.statement_day = "Day of month, 1 to 31.";
  if (!isDay(f.due_day)) e.due_day = "Day of month, 1 to 31.";
  if (f.holder_type !== "primary" && f.primary_holder.length > 80) e.primary_holder = "Keep it under 80 characters.";
  if (f.nickname.length > 60) e.nickname = "Keep it under 60 characters.";
  return e;
}

/**
 * Request body for POST (create: blanks are omitted) or PATCH (edit: blanks clear the field).
 * Assumes numeric columns accept null in PATCH.
 */
export function formToPayload(f: CardForm, mode: "create" | "edit"): Record<string, unknown> {
  const edit = mode === "edit";
  const out: Record<string, unknown> = {
    nickname: f.nickname.trim(),
    last4: f.last4,
    holder_type: f.holder_type,
    primary_holder: f.holder_type === "primary" ? "" : f.primary_holder.trim(),
    opened_on: f.opened_on,
    balance_as_of: f.balance_as_of,
    notes: f.notes.trim(),
    status: f.status,
  };
  const nums: [string, string][] = [
    ["annual_fee_override", f.fee_override], ["fee_month", f.fee_month], ["credit_limit", f.credit_limit],
    ["statement_day", f.statement_day], ["due_day", f.due_day], ["balance", f.balance], ["apr", f.apr],
  ];
  for (const [k, v] of nums) {
    const n = numOrNull(v);
    if (n !== null) out[k] = n;
    else if (edit) out[k] = null;
  }
  if (!edit) {
    for (const k of ["nickname", "last4", "primary_holder", "opened_on", "balance_as_of", "notes"]) {
      if (out[k] === "") delete out[k];
    }
    if (out.status === "active") delete out.status;
  }
  return out;
}

export function Field({
  label, error, hint, children,
}: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="field-label">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[11.5px] leading-snug text-ink-mute">{hint}</span>}
      {error && <span role="alert" className="mt-1 block text-[12px] font-medium text-red-700">{error}</span>}
    </label>
  );
}

export default function CardDetailsForm({
  form, onChange, errors, mode, catalogFee,
}: {
  form: CardForm;
  onChange: (next: CardForm) => void;
  errors: Record<string, string>;
  mode: "create" | "edit";
  /** listed annual fee of the catalog card (or the custom card), used in hints */
  catalogFee?: number;
}) {
  const set = <K extends keyof CardForm>(k: K, v: CardForm[K]) => onChange({ ...form, [k]: v });
  const notPrimary = form.holder_type !== "primary";

  // values read from a page or screenshot; only fields that were seen are changed
  function fill(a: ScanAccount) {
    const next = { ...form };
    const put = (k: "credit_limit" | "apr" | "due_day" | "statement_day" | "fee_override", v: number | null) => { if (v !== null) next[k] = String(v); };
    if (a.last4) next.last4 = a.last4;
    put("credit_limit", a.credit_limit);
    put("apr", a.apr);
    put("due_day", a.due_day);
    put("statement_day", a.statement_date ? Number(a.statement_date.slice(8, 10)) : null);
    put("fee_override", a.annual_fee !== null && a.annual_fee !== catalogFee ? a.annual_fee : null);
    if (a.balance !== null) {
      next.balance = String(a.balance);
      next.balance_as_of = a.balance_as_of || todayISO();
    }
    const facts = [a.available_credit !== null ? `available credit $${a.available_credit}` : "", a.rewards_balance !== null ? `rewards balance ${a.rewards_balance}` : "", a.autopay ? `autopay ${a.autopay}` : ""].filter(Boolean);
    if (facts.length) next.notes = [...next.notes.split("\n").filter((l) => l && !l.startsWith("Scanned ")), `Scanned ${todayISO()}: ${facts.join("; ")}`].join("\n").slice(0, 1000);
    onChange(next);
  }

  function setHolder(h: HolderType) {
    // moving to a non-primary role: default the fee to $0 (the common case), still editable
    const fee = h !== "primary" && form.holder_type === "primary" && form.fee_override === "" ? "0" : form.fee_override;
    onChange({ ...form, holder_type: h, fee_override: fee });
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <ScanFill type="card" last4={form.last4} onFill={fill} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        <Field label="Nickname (optional)" error={errors.nickname}>
          <input className="input" value={form.nickname} maxLength={60} onChange={(e) => set("nickname", e.target.value)} placeholder="e.g. Everyday card" autoComplete="off" />
        </Field>
        <Field label="Last 4 digits (optional)" error={errors.last4}>
          <input
            className="input tnum"
            value={form.last4}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            autoComplete="off"
            placeholder="1234"
            onChange={(e) => set("last4", e.target.value.replace(/\D/g, "").slice(0, 4))}
          />
        </Field>
      </div>
      <p className="notice notice-info text-[13px]">Never enter your full card number, CVV or PIN. Only the last 4 digits are stored, to tell similar cards apart.</p>

      <HolderTypePicker value={form.holder_type} onChange={setHolder} />

      {notPrimary && (
        <Field label="Primary holder name" error={errors.primary_holder} hint="Who owns the account (optional).">
          <input className="input" value={form.primary_holder} maxLength={80} onChange={(e) => set("primary_holder", e.target.value)} autoComplete="off" />
        </Field>
      )}

      <div>
        <Field
          label={notPrimary ? "Fee charged to me (per year)" : "Annual fee override (optional)"}
          error={errors.fee_override}
          hint={
            notPrimary
              ? `The fee you actually pay. $0 is common for an authorized user.${catalogFee !== undefined ? ` Listed fee: ${usd(catalogFee)}.` : ""}`
              : `Leave empty to use the listed fee${catalogFee !== undefined ? ` (${usd(catalogFee)})` : ""}. Fill in only if you pay a different amount.`
          }
        >
          <input
            className="input tnum"
            inputMode="decimal"
            value={form.fee_override}
            onChange={(e) => set("fee_override", e.target.value)}
            placeholder={catalogFee !== undefined ? String(catalogFee) : "0"}
            autoComplete="off"
          />
        </Field>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="chip" aria-pressed={form.fee_override.trim() === "0"} onClick={() => set("fee_override", "0")}>$0 fee</button>
          {form.fee_override !== "" && (
            <button type="button" className="chip" onClick={() => set("fee_override", "")}>Use listed fee</button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Annual fee month">
          <select className="input" value={form.fee_month} onChange={(e) => set("fee_month", e.target.value)}>
            <option value="">Not set</option>
            {MONTHS.map((m, i) => (<option key={m} value={i + 1}>{m}</option>))}
          </select>
        </Field>
        <Field label="Opened on">
          <input type="date" className="input" value={form.opened_on} max={todayISO()} onChange={(e) => set("opened_on", e.target.value)} />
        </Field>
        <Field label="Credit limit" error={errors.credit_limit}>
          <input className="input tnum" inputMode="decimal" value={form.credit_limit} onChange={(e) => set("credit_limit", e.target.value)} placeholder="$" autoComplete="off" />
        </Field>
        <Field label="Current balance" error={errors.balance}>
          <input
            className="input tnum"
            inputMode="decimal"
            value={form.balance}
            onChange={(e) => onChange({ ...form, balance: e.target.value, balance_as_of: e.target.value.trim() ? todayISO() : "" })}
            placeholder="$"
            autoComplete="off"
          />
        </Field>
        <Field label="Purchase APR (%)" error={errors.apr}>
          <input className="input tnum" inputMode="decimal" value={form.apr} onChange={(e) => set("apr", e.target.value)} placeholder="%" autoComplete="off" />
        </Field>
        <Field label="Statement day" error={errors.statement_day} hint="Day of month">
          <input className="input tnum" inputMode="numeric" value={form.statement_day} onChange={(e) => set("statement_day", e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="1-31" autoComplete="off" />
        </Field>
        <Field label="Payment due day" error={errors.due_day} hint="Day of month">
          <input className="input tnum" inputMode="numeric" value={form.due_day} onChange={(e) => set("due_day", e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="1-31" autoComplete="off" />
        </Field>
        {form.balance.trim() !== "" && (
          <Field label="Balance as of">
            <input type="date" className="input" value={form.balance_as_of} max={todayISO()} onChange={(e) => set("balance_as_of", e.target.value)} />
          </Field>
        )}
        {mode === "edit" && (
          <Field label="Status">
            <select className="input" value={form.status} onChange={(e) => set("status", e.target.value as CardStatus)}>
              <option value="active">Active</option>
              <option value="frozen">Frozen</option>
              <option value="closed">Closed</option>
            </select>
          </Field>
        )}
      </div>

      <Field label="Notes (optional)">
        <textarea className="input" rows={3} value={form.notes} maxLength={1000} onChange={(e) => set("notes", e.target.value)} placeholder="Anything worth remembering about this card" />
      </Field>
    </div>
  );
}
