"use client";
// Form sheets for the investments screen. Each sheet is mounted only while open, so its state starts fresh.
// Submits go through useBusy: a second click while a request is in flight does nothing.
import { useState, type FormEvent, type ReactNode } from "react";
import Sheet from "@/components/wallet/Sheet";
import { api } from "@/components/wallet/wallet-utils";
import { FLOW_TYPES, FREQUENCIES, INVEST_KINDS, KIND_LABELS, type FlowType, type Frequency, type Holding, type InvestKind, type Plan } from "@/lib/investments";
import { FLOW_LABELS, FREQ_LABELS, localDate } from "./format";
import { useBusy } from "./hooks";

type Done = (message: string) => void;

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="mt-3 block first:mt-0">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-ink-mute">{hint}</span>}
    </label>
  );
}

/** Footer with Cancel and a submit button tied to the form by id, so the form can be submitted from the footer. */
function Footer({ formId, busy, label, onCancel }: { formId: string; busy: boolean; label: string; onCancel: () => void }) {
  return (
    <div className="flex gap-2 sm:justify-end">
      <button type="button" className="btn btn-secondary min-h-11 flex-1 sm:flex-none" onClick={onCancel} disabled={busy}>Cancel</button>
      <button type="submit" form={formId} className="btn btn-primary min-h-11 flex-1 sm:flex-none" disabled={busy}>
        {busy ? "Saving…" : label}
      </button>
    </div>
  );
}

function ErrorLine({ error }: { error: string }) {
  return error ? <p role="alert" className="notice notice-error mt-3">{error}</p> : null;
}

const cleanAmount = (s: string) => s.trim();

/** Add a holding (with optional value) or edit its name, type, account and symbol. */
export function HoldingSheet({ holding, onClose, onDone }: { holding: Holding | null; onClose: () => void; onDone: Done }) {
  const [name, setName] = useState(holding?.name ?? "");
  const [kind, setKind] = useState<InvestKind>(holding?.kind ?? "etf");
  const [account, setAccount] = useState(holding?.account ?? "");
  const [symbol, setSymbol] = useState(holding?.symbol ?? "");
  const [value, setValue] = useState("");
  const [asOf, setAsOf] = useState(localDate());
  const [error, setError] = useState("");
  const { isBusy, run } = useBusy();
  const busy = isBusy("save");
  const today = localDate();

  async function submit(e: FormEvent) {
    e.preventDefault();
    await run("save", async () => {
      const base = { name: name.trim(), kind, account: account.trim(), symbol: symbol.trim() };
      const r = holding
        ? await api(`/api/investments/${holding.id}`, { method: "PATCH", body: base })
        : await api("/api/investments", {
            method: "POST",
            body: cleanAmount(value) ? { ...base, value: cleanAmount(value), value_as_of: asOf } : base,
          });
      if (!r.ok) return setError(r.error);
      onDone(holding ? "Investment updated." : "Investment added. Record its transactions next.");
    });
  }

  return (
    <Sheet open onClose={onClose} title={holding ? "Edit investment" : "Add an investment"} dismissible={!busy}
      footer={<Footer formId="holding-form" busy={busy} label={holding ? "Save" : "Add investment"} onCancel={onClose} />}>
      <form id="holding-form" onSubmit={submit} noValidate>
        <Field label="Name">
          <input className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Brokerage index fund" autoComplete="off" />
        </Field>
        <Field label="Type">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as InvestKind)}>
            {INVEST_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </select>
        </Field>
        <Field label="Account (optional)">
          <input className="input" maxLength={60} value={account} onChange={(e) => setAccount(e.target.value)} placeholder="e.g. Roth IRA" autoComplete="off" />
        </Field>
        <Field label="Ticker or symbol (optional)">
          <input className="input" maxLength={20} value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="e.g. VTI" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        </Field>
        {!holding && (
          <>
            <Field label="Current value (optional)" hint="The amount you type in. It is not a market price; update it when you check.">
              <input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.00" />
            </Field>
            {cleanAmount(value) && (
              <Field label="Value as of">
                <input className="input" type="date" max={today} value={asOf} onChange={(e) => setAsOf(e.target.value)} />
              </Field>
            )}
          </>
        )}
        <ErrorLine error={error} />
      </form>
    </Sheet>
  );
}

/** Update the typed value of a holding. Leaving the amount blank clears it. */
export function ValueSheet({ holding, onClose, onDone }: { holding: Holding; onClose: () => void; onDone: Done }) {
  const [value, setValue] = useState(holding.value === null ? "" : String(holding.value));
  const [asOf, setAsOf] = useState(localDate());
  const [error, setError] = useState("");
  const { isBusy, run } = useBusy();
  const busy = isBusy("save");

  async function submit(e: FormEvent) {
    e.preventDefault();
    await run("save", async () => {
      const blank = !cleanAmount(value);
      const r = await api(`/api/investments/${holding.id}`, {
        method: "PATCH",
        body: blank ? { value: null } : { value: cleanAmount(value), value_as_of: asOf },
      });
      if (!r.ok) return setError(r.error);
      onDone(blank ? "Value cleared." : "Value updated.");
    });
  }

  return (
    <Sheet open onClose={onClose} title={`Value of ${holding.name}`} size="sm" dismissible={!busy}
      description="Type what the holding is worth now. Leave it blank to clear the value."
      footer={<Footer formId="value-form" busy={busy} label="Save value" onCancel={onClose} />}>
      <form id="value-form" onSubmit={submit} noValidate>
        <Field label="Value (USD)">
          <input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
        </Field>
        {cleanAmount(value) && (
          <Field label="Value as of">
            <input className="input" type="date" max={localDate()} value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          </Field>
        )}
        <ErrorLine error={error} />
      </form>
    </Sheet>
  );
}

/** Record money that moved: a buy, sell, dividend or fee. */
export function FlowSheet({ holding, onClose, onDone }: { holding: Holding; onClose: () => void; onDone: Done }) {
  const [type, setType] = useState<FlowType>("buy");
  const [date, setDate] = useState(localDate());
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const { isBusy, run } = useBusy();
  const busy = isBusy("save");

  async function submit(e: FormEvent) {
    e.preventDefault();
    await run("save", async () => {
      const r = await api<{ id: number }>(`/api/investments/${holding.id}/flows`, {
        method: "POST",
        body: { type, date, amount: cleanAmount(amount), note: note.trim() },
      });
      if (!r.ok) return setError(r.error);
      onDone(`${FLOW_LABELS[type]} recorded for ${holding.name}.`);
    });
  }

  return (
    <Sheet open onClose={onClose} title={`Add a transaction to ${holding.name}`} dismissible={!busy}
      description="Use Dividend for income you were paid, and record a reinvested dividend as both a dividend and a buy."
      footer={<Footer formId="flow-form" busy={busy} label="Record" onCancel={onClose} />}>
      <form id="flow-form" onSubmit={submit} noValidate>
        <Field label="Type">
          <select className="input" value={type} onChange={(e) => setType(e.target.value as FlowType)}>
            {FLOW_TYPES.map((t) => <option key={t} value={t}>{FLOW_LABELS[t]}</option>)}
          </select>
        </Field>
        <Field label="Date">
          <input className="input" type="date" required max={localDate()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Amount (USD)">
          <input className="input" type="number" inputMode="decimal" required min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        <Field label="Note (optional)">
          <input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
        </Field>
        <ErrorLine error={error} />
      </form>
    </Sheet>
  );
}

/** Add or edit a recurring plan. A plan only schedules money; you record each payment when it happens. */
export function PlanSheet({ holding, plan, onClose, onDone }: { holding: Holding; plan: Plan | null; onClose: () => void; onDone: Done }) {
  const [amount, setAmount] = useState(plan ? String(plan.amount) : "");
  const [frequency, setFrequency] = useState<Frequency>(plan?.frequency ?? "monthly");
  const [start, setStart] = useState(plan?.start_date ?? localDate());
  const [end, setEnd] = useState(plan?.end_date ?? "");
  const [error, setError] = useState("");
  const { isBusy, run } = useBusy();
  const busy = isBusy("save");

  async function submit(e: FormEvent) {
    e.preventDefault();
    await run("save", async () => {
      const body = { amount: cleanAmount(amount), frequency, start_date: start, end_date: end };
      const r = plan
        ? await api(`/api/investments/plans/${plan.id}`, { method: "PATCH", body })
        : await api(`/api/investments/${holding.id}/plans`, { method: "POST", body });
      if (!r.ok) return setError(r.error);
      onDone(plan ? "Recurring plan updated." : `Recurring plan added for ${holding.name}.`);
    });
  }

  return (
    <Sheet open onClose={onClose} title={plan ? "Edit recurring plan" : `Add a recurring plan to ${holding.name}`} dismissible={!busy}
      description="Scheduled dates show under Due to record once they pass, so you can record each payment."
      footer={<Footer formId="plan-form" busy={busy} label={plan ? "Save plan" : "Add plan"} onCancel={onClose} />}>
      <form id="plan-form" onSubmit={submit} noValidate>
        <Field label="Amount per payment (USD)">
          <input className="input" type="number" inputMode="decimal" required min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        <Field label="How often">
          <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
            {FREQUENCIES.map((f) => <option key={f} value={f}>{FREQ_LABELS[f]}</option>)}
          </select>
        </Field>
        <Field label="First payment date">
          <input className="input" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="Last payment date (optional)" hint="Leave blank to keep going until you pause or delete the plan.">
          <input className="input" type="date" min={start || undefined} value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
        <ErrorLine error={error} />
      </form>
    </Sheet>
  );
}
