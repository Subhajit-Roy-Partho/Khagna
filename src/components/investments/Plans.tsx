"use client";
// Recurring plans: next date, pause/resume, edit and delete. Paused and ended plans stay listed.
import { nextDate, type Holding, type Plan } from "@/lib/investments";
import { FREQ_LABELS, fmtDate, usd } from "./format";

export type PlanAction = { kind: "toggle" | "edit" | "delete"; plan: Plan; holding: Holding };

export default function PlansList({ plans, holdings, today, isBusy, onAction }: {
  plans: Plan[]; holdings: Holding[]; today: string; isBusy: (key: string) => boolean; onAction: (a: PlanAction) => void;
}) {
  if (plans.length === 0) return null;
  const byId = new Map(holdings.map((h) => [h.id, h]));
  const rank = (p: Plan) => (p.active && (!p.end_date || p.end_date >= today) ? 0 : p.active ? 2 : 1);
  const rows = plans
    .filter((p) => byId.has(p.investment_id))
    .sort((a, b) => rank(a) - rank(b) || a.start_date.localeCompare(b.start_date) || a.id - b.id);

  return (
    <section aria-labelledby="inv-plans" className="surface surface-pad">
      <h2 id="inv-plans" className="section-title">Recurring plans</h2>
      <p className="mt-1 text-[13px] text-ink-mute">Scheduled buys. Pausing stops new dates; money already recorded stays.</p>
      <ul className="mt-3 divide-y divide-line">
        {rows.map((p) => {
          const h = byId.get(p.investment_id)!;
          const ended = p.active && p.end_date !== "" && p.end_date < today;
          const status = !p.active ? "Paused" : ended ? "Ended" : "Running";
          const next = nextDate(p, today);
          const busy = isBusy(`plan:${p.id}`);
          return (
            <li key={p.id} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium text-ink">{h.name}</p>
                  <p className="text-[13px] text-ink-soft">
                    {usd(p.amount)} · {FREQ_LABELS[p.frequency]}
                  </p>
                </div>
                <span className={`badge ${status === "Running" ? "badge-brand" : status === "Paused" ? "badge-amber" : ""}`}>{status}</span>
              </div>
              <p className="mt-1 text-[12.5px] text-ink-mute">
                {next ? `Next ${fmtDate(next)}` : status === "Running" ? "No next date" : "No upcoming dates"}
                {p.end_date && ` · Last ${fmtDate(p.end_date)}`}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn btn-secondary btn-sm min-h-11" disabled={busy}
                  aria-label={`${p.active ? "Pause" : "Resume"} the ${FREQ_LABELS[p.frequency].toLowerCase()} plan for ${h.name}`}
                  onClick={() => onAction({ kind: "toggle", plan: p, holding: h })}>
                  {busy ? "Saving…" : p.active ? "Pause" : "Resume"}
                </button>
                <button type="button" className="btn btn-ghost btn-sm min-h-11" disabled={busy} onClick={() => onAction({ kind: "edit", plan: p, holding: h })}>Edit</button>
                <button type="button" className="btn btn-ghost btn-sm min-h-11 text-red-700" disabled={busy} onClick={() => onAction({ kind: "delete", plan: p, holding: h })}>Delete</button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
