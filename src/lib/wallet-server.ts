// Server-side wallet queries. EVERY function takes the signed-in user's
// lower-cased email and scopes by it, so one user can never read or write
// another user's cards. API routes must call requireUser() and pass user.email.
import { bonusProgress, bonusSpendQuery, withBonusDeadlineDefault } from "./signup-bonus";
import { lenientToday } from "./wallet-engine";
import { getDb, initDb } from "./db";
import type { BenefitRow, CardRow } from "./card-match";
import type { UserCard, UserBenefit, WalletCard, WalletSummary } from "./wallet-types";
import { cycleAfter, cycleAt, withCycleBenefits } from "./cycles";
import { activationMap, groupByCard, listCycles } from "./cycles-server";

type Row = Record<string, unknown>;
const asRows = <T,>(res: { rows: unknown[] }): T[] => res.rows as unknown as T[];

const OPEN_OFFER_SQL = "used=0 AND (expires_on='' OR expires_on >= date('now'))";

function toUserCard(r: Row): UserCard {
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: Number(r.id),
    card_id: n(r.card_id),
    custom_name: String(r.custom_name ?? ""),
    custom_bank: String(r.custom_bank ?? ""),
    custom_fee: Number(r.custom_fee ?? 0),
    nickname: String(r.nickname ?? ""),
    last4: String(r.last4 ?? ""),
    holder_type: (String(r.holder_type || "primary") as UserCard["holder_type"]),
    primary_holder: String(r.primary_holder ?? ""),
    annual_fee_override: n(r.annual_fee_override),
    fee_month: n(r.fee_month),
    opened_on: String(r.opened_on ?? ""),
    credit_limit: n(r.credit_limit),
    statement_day: n(r.statement_day),
    due_day: n(r.due_day),
    balance: n(r.balance),
    balance_as_of: String(r.balance_as_of ?? ""),
    status: (String(r.status || "active") as UserCard["status"]),
    notes: String(r.notes ?? ""),
    bonus_text: String(r.bonus_text ?? ""),
    bonus_reward: String(r.bonus_reward ?? ""),
    bonus_target_spend: n(r.bonus_target_spend),
    bonus_deadline: String(r.bonus_deadline ?? ""),
    bonus_deadline_assumed: Number(r.bonus_deadline_assumed ?? 0) === 1,
    bonus_spent: n(r.bonus_spent),
    bonus_done: Number(r.bonus_done ?? 0) ? 1 : 0,
    bonus_skipped: Number(r.bonus_skipped ?? 0) ? 1 : 0,
    card_kind: (String(r.card_kind || "credit") as UserCard["card_kind"]),
    is_business: Number(r.is_business ?? 0) ? 1 : 0,
    virtual_card: Number(r.virtual_card ?? 0) ? 1 : 0,
    mobile_wallets: String(r.mobile_wallets ?? ""),
    apr: n(r.apr),
    promo_apr: n(r.promo_apr),
    promo_apr_ends: String(r.promo_apr_ends ?? ""),
    autopay: (String(r.autopay || "none") as UserCard["autopay"]),
    foreign_fee_pct: n(r.foreign_fee_pct),
    closed_on: String(r.closed_on ?? ""),
    annual_fee_day: n(r.annual_fee_day),
    created_at: String(r.created_at ?? ""),
    updated_at: String(r.updated_at ?? ""),
  };
}

/** The user's own row, or null when it does not exist or belongs to someone else. */
export async function getUserCard(email: string, id: number): Promise<UserCard | null> {
  await initDb();
  const r = (await getDb().execute({ sql: "SELECT * FROM user_cards WHERE id=? AND user_email=? LIMIT 1", args: [id, email] })).rows[0];
  return r ? toUserCard(r as unknown as Row) : null;
}

/**
 * Every card of the user. `todayIso` = the holder's calendar date when the caller has it (see clientOrLenientToday);
 * otherwise lenientToday() is used, which never ends a bonus or a cycle early.
 */
export async function listWalletCards(email: string, todayIso?: string): Promise<WalletCard[]> {
  await initDb();
  const db = getDb();
  const ucs = asRows<Row>(await db.execute({ sql: "SELECT * FROM user_cards WHERE user_email=? ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, id", args: [email] })).map(toUserCard);
  if (!ucs.length) return [];
  const catalogIds = [...new Set(ucs.map((u) => u.card_id).filter((x): x is number => x !== null))];
  const ucIds = ucs.map((u) => u.id);
  const ph = (n: number) => Array(n).fill("?").join(",");

  // independent reads run in parallel: one network round trip instead of five
  const [cards, bens, ubens, offers, spentRows] = await Promise.all([
    catalogIds.length
      ? db.execute({ sql: `SELECT * FROM cards WHERE id IN (${ph(catalogIds.length)})`, args: catalogIds }).then((r) => asRows<CardRow>(r))
      : Promise.resolve([] as CardRow[]),
    catalogIds.length
      ? db.execute({ sql: `SELECT * FROM card_benefits WHERE card_id IN (${ph(catalogIds.length)}) ORDER BY reward_rate DESC`, args: catalogIds }).then((r) => asRows<BenefitRow>(r))
      : Promise.resolve([] as BenefitRow[]),
    db.execute({ sql: `SELECT * FROM user_card_benefits WHERE user_card_id IN (${ph(ucIds.length)}) ORDER BY reward_rate DESC`, args: ucIds }).then((r) => asRows<UserBenefit>(r)),
    db
      .execute({ sql: `SELECT user_card_id, COUNT(*) n FROM user_card_offers WHERE user_card_id IN (${ph(ucIds.length)}) AND ${OPEN_OFFER_SQL} GROUP BY user_card_id`, args: ucIds })
      .then((r) => asRows<{ user_card_id: number; n: number }>(r)),
    // net spend (purchases minus refunds, excluded rows and payments/fees/interest left out) inside the bonus window,
    // used for sign-up bonus progress when the holder gives no manual figure. See bonusSpendQuery.
    db.execute(bonusSpendQuery(email)).then((r) => asRows<{ user_card_id: number; s: number }>(r)),
  ]);

  // bonus-category calendar (rotating 5% cards): live categories replace the vague "rotating" row
  const [cycleList, activations] = await Promise.all([listCycles(catalogIds), activationMap(email, ucIds)]);
  const cyclesByCard = groupByCard(cycleList);
  const today = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso) ? todayIso : lenientToday();

  return ucs.map((u) => {
    const card = cards.find((c) => Number(c.id) === u.card_id) ?? null;
    const base = card ? Number(card.annual_fee) || 0 : u.custom_fee;
    const mine = card ? cyclesByCard.get(Number(card.id)) ?? [] : [];
    const current = cycleAt(mine, today);
    const next = cycleAfter(mine, today);
    const benefits = card ? bens.filter((b) => Number(b.card_id) === Number(card.id)) : [];
    return {
      ...u,
      display_name: u.nickname || card?.name || u.custom_name || "Card",
      bank: card?.bank || u.custom_bank,
      effective_fee: u.annual_fee_override ?? base,
      card,
      benefits: card ? withCycleBenefits(Number(card.id), benefits, mine, today, (cy) => !!activations.get(`${u.id}:${cy.id}`)) : [],
      cycle: mine.length
        ? {
            current,
            next,
            current_activated: current ? activations.get(`${u.id}:${current.id}`) ?? "" : "",
            next_activated: next ? activations.get(`${u.id}:${next.id}`) ?? "" : "",
          }
        : null,
      user_benefits: ubens.filter((b) => Number(b.user_card_id) === u.id),
      open_offers: Number(offers.find((o) => Number(o.user_card_id) === u.id)?.n ?? 0),
      bonus: bonusProgress(u, card, Math.max(0, Number(spentRows.find((x) => Number(x.user_card_id) === u.id)?.s ?? 0)), today),
    };
  });
}

export async function getWalletCard(email: string, id: number, todayIso?: string): Promise<WalletCard | null> {
  return (await listWalletCards(email, todayIso)).find((c) => c.id === id) ?? null;
}

export function summarizeWallet(cards: WalletCard[], offerValue = 0): WalletSummary {
  const active = cards.filter((c) => c.status === "active");
  return {
    cards: cards.length,
    active: active.length,
    annual_fees: active.reduce((s, c) => s + (c.effective_fee || 0), 0),
    balance: active.reduce((s, c) => s + (c.balance ?? 0), 0),
    open_offers: cards.reduce((s, c) => s + c.open_offers, 0),
    open_offer_value: offerValue,
  };
}

export async function openOfferValue(email: string): Promise<number> {
  await initDb();
  const r = (
    await getDb().execute({
      sql: "SELECT COALESCE(SUM(o.amount),0) v FROM user_card_offers o JOIN user_cards u ON u.id=o.user_card_id WHERE u.user_email=? AND o.used=0 AND (o.expires_on='' OR o.expires_on >= date('now'))",
      args: [email],
    })
  ).rows[0] as unknown as { v: number } | undefined;
  return Number(r?.v ?? 0);
}

/**
 * Apply the "a bonus always has a deadline" rule to the user_cards columns about to be written.
 * `userCardId` = the row being edited (null on create); `catalogCardId` = catalog card for a create.
 * Returns the same fields plus bonus_deadline / bonus_deadline_assumed when they must change.
 */
export async function withBonusDefaults<T extends Record<string, unknown>>(
  email: string,
  userCardId: number | null,
  catalogCardId: number | null,
  fields: T
): Promise<T & { bonus_deadline?: string; bonus_deadline_assumed?: number }> {
  await initDb();
  const db = getDb();
  let base: Row | null = null;
  let cardId = catalogCardId;
  if (userCardId !== null) {
    base = ((await db.execute({ sql: "SELECT * FROM user_cards WHERE id=? AND user_email=? LIMIT 1", args: [userCardId, email] })).rows[0] as unknown as Row) ?? null;
    if (!base) return fields;
    cardId = base.card_id === null || base.card_id === undefined ? null : Number(base.card_id);
  }
  let days: number | null = null;
  if (cardId !== null) {
    const c = (await db.execute({ sql: "SELECT signup_days FROM cards WHERE id=? LIMIT 1", args: [cardId] })).rows[0] as unknown as { signup_days: number | null } | undefined;
    days = c?.signup_days === null || c?.signup_days === undefined ? null : Number(c.signup_days);
  }
  return withBonusDeadlineDefault(base, fields, days);
}
