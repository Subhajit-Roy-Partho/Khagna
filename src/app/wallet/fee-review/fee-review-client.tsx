"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ChevronLeft, CircleDollarSign } from "lucide-react";
import type { FeeReview, FeeReviewResult, FeeVerdict } from "@/lib/fee-review";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { api, fmtDate, todayISO, usd } from "@/components/wallet/wallet-utils";

const VERDICT: Record<FeeVerdict, { label: string; badge: string }> = {
  keep: { label: "Keep", badge: "badge badge-brand" },
  borderline: { label: "Borderline", badge: "badge badge-amber" },
  downgrade: { label: "Consider downgrade", badge: "badge badge-red" },
  not_enough_data: { label: "Not enough data", badge: "badge badge-blue" },
};

function Header() {
  return (
    <div className="page-header">
      <div>
        <Link href="/wallet/upcoming" className="-ml-2 inline-flex min-h-11 items-center gap-1 px-2 text-[13px] font-medium text-ink-mute hover:text-ink">
          <ChevronLeft size={15} aria-hidden /> Coming up
        </Link>
        <h1 className="page-title">Annual-fee review</h1>
        <p className="page-sub">Is each fee card still worth it? Estimates from the last 12 months of your purchases and the credits you marked used.</p>
      </div>
    </div>
  );
}

function ReviewCard({ r }: { r: FeeReview }) {
  const v = VERDICT[r.verdict];
  const rows: [string, string][] = [
    ["Annual fee", usd(r.fee)],
    [r.annualised ? "Rewards per year (est.)" : "Rewards, 12 months (est.)", r.verdict === "not_enough_data" && !r.purchases ? "No data" : usd(r.rewards_year)],
    ["Credits used", usd(r.credits_used)],
    ...(r.verdict === "not_enough_data" ? [] : ([["Net (est.)", `${r.net < 0 ? "-" : "+"}${usd(Math.abs(r.net))}`]] as [string, string][])),
  ];
  return (
    <li className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3" data-testid="fee-review-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="section-title">
            <Link href={`/wallet/${r.user_card_id}`} className="hover:underline">{r.card}</Link>
          </h2>
          <p className="text-[12.5px] text-ink-mute">
            {r.fee_date ? `Fee posts around ${fmtDate(r.fee_date)} (in ${r.days_until_fee} day${r.days_until_fee === 1 ? "" : "s"})` : "Set the fee month on the card to see when the fee posts"}
          </p>
        </div>
        <span className="flex flex-wrap gap-1.5">
          {r.due_soon && <span className="badge badge-amber">Decide soon</span>}
          <span className={v.badge}>{v.label}</span>
        </span>
      </div>
      <p className="text-[14px]">{r.reason}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        {rows.map(([k, val]) => (
          <div key={k}>
            <dt className="text-[12px] text-ink-mute">{k}</dt>
            <dd className="font-semibold tabular-nums">{val}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[12.5px] text-ink-mute">
        {r.purchases} purchase{r.purchases === 1 ? "" : "s"}, {usd(r.spend)} spent.
        {r.annualised ? ` Only ${r.history_days} days of history, so rewards (${usd(r.rewards_recorded)} so far) are scaled to a year.` : ""}
        {r.extras.length ? ` Extras you activated (no dollar value counted): ${r.extras.join(", ")}.` : ""}
      </p>
    </li>
  );
}

export default function FeeReviewClient() {
  const { status } = useSession();
  if (status === "loading") return <div className="grid grid-cols-[minmax(0,1fr)] gap-4" aria-busy="true"><Header /><div className="skeleton h-24" /></div>;
  if (status === "unauthenticated") {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Header />
        <SignInPrompt text="Sign in to see whether your annual-fee cards are worth keeping." />
      </div>
    );
  }
  return <FeeReviewView />;
}

function FeeReviewView() {
  const [data, setData] = useState<FeeReviewResult | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await api<FeeReviewResult>(`/api/wallet/fee-review?today=${todayISO()}`);
    if (r.ok) {
      setData(r.data);
      setError("");
    } else setError(r.status === 401 ? "Your session has ended. Sign in again." : r.error);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- single load on mount
    void load();
  }, [load]);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Header />
      {error && (
        <div role="alert" className="notice notice-error flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Try again</button>
        </div>
      )}
      {!data && !error && <div className="skeleton h-32" aria-busy="true" aria-label="Loading" />}
      {data && data.reviews.length === 0 && (
        <div className="surface surface-pad mx-auto flex w-full max-w-md flex-col items-center text-center">
          <span className="icon-tile h-12 w-12" aria-hidden><CircleDollarSign size={22} /></span>
          <h2 className="section-title mt-3">No annual fees to review</h2>
          <p className="page-sub max-w-xs">None of your open cards charges you an annual fee.</p>
          <Link href="/wallet" className="btn btn-primary mt-4">Go to wallet</Link>
        </div>
      )}
      {data && data.reviews.length > 0 && (
        <>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-4">
            {data.reviews.map((r) => <ReviewCard key={r.user_card_id} r={r} />)}
          </ul>
          <p className="text-[12.5px] text-ink-mute">
            Estimates only, not advice. Rewards use today&apos;s rates and approximate point values, apply stated spending caps roughly and ignore refunds.
            Insurance, lounge access, sign-up bonuses and what a no-fee card would have earned are not counted. Closing a card can affect your credit score.
          </p>
        </>
      )}
      {data && data.no_fee.length > 0 && (
        <p className="text-[12.5px] text-ink-mute">No fee for you, so not reviewed: {data.no_fee.map((c) => c.card).join(", ")}.</p>
      )}
    </div>
  );
}
