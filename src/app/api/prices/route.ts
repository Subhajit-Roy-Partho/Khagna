import { NextRequest, NextResponse } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { failFrom } from "@/lib/reporter";
import { ALL_UNITS } from "@/lib/units";
import { ValidationError } from "@/lib/wallet-validate";

const STOCK_LEVELS = ["in_stock", "low_stock", "out_of_stock", "bad_product"];
const MAX_PRICE = 1_000_000;

/** The body must be a JSON object; anything else is a 400 with a plain message. */
async function jsonObject(req: NextRequest): Promise<Record<string, unknown>> {
  const v = await req.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("The request body must be a JSON object.");
  return v as Record<string, unknown>;
}

/** A positive whole id (number or digit string). */
function idOf(v: unknown, label: string): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,12}$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n <= 0) throw new ValidationError(`${label} must be a positive whole number.`);
  return n;
}

/** A finite price above 0 and below 1,000,000. */
function priceOf(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n >= MAX_PRICE) throw new ValidationError(`Price must be a number above 0 and below ${MAX_PRICE.toLocaleString("en-US")}.`);
  return n;
}

/** Quality is a whole number from 1 to 5; absent means 3. */
function qualityOf(v: unknown): number {
  if (v === undefined || v === null || v === "") return 3;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new ValidationError("Quality must be a whole number from 1 to 5.");
  return n;
}

/** One of `allowed`, or `fallback` when the field is absent or empty. */
function oneOfOr<T extends string>(v: unknown, allowed: readonly T[], label: string, fallback: T): T {
  if (v === undefined || v === null || v === "") return fallback;
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) throw new ValidationError(`${label} must be one of: ${allowed.join(", ")}.`);
  return v as T;
}

// POST /api/prices {item_id, store_id, price, unit, quality, stock_level, is_online, comment}
// Preference rule: scraped rows win over manual. If a scraped price for same
// item+store was updated in last 7 days, manual submissions go to `corrections`
// table as pending instead of overwriting. Otherwise manual updates the price row.
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    await initDb();
    const db = getDb();
    const b = await jsonObject(req);
    const item_id = idOf(b.item_id, "item_id");
    const store_id = idOf(b.store_id, "store_id");
    const price = priceOf(b.price);
    const unit = oneOfOr(b.unit, ALL_UNITS, "unit", "kg");
    const quality = qualityOf(b.quality);
    const stock_level = oneOfOr(b.stock_level, STOCK_LEVELS, "stock_level", "in_stock");
    const is_online = Number(b.is_online) ? 1 : 0;
    const comment = typeof b.comment === "string" ? b.comment.slice(0, 300) : "";
    const existing = await db.execute({
      sql: "SELECT * FROM prices WHERE item_id=? AND store_id=? AND is_online=? LIMIT 1",
      args: [item_id, store_id, is_online],
    });
    const row = existing.rows[0] as unknown as Record<string, unknown> | undefined;
    if (row && String(row.source) === "scraped") {
      const updated = new Date(String(row.updated_at));
      const ageDays = (Date.now() - updated.getTime()) / 86400000;
      if (ageDays < 7) {
        await db.execute({
          sql: "INSERT INTO corrections (price_id, item_id, store_id, old_price, new_price, comment, status, author_name, author_image) VALUES (?,?,?,?,?,?,?,?,?)",
          args: [Number(row.id), item_id, store_id, Number(row.price), price, comment || "manual correction vs fresh scrape", "pending", auth.user.name, auth.user.image],
        });
        return NextResponse.json({ ok: true, queued: true, message: "Fresh scraped price exists — your correction is queued for review." });
      }
    }
    const signedNote = `${comment || ""} · by ${auth.user.name}`.slice(0, 400);
    if (row) {
      await db.execute({
        sql: "UPDATE prices SET price=?, unit=?, quality=?, stock_level=?, updated_at=datetime('now'), source='manual', note=? WHERE id=?",
        args: [price, unit, quality, stock_level, signedNote, Number(row.id)],
      });
    } else {
      await db.execute({
        sql: "INSERT INTO prices (item_id, store_id, price, unit, quality, stock_level, is_online, source, note) VALUES (?,?,?,?,?,?,?,?,?)",
        args: [item_id, store_id, price, unit, quality, stock_level, is_online, "manual", signedNote],
      });
    }
    return NextResponse.json({ ok: true, queued: false });
  } catch (e: unknown) {
    return failFrom(e, "prices");
  }
}

export async function GET(req: NextRequest) {
  try {
    await initDb();
    const db = getDb();
    const sp = req.nextUrl.searchParams;
    const item_id = sp.get("item_id");
    const store_id = sp.get("store_id");
    let sql = "SELECT p.*, s.name as store_name, i.name_en FROM prices p JOIN stores s ON s.id=p.store_id JOIN items i ON i.id=p.item_id WHERE 1=1";
    const args: (string | number)[] = [];
    if (item_id) { sql += " AND p.item_id=?"; args.push(idOf(item_id, "item_id")); }
    if (store_id) { sql += " AND p.store_id=?"; args.push(idOf(store_id, "store_id")); }
    sql += " ORDER BY p.updated_at DESC LIMIT 200";
    const rows = await db.execute({ sql, args });
    return NextResponse.json({ ok: true, prices: rows.rows });
  } catch (e: unknown) {
    return failFrom(e, "prices");
  }
}
