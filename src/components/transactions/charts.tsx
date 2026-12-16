"use client";
// Hand-written SVG / CSS charts for the analysis page. No chart dependency.
// Palette: the validated categorical order (blue, orange, aqua, yellow, magenta, green) plus a neutral
// gray for "Other". Four of those hues are below 3:1 on white, so every chart ships visible values,
// a legend and a table view (relief rule).
import { useEffect, useRef, useState } from "react";
import { catLabel, monthLabel, money } from "./format";

export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
export const OTHER_COLOR = "#8795a8";

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.floor(el.clientWidth)));
    ro.observe(el);
    setW(Math.floor(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const compact = (n: number) => (n >= 10000 ? `$${Math.round(n / 1000)}k` : n >= 1000 ? `$${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `$${Math.round(n)}`);

function niceMax(v: number): { max: number; step: number } {
  if (v <= 0) return { max: 1, step: 1 };
  const raw = v / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  return { max: Math.ceil(v / step) * step, step };
}

/** Rect with only the top corners rounded (data-end), anchored to the baseline. */
function topRound(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

export type StackKey = { key: string; label: string; color: string };

/** Stacked monthly columns. Tap / hover / focus a column to read its values below the chart. */
export function StackedMonthly({ months, keys, values, totals, rewards }: {
  months: string[]; keys: StackKey[]; values: Record<string, number>[]; totals: number[]; rewards?: number[];
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const H = 200, padL = 40, padR = 6, padT = 8, padB = 22;
  const innerW = Math.max(0, width - padL - padR);
  const innerH = H - padT - padB;
  const { max, step } = niceMax(Math.max(...totals, 0));
  const n = months.length;
  const slot = n ? innerW / n : 0;
  const bw = Math.max(4, Math.min(34, slot - 4));
  const ticks: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) ticks.push(v);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 38))));
  const y = (v: number) => padT + innerH - (v / max) * innerH;
  const sel = active !== null ? active : null;

  return (
    <div>
      <div ref={ref} className="w-full">
        {width > 0 && (
          <svg width={width} height={H} role="img" aria-label={`Monthly spend, ${n} months, stacked by category. Use the table view for exact values.`} className="block max-w-full touch-manipulation select-none">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke="#e5e7eb" strokeWidth={1} />
                <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#64748b">{compact(t)}</text>
              </g>
            ))}
            {months.map((m, i) => {
              const cx = padL + slot * i + slot / 2;
              const x = cx - bw / 2;
              let acc = 0;
              const segs = keys.map((k) => {
                const v = Math.max(0, values[i]?.[k.key] ?? 0);
                const y0 = y(acc + v), y1 = y(acc);
                acc += v;
                return { k, v, y: y0, h: y1 - y0 };
              }).filter((s) => s.v > 0 && s.h > 0);
              const topIdx = segs.length - 1;
              return (
                <g key={m} opacity={sel === null || sel === i ? 1 : 0.45}>
                  {sel === i && <rect x={cx - slot / 2} y={padT} width={slot} height={innerH} rx={4} fill="#eef2f6" />}
                  {segs.map((s, j) =>
                    j === topIdx ? (
                      <path key={s.k.key} d={topRound(x, s.y, bw, Math.max(s.h, 1), 4)} fill={s.k.color} stroke="#fff" strokeWidth={1} />
                    ) : (
                      <rect key={s.k.key} x={x} y={s.y} width={bw} height={Math.max(s.h, 1)} fill={s.k.color} stroke="#fff" strokeWidth={1} />
                    ),
                  )}
                  {i % labelEvery === 0 && <text x={cx} y={H - 6} textAnchor="middle" fontSize={11} fill="#64748b">{monthLabel(m)}</text>}
                  <rect
                    x={cx - slot / 2} y={padT} width={slot} height={innerH + padB}
                    fill="transparent" tabIndex={0} role="button" style={{ outline: "none" }}
                    aria-label={`${monthLabel(m, true)}: ${money(totals[i] ?? 0)}`}
                    onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)}
                    onKeyDown={(e) => { if (e.key === "ArrowRight") setActive(Math.min(n - 1, i + 1)); if (e.key === "ArrowLeft") setActive(Math.max(0, i - 1)); }}
                  />
                </g>
              );
            })}
            <line x1={padL} x2={width - padR} y1={y(0)} y2={y(0)} stroke="#94a3b8" strokeWidth={1} />
          </svg>
        )}
      </div>
      <div className="mt-2 min-h-[4.5rem] rounded-xl border border-line bg-canvas px-3 py-2 text-sm" aria-live="polite">
        {sel === null ? (
          <p className="text-ink-mute">Tap a month to see its spending by category.</p>
        ) : (
          <>
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold">
              <span>{monthLabel(months[sel], true)}</span><span className="tnum">{money(totals[sel] ?? 0)}</span>
            </p>
            <ul className="mt-1 grid grid-cols-[minmax(0,1fr)] gap-x-4 sm:grid-cols-2">
              {keys.filter((k) => (values[sel]?.[k.key] ?? 0) > 0).map((k) => (
                <li key={k.key} className="flex items-center gap-2 text-[13px]">
                  <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: k.color }} />
                  <span className="min-w-0 flex-1 truncate">{k.label}</span><span className="tnum">{money(values[sel][k.key])}</span>
                </li>
              ))}
            </ul>
            {rewards && <p className="mt-1 text-xs text-ink-mute">Estimated rewards that month: <span className="tnum">{money(rewards[sel] ?? 0)}</span></p>}
          </>
        )}
      </div>
    </div>
  );
}

export function Legend({ keys }: { keys: StackKey[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft" aria-label="Legend">
      {keys.map((k) => (
        <li key={k.key} className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: k.color }} />{k.label}</li>
      ))}
    </ul>
  );
}

/** Horizontal bar list: value label always visible (not colour alone). */
export function HBars({ items, color = SERIES[0], colorOf, format = money, empty = "Nothing to show for this range." }: {
  items: { key: string; label: string; value: number; sub?: string }[];
  color?: string; colorOf?: (key: string) => string; format?: (n: number) => string; empty?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 0.0001);
  if (!items.length) return <p className="text-sm text-ink-mute">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{i.label}</span>
            <span className="tnum shrink-0 font-medium">{format(i.value)}{i.sub && <span className="ml-1.5 text-xs font-normal text-ink-mute">{i.sub}</span>}</span>
          </div>
          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
            <div className="h-full rounded-full" style={{ width: `${Math.max(1.5, (i.value / max) * 100)}%`, background: colorOf ? colorOf(i.key) : color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Vertical mini columns (weekday). */
export function MiniColumns({ items }: { items: { key: string; label: string; value: number }[] }) {
  const max = Math.max(...items.map((i) => i.value), 0.0001);
  return (
    <ul className="grid grid-cols-7 gap-1.5" aria-label="Spend by weekday">
      {items.map((i) => (
        <li key={i.key} className="flex min-w-0 flex-col items-center gap-1">
          <span className="tnum text-[11px] text-ink-soft">{compact(i.value)}</span>
          <div className="flex h-20 w-full items-end" aria-hidden>
            <div className="w-full rounded-t-md" style={{ height: `${Math.max(2, (i.value / max) * 100)}%`, background: SERIES[0] }} />
          </div>
          <span className="text-[11px] text-ink-mute">{i.label}</span>
        </li>
      ))}
    </ul>
  );
}

export { catLabel };
