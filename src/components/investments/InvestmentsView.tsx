"use client";
// The signed-in investments screen: loads the data, owns the open sheet and the confirm dialog, and calls the API.
import { useMemo, useState } from "react";
import { Plus, Wallet } from "lucide-react";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { NoticeBar, useNotice } from "@/components/wallet/Notice";
import { api, todayISO } from "@/components/wallet/wallet-utils";
import { monthlyCommitment, portfolio as portfolioOf, type Flow, type Holding, type Plan } from "@/lib/investments";
import Analysis from "./Analysis";
import { FlowSheet, HoldingSheet, PlanSheet, ValueSheet } from "./Forms";
import { fmtDate, usd } from "./format";
import Header from "./Header";
import HoldingsList, { type HoldingAction } from "./Holdings";
import PlansList, { type PlanAction } from "./Plans";
import { useBusy, useInvestData } from "./hooks";
import { DueList, SummaryTiles } from "./Summary";

type Open =
  | { kind: "holding"; holding: Holding | null }
  | { kind: "value" | "flow"; holding: Holding }
  | { kind: "plan"; holding: Holding; plan: Plan | null }
  | null;

type Doomed =
  | { kind: "holding"; holding: Holding }
  | { kind: "plan"; plan: Plan; holding: Holding }
  | { kind: "flow"; flow: Flow; holding: Holding }
  | null;

function describeDelete(d: Doomed): { title: string; message: string; label: string } {
  if (!d) return { title: "", message: "", label: "Delete" };
  if (d.kind === "holding") {
    return {
      title: `Delete ${d.holding.name}?`,
      message: "This removes the investment with all its transactions and recurring plans. It cannot be undone.",
      label: "Delete investment",
    };
  }
  if (d.kind === "plan") {
    return {
      title: "Delete this recurring plan?",
      message: `No more ${usd(d.plan.amount)} dates will be scheduled for ${d.holding.name}. Payments already recorded stay in its history.`,
      label: "Delete plan",
    };
  }
  return {
    title: "Delete this transaction?",
    message: `Removes ${usd(d.flow.amount)} dated ${fmtDate(d.flow.date)} from ${d.holding.name}. Its gain and totals change to match.`,
    label: "Delete transaction",
  };
}

export default function InvestmentsView() {
  const { data, loadError, unauth, reload } = useInvestData();
  const [today] = useState(todayISO);
  const { notice, show, clear } = useNotice();
  const [open, setOpen] = useState<Open>(null);
  const [doomed, setDoomed] = useState<Doomed>(null);
  const [confirmError, setConfirmError] = useState("");
  const { isBusy, run } = useBusy();

  const totals = useMemo(() => {
    if (!data) return null;
    const p = portfolioOf(data.holdings, data.flows);
    const running = data.plans.filter((pl) => pl.active && (!pl.end_date || pl.end_date >= today)).length;
    return {
      p,
      monthly: monthlyCommitment(data.plans, today),
      running,
      hasValue: data.holdings.some((h) => h.value !== null),
    };
  }, [data, today]);

  function done(message: string) {
    setOpen(null);
    show("ok", message);
    void reload();
  }

  async function record(plan: Plan, holding: Holding, date: string) {
    const r = await api(`/api/investments/${holding.id}/flows`, {
      method: "POST",
      body: { type: "buy", date, amount: plan.amount, plan_id: plan.id, plan_date: date },
    });
    if (!r.ok) show("error", r.error);
    else show("ok", `Recorded ${usd(plan.amount)} for ${holding.name} on ${fmtDate(date)}.`);
    await reload();
  }

  function onHolding(a: HoldingAction) {
    switch (a.kind) {
      case "value": return setOpen({ kind: "value", holding: a.holding });
      case "flow": return setOpen({ kind: "flow", holding: a.holding });
      case "plan": return setOpen({ kind: "plan", holding: a.holding, plan: null });
      case "edit": return setOpen({ kind: "holding", holding: a.holding });
      case "delete": return setDoomed({ kind: "holding", holding: a.holding });
      case "deleteFlow": return setDoomed({ kind: "flow", flow: a.flow, holding: a.holding });
    }
  }

  async function onPlan(a: PlanAction) {
    if (a.kind === "edit") return setOpen({ kind: "plan", holding: a.holding, plan: a.plan });
    if (a.kind === "delete") return setDoomed({ kind: "plan", plan: a.plan, holding: a.holding });
    await run(`plan:${a.plan.id}`, async () => {
      const r = await api(`/api/investments/plans/${a.plan.id}`, { method: "PATCH", body: { active: !a.plan.active } });
      if (!r.ok) show("error", r.error);
      else show("ok", a.plan.active ? "Plan paused. No new dates will be due." : "Plan resumed.");
      await reload();
    });
  }

  async function confirmDelete() {
    const d = doomed;
    if (!d) return;
    await run("delete", async () => {
      setConfirmError("");
      const url = d.kind === "holding" ? `/api/investments/${d.holding.id}`
        : d.kind === "plan" ? `/api/investments/plans/${d.plan.id}`
        : `/api/investments/flows/${d.flow.id}`;
      const r = await api(url, { method: "DELETE" });
      if (!r.ok) return setConfirmError(r.error);
      setDoomed(null);
      show("ok", d.kind === "holding" ? "Investment deleted." : d.kind === "plan" ? "Recurring plan deleted." : "Transaction deleted.");
      await reload();
    });
  }

  const text = describeDelete(doomed);
  const closeConfirm = () => { setDoomed(null); setConfirmError(""); };

  const top = (
    <Header>
      <button type="button" className="btn btn-primary min-h-11 shrink-0" onClick={() => setOpen({ kind: "holding", holding: null })}>
        <Plus size={16} aria-hidden /> Add investment
      </button>
    </Header>
  );

  if (unauth) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {top}
        <SignInPrompt text="Your session has ended. Sign in again to see your investments." />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      {top}
      <NoticeBar notice={notice} onClose={clear} />

      {loadError && (
        <div role="alert" className="notice notice-error flex flex-wrap items-center justify-between gap-2">
          <span>{loadError}</span>
          <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => void reload()}>Try again</button>
        </div>
      )}

      {!data && !loadError && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3" aria-busy="true" aria-label="Loading">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton h-24" />)}
        </div>
      )}

      {data && totals && data.holdings.length === 0 && (
        <div className="surface surface-pad mx-auto flex w-full max-w-md flex-col items-center text-center">
          <span className="icon-tile h-12 w-12" aria-hidden><Wallet size={22} /></span>
          <h2 className="section-title mt-3">No investments yet</h2>
          <p className="page-sub max-w-xs">
            Add a holding, type in what it is worth, then record the buys, sales and dividends. Recurring buys can be scheduled so each payment is one tap to record.
          </p>
          <button type="button" className="btn btn-primary mt-4 min-h-11" onClick={() => setOpen({ kind: "holding", holding: null })}>
            <Plus size={16} aria-hidden /> Add an investment
          </button>
        </div>
      )}

      {data && totals && data.holdings.length > 0 && (
        <>
          <SummaryTiles
            value={totals.p.value}
            gain={totals.p.gain}
            gainPct={totals.p.gainPct}
            invested={totals.p.invested}
            withdrawn={totals.p.withdrawn}
            dividends={totals.p.dividends}
            fees={totals.p.fees}
            monthly={totals.monthly}
            runningPlans={totals.running}
            unvalued={totals.p.unvalued}
            holdingCount={data.holdings.length}
          />
          <DueList holdings={data.holdings} plans={data.plans} flows={data.flows} today={today} onRecord={record} />
          <HoldingsList holdings={data.holdings} flows={data.flows} plans={data.plans} onAction={onHolding} />
          <PlansList plans={data.plans} holdings={data.holdings} today={today} isBusy={isBusy} onAction={(a) => void onPlan(a)} />
          <Analysis portfolio={totals.p} flows={data.flows} today={today} monthly={totals.monthly} hasValue={totals.hasValue} />
          <p className="text-[12.5px] text-ink-mute">
            Every value here is a number you typed in with its date. Nothing is fetched from markets, so update a value when you check it.
          </p>
        </>
      )}

      {open?.kind === "holding" && (
        <HoldingSheet key={`h:${open.holding?.id ?? "new"}`} holding={open.holding} onClose={() => setOpen(null)} onDone={done} />
      )}
      {open?.kind === "value" && (
        <ValueSheet key={`v:${open.holding.id}`} holding={open.holding} onClose={() => setOpen(null)} onDone={done} />
      )}
      {open?.kind === "flow" && (
        <FlowSheet key={`f:${open.holding.id}`} holding={open.holding} onClose={() => setOpen(null)} onDone={done} />
      )}
      {open?.kind === "plan" && (
        <PlanSheet key={`p:${open.holding.id}:${open.plan?.id ?? "new"}`} holding={open.holding} plan={open.plan} onClose={() => setOpen(null)} onDone={done} />
      )}

      <ConfirmDialog
        open={doomed !== null}
        title={text.title}
        message={text.message}
        confirmLabel={text.label}
        busy={isBusy("delete")}
        error={confirmError}
        onConfirm={() => void confirmDelete()}
        onCancel={closeConfirm}
      />
    </div>
  );
}
