import { NextRequest, NextResponse } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { cleanText, failFrom } from "@/lib/reporter";
import { ValidationError } from "@/lib/wallet-validate";

/** The body must be a JSON object; anything else is a 400 with a plain message. */
async function jsonObject(req: NextRequest): Promise<Record<string, unknown>> {
  const v = await req.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("The request body must be a JSON object.");
  return v as Record<string, unknown>;
}

/** Latitude or longitude: absent/empty is 0 (an online store), otherwise a finite number within `limit`. */
function coord(v: unknown, label: string, limit: number): number {
  if (v === undefined || v === null || v === "") return 0;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n) || Math.abs(n) > limit) throw new ValidationError(`${label} must be a number between -${limit} and ${limit}.`);
  return n;
}

/** An http(s) link (<= max chars, no spaces or markup), or "" when absent. Other schemes are refused. */
function webUrl(v: unknown, label: string, max = 300): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v !== "string") throw new ValidationError(`${label} must be text.`);
  const s = v.trim();
  if (!s) return "";
  if (s.length > max) throw new ValidationError(`${label} must be at most ${max} characters.`);
  if (/[\u0000-\u0020\u007f-\u009f<>"'`\\]/.test(s)) throw new ValidationError(`${label} must be a valid http:// or https:// link.`);
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new ValidationError(`${label} must be a valid http:// or https:// link.`);
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) throw new ValidationError(`${label} must be a valid http:// or https:// link.`);
  return s;
}

export async function GET(req: NextRequest) {
  try {
    await initDb();
    const db = getDb();
    const sp = req.nextUrl.searchParams;
    const city = sp.get("city") || "";
    const sql = "SELECT * FROM stores ORDER BY name";
    let rows;
    if (city && city !== "All") {
      rows = await db.execute({ sql: "SELECT * FROM stores WHERE city=? ORDER BY name", args: [city] });
    } else {
      rows = await db.execute(sql);
    }
    return NextResponse.json({ ok: true, stores: rows.rows });
  } catch (e: unknown) {
    return failFrom(e, "stores");
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    await initDb();
    const db = getDb();
    const b = await jsonObject(req);
    const name = cleanText(b.name, 120);
    if (!name) throw new ValidationError("Store name is required.");
    await db.execute({
      sql: "INSERT INTO stores (name, city, address, lat, lng, phone, is_online, image_url) VALUES (?,?,?,?,?,?,?,?)",
      args: [
        name,
        cleanText(b.city ?? "", 60),
        cleanText(b.address ?? "", 200),
        coord(b.lat, "Latitude", 90),
        coord(b.lng, "Longitude", 180),
        cleanText(b.phone ?? "", 40),
        b.is_online ? 1 : 0,
        webUrl(b.image_url, "Image link"),
      ],
    });
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return failFrom(e, "stores");
  }
}
