import { NextRequest, NextResponse } from "next/server";
import { getDb, initDb } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/require-user";
import { failFrom, isRealDate, posInt } from "@/lib/reporter";
import { ValidationError } from "@/lib/wallet-validate";
import { cycleAfter, cycleAt, withCycleBenefits } from "@/lib/cycles";
import type { BenefitRow } from "@/lib/card-match";
import { groupByCard, listCycles } from "@/lib/cycles-server";

const URL_MAX = 300;

/** The body must be a JSON object; anything else is a 400 with a plain message. */
async function jsonObject(req: NextRequest): Promise<Record<string, unknown>> {
  const v = await req.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("The request body must be a JSON object.");
  return v as Record<string, unknown>;
}

/** True only for an absolute http:// or https:// URL with no credentials. Used on read, so stored junk never reaches an href. */
function safeWebUrl(v: unknown): string {
  if (typeof v !== "string" || !v) return "";
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? v : "";
  } catch {
    return "";
  }
}

/** Card link on write: http(s) only (<= 300 chars, no spaces or markup), or "" when absent. */
function webUrl(v: unknown, label: string): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v !== "string") throw new ValidationError(`${label} must be text.`);
  const s = v.trim();
  if (!s) return "";
  if (s.length > URL_MAX) throw new ValidationError(`${label} must be at most ${URL_MAX} characters.`);
  if (/[\u0000-\u0020\u007f-\u009f<>"'`\\]/.test(s) || !safeWebUrl(s)) throw new ValidationError(`${label} must be a valid http:// or https:// link.`);
  return s;
}

/** Text for a SQL argument: absent/empty gives the fallback, anything else is stringified. */
function text(v: unknown, fallback = ""): string {
  return v === undefined || v === null || v === "" ? fallback : String(v);
}

/** A benefit from the request body: must be an object. */
function benefitRow(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("A benefit must be an object.");
  return v as Record<string, unknown>;
}

/** Arguments for INSERT INTO card_benefits, with the same defaults the route always used. */
function benefitArgs(cardId: number, ben: Record<string, unknown>): (string | number)[] {
  return [cardId, text(ben.category, "grocery"), text(ben.merchant_place, "any"), Number(ben.reward_rate) || 0, text(ben.reward_type, "cashback"), text(ben.cap), text(ben.description)];
}

/** A card row with its link fields reduced to safe http(s) URLs (anything else reads as ""). */
function safeCard(c: Record<string, unknown>): Record<string, unknown> {
  return { ...c, apply_url: safeWebUrl(c.apply_url), bank_website: safeWebUrl(c.bank_website), image_url: safeWebUrl(c.image_url) };
}

// GET /api/cards?category=&place=&q=
export async function GET(req: NextRequest) {
  try {
    await initDb();
    const db = getDb();
    const sp = req.nextUrl.searchParams;
    const idParam = sp.get("id");
    if (idParam) {
      const id = posInt(idParam);
      if (id === null) return NextResponse.json({ ok: false, error: "valid id required" }, { status: 400 });
      const card = (
        await db.execute({ sql: "SELECT * FROM cards WHERE id=? LIMIT 1", args: [id] })
      ).rows[0] as unknown as Record<string, unknown> | undefined;
      if (!card) return NextResponse.json({ ok: false, error: "card not found" }, { status: 404 });
      const benefits = (
        await db.execute({ sql: "SELECT * FROM card_benefits WHERE card_id=? ORDER BY reward_rate DESC", args: [id] })
      ).rows;
      const cycles = await listCycles([id]);
      const today = new Date().toISOString().slice(0, 10);
      return NextResponse.json({
        ok: true,
        card: safeCard(card),
        benefits: withCycleBenefits(id, benefits as unknown as BenefitRow[], cycles, today),
        cycles,
        current_cycle: cycleAt(cycles, today),
        next_cycle: cycleAfter(cycles, today),
      });
    }
    const category = (sp.get("category") || "").toLowerCase();
    const place = (sp.get("place") || "").toLowerCase();
    const q = (sp.get("q") || "").toLowerCase();

    const cards = (await db.execute("SELECT * FROM cards ORDER BY rating DESC")).rows as unknown as Record<string, unknown>[];
    const benefits = (await db.execute(
      "SELECT b.*, c.name as card_name, c.bank FROM card_benefits b JOIN cards c ON c.id=b.card_id"
    )).rows as unknown as Record<string, unknown>[];

    // live bonus-category cycle (rotating 5% cards) replaces the vague "rotating categories" row (docs/24)
    const cyclesByCard = groupByCard(await listCycles());
    const today = new Date().toISOString().slice(0, 10);
    const scored = cards.map((c) => {
      const cid = Number(c.id);
      let rel = benefits.filter((b) => Number(b.card_id) === cid);
      const cyc = cyclesByCard.get(cid);
      if (cyc) rel = withCycleBenefits(cid, rel as unknown as BenefitRow[], cyc, today) as unknown as typeof rel;
      if (q) {
        rel = rel.filter((b) =>
          `${b.category} ${b.merchant_place} ${b.description} ${b.card_name} ${b.bank}`.toLowerCase().includes(q)
        );
      }
      let match = rel;
      if (category) match = match.filter((b) => String(b.category).toLowerCase().includes(category));
      if (place) match = match.filter((b) => String(b.merchant_place).toLowerCase().includes(place) || String(b.merchant_place).toLowerCase() === "any");
      const bestRate = match.reduce((m, b) => Math.max(m, Number(b.reward_rate) || 0), 0);
      // score = best matching rate*10 + rating - annual_fee/1000
      const score = (match.length ? bestRate * 10 : -100) + Number(c.rating || 0) - Number(c.annual_fee || 0) / 1000;
      // `matched` only differs from `benefits` when a filter is applied: omit it otherwise (halves the payload)
      const filtered = !!(category || place || q);
      return { card: safeCard(c), benefits: rel, ...(filtered ? { matched: match } : {}), bestRate, score };
    });

    scored.sort((a, b) => b.score - a.score);
    // Public, rarely-changing catalog: let the CDN and browsers reuse it briefly and revalidate in the background.
    return NextResponse.json({ ok: true, results: scored }, { headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=3600" } });
  } catch (e: unknown) {
    return failFrom(e, "cards");
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if ("error" in auth) return auth.error;
    await initDb();
    const db = getDb();
    const b = await jsonObject(req);
    // Add a single benefit to an existing card (from the card detail page).
    if (b.card_id && b.benefit) {
      const cardId = posInt(b.card_id);
      if (cardId === null) throw new ValidationError("card_id must be a positive whole number.");
      const ben = benefitRow(b.benefit);
      await db.execute({
        sql: "INSERT INTO card_benefits (card_id, category, merchant_place, reward_rate, reward_type, cap, description) VALUES (?,?,?,?,?,?,?)",
        args: benefitArgs(cardId, ben),
      });
      await audit(auth.user.email, "benefit.add", String(cardId), text(ben.category, "grocery"));
      return NextResponse.json({ ok: true });
    }
    if (!b.name) return NextResponse.json({ ok: false, error: "name required" }, { status: 400 });
    const r = await db.execute({
      sql: "INSERT INTO cards (name, bank, image_url, annual_fee, rating, apply_url, customer_care, fraud_number, bank_website) VALUES (?,?,?,?,?,?,?,?,?)",
      args: [
        text(b.name), text(b.bank), webUrl(b.image_url, "Image link"), Number(b.annual_fee) || 0, Number(b.rating) || 0,
        webUrl(b.apply_url, "Apply link"), text(b.customer_care), text(b.fraud_number), webUrl(b.bank_website, "Bank website"),
      ],
    });
    const cardId = Number(r.lastInsertRowid);
    for (const raw of Array.isArray(b.benefits) ? b.benefits : []) {
      const ben = benefitRow(raw);
      await db.execute({
        sql: "INSERT INTO card_benefits (card_id, category, merchant_place, reward_rate, reward_type, cap, description) VALUES (?,?,?,?,?,?,?)",
        args: benefitArgs(cardId, ben),
      });
    }
    await audit(auth.user.email, "card.create", `${cardId} ${String(b.name).slice(0, 80)}`);
    return NextResponse.json({ ok: true, id: cardId });
  } catch (e: unknown) {
    return failFrom(e, "cards");
  }
}

// PATCH /api/cards {id, name?, bank?, image_url?, annual_fee?, rating?, apply_url?,
//   customer_care?, fraud_number?, bank_website?, signup_expires?} — edit card details (admin only).
export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if ("error" in auth) return auth.error;
    await initDb();
    const db = getDb();
    const b = await jsonObject(req);
    const id = posInt(b.id);
    if (id === null) {
      return NextResponse.json({ ok: false, error: "valid id required" }, { status: 400 });
    }
    const fields: string[] = [];
    const args: (string | number)[] = [];
    const str = (k: string) => {
      if (b[k] !== undefined) {
        fields.push(`${k}=?`);
        args.push(String(b[k]).slice(0, 300));
      }
    };
    const url = (k: string, label: string) => {
      if (b[k] !== undefined) {
        fields.push(`${k}=?`);
        args.push(webUrl(b[k], label));
      }
    };
    str("name"); str("bank");
    url("image_url", "Image link"); url("apply_url", "Apply link"); url("bank_website", "Bank website");
    str("customer_care"); str("fraud_number");
    if (b.annual_fee !== undefined) { fields.push("annual_fee=?"); args.push(Number(b.annual_fee) || 0); }
    if (b.rating !== undefined) { fields.push("rating=?"); args.push(Math.min(5, Math.max(0, Number(b.rating) || 0))); }
    // Sign-up bonus end date: YYYY-MM-DD, or "" to go back to the assumed date (see effectiveSignupExpiry).
    if (b.signup_expires !== undefined) {
      const v = typeof b.signup_expires === "string" ? b.signup_expires.trim() : null;
      const ok = v !== null && (v === "" || isRealDate(v));
      if (!ok) return NextResponse.json({ ok: false, error: "signup_expires must be a valid YYYY-MM-DD date or an empty string." }, { status: 400 });
      fields.push("signup_expires=?");
      args.push(v);
    }
    if (fields.length === 0) {
      return NextResponse.json({ ok: false, error: "nothing to update" }, { status: 400 });
    }
    args.push(id);
    await db.execute({ sql: `UPDATE cards SET ${fields.join(", ")} WHERE id=?`, args });
    await audit(auth.user.email, "card.update", String(id), fields.map((f) => f.split("=")[0]).join(","));
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return failFrom(e, "cards");
  }
}
