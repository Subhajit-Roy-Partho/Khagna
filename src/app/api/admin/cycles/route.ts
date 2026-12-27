import { NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/require-user";
import { createCycle, getCycle, listCycles, parseCycleInput } from "@/lib/cycles-server";
import { failFrom, jsonOk, posInt, readJsonBody, reporterHash } from "@/lib/reporter";
import { getDb, initDb } from "@/lib/db";

export const dynamic = "force-dynamic";

// GET /api/admin/cycles?card_id=   every cycle (optionally one card) with the card name
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const cardId = posInt(req.nextUrl.searchParams.get("card_id") ?? "");
    const cycles = await listCycles(cardId ? [cardId] : undefined);
    await initDb();
    const names = new Map<number, string>(
      (await getDb().execute("SELECT id, bank, name FROM cards")).rows.map((r) => [Number(r.id), `${r.bank} ${r.name}`.trim()])
    );
    return jsonOk({ cycles: cycles.map((c) => ({ ...c, card_name: names.get(c.card_id) ?? `#${c.card_id}` })).reverse() });
  } catch (e) {
    return failFrom(e, "admin.cycles.list");
  }
}

// POST /api/admin/cycles   {card_id, year, period, categories:[{label,category,place,notes}], ...}
export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const input = parseCycleInput(await readJsonBody(req, 40_000));
    const id = await createCycle(input, reporterHash(auth.user.email));
    await audit(auth.user.email, "cycle.create", String(id), `card=${input.card_id} ${input.year}/${input.period_kind}${input.period} n=${input.categories.length}`);
    return jsonOk({ cycle: await getCycle(id) }, 201);
  } catch (e) {
    return failFrom(e, "admin.cycles.create");
  }
}
