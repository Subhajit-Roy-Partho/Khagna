import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/require-user";
import { submitCommunityOffer, withdrawReport } from "@/lib/community-offers";
import { getUserCard } from "@/lib/wallet-server";
import { ValidationError, errorResponse, parseOffer } from "@/lib/wallet-validate";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** The body must be a JSON object; anything else is a 400 with a plain message (never a TypeError on null). */
async function bodyObject(req: NextRequest): Promise<Record<string, unknown>> {
  const v = await req.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ValidationError("The request body must be a JSON object.");
  return v as Record<string, unknown>;
}

async function own(ctx: Ctx, email: string) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? { id, card: await getUserCard(email, id) } : { id, card: null };
}

type OfferRow = { id: number; title: string; kind: string; amount: number; merchant: string; expires_on: string; activation_required: number; share: number; community_id: number | null };
const TERM_KEYS = ["title", "kind", "amount", "merchant", "expires_on", "activation_required"];

/**
 * Keep the anonymous community list in step with the user's own offer. Best effort:
 * a failure here must never fail the user's own save, and nothing sensitive is logged.
 */
async function syncCommunity(email: string, catalogId: number | null, oid: number, userCardId: number, termsChanged: boolean): Promise<void> {
  try {
    const db = getDb();
    const o = (await db.execute({ sql: "SELECT id, title, kind, amount, merchant, expires_on, activation_required, share, community_id FROM user_card_offers WHERE id=? AND user_card_id=?", args: [oid, userCardId] })).rows[0] as unknown as OfferRow | undefined;
    if (!o) return;
    const old = o.community_id === null || o.community_id === undefined ? null : Number(o.community_id);
    if (!Number(o.share) || catalogId === null) {
      if (old !== null) {
        await withdrawReport(email, old);
        await db.execute({ sql: "UPDATE user_card_offers SET community_id=NULL WHERE id=? AND user_card_id=?", args: [oid, userCardId] });
      }
      return;
    }
    if (old !== null && !termsChanged) return;
    const r = await submitCommunityOffer(email, catalogId, {
      title: o.title, kind: o.kind, amount: Number(o.amount), merchant: o.merchant, expires_on: o.expires_on, activation_required: Number(o.activation_required),
    });
    const next = r ? r.community_id : null;
    if (old !== null && old !== next) await withdrawReport(email, old);
    if (next !== old) await db.execute({ sql: "UPDATE user_card_offers SET community_id=? WHERE id=? AND user_card_id=?", args: [next, oid, userCardId] });
  } catch {
    console.error("[community-offers] sync failed");
  }
}

const notFound = () => NextResponse.json({ ok: false, error: "Card not found." }, { status: 404 });

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:read");
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return notFound();
    const rows = (await getDb().execute({
      sql: "SELECT * FROM user_card_offers WHERE user_card_id=? ORDER BY used, CASE WHEN expires_on='' THEN 1 ELSE 0 END, expires_on, id",
      args: [id],
    })).rows;
    return NextResponse.json({ ok: true, offers: rows });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return notFound();
    const n = Number(((await getDb().execute({ sql: "SELECT COUNT(*) n FROM user_card_offers WHERE user_card_id=?", args: [id] })).rows[0] as unknown as { n: number }).n);
    if (n >= 200) throw new ValidationError("Too many offers on this card.");
    const f = parseOffer(await bodyObject(req), false);
    const r = await getDb().execute({
      sql: "INSERT INTO user_card_offers (user_card_id, title, kind, amount, cadence, expires_on, notes, merchant, activation_required, activated, activated_on, share) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      args: [id, f.title, f.kind, f.amount, f.cadence, f.expires_on, f.notes, f.merchant, f.activation_required, f.activated, f.activated_on ?? "", f.share],
    });
    const oid = Number(r.lastInsertRowid);
    if (f.share && card.card_id !== null) await syncCommunity(auth.user.email, card.card_id, oid, id, true);
    return NextResponse.json({ ok: true, id: oid });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return notFound();
    const b = await bodyObject(req);
    const oid = Number(b.offer_id);
    if (!Number.isInteger(oid) || oid <= 0) throw new ValidationError("offer_id required.");
    const f: Record<string, string | number> = parseOffer(b, true);
    if (b.used !== undefined) {
      const used = Number(b.used) ? 1 : 0;
      f.used = used;
      f.used_on = used ? new Date().toISOString().slice(0, 10) : "";
    }
    const keys = Object.keys(f);
    if (!keys.length) throw new ValidationError("Nothing to update.");
    const r = await getDb().execute({
      sql: `UPDATE user_card_offers SET ${keys.map((k) => `${k}=?`).join(", ")} WHERE id=? AND user_card_id=?`,
      args: [...Object.values(f), oid, id],
    });
    if (!r.rowsAffected) return NextResponse.json({ ok: false, error: "Offer not found." }, { status: 404 });
    const touched = keys.some((k) => TERM_KEYS.includes(k) || k === "share");
    if (touched) await syncCommunity(auth.user.email, card.card_id, oid, id, true);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const { id, card } = await own(ctx, auth.user.email);
    if (!card) return notFound();
    const oid = Number(req.nextUrl.searchParams.get("offer_id"));
    if (!Number.isInteger(oid) || oid <= 0) throw new ValidationError("offer_id required.");
    const r = await getDb().execute({ sql: "DELETE FROM user_card_offers WHERE id=? AND user_card_id=?", args: [oid, id] });
    return NextResponse.json({ ok: true, deleted: r.rowsAffected });
  } catch (e) {
    return errorResponse(e);
  }
}
