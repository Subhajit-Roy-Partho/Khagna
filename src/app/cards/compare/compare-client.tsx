"use client";
// /cards/compare?ids=1,2,3: two or three catalog cards side by side. Works signed out (catalog data only).
// Mobile: the card header is sticky and numeric rows stay in columns under it (values are short);
// long text rows (sign-up bonus, extras) stack per card. Never a horizontal scroll.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, CreditCard, ExternalLink, Gift, Plus, Sparkles, X } from "lucide-react";
import type { CardRow, CardWithBenefits, BenefitRow } from "@/lib/card-match";
import { MAX_COMPARE, MIN_COMPARE, bestFlags, categoryRows, compareHref, liveExtras, signupInfo } from "@/lib/compare";
import { setCompare } from "@/lib/compare-selection";
import { fmtDate, webHref } from "@/components/wallet/wallet-utils";
import { expiryText, kindLabel, rateText } from "@/components/extras/extra-utils";
import type { Extra } from "@/components/extras/types";

type LoadState = { cards: CardWithBenefits[] | null; error: string };
type ExtrasState = Record<number, Extra[] | "error">;

const FEE = (n: number) => (n > 0 ? `$${Math.round(n).toLocaleString("en-US")}` : "$0");

export default function CompareClient({ initialIds, invalid, truncated }: { initialIds: number[]; invalid: string[]; truncated: boolean }) {
  const [ids, setIds] = useState<number[]>(initialIds);
  const [load, setLoad] = useState<LoadState>({ cards: null, error: "" });
  const [extras, setExtras] = useState<ExtrasState>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/cards");
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || "Could not load cards");
        const cards = (j.results as { card: CardRow; benefits: BenefitRow[] }[]).map((x) => ({ card: x.card, benefits: x.benefits }));
        if (!cancelled) setLoad({ cards, error: "" });
      } catch (e) {
        if (!cancelled) setLoad({ cards: null, error: e instanceof Error ? e.message : "Could not load cards" });
      }
    })();
    return () => { cancelled = true; };
  }, [attempt]);

  const catalog = load.cards;
  const selected = useMemo(() => {
    if (!catalog) return [];
    const by = new Map(catalog.map((c) => [c.card.id, c]));
    return ids.map((id) => by.get(id)).filter((c): c is CardWithBenefits => !!c);
  }, [catalog, ids]);
  const unknown = useMemo(() => (catalog ? ids.filter((id) => !catalog.some((c) => c.card.id === id)) : []), [catalog, ids]);

  // Extras of the cards on screen: one small GET per card, failure only blanks that card's extras.
  const selectedKey = selected.map((c) => c.card.id).join(",");
  useEffect(() => {
    let cancelled = false;
    for (const id of selectedKey ? selectedKey.split(",").map(Number) : []) {
      (async () => {
        let next: Extra[] | "error" = "error";
        try {
          const r = await fetch(`/api/extras?card_id=${id}`);
          const j = await r.json();
          if (j?.ok && Array.isArray(j.extras)) next = j.extras as Extra[];
        } catch { /* shown as "unavailable" */ }
        if (!cancelled) setExtras((prev) => (prev[id] === next ? prev : { ...prev, [id]: next }));
      })();
    }
    return () => { cancelled = true; };
  }, [selectedKey]);

  const change = useCallback((next: number[]) => {
    setIds(next);
    setCompare(next);
    window.history.replaceState(window.history.state, "", next.length ? compareHref(next) : "/cards/compare");
  }, []);

  const available = useMemo(
    () => (catalog ?? []).filter((c) => !ids.includes(c.card.id)).sort((a, b) => a.card.bank.localeCompare(b.card.bank) || a.card.name.localeCompare(b.card.name)),
    [catalog, ids]
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="page-header">
        <div>
          <h1 className="page-title">Compare cards</h1>
          <p className="page-sub">Fees, rewards, sign-up bonus and extras side by side.</p>
        </div>
        <Link href="/cards" className="btn btn-secondary btn-sm"><ArrowLeft size={15} aria-hidden /> Card finder</Link>
      </div>

      {invalid.length > 0 && <p className="notice notice-error" role="alert">Ignored invalid card ids: {invalid.join(", ")}. Use whole numbers like ?ids=1,2.</p>}
      {truncated && <p className="notice notice-info">Only the first {MAX_COMPARE} cards are compared.</p>}
      {unknown.length > 0 && <p className="notice notice-info" role="status">{unknown.length === 1 ? `Card ${unknown[0]} is` : `Cards ${unknown.join(", ")} are`} not in the catalog and {unknown.length === 1 ? "was" : "were"} left out.</p>}

      {load.error && (
        <div role="alert" className="notice notice-error flex flex-wrap items-center justify-between gap-2">
          <span>Could not load cards: {load.error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setLoad({ cards: null, error: "" }); setAttempt((n) => n + 1); }}>Try again</button>
        </div>
      )}
      {!catalog && !load.error && (
        <div className="grid gap-3" aria-busy="true" aria-label="Loading cards">
          <div className="skeleton h-24" /><div className="skeleton h-16" /><div className="skeleton h-16" /><div className="skeleton h-16" />
        </div>
      )}

      {catalog && selected.length < MIN_COMPARE && (
        <section className="surface surface-pad mx-auto grid w-full max-w-lg gap-4" data-testid="compare-empty">
          <div className="flex flex-col items-center text-center">
            <span className="icon-tile h-12 w-12" aria-hidden><CreditCard size={22} /></span>
            <h2 className="section-title mt-3">{selected.length === 0 ? "Pick cards to compare" : "Pick one more card"}</h2>
            <p className="page-sub max-w-xs">Choose {MIN_COMPARE} or {MAX_COMPARE} cards here, or tick <b>Compare</b> on cards in the finder.</p>
          </div>
          {selected.length > 0 && <SelectedChips cards={selected} onRemove={(id) => change(ids.filter((x) => x !== id))} />}
          <Picker available={available} onPick={(id) => change([...ids.filter((x) => catalog.some((c) => c.card.id === x)), id])} />
          <Link href="/cards" className="btn btn-secondary">Browse the card finder</Link>
        </section>
      )}

      {catalog && selected.length >= MIN_COMPARE && (
        <>
          <Comparison cards={selected} extras={extras} onRemove={(id) => change(ids.filter((x) => x !== id))} />
          {selected.length < MAX_COMPARE && (
            <div className="surface surface-pad grid gap-2">
              <Picker available={available} onPick={(id) => change([...selected.map((c) => c.card.id), id])} />
            </div>
          )}
          <p className="text-xs leading-relaxed text-ink-mute">
            Rates come from public issuer pages and may change; verify with the issuer. Each row shows the best always-on rate in that category (rotating and top-category
            offers are left out). Points and miles are converted at typical program values (about 1 cent, less for hotel points). The sign-up bonus value is a rough
            estimate and needs the spend shown. The highlighted cell is the best value in its row; when every card ties, nothing is highlighted.
          </p>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

function Picker({ available, onPick }: { available: CardWithBenefits[]; onPick: (id: number) => void }) {
  return (
    <div>
      <label htmlFor="compare-add" className="field-label">Add a card to compare</label>
      <div className="relative mt-1.5">
        <Plus size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" aria-hidden />
        <select
          id="compare-add"
          className="input !mt-0 !pl-9"
          value=""
          onChange={(e) => { const n = Number(e.target.value); if (n > 0) onPick(n); }}
        >
          <option value="">Choose a card…</option>
          {available.map((c) => <option key={c.card.id} value={c.card.id}>{c.card.bank} · {c.card.name}</option>)}
        </select>
      </div>
    </div>
  );
}

function SelectedChips({ cards, onRemove }: { cards: CardWithBenefits[]; onRemove: (id: number) => void }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {cards.map((c) => (
        <li key={c.card.id} className="badge !h-auto min-h-11 !gap-2 !whitespace-normal py-1 pl-3 pr-1 text-[13px]">
          <span className="min-w-0 break-words">{c.card.name}</span>
          <button type="button" className="btn btn-ghost btn-sm !min-h-11 shrink-0 px-2" aria-label={`Remove ${c.card.name} from the comparison`} onClick={() => onRemove(c.card.id)}>
            <X size={15} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Thumb({ card }: { card: CardRow }) {
  const [failed, setFailed] = useState(false);
  if (card.image_url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- external issuer / Cloudinary image
      <img src={card.image_url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-10 w-16 shrink-0 rounded-md border border-line bg-white object-contain" />
    );
  }
  return (
    <span className="grid h-10 w-16 shrink-0 place-items-center rounded-md bg-gradient-to-br from-slate-800 to-slate-600 text-white" aria-hidden>
      <CreditCard size={16} className="opacity-80" />
    </span>
  );
}

/** Marks the winner of a row with an icon and the word "Best" (never color alone). */
function BestTag({ show, label = "Best" }: { show: boolean; label?: string }) {
  if (!show) return null;
  return <span className="badge badge-brand mt-1 shrink-0" data-testid="best-tag"><Check size={11} aria-hidden /> {label}</span>;
}

const cellCls = (best: boolean) =>
  `flex min-w-0 flex-col items-center justify-start rounded-lg border px-1.5 py-2 text-center ${best ? "border-brand bg-brand-soft ring-1 ring-brand" : "border-line bg-white"}`;

function Comparison({ cards, extras, onRemove }: { cards: CardWithBenefits[]; extras: ExtrasState; onRemove: (id: number) => void }) {
  const n = cards.length;
  const cols = n === 2 ? "grid-cols-2" : "grid-cols-3";
  const textCols = n === 2 ? "md:grid-cols-2" : "md:grid-cols-3";
  const fees = cards.map((c) => Number(c.card.annual_fee) || 0);
  const feeBest = bestFlags(fees, "min");
  const ratings = cards.map((c) => (Number(c.card.rating) > 0 ? Number(c.card.rating) : null));
  const ratingBest = bestFlags(ratings, "max");
  const cats = useMemo(() => categoryRows(cards), [cards]);
  const signups = cards.map((c) => signupInfo(c.card));
  const signupBest = bestFlags(signups.map((s) => (s.active ? s.valueUsd : null)), "max");
  const live = cards.map((c) => { const e = extras[c.card.id]; return Array.isArray(e) ? liveExtras(e) : null; });
  const extraBest = bestFlags(live.map((e) => (e ? e.length : null)), "max");

  return (
    <section aria-label="Card comparison" className="surface" data-testid="compare-table">
      {/* sticky card header: one column per card */}
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 rounded-t-xl border-b border-line bg-white/95 px-2 py-2 backdrop-blur sm:px-3" data-testid="compare-head">
        <div className={`grid ${cols} gap-2`}>
          {cards.map((c) => (
            <div key={c.card.id} className="relative flex min-w-0 flex-col gap-1.5 pr-1">
              <Thumb card={c.card} />
              <Link href={`/cards/${c.card.id}`} className="line-clamp-2 break-words text-[12.5px] font-semibold leading-tight text-ink hover:underline sm:text-sm">{c.card.name}</Link>
              <p className="hidden truncate text-xs text-ink-mute sm:block">{c.card.bank}</p>
              <button
                type="button"
                onClick={() => onRemove(c.card.id)}
                aria-label={`Remove ${c.card.name} from the comparison`}
                className="absolute -right-1.5 -top-2 grid h-11 w-11 place-items-center rounded-full text-ink-mute hover:bg-canvas hover:text-ink"
              >
                <X size={16} aria-hidden />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-5 p-2 sm:p-3">
        <Row title="Annual fee">
          <div className={`grid ${cols} gap-2`}>
            {cards.map((c, i) => (
              <div key={c.card.id} className={cellCls(feeBest[i])}>
                <span className="sr-only">{c.card.name}: </span>
                <span className="tnum text-lg font-bold leading-tight text-ink">{FEE(fees[i])}</span>
                <span className="text-[11px] text-ink-mute">{fees[i] > 0 ? "per year" : "no annual fee"}</span>
                <BestTag show={feeBest[i]} label="Lowest" />
              </div>
            ))}
          </div>
        </Row>

        <Row title="Rating">
          <div className={`grid ${cols} gap-2`}>
            {cards.map((c, i) => (
              <div key={c.card.id} className={cellCls(ratingBest[i])}>
                <span className="sr-only">{c.card.name}: </span>
                <span className="tnum text-lg font-bold leading-tight text-ink">{ratings[i] !== null ? `★ ${ratings[i]}` : "—"}</span>
                <span className="text-[11px] text-ink-mute">{ratings[i] !== null ? "out of 5" : "not rated"}</span>
                <BestTag show={ratingBest[i]} label="Highest" />
              </div>
            ))}
          </div>
        </Row>

        <div className="grid gap-3">
          <div>
            <h2 className="section-title">Best rate by category</h2>
            <p className="text-[12.5px] text-ink-mute">Always-on rewards only. Higher is better.</p>
          </div>
          {cats.map((row) => (
            <div key={row.id} role="group" aria-label={row.label} className="grid gap-1" data-testid={`cat-${row.id}`}>
              <h3 className="text-[13px] font-semibold text-ink-soft">{row.label}</h3>
              <div className={`grid ${cols} gap-2`}>
                {row.cells.map((cell, i) => (
                  <div key={cards[i].card.id} className={cellCls(row.best[i])}>
                    <span className="sr-only">{cards[i].card.name}: </span>
                    {cell ? (
                      <>
                        <span className="tnum text-lg font-bold leading-tight text-ink" data-testid="rate">{cell.text}</span>
                        <span className="text-[11px] text-ink-mute">{cell.label}</span>
                        {cell.sub && <span className="tnum line-clamp-2 break-words text-[11px] text-ink-mute">{cell.sub}</span>}
                      </>
                    ) : (
                      <>
                        <span className="text-lg font-bold leading-tight text-ink-mute" aria-hidden>—</span>
                        <span className="sr-only">no bonus rate</span>
                      </>
                    )}
                    <BestTag show={row.best[i]} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <Row title="Sign-up bonus" icon={<Gift size={15} className="text-amber-700" aria-hidden />}>
          <div className={`grid grid-cols-[minmax(0,1fr)] gap-2 ${textCols}`}>
            {cards.map((c, i) => {
              const s = signups[i];
              return (
                <div key={c.card.id} className={`${cellCls(signupBest[i])} !items-start !text-left`} data-testid="signup-cell">
                  <CardLabel name={c.card.name} />
                  {s.active ? (
                    <>
                      <p className="break-words text-[13.5px] font-medium text-ink">{s.text}</p>
                      {s.requirement && <p className="text-[12.5px] text-ink-soft">{s.requirement}</p>}
                      {s.valueUsd !== null && <p className="tnum text-[12.5px] text-ink-soft">≈ ${Math.round(s.valueUsd).toLocaleString("en-US")} value</p>}
                      <p className="text-[12px] text-ink-mute">{s.assumed ? "Ends around " : "Ends "}{fmtDate(s.ends)}{s.assumed ? " (date not confirmed)" : ""}</p>
                    </>
                  ) : (
                    <p className="text-[13px] text-ink-mute">No current offer</p>
                  )}
                  <BestTag show={signupBest[i]} label="Highest value" />
                </div>
              );
            })}
          </div>
        </Row>

        <Row title="Extra benefits" icon={<Sparkles size={15} className="text-brand" aria-hidden />}>
          <div className={`grid grid-cols-[minmax(0,1fr)] gap-2 ${textCols}`}>
            {cards.map((c, i) => {
              const list = live[i];
              return (
                <div key={c.card.id} className={`${cellCls(extraBest[i])} !items-start !text-left`} data-testid="extras-cell">
                  <CardLabel name={c.card.name} />
                  {list === null ? (
                    <p className="text-[13px] text-ink-mute">{extras[c.card.id] === "error" ? "Extras are unavailable right now." : "Loading…"}</p>
                  ) : list.length === 0 ? (
                    <p className="text-[13px] text-ink-mute">None listed</p>
                  ) : (
                    <ul className="grid w-full gap-1.5">
                      {list.slice(0, 3).map((e) => {
                        const rate = rateText(e);
                        const x = expiryText(e);
                        return (
                          <li key={e.id} className="min-w-0">
                            <p className="break-words text-[13px] font-medium leading-snug text-ink">{e.title}{rate ? <span className="tnum ml-1.5 text-brand-strong">{rate}</span> : null}</p>
                            <p className="text-[11.5px] text-ink-mute">{kindLabel(e.kind)}{x.short ? ` · ${x.short}` : ""}</p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {list !== null && list.length > 0 && (
                    <Link href={`/cards/${c.card.id}#extras`} className="inline-flex min-h-11 items-center text-[12.5px] font-semibold text-brand-strong underline">
                      {list.length > 3 ? `See all ${list.length}` : `${list.length} extra${list.length === 1 ? "" : "s"}`}
                    </Link>
                  )}
                  <BestTag show={extraBest[i]} label="Most extras" />
                </div>
              );
            })}
          </div>
        </Row>

        <Row title="Apply">
          <div className={`grid ${cols} gap-2`}>
            {cards.map((c) => {
              const href = webHref(c.card.apply_url || "");
              return (
                <div key={c.card.id} className="flex min-w-0 flex-col gap-1.5">
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm w-full !px-2" aria-label={`Apply for ${c.card.name} (opens the issuer site)`}>
                      Apply <ExternalLink size={13} aria-hidden />
                    </a>
                  ) : (
                    <span className="grid min-h-11 place-items-center rounded-lg border border-dashed border-line-strong px-1 text-center text-[11.5px] text-ink-mute">No link</span>
                  )}
                  <Link href={`/cards/${c.card.id}`} className="btn btn-secondary btn-sm w-full !px-2" aria-label={`${c.card.name} details`}>Details</Link>
                </div>
              );
            })}
          </div>
        </Row>
      </div>
    </section>
  );
}

function Row({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-soft">{icon}{title}</h2>
      {children}
    </div>
  );
}

/** On a phone text cells are stacked, so each one names its card; from md they are columns under the header. */
function CardLabel({ name }: { name: string }) {
  return <p className="mb-0.5 w-full break-words text-[11.5px] font-semibold uppercase tracking-wide text-ink-mute md:sr-only">{name}</p>;
}
