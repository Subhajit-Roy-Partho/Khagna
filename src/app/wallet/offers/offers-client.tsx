"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronLeft, ExternalLink, ScanText } from "lucide-react";
import type { CommunityOffer } from "@/lib/community-offers";
import type { UserOffer } from "@/lib/wallet-types";
import { api, daysUntil, fmtDate, todayISO, usd } from "@/components/wallet/wallet-utils";

type MyOffer = UserOffer & { card_name: string; card_last4: string };

/** Where each bank lists its shopping and card-linked offers (sign-in happens on their site). */
const SOURCES = [
  { name: "Chase Offers", href: "https://www.chase.com/personal/offers" },
  { name: "Capital One Offers", href: "https://capitaloneoffers.com/" },
  { name: "Capital One Shopping", href: "https://capitaloneshopping.com/" },
  { name: "Amex Offers", href: "https://global.americanexpress.com/offers" },
  { name: "PayPal Offers", href: "https://www.paypal.com/offers" },
  { name: "U.S. Bank", href: "https://www.usbank.com/" },
  { name: "Barclays", href: "https://www.barclaycardus.com/" },
  { name: "Bilt", href: "https://www.bilt.com/wallet" },
];

function when(expires: string) {
  const d = daysUntil(expires);
  if (d === null) return "No expiry listed";
  if (d < 0) return `Expired ${fmtDate(expires)}`;
  return `Expires ${fmtDate(expires)}${d <= 14 ? ` (${d === 0 ? "today" : `${d} day${d === 1 ? "" : "s"} left`})` : ""}`;
}

const matches = (q: string, ...fields: string[]) => !q || fields.join(" ").toLowerCase().includes(q.toLowerCase());

export default function OffersClient() {
  const [mine, setMine] = useState<MyOffer[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [shared, setShared] = useState<CommunityOffer[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [today] = useState(todayISO);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [m, c] = await Promise.all([
        api<{ offers: MyOffer[] }>("/api/wallet/offers"),
        api<{ offers: CommunityOffer[] }>("/api/offers/community"),
      ]);
      if (cancelled) return;
      if (m.ok) setMine(m.data.offers);
      else if (/sign ?in|unauthor/i.test(m.error)) setSignedOut(true);
      else setError(m.error);
      if (c.ok) setShared(c.data.offers);
      else setError(c.error);
    })();
    return () => { cancelled = true; };
  }, []);

  const open = (mine ?? []).filter((o) => !o.used && (!o.expires_on || o.expires_on >= today) && matches(q, o.title, o.merchant, o.card_name));
  const others = (shared ?? []).filter((o) => matches(q, o.title, o.merchant, o.card_name, o.card_bank));

  return (
    <div className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <div>
        <Link href="/wallet" className="btn btn-ghost btn-sm min-h-11 -ml-2"><ChevronLeft size={15} aria-hidden /> Wallet</Link>
        <h1 className="page-title">Offers</h1>
        <p className="page-sub">Shopping offers and card credits, in one place.</p>
      </div>

      <label className="grid gap-1">
        <span className="sr-only">Search offers</span>
        <input type="search" className="input" placeholder="Search a store or card" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>

      {error && <p role="alert" className="notice notice-error">{error}</p>}

      <section aria-labelledby="my-offers" className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <h2 id="my-offers" className="section-title">On your cards</h2>
        {signedOut ? (
          <p className="surface surface-pad text-sm text-ink-mute">
            <Link href="/signin?callbackUrl=%2Fwallet%2Foffers" className="underline">Sign in</Link> to see the offers saved on your cards.
          </p>
        ) : mine === null ? (
          <div className="skeleton h-20" aria-busy="true" />
        ) : open.length === 0 ? (
          <p className="surface surface-pad text-sm text-ink-mute">{q ? "No match on your cards." : "No open offers yet. Scan your bank's offers page below, or add one from a card."}</p>
        ) : (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
            {open.map((o) => (
              <li key={o.id} className="surface p-3.5">
                <Link href={`/wallet/${o.user_card_id}`} className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block break-words text-[15px] font-semibold text-ink">{o.title}</span>
                    <span className="block break-words text-[12.5px] text-ink-soft">{[o.merchant, o.card_name].filter(Boolean).join(" · ")}</span>
                    <span className="block text-[12px] text-ink-mute">{when(o.expires_on)}{o.activation_required && !o.activated ? " · add it to your card first" : ""}</span>
                  </span>
                  {o.amount > 0 && <span className="tnum shrink-0 text-lg font-semibold text-ink">{usd(o.amount)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {!signedOut && (
          <Link href="/wallet/ai-import" className="btn btn-secondary justify-self-start"><ScanText size={15} aria-hidden /> Add offers from a page or screenshot</Link>
        )}
      </section>

      <section aria-labelledby="shared-offers" className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <div>
          <h2 id="shared-offers" className="section-title">Shared with everyone</h2>
          <p className="text-[12.5px] text-ink-mute">Shared anonymously by members. Banks target offers per card holder, so check that yours shows it too.</p>
        </div>
        {shared === null && !error ? (
          <div className="skeleton h-20" aria-busy="true" />
        ) : others.length === 0 ? (
          <p className="surface surface-pad text-sm text-ink-mute">{q ? "No match." : "Nothing shared yet."}</p>
        ) : (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-2">
            {others.map((o) => (
              <li key={o.id} className="surface p-3.5">
                <p className="break-words text-[15px] font-semibold leading-snug text-ink">{o.title}</p>
                <p className="break-words text-[12.5px] text-ink-soft">{[o.merchant, o.card_name].filter(Boolean).join(" · ")}</p>
                <p className="text-[12px] text-ink-mute">{when(o.expires_on)}{o.activation_required ? " · activation needed" : ""}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="offer-sources" className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-2">
        <h2 id="offer-sources" className="section-title">Find offers at your bank</h2>
        <ul className="flex flex-wrap gap-2">
          {SOURCES.map((s) => (
            <li key={s.name}>
              <a href={s.href} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm min-h-11">{s.name} <ExternalLink size={13} aria-hidden /></a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
