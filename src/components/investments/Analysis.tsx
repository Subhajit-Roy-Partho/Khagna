"use client";
// Analysis: allocation by type, buys and sells per month, and a what-if projection.
import { useState } from "react";
import { KIND_LABELS, projection, monthlyFlows, type Flow, type Portfolio } from "@/lib/investments";
import { monthShort, pct, usd } from "./format";

const BLUE = "#257de0", ORANGE = "#f47230", GREY = "#8795a8";
const SEG = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#8795a8", "#6d4c9f", "#0f766e"];

function Allocation({ portfolio }: { portfolio: Portfolio }) {
  if (portfolio.allocation.length === 0) {
    return <p className="text-sm text-ink-soft">Enter a value for a holding to see how your money is split by type.</p>;
  }
  return (
    <>
      <div role="img" aria-label="Share of portfolio value by type. The table gives exact values." className="flex h-4 w-full overflow-hidden rounded-full bg-slate-100">
        {portfolio.allocation.map((a, i) => (
          <span key={a.kind} style={{ width: `${(a.share * 100).toFixed(2)}%`, background: SEG[i % SEG.length] }} />
        ))}
      </div>
      <table className="mt-3 w-full text-sm">
        <caption className="sr-only">Value and share by type</caption>
        <thead>
          <tr className="text-left text-[12px] text-ink-mute">
            <th scope="col" className="py-1 font-medium">Type</th>
            <th scope="col" className="py-1 text-right font-medium">Value</th>
            <th scope="col" className="py-1 text-right font-medium">Share</th>
          </tr>
        </thead>
        <tbody>
          {portfolio.allocation.map((a, i) => (
            <tr key={a.kind} className="border-t border-line">
              <td className="py-1.5 pr-2">
                <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: SEG[i % SEG.length] }} aria-hidden />
                <span className="align-middle">{KIND_LABELS[a.kind]}</span>
              </td>
              <td className="py-1.5 text-right tabular-nums">{usd(a.value)}</td>
              <td className="py-1.5 text-right tabular-nums">{pct(a.share)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function MonthlyBars({ flows, today }: { flows: Flow[]; today: string }) {
  const months = monthlyFlows(flows, today, 12);
  const W = 360, H = 170, PB = 22, PT = 8;
  const max = Math.max(1, ...months.flatMap((m) => [m.bought, m.sold]));
  const slot = (W - 8) / 12;
  const innerH = H - PB - PT;
  const hasAny = months.some((m) => m.bought > 0 || m.sold > 0);
  const label = `Bought and sold per month for the last 12 months. ${hasAny ? "The table below gives exact values." : "No buys or sells in this period."}`;
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="block h-auto w-full max-w-md">
        <line x1={4} x2={W - 4} y1={H - PB} y2={H - PB} stroke="#e5e7eb" />
        {months.map((m, i) => {
          const x0 = 4 + i * slot + slot * 0.2;
          const bw = slot * 0.3;
          const bh = (v: number) => (v / max) * innerH;
          return (
            <g key={m.month}>
              <rect x={x0} y={H - PB - bh(m.bought)} width={bw} height={bh(m.bought)} rx={2} fill={BLUE}><title>{`${monthShort(m.month)}: bought ${usd(m.bought)}`}</title></rect>
              <rect x={x0 + bw + 2} y={H - PB - bh(m.sold)} width={bw} height={bh(m.sold)} rx={2} fill={ORANGE}><title>{`${monthShort(m.month)}: sold ${usd(m.sold)}`}</title></rect>
              <text x={x0 + bw} y={H - 6} textAnchor="middle" fontSize={9.5} fill="#64748b">{monthShort(m.month)}</text>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex gap-4 text-[12px] text-ink-soft">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: BLUE }} aria-hidden />Bought</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: ORANGE }} aria-hidden />Sold</span>
      </div>
      <details className="mt-2">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-[13px] font-medium text-brand">Exact amounts</summary>
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[12px] text-ink-mute">
                <th scope="col" className="py-1 font-medium">Month</th>
                <th scope="col" className="py-1 text-right font-medium">Bought</th>
                <th scope="col" className="py-1 text-right font-medium">Sold</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month} className="border-t border-line">
                  <td className="py-1.5">{monthShort(m.month)} {m.month.slice(0, 4)}</td>
                  <td className="py-1.5 text-right tabular-nums">{usd(m.bought)}</td>
                  <td className="py-1.5 text-right tabular-nums">{usd(m.sold)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function ProjectionPanel({ start, monthly }: { start: number; monthly: number }) {
  const [rateText, setRateText] = useState("6");
  const [yearsText, setYearsText] = useState("10");
  const rate = Number(rateText);
  const years = Number(yearsText);
  const rateOk = rateText.trim() !== "" && Number.isFinite(rate) && rate >= -50 && rate <= 50;
  const yearsOk = yearsText.trim() !== "" && Number.isInteger(years) && years >= 1 && years <= 40;
  const rows = rateOk && yearsOk ? projection(start, monthly, rate / 100, years) : null;
  const last = rows?.[rows.length - 1];

  // chart geometry
  const W = 360, H = 170, PB = 20;
  const maxV = rows ? Math.max(1, ...rows.map((r) => Math.max(r.value, r.contributed))) : 1;
  const xOf = (y: number) => 10 + (rows && rows.length > 1 ? (y / (rows.length - 1)) * (W - 20) : 0);
  const yOf = (v: number) => H - PB - (v / maxV) * (H - PB - 10);
  const line = (key: "value" | "contributed") => (rows ?? []).map((r) => `${xOf(r.year).toFixed(1)},${yOf(r[key]).toFixed(1)}`).join(" ");

  return (
    <div>
      <p className="text-[13px] text-ink-soft">
        A what-if, not a forecast. It starts from the typed value of your valued holdings ({usd(start)}), adds {usd(monthly)} at the end of each month (your monthly commitment), and assumes a steady yearly return. Real returns vary and can be negative.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="block min-w-0">
          <span className="field-label">Annual return (%)</span>
          <input className="input" type="number" inputMode="decimal" min={-50} max={50} step={0.5} value={rateText} onChange={(e) => setRateText(e.target.value)} aria-invalid={!rateOk} />
        </label>
        <label className="block min-w-0">
          <span className="field-label">Years</span>
          <input className="input" type="number" inputMode="numeric" min={1} max={40} step={1} value={yearsText} onChange={(e) => setYearsText(e.target.value)} aria-invalid={!yearsOk} />
        </label>
      </div>
      {!rateOk && <p role="alert" className="mt-2 text-[12.5px] text-red-700">Enter a return from -50 to 50.</p>}
      {rateOk && !yearsOk && <p role="alert" className="mt-2 text-[12.5px] text-red-700">Enter whole years from 1 to 40.</p>}
      {rows && last && (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`What-if after ${years} years at ${rate}% a year: value ${usd(last.value)} from ${usd(last.contributed)} paid in.`} className="mt-3 block h-auto w-full max-w-md">
            <line x1={10} x2={W - 10} y1={H - PB} y2={H - PB} stroke="#e5e7eb" />
            <polyline points={line("contributed")} fill="none" stroke={GREY} strokeWidth={2} strokeDasharray="4 3" />
            <polyline points={line("value")} fill="none" stroke={BLUE} strokeWidth={2.5} />
            <text x={W - 10} y={Math.max(11, yOf(last.value) - 6)} textAnchor="end" fontSize={10.5} fill="#1e3a8a">{usd(last.value)}</text>
            <text x={W - 10} y={yOf(last.contributed) + 14} textAnchor="end" fontSize={10.5} fill="#475569">{usd(last.contributed)} paid in</text>
            <text x={10} y={H - 6} fontSize={10} fill="#64748b">Year 0</text>
            <text x={W - 10} y={H - 6} textAnchor="end" fontSize={10} fill="#64748b">Year {years}</text>
          </svg>
          <div className="mt-1 flex gap-4 text-[12px] text-ink-soft">
            <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: BLUE }} aria-hidden />Value</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 border-t-2 border-dashed" style={{ borderColor: GREY }} aria-hidden />Paid in</span>
          </div>
          <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <caption className="sr-only">What-if value by year</caption>
              <thead className="sticky top-0 bg-white">
                <tr className="text-left text-[12px] text-ink-mute">
                  <th scope="col" className="px-3 py-2 font-medium">Year</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Paid in</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">What-if value</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.year} className="border-t border-line">
                    <td className="px-3 py-1.5">{r.year}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{usd(r.contributed)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{usd(r.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default function Analysis({ portfolio, flows, today, monthly, hasValue }: {
  portfolio: Portfolio; flows: Flow[]; today: string; monthly: number; hasValue: boolean;
}) {
  return (
    <section aria-labelledby="inv-analysis" className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
      <h2 id="inv-analysis" className="sr-only">Analysis</h2>
      <div className="surface surface-pad min-w-0">
        <h3 className="section-title">Allocation by type</h3>
        <div className="mt-3"><Allocation portfolio={portfolio} /></div>
      </div>
      <div className="surface surface-pad min-w-0">
        <h3 className="section-title">Bought and sold, last 12 months</h3>
        <div className="mt-3"><MonthlyBars flows={flows} today={today} /></div>
      </div>
      <div className="surface surface-pad min-w-0 lg:col-span-2">
        <h3 className="section-title">What-if projection</h3>
        <div className="mt-3">
          {hasValue
            ? <ProjectionPanel start={portfolio.value} monthly={monthly} />
            : <p className="text-sm text-ink-soft">Enter a value for at least one holding to run a what-if projection.</p>}
        </div>
      </div>
    </section>
  );
}
