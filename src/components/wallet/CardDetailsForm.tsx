"use client";
// The per-card detail fields, shared by the add-card flow (step 2) and the card Settings tab.
import type { CardStatus, HolderType, UserCard } from "@/lib/wallet-types";
import { AUTOPAY_LABELS, AUTOPAY_MODES, CARD_KINDS, CARD_KIND_LABELS, MOBILE_WALLETS, MOBILE_WALLET_LABELS, drawsOwnFunds, type AutopayMode, type CardKind } from "@/lib/card-fields";
import { isRealDate } from "@/lib/deadlines";
import HolderTypePicker from "./HolderTypePicker";
import { MONTHS, todayISO, usd } from "./wallet-utils";

export type CardForm = {
  card_kind: CardKind;
  nickname: string;
  last4: string;
  is_business: boolean;
  virtual_card: boolean;
  mobile_wallets: string[]; // ids from MOBILE_WALLETS
  holder_type: HolderType;
  primary_holder: string;
  fee_override: string; // "" = use the catalog fee
  fee_month: string;
  annual_fee_day: string; // "" = month only
  opened_on: string;
  closed_on: string;
  credit_limit: string;
  statement_day: string;
  due_day: string;
  balance: string;
  balance_as_of: string;
  apr: string;
  promo_apr: string;
  promo_apr_ends: string;
  autopay: AutopayMode;
  foreign_fee_pct: string;
  status: CardStatus;
  notes: string;
};

export const EMPTY_CARD_FORM: CardForm = {
  card_kind: "credit", nickname: "", last4: "", is_business: false, virtual_card: false, mobile_wallets: [],
  holder_type: "primary", primary_holder: "", fee_override: "", fee_month: "", annual_fee_day: "", opened_on: "", closed_on: "",
  credit_limit: "", statement_day: "", due_day: "", balance: "", balance_as_of: "", apr: "", promo_apr: "", promo_apr_ends: "",
  autopay: "none", foreign_fee_pct: "", status: "active", notes: "",
};

const s = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

export function cardToForm(c: UserCard): CardForm {
  return {
    card_kind: c.card_kind ?? "credit", nickname: c.nickname, last4: c.last4, is_business: c.is_business === 1, virtual_card: c.virtual_card === 1,
    mobile_wallets: c.mobile_wallets ? c.mobile_wallets.split(",") : [], holder_type: c.holder_type, primary_holder: c.primary_holder,
    fee_override: s(c.annual_fee_override), fee_month: s(c.fee_month), annual_fee_day: s(c.annual_fee_day), opened_on: c.opened_on, closed_on: c.closed_on ?? "",
    credit_limit: s(c.credit_limit), statement_day: s(c.statement_day), due_day: s(c.due_day),
    balance: s(c.balance), balance_as_of: c.balance_as_of, apr: s(c.apr), promo_apr: s(c.promo_apr), promo_apr_ends: c.promo_apr_ends ?? "",
    autopay: c.autopay ?? "none", foreign_fee_pct: s(c.foreign_fee_pct), status: c.status, notes: c.notes,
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

/** A percentage field: empty is fine, otherwise 0 to max. */
const isRate = (v: string, max: number) => {
  const n = numOrNull(v);
  return n === null || (!Number.isNaN(n) && n >= 0 && n <= max);
};

export function validateCardForm(f: CardForm): Record<string, string> {
  const e: Record<string, string> = {};
  const own = drawsOwnFunds(f.card_kind); // debit and prepaid: the credit fields are hidden, so they are not checked
  if (f.last4 && !/^\d{4}$/.test(f.last4)) e.last4 = "Enter exactly the last 4 digits, or leave it empty.";
  const fee = numOrNull(f.fee_override);
  if (fee !== null && (Number.isNaN(fee) || fee < 0)) e.fee_override = "Enter a fee of $0 or more.";
  if (!isDay(f.annual_fee_day)) e.annual_fee_day = "Day of month, 1 to 31.";
  const lim = numOrNull(f.credit_limit);
  if (!own && lim !== null && (Number.isNaN(lim) || lim < 0)) e.credit_limit = "Enter a limit of $0 or more.";
  const bal = numOrNull(f.balance);
  if (bal !== null && Number.isNaN(bal)) e.balance = "Enter a number.";
  if (!own && !isDay(f.statement_day)) e.statement_day = "Day of month, 1 to 31.";
  if (!own && !isDay(f.due_day)) e.due_day = "Day of month, 1 to 31.";
  if (!own && !isRate(f.apr, 100)) e.apr = "Enter a rate from 0 to 100.";
  if (!own && !isRate(f.promo_apr, 100)) e.promo_apr = "Enter a rate from 0 to 100.";
  if (!own && f.promo_apr_ends && !isRealDate(f.promo_apr_ends)) e.promo_apr_ends = "Enter a real date.";
  if (!isRate(f.foreign_fee_pct, 10)) e.foreign_fee_pct = "Enter a fee from 0 to 10%.";
  if (f.closed_on && !isRealDate(f.closed_on)) e.closed_on = "Enter a real date.";
  else if (f.closed_on && f.opened_on && f.closed_on < f.opened_on) e.closed_on = "Closed on cannot be before Opened on.";
  if (f.holder_type !== "primary" && f.primary_holder.length > 80) e.primary_holder = "Keep it under 80 characters.";
  if (f.nickname.length > 60) e.nickname = "Keep it under 60 characters.";
  return e;
}

/**
 * Request body for POST (create: blanks are omitted) or PATCH (edit: blanks clear the field).
 * Assumes numeric columns accept null in PATCH. Fields hidden for debit and prepaid cards are not sent,
 * so whatever was stored for them stays as it is.
 */
export function formToPayload(f: CardForm, mode: "create" | "edit"): Record<string, unknown> {
  const edit = mode === "edit";
  const own = drawsOwnFunds(f.card_kind);
  const out: Record<string, unknown> = {
    card_kind: f.card_kind,
    nickname: f.nickname.trim(),
    last4: f.last4,
    is_business: f.is_business ? 1 : 0,
    virtual_card: f.virtual_card ? 1 : 0,
    mobile_wallets: MOBILE_WALLETS.filter((w) => f.mobile_wallets.includes(w)).join(","),
    holder_type: f.holder_type,
    primary_holder: f.holder_type === "primary" ? "" : f.primary_holder.trim(),
    opened_on: f.opened_on,
    closed_on: f.closed_on,
    balance_as_of: f.balance_as_of,
    notes: f.notes.trim(),
    status: f.status,
  };
  const nums: [string, string][] = [
    ["annual_fee_override", f.fee_override], ["fee_month", f.fee_month], ["annual_fee_day", f.annual_fee_day],
    ["balance", f.balance], ["foreign_fee_pct", f.foreign_fee_pct],
  ];
  if (!own) {
    nums.push(["credit_limit", f.credit_limit], ["statement_day", f.statement_day], ["due_day", f.due_day], ["apr", f.apr], ["promo_apr", f.promo_apr]);
    out.promo_apr_ends = f.promo_apr_ends;
    out.autopay = f.autopay;
  }
  for (const [k, v] of nums) {
    const n = numOrNull(v);
    if (n !== null) out[k] = n;
    else if (edit) out[k] = null;
  }
  if (!edit) {
    for (const k of ["nickname", "last4", "primary_holder", "opened_on", "closed_on", "balance_as_of", "notes", "mobile_wallets"]) {
      if (out[k] === "") delete out[k];
    }
    if (out.status === "active") delete out.status;
    if (out.card_kind === "credit") delete out.card_kind;
    if (out.autopay === "none") delete out.autopay;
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

const CHECK = "flex min-h-[44px] items-center gap-2 text-sm text-ink";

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
  const own = drawsOwnFunds(form.card_kind);

  function setHolder(h: HolderType) {
    // moving to a non-primary role: default the fee to $0 (the common case), still editable
    const fee = h !== "primary" && form.holder_type === "primary" && form.fee_override === "" ? "0" : form.fee_override;
    onChange({ ...form, holder_type: h, fee_override: fee });
  }

  function toggleWallet(id: string) {
    const on = form.mobile_wallets.includes(id);
    set("mobile_wallets", MOBILE_WALLETS.filter((w) => (w === id ? !on : form.mobile_wallets.includes(w))));
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Field label="Card type" error={errors.card_kind} hint={own ? "Spends your own money: no statement, due date, limit or APR." : undefined}>
        <select className="input" value={form.card_kind} onChange={(e) => set("card_kind", e.target.value as CardKind)}>
          {CARD_KINDS.map((k) => (<option key={k} value={k}>{CARD_KIND_LABELS[k]}</option>))}
        </select>
      </Field>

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

      <div className="grid grid-cols-[minmax(0,1fr)] gap-1 sm:grid-cols-2">
        <label className={CHECK}>
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={form.is_business} onChange={(e) => set("is_business", e.target.checked)} />
          Business card
        </label>
        <label className={CHECK}>
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={form.virtual_card} onChange={(e) => set("virtual_card", e.target.checked)} />
          Virtual card number
        </label>
      </div>

      <div className="grid gap-2">
        <span className="field-label">Added to a mobile wallet</span>
        <div className="flex flex-wrap gap-2">
          {MOBILE_WALLETS.map((w) => (
            <button key={w} type="button" className="chip" aria-pressed={form.mobile_wallets.includes(w)} onClick={() => toggleWallet(w)}>
              {MOBILE_WALLET_LABELS[w]}
            </button>
          ))}
        </div>
      </div>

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
        <Field label="Annual fee day" error={errors.annual_fee_day} hint="Optional. Leave empty if you do not know the day.">
          <input className="input tnum" inputMode="numeric" value={form.annual_fee_day} onChange={(e) => set("annual_fee_day", e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="1-31" autoComplete="off" />
        </Field>
        <Field label="Opened on">
          <input type="date" className="input" value={form.opened_on} max={todayISO()} onChange={(e) => set("opened_on", e.target.value)} />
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
        {!own && (
          <Field label="Credit limit" error={errors.credit_limit} hint={form.card_kind === "charge" ? "Charge cards have no preset limit: leave empty." : undefined}>
            <input className="input tnum" inputMode="decimal" value={form.credit_limit} onChange={(e) => set("credit_limit", e.target.value)} placeholder="$" autoComplete="off" />
          </Field>
        )}
        {!own && (
          <Field label="Statement day" error={errors.statement_day} hint="Day of month">
            <input className="input tnum" inputMode="numeric" value={form.statement_day} onChange={(e) => set("statement_day", e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="1-31" autoComplete="off" />
          </Field>
        )}
        {!own && (
          <Field label="Payment due day" error={errors.due_day} hint="Day of month">
            <input className="input tnum" inputMode="numeric" value={form.due_day} onChange={(e) => set("due_day", e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="1-31" autoComplete="off" />
          </Field>
        )}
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
        <Field label="Closed on" error={errors.closed_on} hint="Optional. Not before the opened date.">
          <input type="date" className="input" value={form.closed_on} max={todayISO()} onChange={(e) => set("closed_on", e.target.value)} />
        </Field>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        {!own && (
          <Field label="Purchase APR (%)" error={errors.apr} hint="Optional. Your regular rate.">
            <input className="input tnum" inputMode="decimal" value={form.apr} onChange={(e) => set("apr", e.target.value)} placeholder="e.g. 24.99" autoComplete="off" />
          </Field>
        )}
        {!own && (
          <Field label="0% / promo APR (%)" error={errors.promo_apr} hint="Optional. Leave empty if there is no promo rate.">
            <input className="input tnum" inputMode="decimal" value={form.promo_apr} onChange={(e) => set("promo_apr", e.target.value)} placeholder="e.g. 0" autoComplete="off" />
          </Field>
        )}
        {!own && form.promo_apr.trim() !== "" && (
          <Field label="Promo APR ends" error={errors.promo_apr_ends} hint="You get a reminder before this date.">
            <input type="date" className="input" value={form.promo_apr_ends} onChange={(e) => set("promo_apr_ends", e.target.value)} />
          </Field>
        )}
        {!own && (
          <Field label="Autopay">
            <select className="input" value={form.autopay} onChange={(e) => set("autopay", e.target.value as AutopayMode)}>
              {AUTOPAY_MODES.map((m) => (<option key={m} value={m}>{AUTOPAY_LABELS[m]}</option>))}
            </select>
          </Field>
        )}
        <Field label="Foreign transaction fee (%)" error={errors.foreign_fee_pct} hint="Optional. Usually 0 to 3%.">
          <input className="input tnum" inputMode="decimal" value={form.foreign_fee_pct} onChange={(e) => set("foreign_fee_pct", e.target.value)} placeholder="e.g. 3" autoComplete="off" />
        </Field>
      </div>

      <Field label="Notes (optional)">
        <textarea className="input" rows={3} value={form.notes} maxLength={1000} onChange={(e) => set("notes", e.target.value)} placeholder="Anything worth remembering about this card" />
      </Field>
    </div>
  );
}
