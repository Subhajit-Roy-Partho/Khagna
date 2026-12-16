"use client";
// Basket "Pay with": best grocery card for the plan total. Signed in with cards in the wallet: the user's own
// cards. Otherwise the best catalog card, with a hint to sign in. Optional by design: any fetch failure
// hides it and the basket flow is never blocked.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { CreditCard } from "lucide-react";
import type { BenefitRow, CardRow, CardWithBenefits } from "@/lib/card-match";
import { payWithForTotal } from "@/lib/pay-with";
import { walletToRankable } from "@/lib/wallet-engine";
import type { WalletCard } from "@/lib/wallet-types";

const usd2 = (n: number) => `$${n.toFixed(2)}`;

export default function PayWithCard({ total }: { total: number }) {
  const { status } = useSession();
  const [catalog, setCatalog] = useState<CardWithBenefits[] | null>(null);
  const [wallet, setWallet] = useState<WalletCard[] | null>(null);

  // catalog: public and cached; wallet: only for a signed-in user, after the session is known
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const j = await (await fetch("/api/cards")).json();
        if (!cancelled && j?.ok && Array.isArray(j.results)) {
          setCatalog((j.results as { card: CardRow; benefits: BenefitRow[] }[]).map((x) => ({ card: x.card, benefits: x.benefits })));
        }
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    (async () => {
      try {
        const j = await (await fetch("/api/wallet")).json();
        if (!cancelled && j?.ok && Array.isArray(j.cards)) setWallet(j.cards as WalletCard[]);
      } catch { /* fall back to the catalog */ }
    })();
    return () => { cancelled = true; };
  }, [status]);

  const mine = useMemo(() => (wallet ?? []).filter((c) => c.status === "active").map(walletToRankable), [wallet]);
  const walletPending = status === "loading" || (status === "authenticated" && wallet === null);
  const useMine = mine.length > 0;
  const pick = useMemo(() => {
    if (walletPending) return null;
    const pool = useMine ? mine : catalog;
    return pool ? payWithForTotal(pool, total) : null;
  }, [walletPending, useMine, mine, catalog, total]);

  if (!pick || !(total > 0)) return null;
  const { best, second } = pick;
  const reward = (p: { reward: number; label: string }) => (p.reward >= 0.005 ? `about ${usd2(p.reward)} ${p.label === "cash back" ? "back" : "in points value"}` : "no reward on this total");
  return (
    <section className="surface surface-pad grid gap-2" aria-labelledby="pay-with-h" data-testid="pay-with">
      <div className="flex items-start gap-3">
        <span className="icon-tile shrink-0" aria-hidden><CreditCard size={17} /></span>
        <div className="min-w-0">
          <p className="eyebrow" id="pay-with-h">Pay with</p>
          <p className="break-words text-[15px] font-semibold text-ink" data-testid="pay-with-best">
            {best.name} <span className="font-normal text-ink-mute">· {best.bank}</span>
          </p>
          <p className="tnum text-sm text-ink-soft">
            {best.rate} {best.label} on groceries: {reward(best)} on {usd2(total)}.
          </p>
        </div>
      </div>
      {second && (
        <p className="tnum text-[13px] text-ink-mute" data-testid="pay-with-second">
          Runner-up: <b className="font-semibold text-ink-soft">{second.name}</b>, {second.rate} {second.label}, {reward(second)}.
        </p>
      )}
      <p className="text-xs text-ink-mute">
        {useMine
          ? "Picked from the cards in your wallet. Estimate: ignores spending caps, and superstores or clubs may be excluded from grocery bonuses."
          : status === "authenticated"
            ? <>Best catalog card. <Link href="/wallet" className="font-semibold text-brand-strong underline">Add your cards to your wallet</Link> to see which of yours to use.</>
            : <>Best catalog card. <Link href="/signin" className="font-semibold text-brand-strong underline">Sign in to use your own cards</Link>. Estimate: ignores spending caps.</>}
      </p>
    </section>
  );
}
