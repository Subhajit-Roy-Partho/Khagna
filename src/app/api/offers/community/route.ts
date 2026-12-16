import { NextRequest } from "next/server";
import { requireUser } from "@/lib/require-user";
import { listCommunityOffers, submitCommunityOfferDetailed, withdrawReport } from "@/lib/community-offers";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status, headers: NO_STORE });

/** Small JSON object body; anything else becomes {}. */
async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text().catch(() => "");
  if (!text || text.length > 10_000) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// GET /api/offers/community?card_id=&merchant=&include_expired=1
// Public: no e-mails or identities. `reported_by_me` is only filled for a signed-in caller.
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const cardRaw = sp.get("card_id");
    const cardId = cardRaw ? Number(cardRaw) : undefined;
    if (cardRaw && !(Number.isInteger(cardId) && (cardId as number) > 0)) return fail(400, "card_id must be a positive integer.");
    const auth = await requireUser();
    const offers = await listCommunityOffers({
      cardId,
      merchant: (sp.get("merchant") ?? "").slice(0, 80),
      includeExpired: sp.get("include_expired") === "1" || sp.get("include_expired") === "true",
      email: "user" in auth ? auth.user.email : undefined,
    });
    return Response.json({ ok: true, offers }, { headers: NO_STORE });
  } catch (e) {
    console.error("[community-offers] list", e instanceof Error ? e.message : "error");
    return fail(500, "Could not load community offers.");
  }
}

// POST /api/offers/community  { card_id, title, kind, amount, merchant?, expires_on?, activation_required?, min_spend?, max_reward? }
export async function POST(req: NextRequest) {
  const auth = await requireUser(req, "suggest");
  if ("error" in auth) return auth.error;
  try {
    const b = await readJson(req);
    const r = await submitCommunityOfferDetailed(auth.user.email, Number(b.card_id), {
      title: b.title as string,
      kind: b.kind as string,
      amount: b.amount as number,
      merchant: b.merchant as string | undefined,
      expires_on: b.expires_on as string | undefined,
      activation_required: b.activation_required as number | boolean | undefined,
      min_spend: b.min_spend as number | undefined,
      max_reward: b.max_reward as number | undefined,
    });
    if ("ok" in r) return fail(r.code === "rate_limited" ? 429 : r.code === "card_cap" ? 409 : 400, r.message);
    return Response.json({ ok: true, ...r }, { headers: NO_STORE });
  } catch {
    return fail(500, "Could not share this offer.");
  }
}

// DELETE /api/offers/community?id=  (withdraw MY report only)
export async function DELETE(req: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) return fail(400, "id required.");
    const r = await withdrawReport(auth.user.email, id);
    return Response.json({ ok: true, ...r }, { headers: NO_STORE });
  } catch {
    return fail(500, "Could not withdraw the report.");
  }
}
