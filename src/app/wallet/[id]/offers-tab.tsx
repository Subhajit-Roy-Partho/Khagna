"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Gift, Pencil, Plus, RotateCcw, Trash2, Zap } from "lucide-react";
import type { OfferKind, UserOffer } from "@/lib/wallet-types";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import CommunityOffers from "@/components/wallet/CommunityOffers";
import { CADENCES, OFFER_KINDS, OfferSheet, type OfferPayload, type OfferPrefill } from "@/components/wallet/OfferForm";
import { api, daysUntil, fmtDate, todayISO, usd } from "@/components/wallet/wallet-utils";

const fetchOffers = (cardId: number) => api<{ offers: UserOffer[] }>(`/api/wallet/${cardId}/offers`);

function expiryBadge(o: UserOffer) {
  const d = daysUntil(o.expires_on);
  if (d === null) return null;
  if (d < 0) return <span className="badge badge-red">Expired {fmtDate(o.expires_on)}</span>;
  const when = d === 0 ? "today" : `in ${d} day${d === 1 ? "" : "s"}`;
  return (
    <span className={`badge ${d <= 30 ? "badge-amber" : ""} ${d <= 7 ? "!font-bold" : ""}`}>
      Expires {fmtDate(o.expires_on)} ({when})
    </span>
  );
}

export default function OffersTab({
  cardId, catalogId, notify, onChanged,
}: {
  cardId: number;
  /** catalog card id (null for a custom card): enables sharing and community offers */
  catalogId: number | null;
  notify: (kind: "ok" | "error", text: string) => void;
  /** open-offer counts changed: refresh the card */
  onChanged: () => Promise<void>;
}) {
  const [offers, setOffers] = useState<UserOffer[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [sheet, setSheet] = useState<{ initial: UserOffer | null; prefill?: OfferPrefill } | null>(null);
  const [del, setDel] = useState<UserOffer | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState("");

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchOffers>>) => {
    if (r.ok) {
      setOffers(r.data.offers);
      setLoadError("");
    } else setLoadError(r.error);
  }, []);
  const load = useCallback(async () => apply(await fetchOffers(cardId)), [apply, cardId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await fetchOffers(cardId);
      if (!cancelled) apply(r);
    })();
    return () => { cancelled = true; };
  }, [apply, cardId]);

  const sorted = useMemo(() => {
    const list = [...(offers ?? [])];
    // open offers first (soonest expiry first, no expiry last), used ones at the bottom
    const today = todayISO();
    const group = (o: UserOffer) => (o.used ? 2 : o.expires_on && o.expires_on < today ? 1 : 0);
    return list.sort((a, b) => {
      if (group(a) !== group(b)) return group(a) - group(b);
      if (a.expires_on && b.expires_on) return a.expires_on.localeCompare(b.expires_on);
      if (a.expires_on) return -1;
      if (b.expires_on) return 1;
      return a.title.localeCompare(b.title);
    });
  }, [offers]);

  const [today] = useState(todayISO);
  const open = sorted.filter((o) => !o.used && (!o.expires_on || o.expires_on >= today));
  const openValue = open.reduce((s, o) => s + o.amount, 0);

  async function submit(p: OfferPayload, initial: UserOffer | null): Promise<string> {
    const r = initial
      ? await api(`/api/wallet/${cardId}/offers`, { method: "PATCH", body: { offer_id: initial.id, ...p } })
      : await api(`/api/wallet/${cardId}/offers`, { method: "POST", body: { ...p, expires_on: p.expires_on || undefined, notes: p.notes || undefined } });
    if (!r.ok) return r.error;
    notify("ok", initial ? "Offer updated." : "Offer added.");
    void load();
    void onChanged();
    return "";
  }

  async function toggleUsed(o: UserOffer) {
    const next = o.used ? 0 : 1;
    const before = offers;
    // optimistic
    setOffers((cur) => (cur ?? []).map((x) => (x.id === o.id ? { ...x, used: next, used_on: next ? todayISO() : "" } : x)));
    const r = await api(`/api/wallet/${cardId}/offers`, { method: "PATCH", body: { offer_id: o.id, used: next } });
    if (r.ok) {
      notify("ok", next ? `Marked "${o.title}" as used.` : `Marked "${o.title}" as not used.`);
      void onChanged();
    } else {
      setOffers(before);
      notify("error", r.error);
    }
  }

  async function markActivated(o: UserOffer) {
    const before = offers;
    setOffers((cur) => (cur ?? []).map((x) => (x.id === o.id ? { ...x, activated: 1, activated_on: todayISO() } : x)));
    const r = await api(`/api/wallet/${cardId}/offers`, { method: "PATCH", body: { offer_id: o.id, activated: 1, activated_on: todayISO() } });
    if (r.ok) notify("ok", `Marked "${o.title}" as activated.`);
    else {
      setOffers(before);
      notify("error", r.error);
    }
  }

  async function remove() {
    if (!del) return;
    setDelBusy(true);
    setDelError("");
    const r = await api(`/api/wallet/${cardId}/offers?offer_id=${del.id}`, { method: "DELETE" });
    setDelBusy(false);
    if (r.ok) {
      setOffers((cur) => (cur ?? []).filter((x) => x.id !== del.id));
      setDel(null);
      notify("ok", "Offer deleted.");
      void onChanged();
    } else setDelError(r.error);
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="section-title">Offers, credits and perks</h2>
          <p className="text-[13px] text-ink-mute">
            {offers === null ? "Loading…" : open.length > 0 ? <><span className="tnum font-semibold text-ink">{usd(openValue)}</span> still to use across {open.length} open item{open.length === 1 ? "" : "s"}.</> : "Nothing open right now."}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setSheet({ initial: null })}>
          <Plus size={15} aria-hidden /> Add offer
        </button>
      </div>

      {loadError && (
        <div role="alert" className="notice notice-error flex flex-wrap items-center justify-between gap-2">
          <span>{loadError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Try again</button>
        </div>
      )}

      {offers === null && !loadError ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2" aria-busy="true">{[0, 1, 2].map((i) => (<div key={i} className="skeleton h-20" />))}</div>
      ) : offers && offers.length === 0 ? (
        <div className="surface surface-pad flex flex-col items-center text-center">
          <span className="icon-tile h-11 w-11" aria-hidden><Gift size={20} /></span>
          <p className="section-title mt-3">No offers yet</p>
          <p className="page-sub max-w-xs">Track statement credits, merchant offers and perks so you use them before they expire.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
          {sorted.map((o) => {
            const kind = OFFER_KINDS.find((k) => k.id === o.kind)?.label ?? o.kind;
            const cadence = CADENCES.find((c) => c.id === o.cadence)?.label ?? o.cadence;
            return (
              <li key={o.id} className={`surface p-3.5 ${o.used ? "opacity-70" : ""}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className={`break-words text-[15px] font-semibold text-ink ${o.used ? "line-through" : ""}`}>{o.title}</p>
                    {o.merchant && <p className="break-words text-[12.5px] text-ink-soft">{o.merchant}</p>}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="badge badge-blue">{kind}</span>
                      <span className="badge">{cadence}</span>
                      {o.activation_required ? (o.activated ? <span className="badge badge-brand">Activated</span> : <span className="badge badge-amber">Needs activation</span>) : null}
                      {o.used ? <span className="badge badge-brand">Used{o.used_on ? ` ${fmtDate(o.used_on)}` : ""}</span> : expiryBadge(o)}
                    </div>
                  </div>
                  <p className="tnum shrink-0 text-lg font-semibold text-ink">{usd(o.amount)}</p>
                </div>
                {o.notes && <p className="mt-1.5 break-words text-[12.5px] text-ink-soft">{o.notes}</p>}
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button type="button" className="btn btn-secondary btn-sm min-h-[44px]" onClick={() => void toggleUsed(o)}>
                    {o.used ? <><RotateCcw size={14} aria-hidden /> Mark unused</> : <><Check size={14} aria-hidden /> Mark used</>}
                  </button>
                  {o.activation_required && !o.activated && !o.used ? (
                    <button type="button" className="btn btn-secondary btn-sm min-h-[44px]" onClick={() => void markActivated(o)}>
                      <Zap size={14} aria-hidden /> Mark activated
                    </button>
                  ) : null}
                  <button type="button" className="btn btn-ghost btn-sm min-h-[44px]" onClick={() => setSheet({ initial: o })}>
                    <Pencil size={14} aria-hidden /> Edit
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm min-h-[44px] text-red-700" aria-label={`Delete ${o.title}`} onClick={() => { setDelError(""); setDel(o); }}>
                    <Trash2 size={14} aria-hidden /> Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {sheet && (
        <OfferSheet open initial={sheet.initial} prefill={sheet.prefill} shareable={catalogId !== null} onClose={() => setSheet(null)} onSubmit={(p) => submit(p, sheet.initial)} />
      )}

      <div className="mt-2 border-t border-line pt-5">
        <CommunityOffers
          cardId={catalogId}
          onAddToMine={(o) =>
            setSheet({
              initial: null,
              prefill: { title: o.title, kind: o.kind as OfferKind, amount: o.amount, expires_on: o.expires_on, merchant: o.merchant, activation_required: o.activation_required ? 1 : 0 },
            })
          }
        />
      </div>
      {del && (
        <ConfirmDialog
          open
          title="Delete this offer?"
          message={`"${del.title}" will be removed from this card.`}
          confirmLabel="Delete"
          busy={delBusy}
          error={delError}
          onConfirm={remove}
          onCancel={() => setDel(null)}
        />
      )}
    </div>
  );
}
