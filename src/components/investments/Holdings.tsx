"use client";
// Holdings as cards: value, gain and return, with actions and an expandable history.
import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { KIND_LABELS, MIN_RETURN_DAYS, position, type Flow, type Holding, type Plan } from "@/lib/investments";
import { FLOW_LABELS, fmtDate, pct, signedUsd, usd } from "./format";

export type HoldingAction =
  | { kind: "value"; holding: Holding }
  | { kind: "flow"; holding: Holding }
  | { kind: "plan"; holding: Holding }
  | { kind: "edit"; holding: Holding }
  | { kind: "delete"; holding: Holding }
  | { kind: "deleteFlow"; holding: Holding; flow: Flow };

function Stat({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-ink-mute">{label}</dt>
      <dd className={`break-words font-medium tabular-nums text-ink ${tone}`}>{value}</dd>
    </div>
  );
}

export default function HoldingsList({ holdings, flows, plans, onAction }: {
  holdings: Holding[]; flows: Flow[]; plans: Plan[]; onAction: (a: HoldingAction) => void;
}) {
  if (holdings.length === 0) return null;
  return (
    <section aria-labelledby="inv-holdings" className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <h2 id="inv-holdings" className="section-title">Holdings</h2>
      {holdings.map((h) => (
        <HoldingCard key={h.id} h={h} flows={flows} runningPlans={plans.filter((p) => p.investment_id === h.id && p.active).length} onAction={onAction} />
      ))}
    </section>
  );
}

function HoldingCard({ h, flows, runningPlans, onAction }: {
  h: Holding; flows: Flow[]; runningPlans: number; onAction: (a: HoldingAction) => void;
}) {
  const [open, setOpen] = useState(false);
  const x = position(h, flows);
  const history = flows.filter((f) => f.investment_id === h.id);
  const meta = [KIND_LABELS[h.kind], h.account, h.symbol].filter(Boolean).join(" · ");
  const returnText = x.annualReturn !== null ? `${pct(x.annualReturn, true)} a year`
    : x.value === null ? "—" : `Needs ${MIN_RETURN_DAYS}+ days`;

  return (
    <article className="surface surface-pad min-w-0" aria-label={h.name}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold text-ink">{h.name}</h3>
          <p className="mt-0.5 break-words text-[13px] text-ink-mute">{meta}</p>
        </div>
        <div className="shrink-0 text-right">
          {x.value === null ? (
            <p className="text-sm text-ink-mute">No value yet</p>
          ) : (
            <>
              <p className="text-base font-semibold tabular-nums text-ink">{usd(x.value)}</p>
              <p className="mt-0.5 text-[12px] text-ink-mute">
                as of {fmtDate(h.value_as_of)}
                {x.estimated && <span className="badge badge-amber ml-1.5 align-middle" title="Buys or sells were added after this value date">estimated</span>}
              </p>
            </>
          )}
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm sm:grid-cols-4">
        <Stat label="Invested" value={usd(x.invested)} />
        <Stat label="Gain" value={x.gain === null ? (x.value === null ? "—" : "Add what you paid") : `${signedUsd(x.gain)}${x.gainPct === null ? "" : ` (${pct(x.gainPct, true)})`}`}
          tone={x.gain === null ? "" : x.gain > 0 ? "text-emerald-700" : x.gain < 0 ? "text-red-700" : ""} />
        <Stat label="Annual return" value={returnText} />
        <Stat label="Dividends" value={usd(x.dividends)} />
      </dl>

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => onAction({ kind: "value", holding: h })}>
          {x.value === null ? "Enter value" : "Update value"}
        </button>
        <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => onAction({ kind: "flow", holding: h })}>Add transaction</button>
        <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => onAction({ kind: "plan", holding: h })}>Add recurring plan</button>
        <button type="button" className="btn btn-ghost btn-sm min-h-11" onClick={() => onAction({ kind: "edit", holding: h })}>Edit</button>
        <button type="button" className="btn btn-ghost btn-sm min-h-11 text-red-700" onClick={() => onAction({ kind: "delete", holding: h })}>Delete</button>
      </div>

      <button
        type="button"
        className="mt-3 inline-flex min-h-11 items-center gap-1 text-[13px] font-medium text-brand hover:underline"
        aria-expanded={open}
        aria-controls={`hist-${h.id}`}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronUp size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
        History ({history.length}){runningPlans > 0 ? ` · ${runningPlans} recurring` : ""}
      </button>

      {open && (
        <div id={`hist-${h.id}`} className="mt-1">
          {history.length === 0 ? (
            <p className="py-2 text-sm text-ink-mute">No transactions yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {history.map((f) => (
                <li key={f.id} className="flex min-h-[52px] items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm text-ink">
                      {FLOW_LABELS[f.type]} {usd(f.amount)}
                      {f.plan_id !== null && <span className="badge badge-blue ml-1.5 align-middle">recurring</span>}
                    </p>
                    <p className="break-words text-[12.5px] text-ink-mute">{fmtDate(f.date)}{f.note ? ` · ${f.note}` : ""}</p>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm min-h-11 shrink-0 text-red-700"
                    aria-label={`Delete ${FLOW_LABELS[f.type].toLowerCase()} of ${usd(f.amount)} on ${fmtDate(f.date)} from ${h.name}`}
                    onClick={() => onAction({ kind: "deleteFlow", holding: h, flow: f })}>
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </article>
  );
}
