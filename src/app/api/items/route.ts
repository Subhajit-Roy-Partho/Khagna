import { NextRequest, NextResponse } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { haversineKm } from "@/lib/geo";
import { ALL_UNITS, pricePerKg } from "@/lib/units";
import { requireUser } from "@/lib/require-user";
import { cleanText, failFrom } from "@/lib/reporter";
import { ValidationError } from "@/lib/wallet-validate";

/** The body must be a JSON object; anything else is a 400 with a plain message. */
async function jsonObject(req: NextRequest): Promise<Record<string, unknown>> {
  const v = await req.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("The request body must be a JSON object.");
  return v as Record<string, unknown>;
}

/** One of `allowed`, or `fallback` when the field is absent or empty. */
function oneOfOr<T extends string>(v: unknown, allowed: readonly T[], label: string, fallback: T): T {
  if (v === undefined || v === null || v === "") return fallback;
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) throw new ValidationError(`${label} must be one of: ${allowed.join(", ")}.`);
  return v as T;
}

/** True only for an absolute http:// or https:// URL with no credentials. */
function safeWebUrl(v: unknown): string {
  if (typeof v !== "string" || !v) return "";
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? v : "";
  } catch {
    return "";
  }
}

/** An http(s) link (<= max chars, no spaces or markup), or "" when absent. Other schemes are refused. */
function webUrl(v: unknown, label: string, max = 300): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v !== "string") throw new ValidationError(`${label} must be text.`);
  const s = v.trim();
  if (!s) return "";
  if (s.length > max) throw new ValidationError(`${label} must be at most ${max} characters.`);
  if (/[\u0000-\u0020\u007f-\u009f<>"'`\\]/.test(s) || !safeWebUrl(s)) throw new ValidationError(`${label} must be a valid http:// or https:// link.`);
  return s;
}

// GET /api/items?q=&city=&lat=&lng=&radiusKm=&unit=kg&sort=price&online=include|only|exclude
export async function GET(req: NextRequest) {
  try {
    await initDb();
    const db = getDb();
    const sp = req.nextUrl.searchParams;
    const q = (sp.get("q") || "").trim().toLowerCase();
    const city = (sp.get("city") || "").trim();
    const lat = parseFloat(sp.get("lat") || "");
    const lng = parseFloat(sp.get("lng") || "");
    const radiusKm = parseFloat(sp.get("radiusKm") || "25");
    const displayUnit = sp.get("unit") || "kg";
    const online = sp.get("online") || "include"; // include|only|exclude

    const itemsRes = await db.execute("SELECT * FROM items ORDER BY name_en");
    const items = itemsRes.rows as unknown as Record<string, unknown>[];
    const filtered = items.filter((it) => {
      if (!q) return true;
      const hay = `${it.name_en} ${it.name_bn} ${it.name_alt} ${it.category}`.toLowerCase();
      return q.split(/\s+/).every((tok) => hay.includes(tok));
    });

    const pricesRes = await db.execute(
      `SELECT p.*, s.name as store_name, s.city as store_city, s.lat as store_lat, s.lng as store_lng, s.is_online as store_online, i.name_en as item_name_en
       FROM prices p JOIN stores s ON s.id=p.store_id JOIN items i ON i.id=p.item_id`
    );
    const prices = pricesRes.rows as unknown as Record<string, unknown>[];

    const out = filtered.map((it) => {
      const itemId = Number(it.id);
      let opts = prices.filter((p) => Number(p.item_id) === itemId);
      if (city && city !== "All" && city !== "Online") {
        opts = opts.filter((p) => String(p.store_city) === city);
      }
      if (online === "only") opts = opts.filter((p) => Number(p.is_online) === 1 || Number(p.store_online) === 1);
      if (online === "exclude") opts = opts.filter((p) => Number(p.is_online) === 0 && Number(p.store_online) === 0);

      const enriched = opts.map((p) => {
        const slat = Number(p.store_lat);
        const slng = Number(p.store_lng);
        const distKm =
          isFinite(lat) && isFinite(lng) && slat !== 0
            ? haversineKm(lat, lng, slat, slng)
            : NaN;
        const ppk = pricePerKg(Number(p.price), String(p.unit));
        // scraped preferred: boost rank
        const sourceBoost = String(p.source) === "scraped" ? -0.05 : 0;
        return { ...p, distanceKm: distKm, pricePerKg: ppk, _boost: sourceBoost };
      }).filter((p) => {
        if (isFinite(lat) && isFinite(lng) && isFinite(radiusKm) && isFinite(Number((p as Record<string, unknown>).distanceKm))) {
          // online stores (0,0) always pass
          if (Number((p as Record<string, unknown>).store_lat) === 0) return true;
          return Number((p as Record<string, unknown>).distanceKm) <= radiusKm;
        }
        return true;
      });

      enriched.sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
        const bad = (s: unknown) => (s === "out_of_stock" || s === "bad_product" ? 1 : 0);
        const bs = bad(a.stock_level) - bad(b.stock_level);
        if (bs !== 0) return bs;
        const pa = Number(a.pricePerKg);
        const pb = Number(b.pricePerKg);
        if (isFinite(pa) && isFinite(pb)) return pa + Number(a._boost) - (pb + Number(b._boost));
        if (isFinite(Number(a.price)) && isFinite(Number(b.price)) && String(a.unit) === "piece")
          return Number(a.price) - Number(b.price);
        return Number(a.price) - Number(b.price);
      });

      return { item: it, options: enriched, displayUnit };
    });

    return NextResponse.json({ ok: true, count: out.length, results: out });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

const ITEM_CATEGORIES = ["grocery", "produce", "dairy", "meat", "fish", "bakery", "spices", "frozen", "beverages", "household", "other"];

// POST /api/items {name_en, name_bn?, name_alt?, category?, image_url?, base_unit?} — signed-in users only.
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    await initDb();
    const db = getDb();
    const b = await jsonObject(req);
    const name_en = cleanText(b.name_en, 120);
    if (!name_en) throw new ValidationError("Item name is required.");
    const name_bn = cleanText(b.name_bn ?? "", 120);
    const name_alt = cleanText(b.name_alt ?? "", 120);
    const category = oneOfOr(b.category, ITEM_CATEGORIES, "category", "grocery");
    const base_unit = oneOfOr(b.base_unit, ALL_UNITS, "base_unit", "kg");
    const image_url = webUrl(b.image_url, "Image link");
    await db.execute({
      sql: "INSERT INTO items (name_en, name_bn, name_alt, category, image_url, base_unit) VALUES (?,?,?,?,?,?)",
      args: [name_en, name_bn, name_alt, category, image_url, base_unit],
    });
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return failFrom(e, "items");
  }
}
