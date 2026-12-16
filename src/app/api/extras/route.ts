import { NextRequest } from "next/server";
import { audit, isAdminEmail, requireUser } from "@/lib/require-user";
import { createExtra, listExtras } from "@/lib/extras";
import { failFrom, jsonFail, jsonOk, posInt, readJsonBody } from "@/lib/reporter";

export const dynamic = "force-dynamic";

const truthy = (v: string | null) => v === "1" || v === "true";

// GET /api/extras?card_id=&bank=&mine=1&include_expired=1&merchant=
// Public. Removed extras never appear; expired ones only with include_expired. `mine=1` needs a session
// and returns extras for the caller's wallet cards. mine_state is filled for a signed-in caller.
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const cardRaw = sp.get("card_id");
    const cardId = cardRaw ? posInt(cardRaw) : null;
    if (cardRaw && !cardId) return jsonFail(400, "card_id must be a positive integer.");
    const auth = await requireUser(req, "wallet:read");
    const email = "user" in auth ? auth.user.email : undefined;
    const mine = truthy(sp.get("mine"));
    // an agent token without the scope gets the reason, not a misleading "sign in"
    if (mine && !email) return "error" in auth && auth.error.status !== 401 ? auth.error : jsonFail(401, "Sign in to see extras for your wallet.");
    const extras = await listExtras({
      cardId: cardId ?? undefined,
      bank: (sp.get("bank") ?? "").slice(0, 80) || undefined,
      merchant: (sp.get("merchant") ?? "").slice(0, 80),
      includeExpired: truthy(sp.get("include_expired")),
      email,
      mine,
    });
    return jsonOk({ extras });
  } catch (e) {
    return failFrom(e, "extras.list");
  }
}

// POST /api/extras {card_id | bank, title, kind, expires_on, merchant?, description?, reward_rate?, reward_type?,
//   activation_required?, activation_steps?, url?}. Community: unverified. Admin: verified, source=admin.
export async function POST(req: NextRequest) {
  const auth = await requireUser(req, "suggest");
  if ("error" in auth) return auth.error;
  try {
    // admin rights are for a signed-in session only: an agent acting for an admin stays a community user
    const admin = auth.via === "session" && (await isAdminEmail(auth.user.email));
    const extra = await createExtra({ email: auth.user.email, admin }, await readJsonBody(req));
    if (admin) await audit(auth.user.email, "extra.create", String(extra.id), `${extra.title} card=${extra.card_id ?? ""} bank=${extra.bank} expires=${extra.expires_on}`);
    return jsonOk({ extra });
  } catch (e) {
    return failFrom(e, "extras.create");
  }
}
