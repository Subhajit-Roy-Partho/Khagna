"use client";
// The analysis shown after an import (docs/29). Every number comes from the server's deterministic code.
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { ImportAnalysis } from "@/lib/import/analyze";
import { useReader } from "@/components/ai/reader";
import { api, fmtDate, usd } from "@/components/wallet/wallet-utils";

function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="grid gap-1.5">
      {rows.map((r) => (
        <li key={r.label} className="grid gap-0.5">
          <span className="flex justify-between gap-2 text-[13px]"><span className="min-w-0 truncate text-ink">{r.label}</span><span className="tnum shrink-0 font-semibold text-ink">{usd(r.value)}</span></span>
          <span className="block h-1.5 rounded-full bg-line" aria-hidden><span className="block h-1.5 rounded-full bg-brand" style={{ width: `${(r.value / max) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="surface surface-pad grid grid-cols-[minmax(0,1fr)] content-start gap-2"><h3 className="section-title">{title}</h3>{children}</section>
);

const Items = ({ items }: { items: { date: string; description: string; amount: number }[] }) => (
  <ul className="grid gap-1">
    {items.map((x, i) => (
      <li key={i} className="flex justify-between gap-2 text-[13px]">
        <span className="min-w-0 break-words text-ink">{x.description} <span className="text-ink-mute">· {fmtDate(x.date)}</span></span>
        <span className="tnum shrink-0 font-semibold text-ink">{usd(x.amount)}</span>
      </li>
    ))}
  </ul>
);

export default function ImportAnalysisView({ cards, accounts }: { cards: number[]; accounts: number[] }) {
  const [a, setA] = useState<ImportAnalysis | null>(null);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const reader = useReader();
  const query = `cards=${cards.join(",")}&accounts=${accounts.join(",")}`;

  useEffect(() => {
    let live = true;
    void api<{ analysis: ImportAnalysis }>(`/api/wallet/upload/analysis?${query}`).then((r) => {
      if (!live) return;
      if (r.ok) setA(r.data.analysis); else setError(r.error);
    });
    return () => { live = false; };
  }, [query]);

  async function summarise() {
    setBusy(true);
    setError("");
    const r = await api<{ summary: string }>("/api/wallet/upload/narrate", { method: "POST", body: { cards, accounts, ...reader.body() } });
    setBusy(false);
    reader.refresh();
    if (r.ok) setSummary(r.data.summary); else setError(r.error);
  }

  if (!a) return error ? <p role="alert" className="notice notice-error">{error}</p> : <div className="skeleton h-40" aria-busy="true" aria-label="Analysing" />;
  if (!a.transactions) return <p className="surface surface-pad text-sm text-ink-mute">No transactions stored for these accounts yet.</p>;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3" data-testid="import-analysis">
      <h2 className="section-title">What your data says</h2>
      <p className="text-[13px] text-ink-mute">All stored transactions of the accounts you just imported, {fmtDate(a.from)} to {fmtDate(a.to)}.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {([["Spending", a.spend.total], ...(a.bank ? [["Money in", a.bank.money_in], ["Money out", a.bank.money_out]] as [string, number][] : []), ["Fees and interest", a.costs.fees + a.costs.interest_charged]] as [string, number][]).map(([k, v]) => (
          <div key={k} className="surface surface-pad min-w-0"><p className="eyebrow">{k}</p><p className="tnum break-words text-lg font-semibold text-ink">{usd(v)}</p></div>
        ))}
      </div>
      {reader.ready && (
        <div className="surface surface-pad grid gap-2">
          {summary ? <p className="text-sm text-ink" data-testid="import-summary">{summary}</p> : (
            <>
              <p className="text-[12.5px] text-ink-mute">Optional: send these totals and subscription names (no transaction list, no account numbers) to {reader.label} for a short written summary.</p>
              <button type="button" className="btn btn-secondary btn-sm justify-self-start" onClick={() => void summarise()} disabled={busy}>{busy ? <><Loader2 size={14} className="animate-spin" aria-hidden /> Writing…</> : "Write a summary"}</button>
            </>
          )}
          {error && <p role="alert" className="notice notice-error text-[13px]">{error}</p>}
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        <Card title="Spending by category"><Bars rows={a.spend.by_category.slice(0, 8).map((c) => ({ label: c.label, value: c.spend }))} /></Card>
        <Card title="Spending by month"><Bars rows={a.spend.by_month.slice(-12).map((m) => ({ label: m.month, value: m.spend }))} /></Card>
        {a.bank && (
          <Card title="Bank money in and out">
            <table className="tnum w-full text-[13px]">
              <thead><tr className="text-left text-ink-mute"><th>Month</th><th className="text-right">In</th><th className="text-right">Out</th></tr></thead>
              <tbody>{a.bank.by_month.slice(-12).map((m) => <tr key={m.month}><td>{m.month}</td><td className="text-right">{usd(m.money_in)}</td><td className="text-right">{usd(m.money_out)}</td></tr>)}</tbody>
            </table>
            <p className="text-[12px] text-ink-mute">Net {usd(a.bank.net)}. Card payments and transfers ({usd(a.bank.transfers_out)} out, {usd(a.bank.transfers_in)} in) are not counted.</p>
          </Card>
        )}
        <Card title="Recurring charges">
          {a.recurring.length ? (
            <ul className="grid gap-1">{a.recurring.slice(0, 10).map((r) => <li key={r.merchant + r.avg_amount} className="flex justify-between gap-2 text-[13px]"><span className="min-w-0 break-words text-ink">{r.name} <span className="text-ink-mute">· {r.cadence}</span></span><span className="tnum shrink-0 font-semibold text-ink">{usd(r.annual_cost)}/yr</span></li>)}</ul>
          ) : <p className="text-[13px] text-ink-mute">None detected (needs three or more regular charges).</p>}
        </Card>
        <Card title="Fees and interest">
          <p className="text-[13px] text-ink-soft">Fees {usd(a.costs.fees)} · interest charged {usd(a.costs.interest_charged)} · interest earned {usd(a.costs.interest_earned)}</p>
          {a.costs.items.length > 0 && <Items items={a.costs.items.slice(0, 8)} />}
        </Card>
        {a.large.length > 0 && <Card title="Unusually large"><Items items={a.large} /></Card>}
        <Card title="Which card would earn more">
          {a.better_cards.length ? (
            <ul className="grid gap-1.5">{a.better_cards.map((c) => <li key={c.category} className="text-[13px] text-ink-soft"><strong className="text-ink">{c.label}</strong>: {c.best_card} at {c.best_rate}% would have earned {usd(c.best_reward)} on {usd(c.spend)}, {usd(c.extra)} more.</li>)}</ul>
          ) : <p className="text-[13px] text-ink-mute">Nothing to change for your top categories, or no cards with rewards in your wallet.</p>}
          <p className="text-[12px] text-ink-mute">Estimates: caps and activations are ignored.</p>
        </Card>
      </div>
    </div>
  );
}
