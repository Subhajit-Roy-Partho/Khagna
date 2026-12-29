// "Coming up": every dated thing in a wallet in one sorted list (sign-up bonus deadlines,
// offer / extra-benefit expiries, annual fees, payment due dates). Pure functions, no I/O.
import type { WalletCard, UserOffer } from "./wallet-types";
import { getCardOptions } from "./card-options";
import { cycleLabel, periodBounds, periodLabel, periodOf } from "./cycles";
import { autopayPaysStatement, drawsOwnFunds } from "./card-fields";

export type DeadlineKind = "bonus" | "offer" | "extra" | "annual_fee" | "payment_due" | "promo_apr" | "activate" | "pick";
export type Urgency = "overdue" | "urgent" | "soon" | "later";

export type Deadline = {
  /** stable id, safe as a React key and as an .ics UID part */
  id: string;
  kind: DeadlineKind;
  date: string; // YYYY-MM-DD
  daysLeft: number; // negative = already past
  urgency: Urgency;
  title: string;
  detail: string;
  cardName: string;
  /** user_cards.id (the wallet entry), null for an extra that applies to many cards */
  userCardId: number | null;
  /** true when the day is a guess (annual fee month only, "assumed" bonus deadline) */
  approx: boolean;
};

/** Minimal shape of an extra benefit (docs/19); a superset is fine. */
export type ExtraLike = { id: number; title: string; expires_on: string; card_id: number | null; bank: string; merchant?: string };

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
/** A real calendar date as YYYY-MM-DD: 2027-02-30 is rejected here, not rolled over to 2 March. */
export const isRealDate = (s: string | null | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime()) && iso(parse(s)) === s;
const valid = isRealDate;
export const diffDays = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / DAY);

export function urgencyOf(daysLeft: number): Urgency {
  if (daysLeft < 0) return "overdue";
  if (daysLeft <= 7) return "urgent";
  if (daysLeft <= 30) return "soon";
  return "later";
}

/** Next occurrence (today counts) of a day-of-month; short months clamp to their last day. */
export function nextDayOfMonth(day: number, today: string): string {
  const t = parse(today);
  const y = t.getUTCFullYear(), m = t.getUTCMonth();
  const clamp = (yy: number, mm: number) => Math.min(day, new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate());
  const cand = new Date(Date.UTC(y, m, clamp(y, m)));
  if (iso(cand) >= today) return iso(cand);
  return iso(new Date(Date.UTC(y, m + 1, clamp(y, m + 1))));
}

/** A promo APR end date this many days in the past is still shown (as overdue); older ones are dropped. */
export const PROMO_GRACE_DAYS = 30;

/** 1st of the next month-of-year `month` (1-12) on or after today. */
function nextMonthStart(month: number, today: string): string {
  const t = parse(today);
  const y = t.getUTCFullYear();
  const cand = new Date(Date.UTC(y, month - 1, 1));
  return iso(cand) >= today ? iso(cand) : iso(new Date(Date.UTC(y + 1, month - 1, 1)));
}

/**
 * The exact fee day (annual_fee_day) within `month`, clamped to the month's length (31 becomes 28 or 30 in short months).
 * This month's date while it is still ahead or today, otherwise the same day next year.
 */
function feeDayDate(month: number, day: number, today: string): string {
  const t = parse(today);
  const y = t.getUTCFullYear();
  const at = (yy: number) => iso(new Date(Date.UTC(yy, month - 1, Math.min(day, new Date(Date.UTC(yy, month, 0)).getUTCDate()))));
  const cand = at(y);
  return cand >= today ? cand : at(y + 1);
}

/**
 * Annual fee day. The fee posts on some day of `fee_month`, but the day is not stored. During that month the
 * reminder is for this month (its last day, so it is never overdue while the month runs); otherwise the 1st of the next one.
 */
function feeDate(month: number, today: string): string {
  const t = parse(today);
  if (t.getUTCMonth() + 1 === month) return iso(new Date(Date.UTC(t.getUTCFullYear(), month, 0)));
  return nextMonthStart(month, today);
}

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const cycleSpan = (kind: string) => (kind === "month" ? "month" : kind === "quarter" ? "quarter" : "cycle");

export function buildDeadlines(
  cards: WalletCard[],
  opts: { offers?: UserOffer[]; extras?: ExtraLike[]; today: string; horizonDays?: number }
): Deadline[] {
  const { today } = opts;
  const horizon = opts.horizonDays ?? 400;
  const out: Deadline[] = [];
  const active = cards.filter((c) => c.status !== "closed");
  const byUserCard = new Map(cards.map((c) => [c.id, c]));

  // cap "soon": the item is informational, so it never shows as "this week" or overdue (autopay funds check)
  const push = (d: Omit<Deadline, "daysLeft" | "urgency"> & { cap?: "soon" }) => {
    const { cap, ...rest } = d;
    const daysLeft = diffDays(today, rest.date);
    if (daysLeft > horizon) return;
    let urgency = urgencyOf(daysLeft);
    if (cap === "soon" && (urgency === "urgent" || urgency === "overdue")) urgency = "soon";
    out.push({ ...rest, daysLeft, urgency });
  };

  for (const c of active) {
    const b = c.bonus;
    if (b && b.status !== "done" && b.status !== "skipped" && valid(b.deadline)) {
      const need = b.target > 0 && b.remaining > 0 ? `spend ${money(b.remaining)} more` : "finish the requirement";
      push({
        id: `bonus-${c.id}`, kind: "bonus", date: b.deadline, title: `Sign-up bonus ends: ${b.reward || b.text || "bonus"}`,
        detail: b.status === "expired" ? "Deadline passed" : `To earn it, ${need}.`, cardName: c.display_name, userCardId: c.id,
        approx: !!(c as { bonus_deadline_assumed?: boolean }).bonus_deadline_assumed,
      });
    }
    if (c.effective_fee > 0 && c.status === "active") {
      const month = c.fee_month ?? (valid(c.opened_on) ? parse(c.opened_on).getUTCMonth() + 1 : null);
      if (month) {
        // an exact day when the holder gave one (annual_fee_day); otherwise the approximate month-start rule
        const day = c.annual_fee_day ?? null;
        push({
          id: `fee-${c.id}`, kind: "annual_fee", date: day ? feeDayDate(month, day, today) : feeDate(month, today), title: `Annual fee ${money(c.effective_fee)}`,
          detail: "Decide whether to keep, downgrade or cancel before it posts.", cardName: c.display_name, userCardId: c.id,
          approx: !day,
        });
      }
    }
  }

  // Payment due: a frozen card still bills, and a closed card still needs paying while it owes money.
  // Debit and prepaid cards have no bill. With autopay on for the statement or full balance, the reminder is only a funds check.
  for (const c of cards) {
    if (!c.due_day || drawsOwnFunds(c.card_kind) || (c.status === "closed" && !((c.balance ?? 0) > 0))) continue;
    const autopay = autopayPaysStatement(c.autopay);
    push({
      id: `due-${c.id}`, kind: "payment_due", date: nextDayOfMonth(c.due_day, today), title: "Payment due",
      detail: autopay ? "Autopay on - check funds." : c.balance ? `Balance ${money(c.balance)} as of ${c.balance_as_of || "last entry"}.` : "Pay the statement balance to avoid interest.",
      cardName: c.display_name, userCardId: c.id, approx: false, ...(autopay ? { cap: "soon" as const } : {}),
    });
  }

  // 0% / promo APR end: a promo that ended more than PROMO_GRACE_DAYS ago is dropped, a recent one shows as overdue
  for (const c of active) {
    if (!valid(c.promo_apr_ends) || diffDays(c.promo_apr_ends, today) > PROMO_GRACE_DAYS) continue;
    push({
      id: `promo-${c.id}`, kind: "promo_apr", date: c.promo_apr_ends, title: "0% / promo APR ends",
      detail: `${c.promo_apr !== null && c.promo_apr !== undefined ? `Promo rate ${c.promo_apr}%. ` : ""}After it ends the purchase APR applies${c.apr !== null && c.apr !== undefined ? ` (${c.apr}%)` : ""}.`,
      cardName: c.display_name, userCardId: c.id, approx: false,
    });
  }

  // Bonus categories (docs/24): activate the live / announced cycle, and choose this period's own pick.
  for (const c of active) {
    if (c.status !== "active" || !c.card) continue;
    const cyc = c.cycle;
    if (cyc?.current && cyc.current.activation_required && !cyc.current_activated) {
      const cur = cyc.current;
      // activate_by already passed while the cycle is still running: spend before activation earns base rate only
      const late = valid(cur.activate_by) && cur.activate_by < today;
      const cats = cur.categories.map((x) => x.label).join(", ");
      // no activate_by on file: the date is the cycle's last day, a guess, so say so instead of calling it the deadline
      push({
        id: `activate-${c.id}-${cur.id}`, kind: "activate", date: valid(cur.activate_by) && !late ? cur.activate_by : cur.ends_on,
        title: `Activate ${cycleLabel(cur)} ${cur.rate}% categories`,
        detail: late ? `${cats}. Activate now: purchases before you activate earn the base rate.`
          : valid(cur.activate_by) ? `${cats}.`
          : `${cats}. Activate as early as possible; ${cycleSpan(cur.period_kind)} ends ${cur.ends_on}, and the activation deadline is not known.`,
        cardName: c.display_name, userCardId: c.id, approx: !valid(cur.activate_by),
      });
    }
    const nxt = cyc?.next;
    if (nxt && nxt.activation_required && !cyc.next_activated && diffDays(today, nxt.starts_on) <= 21) {
      const known = valid(nxt.activate_by);
      push({
        id: `activate-${c.id}-${nxt.id}`, kind: "activate", date: known ? nxt.activate_by : nxt.ends_on,
        title: `Activate ${cycleLabel(nxt)} ${nxt.rate}% categories`,
        detail: known ? `${nxt.categories.map((x) => x.label).join(", ")}. Starts ${nxt.starts_on}.`
          : `${nxt.categories.map((x) => x.label).join(", ")}. Starts ${nxt.starts_on}. Activate as early as possible; ${cycleSpan(nxt.period_kind)} ends ${nxt.ends_on}, and the activation deadline is not known.`,
        cardName: c.display_name, userCardId: c.id, approx: !known,
      });
    }
    // a monthly / quarterly pick-your-category slot with nothing chosen for this period
    for (const slot of getCardOptions(c.card.bank, c.card.name)) {
      if (slot.period !== "monthly" && slot.period !== "quarterly") continue;
      if (slot.remind === false) continue;
      if (slot.key === "rotating" && cyc?.current) continue; // official categories on file: nothing to pick
      const hasPick = c.user_benefits.some((b) => b.kind === "choice" && b.choice_key.startsWith(`${slot.key}:`) && (!b.valid_to || b.valid_to >= today));
      if (hasPick) continue;
      const kind = slot.period === "monthly" ? "month" : "quarter";
      const p = periodOf(kind, today);
      push({
        id: `pick-${c.id}-${slot.key}`, kind: "pick", date: periodBounds(kind, p.year, p.period).ends,
        title: `Choose your ${slot.rate}${slot.reward_type === "cashback" ? "%" : "x"} category for ${periodLabel(kind, p.year, p.period)}`,
        detail: "Nothing is selected yet, so the card earns its base rate on everything.", cardName: c.display_name, userCardId: c.id, approx: false,
      });
    }
  }

  for (const o of opts.offers ?? []) {
    const c = byUserCard.get(o.user_card_id);
    if (!c || c.status === "closed" || o.used || !valid(o.expires_on)) continue;
    const act = o.activation_required && !o.activated ? " Needs activation." : "";
    push({
      id: `offer-${o.id}`, kind: "offer", date: o.expires_on, title: `${o.title}${o.merchant ? ` (${o.merchant})` : ""} expires`,
      detail: `${o.amount ? `Worth ${money(o.amount)}. ` : ""}Not used yet.${act}`.trim(), cardName: c.display_name, userCardId: c.id, approx: false,
    });
  }

  const banks = new Map<string, string[]>();
  const catalogIds = new Map<number, WalletCard>();
  for (const c of active) {
    if (c.card_id !== null) catalogIds.set(c.card_id, c);
    const bk = c.bank.toLowerCase();
    banks.set(bk, [...(banks.get(bk) ?? []), c.display_name]);
  }
  for (const e of opts.extras ?? []) {
    if (!valid(e.expires_on)) continue;
    const direct = e.card_id !== null ? catalogIds.get(e.card_id) : undefined;
    const names = direct ? [direct.display_name] : e.card_id === null ? banks.get(e.bank.toLowerCase()) ?? [] : [];
    if (!names.length) continue;
    push({
      id: `extra-${e.id}`, kind: "extra", date: e.expires_on, title: `${e.title} ends`,
      detail: e.merchant ? `Extra benefit at ${e.merchant}.` : "Extra benefit.", cardName: names.join(", "), userCardId: direct ? direct.id : null, approx: false,
    });
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

export function groupByUrgency(list: Deadline[]): Record<Urgency, Deadline[]> {
  const g: Record<Urgency, Deadline[]> = { overdue: [], urgent: [], soon: [], later: [] };
  for (const d of list) g[d.urgency].push(d);
  return g;
}
