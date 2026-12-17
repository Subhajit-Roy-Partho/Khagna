"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Check, ChevronDown, CreditCard, ExternalLink, Fuel, Gift, Globe, Info, Pill, Plane, Plus, Search,
  ShoppingCart, Sparkles, Trophy, Utensils, Wallet, X, Store, Smartphone, Bus, Clapperboard, type LucideIcon,
} from "lucide-react";
import { getOwned, toggleOwned, getOwnedOnly, setOwnedOnly } from "@/lib/owned-cards";
import { walletRankId, walletToRankable } from "@/lib/wallet-engine";
import { HOLDER_TYPES, type WalletCard } from "@/lib/wallet-types";
import { hasActiveSignup } from "@/lib/signup-bonus";
import BonusProgress, { BonusStatusBadge } from "@/components/wallet/BonusProgress";
import { fmtDate, webHref } from "@/components/wallet/wallet-utils";
import ExtraCard from "@/components/extras/ExtraCard";
import { CompareBar, CompareToggle } from "@/components/cards/CompareControls";
import type { Extra } from "@/components/extras/types";
import {
  CATEGORIES, genericFor, merchantById, merchantsFor, money, rankCards, formatRate, rewardLabel, searchMerchants,
  type CardRow, type CardWithBenefits, type CategoryId, type Merchant, type Ranked, type SortMode, type BenefitRow,
} from "@/lib/card-match";

const CAT_ICON: Record<CategoryId, LucideIcon> = {
  grocery: ShoppingCart, dining: Utensils, fuel: Fuel, travel: Plane, online: Globe, pharmacy: Pill,
  shopping: Store, utilities: Smartphone, transit: Bus, entertainment: Clapperboard, other: Wallet,
};

const SPEND_PRESETS = [100, 250, 500, 1000];

function selectionFrom(store?: string, cat?: string): { cat: CategoryId; merchant: string } {
  const m = merchantById(store);
  if (m) return { cat: m.category, merchant: m.id };
  const c = CATEGORIES.find((x) => x.id === cat);
  const id: CategoryId = c ? c.id : "grocery";
  return { cat: id, merchant: genericFor(id).id };
}

export default function CardFinder({ initialStore, initialCat }: { initialStore?: string; initialCat?: string }) {
  const { data: session, status } = useSession();
  const signedIn = status === "authenticated";
  const isAdmin = session?.user?.role === "admin";

  const [data, setData] = useState<CardWithBenefits[] | null>(null);
  const [wallet, setWallet] = useState<WalletCard[] | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [sel, setSel] = useState(() => selectionFrom(initialStore, initialCat));
  const [spend, setSpend] = useState(400);
  const [includeCond, setIncludeCond] = useState(false);
  const [sort, setSort] = useState<SortMode>("rate");
  const [owned, setOwned] = useState<number[]>(() => getOwned());
  const [mineOnly, setMineOnly] = useState(() => getOwnedOnly());
  const [showAll, setShowAll] = useState(false);
  const [bonusOnly, setBonusOnly] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [extras, setExtras] = useState<Extra[] | null>(null);

  const merchant: Merchant = merchantById(sel.merchant) ?? genericFor(sel.cat);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/cards");
        const j = await r.json();
        if (cancelled) return;
        if (!j.ok) throw new Error(j.error || "Could not load cards");
        setData((j.results as { card: CardRow; benefits: BenefitRow[] }[]).map((x) => ({ card: x.card, benefits: x.benefits })));
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "Could not load cards");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Extra benefits: one GET after the cards are on screen, never blocks the first render, failure is silent.
  const cardsReady = data !== null;
  useEffect(() => {
    if (!cardsReady) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/extras");
        const j = await r.json();
        if (!cancelled && j?.ok && Array.isArray(j.extras)) setExtras(j.extras as Extra[]);
      } catch { /* the pill is optional */ }
    })();
    return () => { cancelled = true; };
  }, [cardsReady]);
  const extrasFor = useMemo(() => {
    const byCard = new Map<number, Extra[]>();
    const byBank = new Map<string, Extra[]>();
    for (const e of extras ?? []) {
      if (e.status === "removed" || e.state === "expired") continue;
      if (e.card_id) byCard.set(e.card_id, [...(byCard.get(e.card_id) ?? []), e]);
      else if (e.bank) byBank.set(e.bank.trim().toLowerCase(), [...(byBank.get(e.bank.trim().toLowerCase()) ?? []), e]);
    }
    return (card: CardRow): Extra[] => (card.id > 0 ? [...(byCard.get(card.id) ?? []), ...(byBank.get(String(card.bank).trim().toLowerCase()) ?? [])] : []);
  }, [extras]);

  const loadWallet = useCallback(async () => {
    try {
      const r = await fetch("/api/wallet");
      const j = await r.json();
      if (j.ok) setWallet(j.cards as WalletCard[]);
    } catch { /* guests and offline: the local list is used */ }
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async fetch result, not derived state
    void loadWallet();
  }, [signedIn, loadWallet]);

  // keep the URL shareable (/cards?store=costco) without re-rendering
  useEffect(() => {
    const sp = new URLSearchParams();
    if (merchant.generic) sp.set("cat", merchant.category);
    else sp.set("store", merchant.id);
    // keep the router's own history state: on a direct page load this effect runs before Next patches history, and
    // replacing the state with null would make Back ignore the entry (it showed the previous page under a /cards URL)
    window.history.replaceState(window.history.state, "", `/cards?${sp}`);
  }, [merchant]);

  // Signed-in: the user's real cards replace their catalog twins (picked categories,
  // holder fee overrides) and custom cards join the list. Guests: catalog as-is.
  const activeWallet = useMemo(() => (signedIn && wallet ? wallet.filter((w) => w.status === "active") : []), [signedIn, wallet]);
  const rankable = useMemo(() => {
    if (!data) return null;
    if (!activeWallet.length) return data;
    const byCard = new Map<number, WalletCard>();
    for (const w of activeWallet) if (w.card_id !== null && !byCard.has(w.card_id)) byCard.set(w.card_id, w);
    const out = data.map((d) => { const w = byCard.get(d.card.id); return w ? walletToRankable(w) : d; });
    for (const w of activeWallet) if (w.card_id === null) out.push(walletToRankable(w));
    return out;
  }, [data, activeWallet]);

  const ranked: Ranked[] = useMemo(
    () => (rankable ? rankCards(rankable, merchant, { monthlySpend: spend, includeConditional: includeCond, sort }) : []),
    [rankable, merchant, spend, includeCond, sort]
  );

  const walletByRank = useMemo(() => new Map(activeWallet.map((w) => [walletRankId(w), w])), [activeWallet]);
  const mine = useMemo(() => (signedIn && wallet ? new Set(walletByRank.keys()) : new Set(owned)), [signedIn, wallet, walletByRank, owned]);
  const ownedCount = signedIn && wallet ? walletByRank.size : owned.length;
  // a wallet card whose bonus the holder is "not pursuing" is neither highlighted nor counted
  const liveBonus = (r: Ranked) => !walletByRank.get(r.card.id)?.bonus_skipped && hasActiveSignup(r.card);
  const bonusCount = useMemo(() => ranked.filter((r) => !walletByRank.get(r.card.id)?.bonus_skipped && hasActiveSignup(r.card)).length, [ranked, walletByRank]);
  const visible = ranked.filter((r) => (!mineOnly || mine.has(r.card.id)) && (!bonusOnly || liveBonus(r)));
  const top = ranked[0];
  const bestMine = ranked.find((r) => mine.has(r.card.id));
  const walletLoading = signedIn && !wallet;
  const shown = showAll || mineOnly ? visible : visible.slice(0, 8);

  function pickCategory(cat: CategoryId) {
    setSel({ cat, merchant: genericFor(cat).id });
    setShowAll(false);
    setOpenId(null);
  }
  function pickMerchant(m: Merchant) {
    setSel({ cat: m.category, merchant: m.id });
    setShowAll(false);
    setOpenId(null);
  }
  async function flipOwned(id: number) {
    setActionError("");
    if (!signedIn) { setOwned(toggleOwned(id)); return; }
    if (mine.has(id)) return; // removing a card is done in the wallet (it holds history)
    setAdding(id);
    try {
      const r = await fetch("/api/wallet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ card_id: id }) });
      const j = await r.json();
      if (!j.ok) setActionError(j.error || "Could not add the card.");
      else await loadWallet();
    } catch {
      setActionError("Could not reach the server. Check your connection.");
    } finally {
      setAdding(null);
    }
  }
  function flipMineOnly(v: boolean) { setOwnedOnly(v); setMineOnly(v); }

  return (
    <div className="grid gap-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Card finder</h1>
          <p className="page-sub">Tell us where you&apos;re paying. We rank every card by what it earns there.</p>
        </div>
        <Link href={isAdmin ? "#add-card" : "/wallet"} className="btn btn-secondary btn-sm">
          <Plus size={15} aria-hidden /> {isAdmin ? "Add to catalog" : "My wallet"}
        </Link>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        {/* ------------------------------------------------ controls */}
        <aside className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-5 lg:sticky lg:top-20">
          <StorePicker merchant={merchant} onPick={pickMerchant} />

          <fieldset className="min-w-0">
            <legend className="field-label">1 · What are you buying?</legend>
            <div role="radiogroup" aria-label="Spending category" className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-7 lg:grid-cols-2">
              {CATEGORIES.map((c) => {
                const Icon = CAT_ICON[c.id];
                const active = sel.cat === c.id;
                return (
                  <button
                    key={c.id}
                    role="radio"
                    aria-checked={active}
                    onClick={() => pickCategory(c.id)}
                    className={`flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-center text-[12px] font-medium leading-tight transition lg:min-h-[52px] lg:flex-row lg:justify-start lg:gap-2.5 lg:px-3 lg:text-left lg:text-[13px] ${
                      active ? "border-brand bg-brand-soft text-brand-strong shadow-xs" : "border-line bg-white text-ink-soft hover:border-line-strong"
                    }`}
                  >
                    <Icon size={20} aria-hidden className={active ? "text-brand" : "text-ink-mute"} />
                    <span>
                      {c.label}
                      <span className="hidden text-[11px] font-normal text-ink-mute lg:block">{c.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {merchantsFor(sel.cat).length > 1 && (
            <fieldset className="min-w-0">
              <legend className="field-label">2 · Which store? <span className="font-normal text-ink-mute">(optional)</span></legend>
              <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1 lg:flex-wrap lg:overflow-visible">
                {merchantsFor(sel.cat).map((m) => (
                  <button key={m.id} className="chip shrink-0" aria-pressed={merchant.id === m.id} onClick={() => pickMerchant(m)}>
                    {m.generic ? "Any" : m.name}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <div>
            <label htmlFor="spend" className="field-label">3 · Typical monthly spend here</label>
            <div className="relative mt-1.5">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-mute">$</span>
              <input
                id="spend" type="number" inputMode="numeric" min={0} step={50}
                value={spend} onChange={(e) => setSpend(Math.max(0, Number(e.target.value) || 0))}
                className="input tnum !mt-0 pl-7"
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SPEND_PRESETS.map((v) => (
                <button key={v} className="chip !h-8 !px-3 text-xs" aria-pressed={spend === v} onClick={() => setSpend(v)}>{money(v)}</button>
              ))}
            </div>
          </div>

          <details className="group rounded-xl border border-line px-3 py-2 text-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-ink-soft">
              Ranking options <ChevronDown size={16} className="transition group-open:rotate-180" aria-hidden />
            </summary>
            <div className="mt-3 grid gap-3">
              <div>
                <span className="field-label">Rank by</span>
                <div className="segmented mt-1.5 w-full [&>button]:flex-1">
                  <button aria-pressed={sort === "rate"} onClick={() => setSort("rate")}>Highest reward</button>
                  <button aria-pressed={sort === "value"} onClick={() => setSort("value")}>Net of fee</button>
                </div>
              </div>
              <label className="flex cursor-pointer items-start gap-2 text-[13px] text-ink-soft">
                <input type="checkbox" checked={includeCond} onChange={(e) => setIncludeCond(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
                <span>Include rotating / top-category offers<span className="block text-xs text-ink-mute">Only paid if the category is active or your top spend.</span></span>
              </label>
            </div>
          </details>
        </aside>

        {/* ------------------------------------------------ results */}
        <section aria-live="polite" className="grid min-w-0 gap-4">
          {loadError && <p className="notice notice-error">Could not load cards: {loadError}</p>}
          {!data && !loadError && <ResultsSkeleton />}

          {data && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-ink-soft">
                  Best cards for <b className="text-ink">{merchant.generic ? CATEGORIES.find((c) => c.id === merchant.category)?.label : merchant.name}</b>
                  <span className="text-ink-mute">
                    {mineOnly
                      ? ` · showing your ${visible.length} ${visible.length === 1 ? "card" : "cards"} (of ${ranked.length})`
                      : bonusOnly
                        ? ` · ${visible.length} with a sign-up bonus (of ${ranked.length})`
                        : ` · ${ranked.length} cards compared`}
                  </span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {bonusCount > 0 && (
                    <button
                      type="button"
                      className="chip"
                      aria-pressed={bonusOnly}
                      onClick={() => { setBonusOnly((v) => !v); setShowAll(false); setOpenId(null); }}
                      title="Only cards with a current sign-up bonus"
                    >
                      <Gift size={14} aria-hidden /> Sign-up bonus <span className="tnum opacity-70">{bonusCount}</span>
                    </button>
                  )}
                  <div className="segmented" role="group" aria-label="Which cards to show">
                    <button aria-pressed={!mineOnly} onClick={() => flipMineOnly(false)}>All cards</button>
                    <button aria-pressed={mineOnly} onClick={() => flipMineOnly(true)}>My cards{ownedCount ? ` (${ownedCount})` : ""}</button>
                  </div>
                </div>
              </div>

              {actionError && <p className="notice notice-error">{actionError}</p>}

              {merchant.note && (
                <p className="notice notice-info flex items-start gap-2"><Info size={16} className="mt-0.5 shrink-0" aria-hidden />{merchant.note}</p>
              )}

              {mineOnly && ownedCount === 0 && walletLoading && (
                <p className="notice">Loading your wallet…</p>
              )}

              {mineOnly && ownedCount === 0 && !walletLoading && (
                <div className="notice flex flex-wrap items-center justify-between gap-2">
                  <span>You haven&apos;t marked any cards as yours yet. Tap <b>{signedIn ? "Add to my wallet" : "Add to my cards"}</b> on a card, or browse all cards.</span>
                  <button className="btn btn-secondary btn-sm" onClick={() => flipMineOnly(false)}>Show all cards</button>
                </div>
              )}

              {!mineOnly && bestMine && top && bestMine.card.id !== top.card.id && (
                <div className="surface surface-pad flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 text-sm">
                    <span className="icon-tile"><Wallet size={18} aria-hidden /></span>
                    <span>
                      <span className="eyebrow block">Best in your wallet</span>
                      <b>{bestMine.card.name}</b> <span className="text-ink-mute">· {formatRate(bestMine.rate, bestMine.rewardType)} {rewardLabel(bestMine.rewardType)}</span>
                    </span>
                  </div>
                  <button className="btn btn-secondary btn-sm" onClick={() => flipMineOnly(true)}>Show my cards only</button>
                </div>
              )}

              {visible.length === 0 && !(mineOnly && ownedCount === 0) && !walletLoading && (
                <p className="rounded-xl border border-dashed border-line-strong p-8 text-center text-sm text-ink-mute">
                  {bonusOnly ? "No card with a sign-up bonus matches here. Turn off the Sign-up bonus filter to see every card." : "No card in the catalog earns a bonus here. Try another category or turn on rotating offers."}
                </p>
              )}

              {visible[0] && (
                <TopPick r={visible[0]} extras={extrasFor(visible[0].card)} merchant={merchant} spend={spend} mine={mine.has(visible[0].card.id)} wallet={walletByRank.get(visible[0].card.id)} signedIn={signedIn} busy={adding === visible[0].card.id} onMine={flipOwned} />
              )}

              {shown.length > 1 && (
                <ol className="surface divide-y divide-line overflow-hidden">
                  {shown.slice(1).map((r, i) => (
                    <CardRowItem
                      key={r.card.id} r={r} extras={extrasFor(r.card)} rank={i + 2} spend={spend}
                      open={openId === r.card.id} onToggle={() => setOpenId(openId === r.card.id ? null : r.card.id)}
                      mine={mine.has(r.card.id)} wallet={walletByRank.get(r.card.id)} signedIn={signedIn} busy={adding === r.card.id} onMine={flipOwned}
                    />
                  ))}
                </ol>
              )}

              {!mineOnly && visible.length > 8 && (
                <button className="btn btn-secondary mx-auto" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? "Show fewer" : `Show all ${visible.length} cards`}
                </button>
              )}

              <p className="text-xs leading-relaxed text-ink-mute">
                Rates come from public issuer pages and may change. Points and miles are converted to cash value using typical program values (about 1¢, lower for hotel points), and spending caps are approximated, so
                treat the yearly figure as an estimate and confirm eligible merchants with the issuer. Superstores and warehouse clubs are often
                excluded from supermarket bonuses.
              </p>
            </>
          )}
        </section>
      </div>

      {isAdmin && <AddCardForm />}
      <CompareBar />
    </div>
  );
}

/* ====================================================================== */

function StorePicker({ merchant, onPick }: { merchant: Merchant; onPick: (m: Merchant) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const results = useMemo(() => searchMerchants(q, 7), [q]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  function choose(m: Merchant) {
    onPick(m);
    setQ("");
    setOpen(false);
  }

  return (
    <div ref={boxRef} className="relative">
      <label htmlFor="store-search" className="field-label">Search a store or merchant</label>
      <div className="relative mt-1.5">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" aria-hidden />
        <input
          id="store-search" role="combobox" aria-expanded={open && results.length > 0} aria-controls="store-results" aria-autocomplete="list"
          autoComplete="off" enterKeyHint="search" value={q} placeholder={`e.g. Costco, Fry's, Delta, Starbucks`}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter" && results[active]) { e.preventDefault(); choose(results[active]); }
            else if (e.key === "Escape") setOpen(false);
          }}
          className="input !mt-0 pl-9"
        />
        {q && (
          <button aria-label="Clear search" onClick={() => { setQ(""); setOpen(false); }} className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-ink-mute hover:bg-canvas">
            <X size={15} aria-hidden />
          </button>
        )}
      </div>
      {open && q.trim() && (
        <ul id="store-results" role="listbox" className="absolute z-30 mt-1 w-full overflow-hidden rounded-xl border border-line bg-white shadow-xl">
          {results.length === 0 && <li className="px-3 py-3 text-sm text-ink-mute">No match. Pick a category below instead.</li>}
          {results.map((m, i) => {
            const Icon = CAT_ICON[m.category];
            return (
              <li key={m.id} role="option" aria-selected={i === active}>
                <button
                  onMouseEnter={() => setActive(i)} onClick={() => choose(m)}
                  className={`flex min-h-[44px] w-full items-center gap-3 px-3 py-2 text-left text-sm ${i === active ? "bg-canvas" : ""}`}
                >
                  <Icon size={16} className="text-ink-mute" aria-hidden />
                  <span className="font-medium">{m.name}</span>
                  <span className="ml-auto text-xs text-ink-mute">{CATEGORIES.find((c) => c.id === m.category)?.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!open && !merchant.generic && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-mute">
          <Check size={13} className="text-brand" aria-hidden /> Showing <b className="text-ink-soft">{merchant.name}</b>
        </p>
      )}
    </div>
  );
}

function CardArt({ card, size = "md" }: { card: CardRow; size?: "sm" | "md" }) {
  const dims = size === "md" ? "h-[68px] w-[108px]" : "h-10 w-16";
  const [failed, setFailed] = useState(false);
  if (card.image_url && !failed) {
    // Hotlinked issuer art (or a user upload): a dead link falls back to the tile below.
    return (
      // eslint-disable-next-line @next/next/no-img-element -- external issuer / Cloudinary image
      <img
        src={card.image_url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dims} shrink-0 rounded-lg border border-line bg-white object-contain`}
      />
    );
  }
  return (
    <span className={`${dims} relative shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-slate-800 to-slate-600 p-2 text-white shadow-sm`} aria-hidden>
      <CreditCard size={size === "md" ? 16 : 12} className="opacity-80" />
      <span className={`absolute bottom-1.5 left-2 right-2 truncate font-semibold uppercase tracking-wide opacity-90 ${size === "md" ? "text-[10px]" : "text-[7px]"}`}>
        {card.bank.replace(/\(.*\)/, "").trim()}
      </span>
    </span>
  );
}

function formatEff(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

function benefitCaveats(r: Ranked): string[] {
  const c: string[] = [];
  if (r.best.benefit.cap) c.push(r.best.benefit.cap);
  c.push(...r.best.notes);
  return c;
}

function Estimate({ r, spend }: { r: Ranked; spend: number }) {
  const fee = Number(r.card.annual_fee) || 0;
  return (
    <div className="text-right text-xs text-ink-mute">
      <div><span className="tnum font-semibold text-ink-soft">≈ {money(r.yearlyReward)}</span> / yr at {money(spend)}/mo</div>
      <div className="tnum">{fee > 0 ? `${money(r.netValue)} after ${money(fee)} fee` : "No annual fee"}</div>
    </div>
  );
}

/** Highlight a sign-up bonus unless the holder marked it "not pursuing". */
function bonusShown(card: CardRow, wallet?: WalletCard): boolean {
  if (wallet?.bonus_skipped) return false;
  return hasActiveSignup(card) || !!wallet?.bonus;
}

/** Sign-up bonus of a catalog card; the holder's tracked progress replaces the offer when they own the card. */
function SignupBlock({ card, wallet, detailed }: { card: CardRow; wallet?: WalletCard; detailed: boolean }) {
  const skipped = !!wallet?.bonus_skipped;
  const offer = !skipped && hasActiveSignup(card);
  const tracked = wallet?.bonus && wallet.bonus.status !== "skipped" ? wallet.bonus : null;
  if (!offer && !tracked) return null;
  if (tracked) {
    return (
      <div className="grid gap-1.5">
        <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-semibold text-ink">
          <Gift size={13} className="text-amber-700" aria-hidden /> Your sign-up bonus{tracked.reward ? `: ${tracked.reward}` : ""} <BonusStatusBadge b={tracked} />
        </p>
        <BonusProgress bonus={tracked} label={`${card.name} sign-up bonus progress`} />
        {wallet && detailed && <Link href={`/wallet/${wallet.id}`} className="text-[12.5px] font-semibold text-brand-strong underline">Open in wallet</Link>}
      </div>
    );
  }
  const src = webHref(card.signup_source ?? "");
  return (
    <div className="grid gap-1">
      <p className="flex flex-wrap items-center gap-1.5">
        <span className="badge badge-amber"><Gift size={11} aria-hidden /> Sign-up bonus</span>
      </p>
      {!detailed && <p className="line-clamp-2 break-words text-[12.5px] text-ink-soft">{card.signup_text}</p>}
      {detailed && (
        <>
          <p className="text-sm text-ink">{card.signup_text}{card.signup_text && !/[.!?]$/.test(card.signup_text) ? "." : ""}{card.signup_checked ? ` Checked ${fmtDate(card.signup_checked)}.` : ""} Verify on the issuer page.</p>
          {card.signup_conditions && <p className="text-[12.5px] text-ink-soft">{card.signup_conditions}</p>}
          {src && (
            <a href={src} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-1 text-[12.5px] font-semibold text-brand-strong underline sm:min-h-0">
              Offer source <ExternalLink size={12} aria-hidden />
            </a>
          )}
          {wallet && <Link href={`/wallet/${wallet.id}`} className="text-[12.5px] font-semibold text-brand-strong underline">Track it in your wallet</Link>}
        </>
      )}
    </div>
  );
}

function holderBadge(w?: WalletCard) {
  if (!w || w.holder_type === "primary") return null;
  const label = HOLDER_TYPES.find((h) => h.id === w.holder_type)?.label ?? "Member";
  return <span className="badge badge-blue">{label}</span>;
}

function CardActions({ r, mine, wallet, signedIn, busy, onMine }: {
  r: Ranked; mine: boolean; wallet?: WalletCard; signedIn: boolean; busy: boolean; onMine: (id: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {signedIn && mine && wallet ? (
        <Link href={`/wallet/${wallet.id}`} className="btn btn-dark btn-sm"><Check size={15} aria-hidden /> In my wallet</Link>
      ) : (
        <button className={`btn btn-sm ${mine ? "btn-dark" : "btn-secondary"}`} aria-pressed={mine} disabled={busy} onClick={() => onMine(r.card.id)}>
          {mine ? <Check size={15} aria-hidden /> : <Plus size={15} aria-hidden />}
          {busy ? "Adding…" : mine ? "In my cards" : signedIn ? "Add to my wallet" : "Add to my cards"}
        </button>
      )}
      {r.card.id > 0 && <Link href={`/cards/${r.card.id}`} className="btn btn-secondary btn-sm">Details</Link>}
      {r.card.apply_url && !mine && (
        <a href={r.card.apply_url} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">
          Apply <ExternalLink size={14} aria-hidden />
        </a>
      )}
    </div>
  );
}

function ExtrasPill({ n, cardId }: { n: number; cardId: number }) {
  if (n < 1) return null;
  return (
    <Link href={`/cards/${cardId}#extras`} className="badge badge-brand shrink-0 whitespace-nowrap" aria-label={`${n} extra benefit${n === 1 ? "" : "s"}, open the card page`}>
      <Sparkles size={11} aria-hidden /> Extras{n > 1 ? ` ${n}` : ""}
    </Link>
  );
}

function ExtrasList({ extras, cardId }: { extras: Extra[]; cardId: number }) {
  if (extras.length === 0) return null;
  return (
    <div className="grid gap-2" data-testid="finder-extras">
      <p className="eyebrow">Extra benefits</p>
      <ul className="grid gap-2">
        {extras.slice(0, 3).map((e) => (<li key={e.id}><ExtraCard extra={e} compact /></li>))}
      </ul>
      <Link href={`/cards/${cardId}#extras`} className="inline-flex min-h-[44px] w-fit items-center text-[12.5px] font-semibold text-brand-strong underline sm:min-h-0">
        {extras.length > 3 ? `See all ${extras.length} on the card page` : "See details on the card page"}
      </Link>
    </div>
  );
}

function TopPick({ r, extras, merchant, spend, mine, wallet, signedIn, busy, onMine }: {
  r: Ranked; extras: Extra[]; merchant: Merchant; spend: number; mine: boolean; wallet?: WalletCard; signedIn: boolean; busy: boolean; onMine: (id: number) => void;
}) {
  const caveats = benefitCaveats(r);
  return (
    <article className={`surface overflow-hidden shadow-sm ${bonusShown(r.card, wallet) ? "border-amber-300 ring-1 ring-amber-200" : "border-brand-line"}`}>
      <div className="flex items-center gap-2 border-b border-brand-line bg-brand-soft px-5 py-2.5 text-[13px] font-semibold text-brand-strong">
        <Trophy size={15} aria-hidden /> Best card for {merchant.generic ? CATEGORIES.find((c) => c.id === merchant.category)?.label.toLowerCase() : merchant.name}
      </div>
      <div className="grid gap-4 p-5 sm:grid-cols-[auto_1fr_auto] sm:items-center">
        <CardArt card={r.card} />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-snug tracking-tight">
            {r.card.id > 0 ? <Link href={`/cards/${r.card.id}`} className="hover:underline">{r.card.name}</Link> : r.card.name}
          </h2>
          <p className="text-sm text-ink-mute">
            {r.card.bank} · {Number(r.card.annual_fee) > 0 ? `$${r.card.annual_fee}/yr fee` : wallet && wallet.annual_fee_override === 0 && wallet.holder_type !== "primary" ? "$0 fee for you" : "No annual fee"}{Number(r.card.rating) > 0 ? ` · ★ ${r.card.rating}` : ""}
          </p>
          {(wallet && holderBadge(wallet)) || r.best.benefit.id < 0 || extras.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {holderBadge(wallet)}
              {r.best.benefit.id < 0 && <span className="badge badge-brand">Your pick</span>}
              <ExtrasPill n={extras.length} cardId={r.card.id} />
            </div>
          ) : null}
          <p className="mt-2 text-sm text-ink-soft">{r.best.benefit.description}</p>
          {caveats.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {caveats.map((c) => <span key={c} className="badge badge-amber whitespace-normal text-left">{c}</span>)}
            </div>
          )}
          {bonusShown(r.card, wallet) && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 p-2.5"><SignupBlock card={r.card} wallet={wallet} detailed /></div>
          )}
          {extras.length > 0 && <div className="mt-3"><ExtrasList extras={extras} cardId={r.card.id} /></div>}
        </div>
        <div className="flex items-end justify-between gap-3 sm:block sm:text-right">
          <div>
            <div className="tnum text-4xl font-bold leading-none tracking-tight text-brand-strong">{formatRate(r.rate, r.rewardType)}</div>
            <div className="mt-1 text-xs font-medium uppercase tracking-wide text-ink-mute">{rewardLabel(r.rewardType)}</div>
            {Math.abs(r.effRate - r.rate) > 0.05 && <div className="tnum mt-0.5 text-xs text-ink-mute">≈ {formatEff(r.effRate)}% value</div>}
          </div>
          <div className="sm:mt-3"><Estimate r={r} spend={spend} /></div>
        </div>
      </div>
      {r.hiddenConditional && (
        <p className="border-t border-line bg-canvas px-5 py-2 text-xs text-ink-mute">
          This card pays up to {formatRate(Number(r.hiddenConditional.benefit.reward_rate), String(r.hiddenConditional.benefit.reward_type))} when it&apos;s your top or rotating category. Turn on rotating offers in Ranking options to include it.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3">
        <CardActions r={r} mine={mine} wallet={wallet} signedIn={signedIn} busy={busy} onMine={onMine} />
        <CompareToggle cardId={r.card.id} name={r.card.name} />
      </div>
    </article>
  );
}

function CardRowItem({ r, extras, rank, spend, open, onToggle, mine, wallet, signedIn, busy, onMine }: {
  r: Ranked; extras: Extra[]; rank: number; spend: number; open: boolean; onToggle: () => void; mine: boolean; wallet?: WalletCard; signedIn: boolean; busy: boolean; onMine: (id: number) => void;
}) {
  const caveats = benefitCaveats(r);
  const hasBonus = bonusShown(r.card, wallet);
  return (
    <li className={hasBonus ? "border-l-4 border-l-amber-400 bg-amber-50/40" : undefined}>
      <button onClick={onToggle} aria-expanded={open} className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-canvas">
        <span className="tnum w-5 shrink-0 text-center text-sm font-semibold text-ink-mute">{rank}</span>
        <CardArt card={r.card} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{r.card.name}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-ink-mute">
            <span className="truncate">{r.card.bank}{mine ? " · In my cards" : ""}{wallet && wallet.holder_type !== "primary" ? " · Authorized user" : ""}</span>
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="tnum block text-lg font-bold leading-tight text-ink">{formatRate(r.rate, r.rewardType)}</span>
          <span className="tnum block text-[11px] text-ink-mute">{Math.abs(r.effRate - r.rate) > 0.05 ? `≈ ${formatEff(r.effRate)}% · ` : ""}≈ {money(r.netValue)}/yr net</span>
        </span>
        <ChevronDown size={16} className={`shrink-0 text-ink-mute transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pb-2 sm:pl-[4.25rem]">
        {hasBonus && !open && <div className="min-w-0 flex-1"><SignupBlock card={r.card} wallet={wallet} detailed={false} /></div>}
        <ExtrasPill n={extras.length} cardId={r.card.id} />
        <CompareToggle cardId={r.card.id} name={r.card.name} className="ml-auto" />
      </div>
      {open && (
        <div className="grid gap-3 border-t border-line bg-canvas px-4 py-4 sm:pl-[4.25rem]">
          <p className="text-sm text-ink-soft">{r.best.benefit.description}</p>
          {hasBonus && <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-2.5"><SignupBlock card={r.card} wallet={wallet} detailed /></div>}
          {caveats.length > 0 && (
            <div className="flex flex-wrap gap-1.5">{caveats.map((c) => <span key={c} className="badge badge-amber whitespace-normal text-left">{c}</span>)}</div>
          )}
          <ExtrasList extras={extras} cardId={r.card.id} />
          {r.others.length > 0 && (
            <ul className="grid gap-1 text-xs text-ink-mute">
              {r.others.slice(0, 3).map((o) => (
                <li key={o.benefit.id}><b className="tnum text-ink-soft">{formatRate(Number(o.benefit.reward_rate), String(o.benefit.reward_type))}</b> {o.benefit.description}</li>
              ))}
            </ul>
          )}
          {r.hiddenConditional && (
            <p className="text-xs text-ink-mute">Pays up to {formatRate(Number(r.hiddenConditional.benefit.reward_rate), String(r.hiddenConditional.benefit.reward_type))} if this is your top or rotating category (turn on in Ranking options).</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardActions r={r} mine={mine} wallet={wallet} signedIn={signedIn} busy={busy} onMine={onMine} />
            <Estimate r={r} spend={spend} />
          </div>
        </div>
      )}
    </li>
  );
}

function ResultsSkeleton() {
  return (
    <div className="grid gap-4" aria-busy="true" aria-label="Loading cards">
      <div className="skeleton h-48" />
      <div className="skeleton h-16" /><div className="skeleton h-16" /><div className="skeleton h-16" />
    </div>
  );
}

/* ====================================================================== */

function AddCardForm() {
  const { data: session } = useSession();
  const router = useRouter();
  const [form, setForm] = useState({ name: "", bank: "", annual_fee: "0", rating: "4", image_url: "", apply_url: "", customer_care: "", fraud_number: "", bank_website: "", category: "grocery", merchant_place: "any", reward_rate: "5", reward_type: "cashback", description: "" });
  const [uploadBusy, setUploadBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function addCard() {
    if (!session?.user) {
      if (confirm("Sign in to add cards. Go to sign-in?")) router.push("/signin");
      return;
    }
    if (!form.name.trim()) return alert("Card name required");
    const r = await fetch("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name, bank: form.bank, annual_fee: Number(form.annual_fee),
        rating: Math.min(5, Math.max(0, Number(form.rating) || 0)),
        image_url: form.image_url, apply_url: form.apply_url,
        customer_care: form.customer_care, fraud_number: form.fraud_number, bank_website: form.bank_website,
        benefits: [{ category: form.category, merchant_place: form.merchant_place, reward_rate: Number(form.reward_rate), reward_type: form.reward_type, description: form.description }],
      }),
    });
    const j = await r.json();
    if (j.ok === false && r.status === 401) { router.push("/signin"); return; }
    if (j.ok) {
      toggleOwned(Number(j.id)); // a card you add is one you have
      setForm({ ...form, name: "", description: "", image_url: "" });
      router.push(`/cards/${j.id}`);
    }
  }

  async function uploadFormImage(file: File) {
    if (!session?.user) {
      if (confirm("Sign in to add cards. Go to sign-in?")) router.push("/signin");
      return;
    }
    setUploadBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const up = await fetch("/api/upload", { method: "POST", body: fd });
      const uj = await up.json();
      if (uj.ok) setForm({ ...form, image_url: String(uj.url) });
      else alert(`Upload failed: ${uj.error}`);
    } finally {
      setUploadBusy(false);
    }
  }

  return (
    <details id="add-card" className="group surface">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4">
        <span>
          <span className="section-title block">Add a card to the catalog</span>
          <span className="text-sm text-ink-mute">Admin only. Everyone else adds cards to their own wallet.</span>
        </span>
        <ChevronDown size={18} className="shrink-0 text-ink-mute transition group-open:rotate-180" aria-hidden />
      </summary>
      <div className="grid gap-4 border-t border-line p-5 sm:grid-cols-2 lg:grid-cols-3">
        <label className="field-label">Card name<input value={form.name} onChange={set("name")} className="input" /></label>
        <label className="field-label">Bank<input value={form.bank} onChange={set("bank")} className="input" /></label>
        <label className="field-label">Annual fee ($)<input inputMode="decimal" value={form.annual_fee} onChange={set("annual_fee")} className="input" /></label>
        <label className="field-label">Rating (0–5)<input inputMode="decimal" value={form.rating} onChange={set("rating")} className="input" /></label>
        <label className="field-label">Customer care number<input type="tel" value={form.customer_care} onChange={set("customer_care")} className="input" /></label>
        <label className="field-label">Lost / fraud number<input type="tel" value={form.fraud_number} onChange={set("fraud_number")} className="input" /></label>
        <label className="field-label">Bank website<input type="url" value={form.bank_website} onChange={set("bank_website")} placeholder="https://" className="input" /></label>
        <label className="field-label">Apply link<input type="url" value={form.apply_url} onChange={set("apply_url")} placeholder="https://" className="input" /></label>
        <div>
          <span className="field-label">Card image</span>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadFormImage(f); }} />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={uploadBusy} className="btn btn-secondary mt-1.5 w-full">
            {uploadBusy ? "Uploading…" : form.image_url ? "Image attached ✓ (change)" : "Upload image"}
          </button>
        </div>
        <label className="field-label">Benefit category
          <select value={form.category} onChange={set("category")} className="input">
            {["grocery", "dining", "travel", "fuel", "online", "pharmacy", "other"].map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="field-label">Where it applies
          <select value={form.merchant_place} onChange={set("merchant_place")} className="input">
            {["any", "supermarkets", "grocery", "wholesale", "online", "airlines", "target", "whole foods", "kroger"].map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="field-label">Reward rate<input inputMode="decimal" value={form.reward_rate} onChange={set("reward_rate")} className="input" /></label>
        <label className="field-label">Reward type
          <select value={form.reward_type} onChange={set("reward_type")} className="input">
            {["cashback", "points", "miles"].map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label className="field-label sm:col-span-2">Benefit description<input value={form.description} onChange={set("description")} placeholder="e.g. 5% back at U.S. supermarkets" className="input" /></label>
        <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
          <button onClick={addCard} className="btn btn-primary">Save card and open its page</button>
        </div>
      </div>
    </details>
  );
}
