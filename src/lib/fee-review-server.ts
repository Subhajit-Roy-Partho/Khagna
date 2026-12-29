// Server side of the annual-fee review: loads the signed-in user's cards, purchases, used credits and activated extras.
import { getDb, initDb } from "./db";
import { listExtras } from "./extras";
import { WINDOW_DAYS, buildFeeReviews, shiftDays, type FeeReviewResult, type ReviewExtra, type ReviewOffer, type ReviewTxn } from "./fee-review";
import { listWalletCards } from "./wallet-server";

const MAX_ROWS = 20_000;
type Row = Record<string, unknown>;

export async function loadFeeReview(email: string, today: string): Promise<FeeReviewResult> {
  await initDb();
  const db = getDb();
  const from = shiftDays(today, -(WINDOW_DAYS - 1));
  const [cards, txnRows, firstRows, offerRows, extras] = await Promise.all([
    listWalletCards(email),
    db.execute({
      sql: `SELECT user_card_id, posted_on, merchant, amount, category, merchant_id FROM card_transactions
            WHERE user_email=? AND amount>0 AND COALESCE(excluded,0)=0 AND posted_on>=? AND posted_on<=? ORDER BY posted_on DESC LIMIT ?`,
      args: [email, from, today, MAX_ROWS],
    }),
    db.execute({
      sql: "SELECT user_card_id, MIN(posted_on) d FROM card_transactions WHERE user_email=? AND amount>0 AND COALESCE(excluded,0)=0 GROUP BY user_card_id",
      args: [email],
    }),
    db.execute({
      sql: `SELECT o.user_card_id, o.title, o.amount, o.used_on FROM user_card_offers o JOIN user_cards u ON u.id=o.user_card_id
            WHERE u.user_email=? AND o.used=1 ORDER BY o.used_on DESC LIMIT 2000`,
      args: [email],
    }),
    listExtras({ email, mine: true, limit: 500 }),
  ]);

  const activated: ReviewExtra[] = extras
    .filter((e) => e.mine_state?.activated && !e.mine_state.hidden)
    .flatMap((e) => (e.for_wallet_cards ?? []).map((id) => ({ user_card_id: id, title: e.title })));

  return buildFeeReviews(cards, {
    today,
    txns: (txnRows.rows as unknown as Row[]).map((r): ReviewTxn => ({
      user_card_id: Number(r.user_card_id), posted_on: String(r.posted_on), merchant: String(r.merchant ?? ""),
      amount: Number(r.amount), category: String(r.category ?? "other"), merchant_id: String(r.merchant_id ?? ""),
    })),
    firstPurchase: new Map((firstRows.rows as unknown as Row[]).map((r) => [Number(r.user_card_id), String(r.d)])),
    offers: (offerRows.rows as unknown as Row[]).map((r): ReviewOffer => ({
      user_card_id: Number(r.user_card_id), title: String(r.title ?? ""), amount: Number(r.amount) || 0, used_on: String(r.used_on ?? ""),
    })),
    extras: activated,
  });
}
