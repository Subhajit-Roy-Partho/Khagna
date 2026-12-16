"use client";
// One extra benefit (portal, extension, activation offer ...). Read-only; callers add actions as children.
import type { ReactNode } from "react";
import { AlertTriangle, BadgeCheck, CalendarClock, ExternalLink, Flag, Zap } from "lucide-react";
import { KIND_ICON, expiryText, kindLabel, rateText, safeHttps } from "./extra-utils";
import { on, type Extra } from "./types";

export function ExtraBadges({ e }: { e: Extra }) {
  const x = expiryText(e);
  const Icon = KIND_ICON[e.kind] ?? KIND_ICON.other;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="badge"><Icon size={12} aria-hidden /> {kindLabel(e.kind)}</span>
      {x.state === "expired" && <span className="badge badge-red">Expired</span>}
      {x.state === "expiring" && <span className="badge badge-amber"><CalendarClock size={12} aria-hidden /> Expiring soon</span>}
      {on(e.verified) ? (
        <span className="badge !border-emerald-200 !bg-emerald-50 !text-emerald-800"><BadgeCheck size={12} aria-hidden /> Verified</span>
      ) : (
        <span className="badge">Unverified</span>
      )}
      {e.flags >= 2 && (
        <span className="badge badge-amber"><Flag size={12} aria-hidden /> {e.flags} users flagged this</span>
      )}
    </div>
  );
}

export default function ExtraCard({
  extra: e,
  children,
  scope,
  compact = false,
}: {
  extra: Extra;
  /** extra context line, e.g. which card it belongs to */
  scope?: ReactNode;
  /** action row (suggest button, activate toggle ...) */
  children?: ReactNode;
  /** read-only list use (finder): no steps, no badges row */
  compact?: boolean;
}) {
  const x = expiryText(e);
  const rate = rateText(e);
  const href = safeHttps(e.url);
  const expired = x.state === "expired";
  return (
    <article
      className={`surface grid grid-cols-[minmax(0,1fr)] gap-2 p-3.5 ${expired ? "opacity-80" : ""}`}
      aria-label={`${e.title}, ${x.text}`}
      data-extra-id={e.id}
    >
      {!compact && <ExtraBadges e={e} />}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-[15px] font-semibold leading-snug text-ink">{e.title}</h3>
          {(e.merchant || scope) && (
            <p className="mt-0.5 break-words text-[13px] text-ink-soft">
              {e.merchant && <span className="font-medium">{e.merchant}</span>}
              {e.merchant && scope ? " · " : ""}
              {scope}
            </p>
          )}
        </div>
        {rate && <span className="badge badge-brand tnum shrink-0 !text-[13px] !font-bold" aria-label={`Extra ${rate}`}>{rate}</span>}
      </div>
      {e.description && !compact && <p className="break-words text-sm text-ink-soft">{e.description}</p>}
      <p className={`flex items-center gap-1.5 text-[12.5px] ${x.state === "expired" ? "font-medium text-red-700" : x.state === "expiring" ? "font-medium text-amber-800" : "text-ink-mute"}`}>
        <CalendarClock size={13} aria-hidden /> {x.text}
      </p>
      {on(e.activation_required) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[13px]">
          <p className="flex items-center gap-1.5 font-semibold text-amber-900"><Zap size={13} aria-hidden /> Activation required</p>
          {e.activation_steps && !compact && <p className="mt-1 whitespace-pre-line break-words text-ink-soft">{e.activation_steps}</p>}
        </div>
      )}
      {e.flags >= 1 && e.flags < 2 && !compact && (
        <p className="flex items-center gap-1.5 text-[12px] text-amber-800"><AlertTriangle size={12} aria-hidden /> 1 user flagged this</p>
      )}
      {(href || children) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {href && (
            <a href={href} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
              Open <ExternalLink size={13} aria-hidden />
              <span className="sr-only"> {e.title} (opens in a new tab)</span>
            </a>
          )}
          {children}
        </div>
      )}
    </article>
  );
}
