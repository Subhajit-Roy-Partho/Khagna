import { NextRequest, NextResponse } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { listWalletCards, openOfferValue, summarizeWallet, withBonusDefaults } from "@/lib/wallet-server";
import {
  ValidationError, assertCardDates, errorResponse, nullableNum, parseBenefit, parseUserCardFields, requiredStr, str,
} from "@/lib/wallet-validate";
import { posInt } from "@/lib/reporter";

export const dynamic = "force-dynamic";
const MAX_CARDS = 100;

/** The body must be a JSON object; anything else is a 400 with a plain message (never a TypeError on null). */
async function bodyObject(req: NextRequest): Promise<Record<string, unknown>> {
  const v = await req.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("The request body must be a JSON object.");
  return v as Record<string, unknown>;
}

// GET /api/wallet -> the caller's cards + summary
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const cards = await listWalletCards(auth.user.email);
    return NextResponse.json({ ok: true, cards, summary: summarizeWallet(cards, await openOfferValue(auth.user.email)) });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/wallet {card_id} | {custom:{name,bank,annual_fee,benefits?}} + optional fields
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    await initDb();
    const db = getDb();
    const b = await bodyObject(req);
    const email = auth.user.email;

    const count = Number(
      ((await db.execute({ sql: "SELECT COUNT(*) n FROM user_cards WHERE user_email=?", args: [email] })).rows[0] as unknown as { n: number }).n
    );
    if (count >= MAX_CARDS) throw new ValidationError(`A wallet can hold ${MAX_CARDS} cards.`);

    const fields = parseUserCardFields(b, false);
    assertCardDates(fields.opened_on as string, fields.closed_on as string);
    let cardId: number | null = null;
    const customBenefits: ReturnType<typeof parseBenefit>[] = [];
    if (b.card_id !== undefined && b.card_id !== null) {
      cardId = posInt(b.card_id);
      if (cardId === null) throw new ValidationError("card_id must be a positive whole number.");
      const exists = (await db.execute({ sql: "SELECT id FROM cards WHERE id=? LIMIT 1", args: [cardId] })).rows[0];
      if (!exists) throw new ValidationError("That card is not in the catalog.");
    } else if (b.custom && typeof b.custom === "object") {
      const c = b.custom as Record<string, unknown>;
      fields.custom_name = requiredStr(c.name, "Card name", 80);
      fields.custom_bank = str(c.bank, 80);
      fields.custom_fee = nullableNum(c.annual_fee, "Annual fee", 0, 5000) ?? 0;
      const list = Array.isArray(c.benefits) ? c.benefits.slice(0, 20) : [];
      for (const x of list) customBenefits.push(parseBenefit(x as Record<string, unknown>));
    } else {
      throw new ValidationError("Choose a catalog card or enter a custom card.");
    }

    // a bonus never has a blank deadline: assume one (flagged) when the user gave none
    const withBonus = await withBonusDefaults(email, null, cardId, fields);
    const cols = ["user_email", "card_id", ...Object.keys(withBonus)];
    const vals = [email, cardId, ...Object.values(withBonus)];
    const ins = await db.execute({
      sql: `INSERT INTO user_cards (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
      args: vals,
    });
    const id = Number(ins.lastInsertRowid);
    if (customBenefits.length) {
      await db.batch(
        customBenefits.map((x) => ({
          sql: "INSERT INTO user_card_benefits (user_card_id, category, merchant_place, reward_rate, reward_type, cap, description, kind, valid_to) VALUES (?,?,?,?,?,?,?,'custom',?)",
          args: [id, x.category, x.merchant_place, x.reward_rate, x.reward_type, x.cap, x.description, x.valid_to],
        })),
        "write"
      );
    }
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return errorResponse(e);
  }
}

// DELETE /api/wallet {confirm:"DELETE"} -> erase every wallet row of the caller
export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    const b = ((await req.json().catch(() => null)) ?? {}) as { confirm?: string };
    if (b.confirm !== "DELETE") throw new ValidationError('Send {"confirm":"DELETE"} to erase all wallet data.');
    await initDb();
    const email = auth.user.email;
    const ids = "SELECT id FROM user_cards WHERE user_email=?";
    await getDb().batch(
      [
        { sql: `DELETE FROM user_card_benefits WHERE user_card_id IN (${ids})`, args: [email] },
        { sql: `DELETE FROM user_card_offers WHERE user_card_id IN (${ids})`, args: [email] },
        { sql: "DELETE FROM user_choice_history WHERE user_email=?", args: [email] },
        { sql: "DELETE FROM user_cycle_activations WHERE user_email=?", args: [email] },
        { sql: "DELETE FROM txn_label_links WHERE label_id IN (SELECT id FROM txn_labels WHERE user_email=?) OR txn_id IN (SELECT id FROM card_transactions WHERE user_email=?)", args: [email, email] },
        { sql: "DELETE FROM txn_labels WHERE user_email=?", args: [email] },
        { sql: "DELETE FROM txn_rules WHERE user_email=?", args: [email] },
        { sql: "DELETE FROM card_transactions WHERE user_email=?", args: [email] },
        { sql: "DELETE FROM user_cards WHERE user_email=?", args: [email] },
      ],
      "write"
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
