// Server side of "Coming up": loads the signed-in user's wallet, unused offers and extras, and builds the list.
import { getDb, initDb } from "./db";
import { buildDeadlines, type Deadline, type ExtraLike, type Urgency } from "./deadlines";
import { listExtras } from "./extras";
import { listWalletCards } from "./wallet-server";
import type { UserOffer } from "./wallet-types";

/** Past items older than this are dropped: an offer that ended two weeks ago is no longer actionable. */
export const OVERDUE_GRACE_DAYS = 14;
export const DEFAULT_HORIZON = 400;

export type DeadlineCounts = Record<Urgency, number>;
export const utcToday = (d = new Date()) => d.toISOString().slice(0, 10);

/**
 * The route uses today's date in UTC. A client in the US evening is already "tomorrow" in UTC, so it may send
 * its own calendar day (`?today=YYYY-MM-DD`); anything more than one day away from UTC is ignored.
 */
export function pickToday(raw: string | null, now = new Date()): string {
  const utc = utcToday(now);
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return utc;
  const off = Math.abs(Date.parse(`${raw}T00:00:00Z`) - Date.parse(`${utc}T00:00:00Z`)) / 86_400_000;
  return off <= 1 ? raw : utc;
}

export function countDeadlines(list: Deadline[]): DeadlineCounts {
  const c: DeadlineCounts = { overdue: 0, urgent: 0, soon: 0, later: 0 };
  for (const d of list) c[d.urgency]++;
  return c;
}

export function parseHorizon(raw: string | null): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? Math.min(Math.max(n, 7), 800) : DEFAULT_HORIZON;
}

export async function loadDeadlines(email: string, horizonDays = DEFAULT_HORIZON, today = utcToday()): Promise<{ deadlines: Deadline[]; counts: DeadlineCounts }> {
  await initDb();
  const db = getDb();
  const [cards, offerRows, extras] = await Promise.all([
    listWalletCards(email),
    db.execute({
      sql: `SELECT o.* FROM user_card_offers o JOIN user_cards u ON u.id=o.user_card_id
            WHERE u.user_email=? AND o.used=0 AND o.expires_on<>'' ORDER BY o.expires_on LIMIT 500`,
      args: [email],
    }),
    listExtras({ email, mine: true, limit: 500 }),
  ]);
  const offers = offerRows.rows as unknown as UserOffer[];
  // a hidden extra is one the user dismissed: it must not nag
  const visible: ExtraLike[] = extras.filter((e) => !e.mine_state?.hidden);
  const all = buildDeadlines(cards, { offers, extras: visible, today, horizonDays });
  const deadlines = all.filter((d) => d.daysLeft >= -OVERDUE_GRACE_DAYS);
  return { deadlines, counts: countDeadlines(deadlines) };
}
