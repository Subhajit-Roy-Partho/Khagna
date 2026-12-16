"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { AlertTriangle, CalendarClock, ChevronLeft, Copy, FileUp, List, RefreshCw, Table2, TrendingUp } from "lucide-react";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { api, isoDate } from "@/components/wallet/wallet-utils";
import { useWalletCards } from "./use-wallet-cards";
import { fetchLabels } from "./LabelsSheet";
import { HBars, Legend, MiniColumns, OTHER_COLOR, SERIES, StackedMonthly, type StackKey } from "./charts";
import { catLabel, monthLabel, money, shortDay, usd2 } from "./format";
import type { Analysis, LabelInfo } from "./types";

type RangeId = "3m" | "6m" | "12m" | "ytd" | "24m" | "custom";
const RANGE_CHIPS: { id: RangeId; label: string }[] = [
  { id: "3m", label: "3 mo" }, { id: "6m", label: "6 mo" }, { id: "12m", label: "12 mo" }, { id: "ytd", label: "This year" }, { id: "24m", label: "24 mo" }, { id: "custom", label: "Custom" },
];
function rangeOf(id: Exclude<RangeId, "custom">, now = new Date()): { from: string; to: string } {
  const y = now.getFullYear(), m = now.getMonth();
  const to = isoDate(new Date(y, m + 1, 0));
  if (id === "ytd") return { from: `${y}-01-01`, to };
  const n = id === "3m" ? 3 : id === "6m" ? 6 : id === "12m" ? 12 : 24;
  return { from: isoDate(new Date(y, m - (n - 1), 1)), to };
}

export default function AnalysisClient() {
  const { status } = useSession();
  if (status === "loading") return <div className="space-y-3" aria-busy="true" aria-label="Loading"><div className="skeleton h-10 w-48" /><div className="grid grid-cols-2 gap-3"><div className="skeleton h-20" /><div className="skeleton h-20" /></div><div className="skeleton h-64" /></div>;
  if (status === "unauthenticated") {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Title />
        <SignInPrompt text="Sign in to see where your money goes: categories, merchants, subscriptions and rewards." />
      </div>
    );
  }
  return <AnalysisView />;
}

function Title({ right }: { right?: ReactNode }) {
  return (
    <div>
      <Link href="/wallet" className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-ink-mute hover:text-ink"><ChevronLeft size={16} aria-hidden /> Wallet</Link>
      <div className="page-header">
        <div>
          <h1 className="page-title">Spending analysis</h1>
          <p className="page-sub">Computed from the transactions you uploaded. Rewards are estimates.</p>
        </div>
        {right}
      </div>
    </div>
  );
}

function AnalysisView() {
  // Next keeps the old scroll offset when the new page's first element is already in view; start at the top
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, []);
  const [range, setRange] = useState<RangeId>("12m");
  const [custom, setCustom] = useState(() => rangeOf("12m"));
  const [card, setCard] = useState("");
  const [label, setLabel] = useState("");
  const [table, setTable] = useState(false);
  const [labels, setLabels] = useState<LabelInfo[]>([]);
  const { cards } = useWalletCards();
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<{ key: string; a: Analysis } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);

  const dates = range === "custom" ? custom : rangeOf(range);
  const qs = useMemo(() => {
    const sp = new URLSearchParams({ excluded: "0" });
    if (dates.from) sp.set("from", dates.from);
    if (dates.to) sp.set("to", dates.to);
    if (card) sp.set("card", card);
    if (label) sp.set("label", label);
    return sp.toString();
  }, [dates.from, dates.to, card, label]);
  const key = `${qs}|${reload}`;

  useEffect(() => { void fetchLabels().then((l) => l && setLabels(l)); }, []);
  useEffect(() => {
    let off = false;
    void (async () => {
      const r = await api<{ analysis?: Analysis } & Partial<Analysis>>(`/api/wallet/analysis?${qs}`);
      if (off) return;
      if (r.ok) { setData({ key, a: (r.data.analysis ?? r.data) as Analysis }); setFailed(null); }
      else setFailed({ key, message: r.error });
    })();
    return () => { off = true; };
  }, [qs, key]);

  const a = data?.key === key ? data.a : null;
  const error = failed?.key === key ? failed.message : "";
  const loading = !a && !error;
  const none = a && (a.totals?.txn_count ?? 0) === 0;
  const txHref = `/wallet/transactions?${new URLSearchParams({ range: "custom", from: dates.from, to: dates.to, ...(card ? { card } : {}), ...(label ? { label } : {}) })}`;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Title right={<Link href="/wallet/transactions" className="btn btn-secondary"><List size={16} aria-hidden /> Transactions</Link>} />

      <div className="surface space-y-3 !p-3 sm:!p-4">
        <div role="group" aria-label="Date range" className="flex flex-wrap gap-1.5">
          {RANGE_CHIPS.map((r) => (
            <button key={r.id} type="button" className="chip !px-3" aria-pressed={range === r.id} onClick={() => { if (r.id === "custom") setCustom(dates); setRange(r.id); }}>{r.label}</button>
          ))}
        </div>
        {range === "custom" && (
          <div className="grid grid-cols-2 gap-2">
            <div><label className="field-label" htmlFor="a-from">From</label><input id="a-from" type="date" className="input" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></div>
            <div><label className="field-label" htmlFor="a-to">To</label><input id="a-to" type="date" className="input" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="field-label" htmlFor="a-card">Card</label>
            <select id="a-card" className="input" value={card} onChange={(e) => setCard(e.target.value)}>
              <option value="">All cards</option>
              {cards.map((c) => <option key={c.id} value={c.id}>{c.display_name}{c.last4 ? ` ${c.last4}` : ""}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="a-label">Label</label>
            <select id="a-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)}>
              <option value="">Any label</option>
              {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-mute">Excluded transactions are ignored. Up to 24 months.</p>
          <button type="button" className="chip !px-3" aria-pressed={table} onClick={() => setTable(!table)}><Table2 size={14} aria-hidden /> Table view</button>
        </div>
      </div>

      {loading && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3" aria-busy="true" aria-label="Loading analysis">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)}</div>
          <div className="skeleton h-72" />
        </div>
      )}
      {error && (
        <div className="notice notice-error flex flex-wrap items-center gap-3" role="alert">
          <AlertTriangle size={16} aria-hidden /><p className="min-w-0 flex-1">{error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReload((n) => n + 1)}><RefreshCw size={14} aria-hidden /> Retry</button>
        </div>
      )}

      {none && (
        <div className="surface surface-pad space-y-3 text-center">
          <h2 className="section-title">Upload a statement or paste rows to see where your money goes</h2>
          <p className="mx-auto max-w-md text-sm text-ink-mute">Nothing in this range yet. Widen the range, or add transactions from your card issuer (CSV, OFX, QFX, QIF).</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link href="/wallet/transactions" className="btn btn-primary"><FileUp size={16} aria-hidden /> Upload or paste</Link>
            {range !== "24m" && <button type="button" className="btn btn-secondary" onClick={() => setRange("24m")}>Try 24 months</button>}
          </div>
        </div>
      )}

      {a && !none && <Report a={a} table={table} txHref={txHref} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Card({ title, id, sub, children, how }: { title: string; id: string; sub?: string; children: ReactNode; how: string }) {
  return (
    <section aria-labelledby={id} className="surface surface-pad min-w-0 space-y-3">
      <div>
        <h2 id={id} className="section-title">{title}</h2>
        {sub && <p className="text-xs text-ink-mute">{sub}</p>}
      </div>
      {children}
      <details className="text-xs text-ink-mute">
        <summary className="flex min-h-11 cursor-pointer items-center">How is this calculated?</summary>
        <p className="pb-1 leading-relaxed">{how}</p>
      </details>
    </section>
  );
}

function DataTable({ caption, cols, rows }: { caption: string; cols: string[]; rows: (string | number)[][] }) {
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead><tr className="text-left text-ink-mute">{cols.map((c, i) => <th key={c} scope="col" className={`py-1.5 pr-3 font-medium ${i > 0 ? "text-right" : ""}`}>{c}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => (
            <tr key={i}>{r.map((v, j) => <td key={j} className={`py-1.5 pr-3 ${j > 0 ? "tnum whitespace-nowrap text-right" : "max-w-[12rem] truncate"}`}>{v}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const pct = (n: number) => `${Number((n ?? 0).toFixed(1))}%`;

/** monthly_by_category: {categories: [top 6 ..., "other"], months: [{month, spend: {cat: n}}]}. Colour follows the category's slot. */
function stackData(a: Analysis) {
  const mbc = a.monthly_by_category;
  const months = (a.monthly ?? []).map((m) => m.month);
  const byMonth = new Map(mbc.months.map((m) => [m.month, m.spend]));
  const keys: StackKey[] = mbc.categories.map((k, i) => ({ key: k, label: k === "other" ? "Everything else" : catLabel(k), color: k === "other" ? OTHER_COLOR : SERIES[i % SERIES.length] }));
  return {
    months, keys,
    values: months.map((m) => byMonth.get(m) ?? {}),
    totals: (a.monthly ?? []).map((m) => m.spend),
    rewards: (a.monthly ?? []).map((m) => m.rewards_est),
  };
}

function Report({ a, table, txHref }: { a: Analysis; table: boolean; txHref: string }) {
  const [allAnom, setAllAnom] = useState(false);
  const stack = useMemo(() => stackData(a), [a]);
  const colorOf = (k: string) => stack.keys.find((s) => s.key === k)?.color ?? OTHER_COLOR;
  const t = a.totals;
  const tiles = [
    { label: "Spend", value: money(t.spend), sub: `${t.txn_count.toLocaleString("en-US")} transactions, ${money(t.avg_per_month)} / month` },
    { label: "Rewards (est.)", value: money(t.est_rewards), sub: t.refunds ? `${money(t.refunds)} refunded` : "from your cards' rates" },
    { label: "Realised rate", value: pct(t.realised_rate), sub: "rewards / spend" },
    { label: "Missed rewards", value: money(t.missed), sub: `${money(t.potential)} possible with the best card` },
  ];
  // API weekday is Sunday = 0; show Monday first
  const wk = [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const w = (a.weekday ?? []).find((x) => x.weekday === d);
    return { key: String(d), label: (w?.name ?? "").slice(0, 3), value: w?.spend ?? 0 };
  });
  const subsTotal = (a.recurring ?? []).reduce((s, r) => s + r.annual_cost, 0);
  const cadenceWord: Record<string, string> = { weekly: "Weekly", biweekly: "Every 2 weeks", monthly: "Monthly", quarterly: "Every 3 months", yearly: "Yearly" };

  return (
    <>
      {a.truncated && (
        <p className="notice" role="status">This range has {a.rows_in_range.toLocaleString("en-US")} transactions. The numbers below use the newest {a.rows_analysed.toLocaleString("en-US")}. Narrow the range for exact totals.</p>
      )}
      {a.review_queue > 0 && (
        <div className="notice flex flex-wrap items-center gap-2" role="status">
          <span className="min-w-0 flex-1">{a.review_queue.toLocaleString("en-US")} transaction{a.review_queue === 1 ? "" : "s"} still in &ldquo;Everything else&rdquo; and not reviewed. Categorising them sharpens every chart.</span>
          <Link href="/wallet/transactions?review=1" className="btn btn-secondary btn-sm">Review them</Link>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((x) => (
          <div key={x.label} className="surface min-w-0 p-3.5">
            <dt className="eyebrow">{x.label}</dt>
            <dd className="tnum mt-1 truncate text-2xl font-semibold tracking-tight">{x.value}</dd>
            <dd className="text-[12px] leading-snug text-ink-mute">{x.sub}</dd>
          </div>
        ))}
      </dl>

      <Card id="an-monthly" title="Spend by month" sub="Purchases stacked by category. Refunds are not netted here." how="Sum of purchases (positive amounts) per calendar month in the range, grouped by each transaction's category. Months with no spending show as zero. The six biggest categories get a colour; everything else is grouped into the gray segment. Excluded rows are left out.">
        {table ? (
          <DataTable caption="Monthly spend" cols={["Month", "Spend", "Est. rewards"]} rows={(a.monthly ?? []).map((m) => [monthLabel(m.month, true), usd2.format(m.spend), usd2.format(m.rewards_est)])} />
        ) : (
          <>
            <StackedMonthly months={stack.months} keys={stack.keys} values={stack.values} totals={stack.totals} rewards={stack.rewards} />
            <Legend keys={stack.keys} />
          </>
        )}
      </Card>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Card id="an-cat" title="By category" how="Share of total spend per category after excluded rows are removed. Colours match the monthly chart; categories outside the top six are gray.">
          {table ? <DataTable caption="Spend by category" cols={["Category", "Spend", "Share"]} rows={a.by_category.map((c) => [catLabel(c.key), usd2.format(c.spend), pct(c.pct)])} />
            : <HBars items={a.by_category.slice(0, 10).map((c) => ({ key: c.key, label: catLabel(c.key), value: c.spend, sub: pct(c.pct) }))} colorOf={colorOf} />}
        </Card>
        <Card id="an-merch" title="Top merchants" how="Descriptions are normalised (store numbers, state codes and card-network noise removed) so FRYS #123 and FRYS #456 count together. Top 15 by spend.">
          {table ? <DataTable caption="Top merchants" cols={["Merchant", "Spend", "Charges", "Average", "Last seen"]} rows={a.top_merchants.map((m) => [m.name, usd2.format(m.spend), m.count, usd2.format(m.avg), shortDay(m.last)])} />
            : <HBars items={a.top_merchants.slice(0, 10).map((m) => ({ key: m.merchant, label: m.name, value: m.spend, sub: `${m.count}x` }))} />}
        </Card>
        <Card id="an-card" title="By card" how="Spend per card in the range, with the share of the total.">
          {table ? <DataTable caption="Spend by card" cols={["Card", "Spend", "Share"]} rows={a.by_card.map((c) => [c.name, usd2.format(c.spend), pct(c.pct)])} />
            : <HBars items={a.by_card.map((c) => ({ key: c.key, label: c.name, value: c.spend, sub: pct(c.pct) }))} color={SERIES[2]} />}
        </Card>
        <Card id="an-label" title="Labels" sub="A transaction with two labels counts under both." how="Spend of the transactions carrying each label. Labels overlap, so the shares can add up to more than 100%.">
          {table ? <DataTable caption="Spend by label" cols={["Label", "Spend", "Transactions"]} rows={a.by_label.map((c) => [c.name, usd2.format(c.spend), c.count])} />
            : <HBars items={a.by_label.map((c) => ({ key: c.key, label: c.name, value: c.spend, sub: `${c.count}x` }))} color={SERIES[4]} empty="No labelled transactions in this range. Label some on the Transactions page." />}
        </Card>
      </div>

      <Card id="an-subs" title="Subscriptions and recurring charges" sub={a.recurring?.length ? `Detected, not certain. About ${money(subsTotal)} a year.` : undefined} how="A merchant is listed when it charged at least 3 times at a steady spacing (weekly, every 2 weeks, monthly, quarterly or yearly, within 20%) and the amounts are within 10% of each other. Yearly cost = average amount x charges per year.">
        {!a.recurring?.length ? <p className="text-sm text-ink-mute">No recurring charges detected. This needs at least 3 charges from one merchant at a steady rhythm.</p>
          : table ? <DataTable caption="Recurring charges" cols={["Merchant", "Cadence", "Amount", "Last", "Next", "Per year"]} rows={a.recurring.map((r) => [r.name, cadenceWord[r.cadence] ?? r.cadence, usd2.format(r.avg_amount), shortDay(r.last), r.next_expected ? shortDay(r.next_expected) : "", usd2.format(r.annual_cost)])} />
          : (
            <ul className="divide-y divide-line">
              {a.recurring.map((r) => (
                <li key={r.merchant + r.cadence} className="flex items-center gap-3 py-2.5">
                  <span className="icon-tile shrink-0" aria-hidden><CalendarClock size={16} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.name}</p>
                    <p className="text-xs text-ink-mute">{cadenceWord[r.cadence] ?? r.cadence} · {usd2.format(r.avg_amount)}{r.next_expected ? ` · next about ${shortDay(r.next_expected)}` : ""}</p>
                  </div>
                  <p className="tnum shrink-0 text-sm font-semibold">{money(r.annual_cost)}<span className="text-xs font-normal text-ink-mute">/yr</span></p>
                </li>
              ))}
            </ul>
          )}
      </Card>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Card id="an-cap" title="Bonus-category caps" sub="Current month, quarter or year, as each benefit defines it." how="For each card whose best reward has a spending cap, the purchases in the current cap window (calendar month, quarter or year) that earned that reward, compared with the cap. A billing-cycle cap is approximated by the calendar month.">
          {!a.cap_usage?.length ? <p className="text-sm text-ink-mute">None of your cards has a capped bonus category right now.</p>
            : table ? <DataTable caption="Cap usage" cols={["Card", "Reward", "Used", "Cap"]} rows={a.cap_usage.map((c) => [c.card, c.text, usd2.format(c.used), usd2.format(c.cap)])} />
            : (
              <ul className="space-y-3">
                {a.cap_usage.map((c) => {
                  const p = Math.min(100, c.pct);
                  const full = c.used >= c.cap;
                  return (
                    <li key={`${c.user_card_id}-${c.benefit_id}`}>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                        <span className="min-w-0 truncate">{catLabel(c.category)} <span className="text-xs text-ink-mute">{c.card}</span></span>
                        <span className="tnum shrink-0 font-medium">{money(c.used)} of {money(c.cap)}<span className="ml-1 text-xs font-normal text-ink-mute">/ {c.per}</span></span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} aria-label={c.text}>
                        <div className="h-full rounded-full" style={{ width: `${p}%`, background: full ? "#b45309" : SERIES[0] }} />
                      </div>
                      <p className="mt-0.5 text-xs text-ink-mute">{full ? <span className="text-amber-800">Cap reached: more spend here earns the base rate.</span> : `${money(c.remaining)} left until ${shortDay(c.window_end)}`}</p>
                    </li>
                  );
                })}
              </ul>
            )}
        </Card>
        <Card id="an-fees" title="Fees versus rewards" how="For each card with an annual fee: estimated rewards earned in the range scaled to a year, plus offers you marked used, compared with the fee. An estimate: it ignores points valuation and sign-up bonuses.">
          {!a.fees_vs_rewards?.length ? <p className="text-sm text-ink-mute">No cards with an annual fee in this view.</p>
            : table ? <DataTable caption="Fees versus rewards" cols={["Card", "Fee", "Rewards / yr", "Credits / yr", "Ratio"]} rows={a.fees_vs_rewards.map((f) => [f.card, usd2.format(f.annual_fee), usd2.format(f.rewards_annual), usd2.format(f.credits_used_annual), `${f.ratio}x`])} />
            : (
              <ul className="divide-y divide-line">
                {a.fees_vs_rewards.map((f) => (
                  <li key={f.user_card_id} className="py-2.5">
                    <div className="flex items-baseline justify-between gap-3"><p className="min-w-0 truncate text-sm font-medium">{f.card}</p><p className="tnum shrink-0 text-xs text-ink-mute">fee {money(f.annual_fee)} / yr</p></div>
                    <p className="mt-0.5 flex items-start gap-1.5 text-sm"><TrendingUp size={14} className="mt-1 shrink-0 text-ink-mute" aria-hidden /><span className="min-w-0 break-words">{f.verdict}</span></p>
                  </li>
                ))}
              </ul>
            )}
        </Card>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Card id="an-anom" title="Worth a look" how="Charges at least 3x the merchant's median and at least $100, and the same merchant and amount twice within 3 days (a possible duplicate). These are hints: legitimate large or repeated purchases show up too.">
          {!a.anomalies?.length ? <p className="text-sm text-ink-mute">Nothing unusual found.</p>
            : table ? <DataTable caption="Anomalies" cols={["Type", "Merchant", "Date", "Amount"]} rows={a.anomalies.map((x) => [x.kind === "duplicate" ? "Possible duplicate" : "Unusually large", x.merchant, shortDay(x.posted_on), usd2.format(x.amount)])} />
            : (
              <ul className="divide-y divide-line">
                {a.anomalies.slice(0, allAnom ? 50 : 6).map((x) => {
                  const dup = x.kind === "duplicate";
                  return (
                    <li key={`${x.kind}-${x.txn_id}`} className="py-2.5">
                      <div className="flex items-center gap-2">
                        <span className={`badge shrink-0 ${dup ? "badge-amber" : "badge-blue"}`}>{dup ? <Copy size={11} aria-hidden /> : <TrendingUp size={11} aria-hidden />}{dup ? "Possible duplicate" : "Unusually large"}</span>
                        <p className="min-w-0 flex-1 truncate text-sm font-medium">{x.merchant}</p>
                        <p className="tnum shrink-0 text-sm font-semibold">{usd2.format(x.amount)}</p>
                      </div>
                      <p className="mt-0.5 text-xs text-ink-mute">{shortDay(x.posted_on)} · {x.detail}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          {!table && a.anomalies.length > 6 && (
            <button type="button" className="btn btn-secondary btn-sm" aria-expanded={allAnom} onClick={() => setAllAnom(!allAnom)}>{allAnom ? "Show fewer" : `Show all ${a.anomalies.length}`}</button>
          )}
        </Card>
        <Card id="an-missed" title="Rewards left on the table" sub="Purchases where another card of yours would have earned more." how="For each purchase, your best card for that merchant and category is compared with the card you used, using the listed reward rates and caps. The difference is the missed amount. Only differences of 25 cents or more are listed; the 15 biggest are shown.">
          {!a.missed_top?.length ? <p className="text-sm text-ink-mute">No notable misses. You used the best card for most purchases.</p>
            : table ? <DataTable caption="Missed rewards" cols={["Date", "Merchant", "Used", "Best", "Missed"]} rows={a.missed_top.map((m) => [shortDay(m.posted_on), m.merchant, `${m.used_card} ${m.used_rate}%`, `${m.best_card} ${m.best_rate}%`, usd2.format(m.missed)])} />
            : (
              <ul className="divide-y divide-line">
                {a.missed_top.slice(0, 8).map((m) => (
                  <li key={m.txn_id} className="py-2.5">
                    <div className="flex items-baseline justify-between gap-3"><p className="min-w-0 truncate text-sm font-medium">{m.merchant}</p><p className="tnum shrink-0 text-sm font-semibold text-amber-800">-{usd2.format(m.missed)}</p></div>
                    <p className="text-xs text-ink-mute">{shortDay(m.posted_on)} · {usd2.format(m.amount)} on {m.used_card} ({m.used_rate}%); {m.best_card} earns {m.best_rate}%</p>
                  </li>
                ))}
              </ul>
            )}
        </Card>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Card id="an-week" title="Day of the week" how="Total spend by weekday of the transaction date.">
          {table ? <DataTable caption="Spend by weekday" cols={["Day", "Spend"]} rows={wk.map((w) => [w.label, usd2.format(w.value)])} /> : <MiniColumns items={wk} />}
        </Card>
        <Card id="an-size" title="Purchase sizes" how="Purchases bucketed by amount: under $10, $10 to $50, $50 to $200, and $200 or more. Shows how many there were and how much they add up to.">
          {table ? <DataTable caption="Purchase sizes" cols={["Size", "Count", "Total"]} rows={(a.size_buckets ?? []).map((b) => [b.label, b.count, usd2.format(b.spend)])} />
            : <HBars items={(a.size_buckets ?? []).map((b) => ({ key: b.key, label: b.label, value: b.spend, sub: `${b.count}x` }))} color={SERIES[1]} />}
        </Card>
      </div>

      <p className="text-center text-xs text-ink-mute">
        <Link href={txHref} className="underline">Open these transactions</Link> to fix categories or add labels. Rewards are estimates from your cards&apos; listed rates.
      </p>
    </>
  );
}
