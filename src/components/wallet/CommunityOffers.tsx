"use client";
// Offers other members shared for one catalog card, with trust badges. Anonymous: no names or e-mails
// are ever returned by the API. Rendering is mobile-first; the parent decides what "Add to my offers" does.
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BadgeCheck, Users } from "lucide-react";
import type { CommunityOffer } from "@/lib/community-offers";
import SuggestButton from "@/components/extras/SuggestButton";
import { api, daysUntil, fmtDate, usd } from "./wallet-utils";

export type { CommunityOffer };

export const SHARE_LABEL = "Share this offer with the community (no personal info is shared)";

function BadgeFor({ o }: { o: CommunityOffer }) {
  if (o.badge === "verified")
    return (
      <span className="badge !border-emerald-200 !bg-emerald-50 !text-emerald-800">
        <BadgeCheck size={12} aria-hidden /> Verified
      </span>
    );
  if (o.badge === "conflict")
    return (
      <span className="badge badge-amber">
        <AlertTriangle size={12} aria-hidden /> Conflict
      </span>
    );
  if (o.badge === "reported")
    return (
      <span className="badge badge-blue">
        <Users size={12} aria-hidden /> Reported by {o.report_count}
      </span>
    );
  return <span className="badge">Unverified</span>;
}

function expiryText(o: CommunityOffer): { text: string; warn: boolean } {
  if (!o.expires_on) return { text: "No expiry listed", warn: false };
  const d = daysUntil(o.expires_on);
  if (o.expired || (d !== null && d < 0)) return { text: `Expired ${fmtDate(o.expires_on)}`, warn: true };
  if (d !== null && d <= 7) return { text: `Expires ${fmtDate(o.expires_on)} (${d === 0 ? "today" : `${d} day${d === 1 ? "" : "s"} left`})`, warn: true };
  return { text: `Expires ${fmtDate(o.expires_on)}`, warn: false };
}

function terms(o: CommunityOffer): string {
  const bits: string[] = [];
  if (o.amount > 0) bits.push(o.kind === "perk" ? `Worth ${usd(o.amount)}` : `${usd(o.amount)} ${o.kind === "credit" ? "credit" : "back"}`);
  if (o.min_spend > 0) bits.push(`min. spend ${usd(o.min_spend)}`);
  if (o.max_reward > 0) bits.push(`up to ${usd(o.max_reward)}`);
  return bits.join(" · ");
}

export default function CommunityOffers({
  cardId,
  onAddToMine,
}: {
  cardId: number | null;
  onAddToMine?: (o: CommunityOffer) => void;
}) {
  const [offers, setOffers] = useState<CommunityOffer[] | null>(null);
  const [showExpired, setShowExpired] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (cardId === null) return;
    const r = await api<{ offers: CommunityOffer[] }>(`/api/offers/community?card_id=${cardId}${showExpired ? "&include_expired=1" : ""}`);
    if (r.ok) {
      setOffers(r.data.offers);
      setError("");
    } else setError(r.error);
  }, [cardId, showExpired]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on card / filter change
    void load();
  }, [load]);

  async function withdraw(o: CommunityOffer) {
    setBusyId(o.id);
    const r = await api(`/api/offers/community?id=${o.id}`, { method: "DELETE" });
    setBusyId(null);
    if (!r.ok) setError(r.error);
    else await load();
  }

  if (cardId === null) {
    return <p className="text-sm text-ink-mute">Community offers are available for cards from the Khagna catalog.</p>;
  }

  return (
    <section aria-labelledby="community-offers-h" className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="community-offers-h" className="section-title">Community offers</h3>
        <button type="button" className="chip" aria-pressed={showExpired} onClick={() => setShowExpired((v) => !v)}>
          Show expired
        </button>
      </div>
      <p className="text-[12px] leading-snug text-ink-mute">
        Shared anonymously by members and not checked by Khagna unless marked Verified. Confirm the details with your issuer before relying on an offer.
      </p>

      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}

      {offers === null && !error ? (
        <div className="skeleton h-24 w-full" aria-busy="true" aria-label="Loading community offers" />
      ) : offers && offers.length === 0 ? (
        <p className="surface surface-pad text-sm text-ink-mute">No community offers for this card yet. Add one of yours and leave sharing on to start the list.</p>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {(offers ?? []).map((o) => {
            const ex = expiryText(o);
            return (
              <li key={o.id} className="surface grid grid-cols-[minmax(0,1fr)] gap-2 p-3.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <BadgeFor o={o} />
                  {o.badge === "conflict" && o.report_count > 1 && <span className="badge badge-blue">Reported by {o.report_count}</span>}
                  {o.activation_required ? <span className="badge badge-brand">Activation required</span> : null}
                  {o.kind !== "offer" && <span className="badge capitalize">{o.kind}</span>}
                </div>
                <div className="min-w-0">
                  <p className="break-words text-[15px] font-semibold leading-snug">{o.title}</p>
                  <p className="mt-0.5 break-words text-sm text-ink-soft">
                    {o.merchant && <span className="font-medium">{o.merchant}</span>}
                    {o.merchant && terms(o) ? " · " : ""}
                    {terms(o)}
                  </p>
                  <p className={`mt-0.5 text-xs ${ex.warn ? "font-medium text-amber-800" : "text-ink-mute"}`}>{ex.text}</p>
                </div>
                {o.badge === "conflict" && (
                  <p className="notice !py-2 text-[12.5px]" role="note">
                    Members report different terms for this merchant, check with your issuer.
                  </p>
                )}
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  {onAddToMine && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAddToMine(o)}>
                      Add to my offers
                    </button>
                  )}
                  {o.reported_by_me && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busyId === o.id}
                      onClick={() => void withdraw(o)}
                      title="Removes only your own report of this offer"
                      aria-label={`Report as expired or wrong: ${o.title}. This removes your report.`}
                    >
                      {busyId === o.id ? "Removing…" : "Report as expired/wrong"}
                    </button>
                  )}
                  <SuggestButton targetType="offer" targetId={o.id} label={o.title} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
