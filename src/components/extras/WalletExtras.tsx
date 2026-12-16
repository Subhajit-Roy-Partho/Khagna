"use client";
// Wallet "Extra benefits": extras that apply to the cards in the wallet, with the user's own
// Activate / Hide state. One fetch (GET /api/extras?mine=1), started by the wallet page next to /api/wallet.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, Eye, EyeOff, Sparkles } from "lucide-react";
import type { WalletCard } from "@/lib/wallet-types";
import { api, fmtDate } from "@/components/wallet/wallet-utils";
import ExtraCard from "./ExtraCard";
import SuggestButton from "./SuggestButton";
import { stateOf } from "./extra-utils";
import { on, type Extra, type ExtraState } from "./types";

export function useMyExtras() {
  const [extras, setExtras] = useState<Extra[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const r = await api<{ extras: Extra[] }>("/api/extras?mine=1");
    if (r.ok) {
      setExtras(r.data.extras);
      setError("");
    } else setError(r.error);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- single fetch on mount
    void load();
  }, [load]);
  return { extras, setExtras, error, reload: load };
}

type Mine = ExtraState;
const mineOf = (e: Extra): { activated: boolean; activated_on: string; hidden: boolean } => ({
  activated: on(e.mine_state?.activated),
  activated_on: e.mine_state?.activated_on ?? "",
  hidden: on(e.mine_state?.hidden),
});

export default function WalletExtras({
  extras,
  setExtras,
  error,
  onRetry,
  cards,
}: {
  extras: Extra[] | null;
  setExtras: React.Dispatch<React.SetStateAction<Extra[] | null>>;
  error: string;
  onRetry: () => void;
  cards: WalletCard[];
}) {
  const [showExpired, setShowExpired] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");

  const groups = useMemo(() => {
    const live: Extra[] = [];
    const expired: Extra[] = [];
    const hidden: Extra[] = [];
    for (const e of extras ?? []) {
      if (mineOf(e).hidden) hidden.push(e);
      else if (stateOf(e).state === "expired") expired.push(e);
      else live.push(e);
    }
    // soonest expiry first: expiring-soon items naturally lead
    const byDate = (a: Extra, b: Extra) => a.expires_on.localeCompare(b.expires_on);
    return { live: live.sort(byDate), expired: expired.sort(byDate), hidden: hidden.sort(byDate) };
  }, [extras]);

  const scopeOf = useCallback(
    (e: Extra): string => {
      // the server tells which of the user's wallet cards an extra applies to
      const names = (e.for_wallet_cards ?? []).map((id) => cards.find((x) => x.id === id)?.display_name).filter((n): n is string => !!n);
      const shown = names.length ? (names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ")) : e.card_name;
      if (e.card_id) return shown || "";
      return shown ? `${shown} (all ${e.bank} cards)` : `All ${e.bank} cards`;
    },
    [cards]
  );

  async function setState(e: Extra, patch: { activated?: boolean; hidden?: boolean }) {
    setBusyId(e.id);
    setActionError("");
    const before = e.mine_state;
    const today = new Date().toISOString().slice(0, 10);
    const optimistic: Mine = {
      activated: patch.activated ?? mineOf(e).activated,
      activated_on: patch.activated === undefined ? mineOf(e).activated_on : patch.activated ? today : "",
      hidden: patch.hidden ?? mineOf(e).hidden,
    };
    setExtras((xs) => (xs ?? []).map((x) => (x.id === e.id ? { ...x, mine_state: optimistic } : x)));
    const r = await api<{ state?: Mine }>(`/api/extras/${e.id}/state`, { method: "PUT", body: patch });
    setBusyId(null);
    if (r.ok) {
      const st = r.data.state;
      if (st) setExtras((xs) => (xs ?? []).map((x) => (x.id === e.id ? { ...x, mine_state: { ...optimistic, ...st } } : x)));
    } else {
      setExtras((xs) => (xs ?? []).map((x) => (x.id === e.id ? { ...x, mine_state: before } : x)));
      setActionError(r.error);
    }
  }

  const renderExtra = (e: Extra) => {
    const m = mineOf(e);
    const needsAct = on(e.activation_required);
    const expired = stateOf(e).state === "expired";
    return (
      <li key={e.id}>
        <ExtraCard extra={e} scope={scopeOf(e)}>
          {needsAct && !expired && (
            <button
              type="button"
              role="switch"
              aria-checked={m.activated}
              aria-label={`Activated: ${e.title}`}
              disabled={busyId === e.id}
              onClick={() => void setState(e, { activated: !m.activated })}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold ${m.activated ? "border-brand bg-brand-soft text-brand-strong" : "border-line-strong bg-white text-ink-soft"}`}
            >
              <span aria-hidden className={`relative inline-block h-5 w-9 shrink-0 rounded-full transition ${m.activated ? "bg-brand" : "bg-slate-300"}`}>
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${m.activated ? "left-[18px]" : "left-0.5"}`} />
              </span>
              {m.activated ? (m.activated_on ? `Activated ${fmtDate(m.activated_on)}` : "Activated") : "Activate"}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busyId === e.id}
            onClick={() => void setState(e, { hidden: !m.hidden })}
            aria-label={`${m.hidden ? "Unhide" : "Hide"} ${e.title}`}
          >
            {m.hidden ? <Eye size={13} aria-hidden /> : <EyeOff size={13} aria-hidden />} {m.hidden ? "Unhide" : "Hide"}
          </button>
          <SuggestButton targetType="extra" targetId={e.id} label={e.title} text="Flag" />
        </ExtraCard>
      </li>
    );
  };

  const total = (extras ?? []).length;
  return (
    <section id="extras" aria-labelledby="wallet-extras-h" className="grid grid-cols-[minmax(0,1fr)] gap-3 scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="wallet-extras-h" className="section-title flex items-center gap-2">
          <Sparkles size={16} className="text-brand-strong" aria-hidden /> Extra benefits
          {extras && <span className="badge tnum">{total}</span>}
        </h2>
      </div>
      <p className="text-[12.5px] leading-snug text-ink-mute">
        Portals, extensions and activate-for-more perks for the cards you own, soonest expiry first. Activation is tracked only for you.
      </p>

      {error && (
        <div role="alert" className="notice notice-error flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>Try again</button>
        </div>
      )}
      {actionError && <p role="alert" className="notice notice-error">{actionError}</p>}

      {extras === null && !error ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2" aria-busy="true" aria-label="Loading extra benefits">
          {[0, 1].map((i) => (<div key={i} className="skeleton h-28" />))}
        </div>
      ) : extras && total === 0 ? (
        <p className="surface surface-pad text-sm text-ink-mute">
          No extra benefits for your cards yet. Open a card on the <Link href="/cards" className="font-semibold text-brand-strong underline">Cards page</Link> to add one.
        </p>
      ) : (
        <>
          {groups.live.length > 0 ? (
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">{groups.live.map(renderExtra)}</ul>
          ) : (
            extras && <p className="text-sm text-ink-mute">Nothing current. Everything is expired or hidden.</p>
          )}
          {groups.expired.length > 0 && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
              <button type="button" className="chip w-fit" aria-expanded={showExpired} onClick={() => setShowExpired((v) => !v)}>
                Expired <span className="tnum opacity-70">{groups.expired.length}</span>
                <ChevronDown size={14} className={showExpired ? "rotate-180" : ""} aria-hidden />
              </button>
              {showExpired && <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">{groups.expired.map(renderExtra)}</ul>}
            </div>
          )}
          {groups.hidden.length > 0 && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
              <button type="button" className="chip w-fit" aria-expanded={showHidden} onClick={() => setShowHidden((v) => !v)}>
                Hidden <span className="tnum opacity-70">{groups.hidden.length}</span>
                <ChevronDown size={14} className={showHidden ? "rotate-180" : ""} aria-hidden />
              </button>
              {showHidden && <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">{groups.hidden.map(renderExtra)}</ul>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
