import { getDb, initDb } from "./db";
import { USA_CARDS } from "./usa-cards";
import { CYCLE_SEEDS } from "./card-cycles-data";
import { periodBounds } from "./cycles";

export type SeedResult = {
  cardsAdded: number;
  cardsKept: number;
  bensAdded: number;
  bensKept: number;
  cyclesAdded: number;
  cyclesKept: number;
  cyclesMissingCard: number;
};

// Idempotent upsert of the curated USA catalog. Matches cards by
// (name, bank); adds only missing benefits; backfills blank bank_website.
export async function seedUsaCards(): Promise<SeedResult> {
  await initDb();
  const db = getDb();
  let cardsAdded = 0;
  let cardsKept = 0;
  let bensAdded = 0;
  let bensKept = 0;
  for (const c of USA_CARDS) {
    const ex = (
      await db.execute({ sql: "SELECT id, image_url, bank_website, apply_url, customer_care, fraud_number FROM cards WHERE name=? AND bank=? LIMIT 1", args: [c.name, c.bank] })
    ).rows[0] as unknown as { id: number; image_url: string; bank_website: string; apply_url: string; customer_care: string; fraud_number: string } | undefined;
    let id: number;
    if (ex) {
      id = Number(ex.id);
      cardsKept++;
      // backfill blank fields only: never overwrite what a user typed or edited
      for (const [col, val] of [
        ["image_url", c.image_url],
        ["bank_website", c.bank_website],
        ["apply_url", c.apply_url],
        ["customer_care", c.customer_care ?? ""],
        ["fraud_number", c.fraud_number ?? ""],
      ] as const) {
        if (!(ex as unknown as Record<string, string>)[col] && val) {
          await db.execute({ sql: `UPDATE cards SET ${col}=? WHERE id=?`, args: [val, id] });
        }
      }
    } else {
      const r = await db.execute({
        sql: "INSERT INTO cards (name, bank, image_url, annual_fee, rating, apply_url, customer_care, fraud_number, bank_website) VALUES (?,?,?,?,?,?,?,?,?)",
        args: [c.name, c.bank, c.image_url, c.annual_fee, c.rating, c.apply_url, c.customer_care ?? "", c.fraud_number ?? "", c.bank_website],
      });
      id = Number(r.lastInsertRowid);
      cardsAdded++;
    }
    // Sign-up bonus: factual and refreshed on every seed. signup_expires is special: an admin may set it in the
    // panel (suggestions / PATCH /api/cards), so a catalog entry WITHOUT an end date never blanks the stored one.
    const sg = c.signup;
    await db.execute({
      sql: "UPDATE cards SET signup_text=?, signup_amount=?, signup_type=?, signup_spend=?, signup_days=?, signup_conditions=?, signup_source=?, signup_checked=? WHERE id=?",
      args: [sg?.text ?? "", sg?.amount ?? null, sg?.type ?? "", sg?.spend ?? null, sg?.days ?? null, sg?.conditions ?? "", sg?.source ?? "", sg?.checked ?? "", id],
    });
    if (sg?.expires) await db.execute({ sql: "UPDATE cards SET signup_expires=? WHERE id=?", args: [sg.expires, id] });
    for (const b of c.benefits) {
      const bex = (
        await db.execute({
          sql: "SELECT id FROM card_benefits WHERE card_id=? AND category=? AND merchant_place=? AND reward_rate=? AND reward_type=? LIMIT 1",
          args: [id, b.category, b.merchant_place, b.reward_rate, b.reward_type],
        })
      ).rows[0];
      if (bex) {
        bensKept++;
        continue;
      }
      await db.execute({
        sql: "INSERT INTO card_benefits (card_id, category, merchant_place, reward_rate, reward_type, cap, description) VALUES (?,?,?,?,?,?,?)",
        args: [id, b.category, b.merchant_place, b.reward_rate, b.reward_type, b.cap, b.description],
      });
      bensAdded++;
    }
  }
  const cy = await seedCycles();
  return { cardsAdded, cardsKept, bensAdded, bensKept, cyclesAdded: cy.added, cyclesKept: cy.kept, cyclesMissingCard: cy.missing };
}

/**
 * Bonus-category calendar (docs/24). Adds quarters that are not stored yet; an existing row (the same card, slot,
 * year and quarter) is never touched, so edits made in the admin "Cycles" tab survive every re-seed.
 */
export async function seedCycles(): Promise<{ added: number; kept: number; missing: number }> {
  await initDb();
  const db = getDb();
  let added = 0;
  let kept = 0;
  let missing = 0;
  const ids = new Map<string, number | null>();
  for (const c of CYCLE_SEEDS) {
    if (!ids.has(c.card)) {
      const [bank, ...rest] = c.card.split("|");
      const r = (await db.execute({ sql: "SELECT id FROM cards WHERE bank=? AND name=? LIMIT 1", args: [bank, rest.join("|")] })).rows[0];
      ids.set(c.card, r ? Number(r.id) : null);
    }
    const cardId = ids.get(c.card);
    if (!cardId) {
      missing++;
      continue;
    }
    const b = periodBounds("quarter", c.year, c.period);
    const r = await db.execute({
      sql: `INSERT INTO card_cycles (card_id, slot_key, period_kind, year, period, starts_on, ends_on, rate, reward_type, cap, activation_required, activate_by, categories, status, confidence, source_url, source_quote, created_by)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(card_id, slot_key, year, period) DO NOTHING`,
      args: [cardId, "rotating", "quarter", c.year, c.period, b.starts, b.ends, c.rate, "cashback", c.cap, c.activation_required ? 1 : 0, c.activate_by, JSON.stringify(c.categories), c.status, c.confidence, c.source_url, c.source_quote, "seed"],
    });
    if (r.rowsAffected > 0) added++;
    else kept++;
  }
  return { added, kept, missing };
}
