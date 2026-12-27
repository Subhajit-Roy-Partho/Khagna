"use client";
// Dialog primitive: bottom sheet on phones, centred modal from the sm breakpoint up.
// Traps focus, closes on Esc / backdrop tap, locks page scroll, restores focus on close.
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  dismissible = true,
  scrollKey,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  /** false = Esc / backdrop do nothing (e.g. while saving) */
  dismissible?: boolean;
  /** when this value changes the body scrolls back to the top (multi-step flows) */
  scrollKey?: string | number;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  const closeRef = useRef(onClose);
  const dismissRef = useRef(dismissible);
  // typed into a field since the sheet opened: ask before a stray tap or Esc throws it away
  const touchedRef = useRef(false);
  const askClose = () => {
    if (touchedRef.current && !window.confirm("Discard what you entered?")) return;
    closeRef.current();
  };
  useEffect(() => {
    closeRef.current = onClose;
    dismissRef.current = dismissible;
  });

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
    // a step change can unmount the focused control; keep focus inside so Esc and Tab keep working
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) panel.focus();
  }, [scrollKey]);

  // scroll lock + focus handling
  useEffect(() => {
    if (!open) return;
    touchedRef.current = false;
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.stopPropagation(); // a nested dialog must not close its parent too
      if (dismissRef.current) askClose();
      return;
    }
    if (e.key !== "Tab") return;
    e.stopPropagation();
    const root = panelRef.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!items.length) {
      e.preventDefault();
      root.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === root)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  const width = size === "sm" ? "sm:max-w-md" : size === "lg" ? "sm:max-w-2xl" : "sm:max-w-xl";

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && dismissRef.current) askClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onInput={() => { touchedRef.current = true; }}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl outline-none sm:max-h-[88dvh] sm:rounded-2xl ${width}`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold tracking-tight text-ink">{title}</h2>
            {description && <p id={descId} className="mt-0.5 text-[13px] text-ink-mute">{description}</p>}
          </div>
          <button
            type="button"
            onClick={() => dismissRef.current && askClose()}
            aria-label="Close"
            className="-mr-2 grid grid-cols-[minmax(0,1fr)] h-11 w-11 shrink-0 place-items-center rounded-xl text-ink-mute hover:bg-slate-100 hover:text-ink"
          >
            <X size={18} aria-hidden />
          </button>
        </div>
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
        {footer && (
          <div className="border-t border-line bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-3">{footer}</div>
        )}
      </div>
    </div>,
    document.body
  );
}
