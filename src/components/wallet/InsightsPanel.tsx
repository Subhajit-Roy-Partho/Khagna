"use client";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { CATEGORIES } from "@/lib/card-match";
import { api } from "./wallet-utils";

type Insights = {
  month: string;
  total_spend: number;
  earned_est: number;
  by_category: { category: string; spend: number; count: number }[];
  by_card: { user_card_id: number; name: string; spend: number; earned_est: number }[];
  missed: { txn_id: number; posted_on: string; merchant: string; amount: number; used_card: string; used_rate: number; best_card: string; best_rate: number; missed: number }[];
};

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
const rate = (n: number) => `${Number(n.toFixed(2))}%`;

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
function shiftMonth(m: string, delta: number): string {
  const y = Number(m.slice(0, 4));
  const mo = Number(m.slice(5, 7)) - 1 + delta;
  const d = new Date(y, mo, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function InsightsPanel() {
  const [month, setMonth] = useState(thisMonth());
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<{ key: string; d: Insights } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const key = `${month}|${reload}`;

  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    let cancelled = false;
    void (async () => {
      const r = await api<Insights>(`/api/wallet/insights?month=${month}`);
      if (cancelled) return;
      if (r.ok) { setData({ key, d: r.data }); setFailed(null); }
      else setFailed({ key, message: r.error });
    })();
    return () => { cancelled = true; };
  }, [key, month]);

  const valid = /^\d{4}-\d{2}$/.test(month);
  const d = data?.key === key ? data.d : null;
  const error = failed?.key === key ? failed.message : "";
  const loading = valid && !d && !error;
  const maxCat = useMemo(() => Math.max(1, ...(d?.by_category.map((c) => c.spend) ?? [1])), [d]);
  const missedTotal = useMemo(() => (d?.missed ?? []).reduce((s, m) => s + m.missed, 0), [d]);

  return (
    <section className="space-y-4" aria-label="Spending insights">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="section-title">Insights</h2>
        <div className="flex items-center gap-1">
          <button type="button" className="btn btn-ghost btn-sm min-h-[44px] min-w-[44px] !px-2" aria-label="Previous month" onClick={() => valid && setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} aria-hidden /></button>
          <div>
            <label className="sr-only" htmlFor="insights-month">Month</label>
            <input id="insights-month" type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} />
          </div>
          <button type="button" className="btn btn-ghost btn-sm min-h-[44px] min-w-[44px] !px-2" aria-label="Next month" onClick={() => valid && setMonth(shiftMonth(month, 1))}><ChevronRight size={18} aria-hidden /></button>
        </div>
      </div>

      {!valid && <p className="notice notice-info">Pick a month to see insights.</p>}

      {loading && (
        <div className="space-y-3" aria-busy="true" aria-label="Loading insights">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-20 rounded-xl" />)}</div>
          <div className="skeleton h-40 rounded-xl" />
        </div>
      )}

      {error && (
        <div className="notice notice-error flex flex-wrap items-center gap-3" role="alert">
          <AlertTriangle size={16} aria-hidden />
          <p className="min-w-0 flex-1">{error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReload((n) => n + 1)}><RefreshCw size={14} aria-hidden /> Retry</button>
        </div>
      )}

      {d && d.total_spend === 0 && d.by_category.length === 0 && (
        <div className="surface surface-pad text-center text-ink-soft">No spending recorded for this month. Add transactions to a card to see insights.</div>
      )}

      {d && (d.total_spend > 0 || d.by_category.length > 0) && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
            <div className="surface surface-pad">
              <p className="eyebrow">Total spend</p>
              <p className="tnum mt-1 text-2xl font-semibold">{usd.format(d.total_spend)}</p>
            </div>
            <div className="surface surface-pad">
              <p className="eyebrow">Estimated rewards earned</p>
              <p className="tnum mt-1 text-2xl font-semibold text-brand-strong">{usd.format(d.earned_est)}</p>
            </div>
            <div className="surface surface-pad">
              <p className="eyebrow">Effective return</p>
              <p className="tnum mt-1 text-2xl font-semibold">{d.total_spend > 0 ? rate((d.earned_est / d.total_spend) * 100) : "-"}</p>
            </div>
          </div>

          <div className="surface surface-pad space-y-3">
            <h3 className="section-title">Spend by category</h3>
            <ul className="space-y-3">
              {d.by_category.map((c) => (
                <li key={c.category}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{catLabel(c.category)}</span>
                    <span className="tnum shrink-0"><span className="font-medium">{usd.format(c.spend)}</span> <span className="text-ink-mute">({c.count})</span></span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-brand-soft" role="img" aria-label={`${catLabel(c.category)}: ${usd.format(c.spend)}`}>
                    <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(2, (c.spend / maxCat) * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="surface surface-pad space-y-3">
            <h3 className="section-title">Spend per card</h3>
            <ul className="divide-y divide-line">
              {d.by_card.map((c) => (
                <li key={c.user_card_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0 truncate font-medium">{c.name}</span>
                  <span className="tnum shrink-0 text-right">
                    {usd.format(c.spend)}
                    <span className="block text-xs text-brand-strong">earned ~{usd.format(c.earned_est)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="surface surface-pad space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="section-title">Missed rewards</h3>
              {d.missed.length > 0 && <span className="tnum text-sm text-ink-soft">{usd.format(missedTotal)} on the {d.missed.length} biggest</span>}
            </div>
            <p className="text-xs text-ink-mute">
              Compares each purchase with the best active card in your wallet for that merchant. Estimates only: caps, portals and rotating categories are not modelled.
            </p>
            {d.missed.length === 0 ? (
              <p className="text-sm text-ink-soft">No missed rewards this month. Nice.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.missed.map((m) => (
                  <li key={m.txn_id} className="py-2.5 text-sm">
                    <span className="text-xs text-ink-mute">{shortDate(m.posted_on)}</span>
                    <p>
                      You paid <span className="tnum font-medium">{usd.format(m.amount)}</span> at {m.merchant} with {m.used_card} ({rate(m.used_rate)}).{" "}
                      {m.best_card} would have earned {rate(m.best_rate)}: <span className="tnum font-medium text-brand-strong">+{usd.format(m.missed)}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
