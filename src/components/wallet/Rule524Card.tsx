"use client";
// Chase "5/24" tracker built from the wallet's own opening dates. A community rule of thumb, never issuer policy.
import Link from "next/link";
import { Info } from "lucide-react";
import { rule524 } from "@/lib/issuer-rules";
import type { WalletCard } from "@/lib/wallet-types";
import { fmtDate } from "./wallet-utils";

export default function Rule524Card({ cards, today }: { cards: WalletCard[]; today: string }) {
  const r = rule524(cards, today);
  const shown = Math.min(r.count, r.limit);
  const pct = Math.round((shown / r.limit) * 100);
  return (
    <section id="524" aria-labelledby="r524-h" data-testid="rule524" className="surface surface-pad grid scroll-mt-20 grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="r524-h" className="section-title">Chase 5/24</h2>
          <p className="text-[13px] text-ink-mute">Personal cards opened in the last 24 months</p>
        </div>
        <p className="tnum shrink-0 text-right text-2xl font-semibold tracking-tight text-ink" data-testid="rule524-count">
          {r.count} <span className="text-base font-medium text-ink-mute">of {r.limit}</span>
        </p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={r.limit} aria-valuenow={shown} aria-label={`${r.count} of ${r.limit} cards counted`}>
        <div className={`h-full rounded-full ${r.over ? "bg-red-500" : r.count >= 4 ? "bg-amber-500" : "bg-brand"}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[13.5px] text-ink-soft" data-testid="rule524-status">
        {r.over
          ? `At or over 5. Your count drops under 5 on ${fmtDate(r.underOn ?? "")}.`
          : r.count === 4
            ? "One more personal card would put you at 5."
            : `${r.limit - r.count} more personal cards fit under the limit.`}
      </p>

      {r.cards.length > 0 ? (
        <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Cards opened in the last 24 months">
          {r.cards.map((c) => (
            <li key={c.userCardId}>
              <Link href={`/wallet/${c.userCardId}`} className="flex min-h-[52px] items-center justify-between gap-3 px-3 py-2 hover:bg-slate-50">
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium text-ink">{c.name}</span>
                  <span className="block text-[12.5px] leading-snug text-ink-mute">{c.why}</span>
                </span>
                <span className="tnum shrink-0 text-right text-[12.5px] text-ink-soft">
                  <span className="block">Opened {fmtDate(c.opened_on)}</span>
                  <span className="block">{c.counted ? `Drops off ${fmtDate(c.dropsOffOn)}` : "Not counted"}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-ink-mute">No card in your wallet was opened in the last 24 months.</p>
      )}

      {r.unknownDates > 0 && (
        <p className="flex items-start gap-2 text-[13px] text-amber-800" data-testid="rule524-unknown">
          <Info size={15} className="mt-0.5 shrink-0" aria-hidden />
          <span>{r.unknownDates} card{r.unknownDates === 1 ? " has" : "s have"} no opening date, so {r.unknownDates === 1 ? "it is" : "they are"} not counted. Add the date on the card page.</span>
        </p>
      )}
      <p className="text-[12.5px] text-ink-mute">A community rule of thumb, not published by Chase. Business cards are usually not counted.</p>
    </section>
  );
}
