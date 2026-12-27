"use client";
// Bonus-category calendar of one catalog card (docs/24): the live and next cycle, then every quarter
// laid side by side across years so "what was Q1 last year?" is one glance. Renders nothing for
// cards that have no calendar.
import { useEffect, useState } from "react";
import { CalendarDays, ExternalLink, Repeat2 } from "lucide-react";
import { compareCycles, cycleLabel, normalizeLabel, type CardCycle, type CycleComparison } from "@/lib/cycles";
import { api, fmtDate } from "@/components/wallet/wallet-utils";

type Resp = { cycles: CardCycle[]; current: CardCycle | null; next: CardCycle | null; comparison: CycleComparison };

export function CycleSummary({ c, tone }: { c: CardCycle; tone: "now" | "next" }) {
  return (
    <div className={`rounded-xl border p-3.5 ${tone === "now" ? "border-emerald-200 bg-emerald-50/60" : "border-line bg-canvas"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink">
          {tone === "now" ? "Live now" : "Announced next"}: {cycleLabel(c)}
        </p>
        <span className="badge badge-brand tnum">{c.rate}{c.reward_type === "cashback" ? "%" : "x"} {c.reward_type === "cashback" ? "cash back" : c.reward_type}</span>
      </div>
      <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={`${cycleLabel(c)} bonus categories`}>
        {c.categories.map((x) => (
          <li key={x.label} className="chip cursor-default" title={x.notes || undefined}>{x.label}</li>
        ))}
      </ul>
      <p className="mt-2 text-[12.5px] leading-snug text-ink-soft">
        {fmtDate(c.starts_on)} to {fmtDate(c.ends_on)}.{c.cap ? ` ${c.cap}.` : ""}
        {c.activation_required ? ` Activation required${c.activate_by ? ` by ${fmtDate(c.activate_by)}` : ""}.` : ""}
      </p>
      {c.categories.some((x) => x.notes) && (
        <p className="mt-1 text-[12px] text-ink-mute">{c.categories.filter((x) => x.notes).map((x) => `${x.label}: ${x.notes}`).join(" · ")}</p>
      )}
    </div>
  );
}

export default function CycleCalendar({ cardId }: { cardId: number }) {
  const [data, setData] = useState<Resp | null>(null);
  useEffect(() => {
    let live = true;
    void api<Resp>(`/api/cycles?card_id=${cardId}`).then((r) => {
      if (live && r.ok) setData(r.data);
    });
    return () => {
      live = false;
    };
  }, [cardId]);

  if (!data || data.cycles.length === 0) return null;
  const cmp = data.comparison ?? compareCycles(data.cycles);
  const yearsDesc = [...cmp.years].sort((a, b) => b - a);
  const top = cmp.frequency.filter((f) => f.count > 1).slice(0, 8);

  return (
    <section id="calendar" aria-labelledby="cal-h" className="surface surface-pad grid scroll-mt-20 grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="cal-h" className="section-title flex items-center gap-2"><CalendarDays size={16} aria-hidden /> Bonus category calendar</h2>
        <span className="badge tnum">{cmp.total} quarters on file</span>
      </div>
      <p className="text-[12px] leading-snug text-ink-mute">
        The 5% categories change every quarter. Every quarter we learn is kept, so next year you can compare cycles. Issuer wording; confirm on the issuer site before relying on it.
      </p>

      {data.current && <CycleSummary c={data.current} tone="now" />}
      {data.next && <CycleSummary c={data.next} tone="next" />}
      {!data.current && !data.next && (
        <p className="notice notice-info text-[13px]">The categories for the current quarter are not on file yet, so the card is shown with a generic “rotating categories” rate.</p>
      )}

      <div className="grid gap-2.5 sm:grid-cols-2" data-testid="cycle-grid">
        {cmp.rows.map((row) => (
          <div key={row.period} className="rounded-xl border border-line bg-white p-3">
            <h3 className="text-[13px] font-semibold text-ink">{row.label}</h3>
            <ul className="mt-1.5 grid gap-2">
              {yearsDesc.map((y) => {
                const cell = row.byYear[y];
                return (
                  <li key={y} className="text-[13px]">
                    <span className="tnum mr-2 inline-block w-10 font-semibold text-ink-soft">{y}</span>
                    {cell ? (
                      <span className="inline-flex flex-wrap gap-1 align-top">
                        {cell.cycle.categories.map((c) => {
                          const rep = cell.repeatedFromLastYear.some((l) => normalizeLabel(l) === normalizeLabel(c.label));
                          return (
                            <span key={c.label} className={`chip cursor-default ${rep ? "border-brand bg-brand-soft" : ""}`} title={rep ? "Also a bonus category in this quarter last year" : c.notes || undefined}>
                              {rep && <Repeat2 size={11} aria-hidden />}
                              {c.label}
                              {rep && <span className="sr-only"> (repeat from last year)</span>}
                            </span>
                          );
                        })}
                        {cell.cycle.confidence === "conflict" && <span className="badge badge-amber">sources disagree</span>}
                        {(cell.cycle.confidence === "secondary" || cell.cycle.confidence === "single") && (
                          <span className="badge" title="Not taken from an issuer page: reported by independent trackers">reported</span>
                        )}
                        {cell.cycle.status === "announced" && <span className="badge badge-amber" title="Announced early; details may still change">preview</span>}
                      </span>
                    ) : (
                      <span className="text-ink-mute">not on file</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {top.length > 0 && (
        <div>
          <h3 className="text-[13px] font-semibold text-ink">Comes back often</h3>
          <ul className="mt-1.5 grid gap-1 text-[13px] text-ink-soft">
            {top.map((f) => (
              <li key={f.key}><span className="font-medium text-ink">{f.label}</span> · {f.count} of {cmp.total} quarters ({f.seen.join(", ")})</li>
            ))}
          </ul>
        </div>
      )}

      {[...data.cycles].reverse().find((c) => c.source_url) && (
        <p className="text-[11.5px] text-ink-mute">
          Latest source:{" "}
          <a className="inline-flex items-center gap-1 underline" href={[...data.cycles].reverse().find((c) => c.source_url)!.source_url} target="_blank" rel="noopener noreferrer">
            issuer page <ExternalLink size={11} aria-hidden />
          </a>
        </p>
      )}
    </section>
  );
}
