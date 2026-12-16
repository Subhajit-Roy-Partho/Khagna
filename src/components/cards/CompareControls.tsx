"use client";
// Finder side of "Compare cards": a per-card chip and the sticky "Compare (n)" bar.
// Selection lives in src/lib/compare-selection.ts (shared with the compare page).
import Link from "next/link";
import { Columns2, X } from "lucide-react";
import { MAX_COMPARE, MIN_COMPARE, compareHref } from "@/lib/compare";
import { clearCompare, toggleCompare, useCompareSelection } from "@/lib/compare-selection";

/** Toggle chip for one catalog card. Custom wallet cards (id <= 0) have nothing to compare, so it renders nothing. */
export function CompareToggle({ cardId, name, className = "" }: { cardId: number; name: string; className?: string }) {
  const sel = useCompareSelection();
  if (cardId <= 0) return null;
  const on = sel.includes(cardId);
  const full = !on && sel.length >= MAX_COMPARE;
  return (
    <button
      type="button"
      className={`chip disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      aria-pressed={on}
      aria-label={`Compare ${name}`}
      disabled={full}
      title={full ? `You can compare up to ${MAX_COMPARE} cards. Remove one first.` : undefined}
      onClick={() => toggleCompare(cardId)}
      data-testid="compare-toggle"
    >
      <Columns2 size={14} aria-hidden /> {on ? "Comparing" : "Compare"}
    </button>
  );
}

/** Sticky bar above the mobile tab bar while at least one card is picked. */
export function CompareBar() {
  const sel = useCompareSelection();
  if (sel.length === 0) return null;
  const ready = sel.length >= MIN_COMPARE;
  return (
    <>
      {/* keeps the last results clear of the fixed bar */}
      <div className="h-16" aria-hidden />
      <div
        role="region"
        aria-label="Card comparison"
        className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 px-3 md:bottom-3"
        data-testid="compare-bar"
      >
        <div className="mx-auto flex max-w-xl items-center gap-2 rounded-2xl border border-line-strong bg-white p-2 shadow-md">
          <p className="min-w-0 flex-1 pl-2 text-[13px] leading-tight text-ink-soft" aria-live="polite">
            <b className="tnum block text-sm text-ink">Compare ({sel.length})</b>
            {ready ? (sel.length < MAX_COMPARE ? "Add up to one more" : "Ready to compare") : "Pick one more card"}
          </p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearCompare} aria-label="Clear comparison selection">
            <X size={15} aria-hidden /> Clear
          </button>
          {ready ? (
            <Link href={compareHref([...sel])} className="btn btn-primary btn-sm">Compare</Link>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" disabled>Compare</button>
          )}
        </div>
      </div>
    </>
  );
}
