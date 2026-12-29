import { NextRequest, NextResponse } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { failFrom } from "@/lib/reporter";
import { ValidationError } from "@/lib/wallet-validate";

const TAGS = ["info", "low_stock", "out_of_stock", "bad_product", "good_deal", "price_wrong"];
const MAX_TEXT = 1000;

/** The body must be a JSON object; anything else is a 400 with a plain message. */
async function jsonObject(req: NextRequest): Promise<Record<string, unknown>> {
  const v = await req.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("The request body must be a JSON object.");
  return v as Record<string, unknown>;
}

/** Optional store or item id: absent/0/empty is null, anything else must be a positive whole number. */
function optId(v: unknown, label: string): number | null {
  if (v === undefined || v === null || v === "" || v === 0) return null;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,12}$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n <= 0) throw new ValidationError(`${label} must be a positive whole number.`);
  return n;
}

// GET /api/comments: the latest comments for everyone; the corrections log (price corrections
// with their submitters' names) only for signed-in users. Anonymous callers get `corrections: []`
// and `signedIn: false`.
export async function GET() {
  try {
    await initDb();
    const db = getDb();
    const auth = await requireUser();
    const signedIn = !("error" in auth);
    const comments = await db.execute("SELECT * FROM comments ORDER BY created_at DESC LIMIT 100");
    const corrections = signedIn ? await db.execute("SELECT * FROM corrections ORDER BY created_at DESC LIMIT 100") : null;
    return NextResponse.json({ ok: true, signedIn, corrections: corrections?.rows ?? [], comments: comments.rows });
  } catch (e: unknown) {
    return failFrom(e, "comments");
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    await initDb();
    const db = getDb();
    const b = await jsonObject(req);
    const text = typeof b.text === "string" ? b.text.trim() : "";
    if (!text) throw new ValidationError("Comment text is required.");
    if (Array.from(text).length > MAX_TEXT) throw new ValidationError(`Comment must be ${MAX_TEXT.toLocaleString("en-US")} characters or fewer.`);
    const tag = b.tag === undefined || b.tag === null || b.tag === "" ? "info" : b.tag;
    if (typeof tag !== "string" || !TAGS.includes(tag)) throw new ValidationError(`Tag must be one of: ${TAGS.join(", ")}.`);
    const store_id = optId(b.store_id, "store_id");
    const item_id = optId(b.item_id, "item_id");
    await db.execute({
      sql: "INSERT INTO comments (store_id, item_id, text, tag, author_name, author_image) VALUES (?,?,?,?,?,?)",
      args: [store_id, item_id, text, tag, auth.user.name, auth.user.image],
    });
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return failFrom(e, "comments");
  }
}
