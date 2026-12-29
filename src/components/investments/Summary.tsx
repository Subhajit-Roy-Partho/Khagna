"use client";
// Summary tiles and the "Due to record" list.
import { dueDates, type Flow, type Holding, type Plan } from "@/lib/investments";
import { fmtDate, pct, signedUsd, usd } from "./format";
import { useBusy } from "./hooks";

const SHOW_PER_PLAN = 5;

export function Tile({ label, value, sub, tone = "" }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="surface surface-pad min-w-0">
      <p className="text-[12px] font-medium uppercase tracking-wide text-ink-mute">{label}</p>
      <p className={`mt-1 break-words text-xl font-semibold tabular-nums text-ink ${tone}`}>{value}</p>
      {sub && <p className="mt-1 text-[12.5px] text-ink-mute">{sub}</p>}
    </div>
  );
}

export function SummaryTiles({ value, gain, gainPct, invested, withdrawn, dividends, fees, monthly, runningPlans, unvalued, holdingCount }: {
  value: number; gain: number; gainPct: number | null; invested: number; withdrawn: number; dividends: number; fees: number;
  monthly: number; runningPlans: number; unvalued: number; holdingCount: number;
}) {
  return (
    <section aria-labelledby="inv-summary" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      <h2 id="inv-summary" className="sr-only">Summary</h2>
      <Tile label="Portfolio value" value={usd(value)} sub={`Typed in by you, not market prices. ${holdingCount - unvalued} of ${holdingCount} holdings valued.`} />
      <Tile label="Total gain" value={`${signedUsd(gain)}${gainPct === null ? "" : ` (${pct(gainPct, true)})`}`}
        tone={gain > 0 ? "text-emerald-700" : gain < 0 ? "text-red-700" : ""} sub="Value plus sales and dividends, minus money in and fees. Holdings with no recorded purchase are not counted." />
      <Tile label="Invested" value={usd(invested)} sub={`Sold ${usd(withdrawn)}`} />
      <Tile label="Dividends" value={usd(dividends)} sub={`Fees ${usd(fees)}`} />
      <Tile label="Monthly commitment" value={usd(monthly)} sub={`Average per month across ${runningPlans} running plan${runningPlans === 1 ? "" : "s"}`} />
      <Tile label="Left out of totals" value={String(unvalued)} sub={unvalued === 1 ? "holding has no value yet" : "holdings have no value yet"} />
    </section>
  );
}

export function DueList({ holdings, plans, flows, today, onRecord }: {
  holdings: Holding[]; plans: Plan[]; flows: Flow[]; today: string;
  onRecord: (plan: Plan, holding: Holding, date: string) => Promise<void>;
}) {
  const { isBusy, run } = useBusy();
  const byId = new Map(holdings.map((h) => [h.id, h]));
  const groups = plans
    .filter((p) => p.active && byId.has(p.investment_id))
    .map((plan) => ({ plan, holding: byId.get(plan.investment_id)!, dates: dueDates(plan, flows, today) }))
    .filter((g) => g.dates.length > 0);
  const total = groups.reduce((s, g) => s + g.dates.length, 0);

  return (
    <section aria-labelledby="inv-due" className="surface surface-pad">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="inv-due" className="section-title">Due to record</h2>
        {total > 0 && <span className="badge badge-amber">{total} to record</span>}
      </div>
      <p className="mt-1 text-[13px] text-ink-mute">
        A recurring plan passes its date without recording anything. Record each payment here when it has gone through.
      </p>
      {groups.length === 0 ? (
        <p className="mt-3 text-sm text-ink-soft">Nothing due. Scheduled payments appear here once their date has passed.</p>
      ) : (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-4">
          {groups.map(({ plan, holding, dates }) => (
            <div key={plan.id}>
              <p className="text-sm font-medium text-ink">
                {holding.name} <span className="font-normal text-ink-mute">· {usd(plan.amount)} each</span>
              </p>
              <ul className="mt-1.5 divide-y divide-line rounded-xl border border-line">
                {dates.slice(0, SHOW_PER_PLAN).map((d) => {
                  const key = `rec:${plan.id}:${d}`;
                  const busy = isBusy(key);
                  return (
                    <li key={d} className="flex min-h-[52px] items-center justify-between gap-3 px-3 py-2">
                      <span className="min-w-0 text-sm text-ink-soft">{fmtDate(d)}</span>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm min-h-11 shrink-0"
                        disabled={busy}
                        aria-label={`Record ${usd(plan.amount)} for ${holding.name} on ${fmtDate(d)}`}
                        onClick={() => void run(key, () => onRecord(plan, holding, d))}
                      >
                        {busy ? "Recording…" : "Record"}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {dates.length > SHOW_PER_PLAN && (
                <p className="mt-1.5 text-[12.5px] text-ink-mute">+{dates.length - SHOW_PER_PLAN} more due for this plan. Record these to see the rest.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
