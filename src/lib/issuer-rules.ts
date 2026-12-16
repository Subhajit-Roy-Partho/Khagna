// Informal issuer approval rules computed from the user's own wallet records.
// These are community rules of thumb, NOT published issuer policy: the UI must say so.
import type { WalletCard } from "./wallet-types";

export type RecentCard = { userCardId: number; name: string; bank: string; opened_on: string; dropsOffOn: string; counted: boolean; why: string };
export type Rule524 = {
  count: number;
  limit: 5;
  over: boolean; // 5 or more: commonly reported as a decline reason for Chase personal cards
  /** date on which the count first drops below 5 (null when already under) */
  underOn: string | null;
  cards: RecentCard[];
  unknownDates: number; // cards without opened_on, so they cannot be counted
};

const BUSINESS = /\b(business|biz|ink|spark|bizrewards|corporate)\b/i;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Same calendar day 24 months later (Feb 29 and month-end clamp to the last day). */
export function plus24Months(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const y = d.getUTCFullYear() + 2, m = d.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last))));
}

/**
 * Chase "5/24": personal credit cards (any issuer) opened in the last 24 months.
 * Business cards from most issuers are not reported to personal credit and are skipped
 * (detected from the name); closed cards still count until they age out.
 */
export function rule524(cards: WalletCard[], today: string): Rule524 {
  const cutoff = (() => { const d = new Date(`${today}T00:00:00Z`); return iso(new Date(Date.UTC(d.getUTCFullYear() - 2, d.getUTCMonth(), d.getUTCDate()))); })();
  const list: RecentCard[] = [];
  let unknown = 0;
  for (const c of cards) {
    if (!c.opened_on) { unknown++; continue; }
    const business = BUSINESS.test(c.display_name) || BUSINESS.test(c.bank + " " + (c.card?.name ?? ""));
    const au = c.holder_type !== "primary" && c.holder_type !== "joint_holder";
    const recent = c.opened_on > cutoff && c.opened_on <= today;
    if (!recent) continue;
    const counted = !business;
    list.push({
      userCardId: c.id, name: c.display_name, bank: c.bank, opened_on: c.opened_on, dropsOffOn: plus24Months(c.opened_on), counted,
      why: business ? "Business card: usually not counted" : au ? "Authorized-user cards are commonly counted too" : "Personal card",
    });
  }
  list.sort((a, b) => a.opened_on.localeCompare(b.opened_on));
  const counted = list.filter((x) => x.counted);
  const count = counted.length;
  const underOn = count >= 5 ? counted[count - 5].dropsOffOn : null; // oldest (count-4) must drop for the count to reach 4
  return { count, limit: 5, over: count >= 5, underOn, cards: list, unknownDates: unknown };
}
