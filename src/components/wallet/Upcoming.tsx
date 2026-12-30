"use client";
// "Coming up" building blocks: a row per deadline, the grouped list, and the compact panel on the wallet home.
import Link from "next/link";
import { CalendarCheck, CalendarClock, ChevronRight, Gift, ListChecks, Power, Receipt, Sparkles, Tag, type LucideIcon } from "lucide-react";
import { groupByUrgency, type Deadline, type DeadlineKind, type Urgency } from "@/lib/deadlines";
import { fmtDate } from "./wallet-utils";

const KIND: Record<DeadlineKind, { Icon: LucideIcon; label: string }> = {
  bonus: { Icon: Gift, label: "Sign-up bonus" },
  offer: { Icon: Tag, label: "Offer" },
  extra: { Icon: Sparkles, label: "Extra benefit" },
  annual_fee: { Icon: Receipt, label: "Annual fee" },
  payment_due: { Icon: CalendarClock, label: "Payment due" },
  statement_close: { Icon: CalendarCheck, label: "Statement closing" },
  activate: { Icon: Power, label: "Activate categories" },
  pick: { Icon: ListChecks, label: "Choose category" },
};

export const GROUPS: { key: Urgency; title: string; badge: string }[] = [
  { key: "overdue", title: "Overdue", badge: "badge-red" },
  { key: "urgent", title: "This week", badge: "badge-amber" },
  { key: "soon", title: "This month", badge: "badge-blue" },
  { key: "later", title: "Later", badge: "" },
];

export function whenText(daysLeft: number): string {
  if (daysLeft === 0) return "Today";
  if (daysLeft === 1) return "Tomorrow";
  if (daysLeft === -1) return "Yesterday";
  return daysLeft < 0 ? `${-daysLeft} days ago` : `In ${daysLeft} days`;
}

export function DeadlineRow({ d }: { d: Deadline }) {
  const { Icon, label } = KIND[d.kind];
  const badge = GROUPS.find((g) => g.key === d.urgency)?.badge ?? "";
  const href = d.userCardId ? `/wallet/${d.userCardId}` : "/wallet#extras";
  const tone = d.urgency === "overdue" ? "bg-red-50 text-red-700" : d.urgency === "urgent" ? "bg-amber-50 text-amber-700" : "";
  return (
    <Link href={href} data-testid="deadline-row" data-kind={d.kind} data-urgency={d.urgency} className="flex min-h-[60px] items-start gap-3 px-3.5 py-3 hover:bg-slate-50">
      <span className={`icon-tile mt-0.5 h-9 w-9 shrink-0 ${tone}`} aria-hidden><Icon size={17} /></span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-[14.5px] leading-snug font-semibold text-ink"><span className="sr-only">{label}: </span>{d.title}</p>
        <p className="truncate text-[12.5px] text-ink-mute">{d.cardName}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-soft">
          <span className="tnum">{d.approx ? "Around " : ""}{fmtDate(d.date)}</span>
          {d.approx && <span className="badge badge-amber" title="The exact day is a guess: only the month is known. Check your statement.">Approx.</span>}
        </p>
      </div>
      <span className={`badge mt-0.5 shrink-0 whitespace-nowrap ${badge}`}>{whenText(d.daysLeft)}</span>
      <ChevronRight size={16} className="mt-1.5 shrink-0 text-ink-mute" aria-hidden />
    </Link>
  );
}

export function DeadlineList({ list }: { list: Deadline[] }) {
  return (
    <ul className="surface divide-y divide-line overflow-hidden">
      {list.map((d) => (<li key={d.id}><DeadlineRow d={d} /></li>))}
    </ul>
  );
}

export function DeadlineGroups({ deadlines }: { deadlines: Deadline[] }) {
  const g = groupByUrgency(deadlines);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {GROUPS.filter((x) => g[x.key].length > 0).map((x) => (
        <section key={x.key} aria-labelledby={`grp-${x.key}`} className="grid grid-cols-[minmax(0,1fr)] gap-2">
          <h2 id={`grp-${x.key}`} className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            {x.title} <span className={`badge ${x.badge}`}>{g[x.key].length}</span>
          </h2>
          <DeadlineList list={g[x.key]} />
        </section>
      ))}
    </div>
  );
}

/** Top of the wallet page: the next few things, with a link to the full page. */
export function UpcomingPanel({ deadlines, urgent, extraLink }: { deadlines: Deadline[]; urgent: number; extraLink?: React.ReactNode }) {
  if (deadlines.length === 0) return null;
  const top = deadlines.slice(0, 5);
  return (
    <section aria-labelledby="upcoming-h" data-testid="upcoming-panel" className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id="upcoming-h" className="section-title flex items-center gap-2">
          Coming up {urgent > 0 && <span className="badge badge-red">{urgent} urgent</span>}
        </h2>
        <Link href="/wallet/upcoming" className="btn btn-ghost btn-sm min-h-11 shrink-0">
          See all{deadlines.length > top.length ? ` (${deadlines.length})` : ""} <ChevronRight size={15} aria-hidden />
        </Link>
      </div>
      <DeadlineList list={top} />
      {extraLink}
    </section>
  );
}

