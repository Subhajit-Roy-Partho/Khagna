import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { errorResponse } from "@/lib/wallet-validate";
import { MAX_FILE_BYTES, ON_CONFLICT_VALUES, applyImport, parseWalletFile, planImport, publicPlan, type OnConflict } from "@/lib/wallet-import";

export const dynamic = "force-dynamic";
const MAX_BODY = MAX_FILE_BYTES * 2 + 4096; // JSON escaping can inflate the 512 KB file

const fail = (status: number, error: string, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, error, ...extra }, { status });

// POST /api/wallet/import {content, format?: yaml|json|auto, mode: "preview"|"apply", on_conflict?: skip|merge|replace, skip_errors?: boolean}
// preview: parse + plan, never writes. apply: re-plans against the current wallet and writes once (all-or-nothing).
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MAX_BODY) return fail(413, `The file is too large (limit ${MAX_FILE_BYTES / 1024} KB).`);
    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, `The file is too large (limit ${MAX_FILE_BYTES / 1024} KB).`);
    let b: Record<string, unknown>;
    try {
      const j = JSON.parse(raw) as unknown;
      if (typeof j !== "object" || j === null || Array.isArray(j)) throw new Error("not an object");
      b = j as Record<string, unknown>;
    } catch {
      return fail(400, 'Send JSON: {"content": "<file text>", "mode": "preview" | "apply"}.');
    }
    const mode = b.mode === "apply" ? "apply" : b.mode === "preview" ? "preview" : null;
    if (!mode) return fail(400, 'mode must be "preview" or "apply".');
    if (typeof b.content !== "string") return fail(400, "content must be the text of the file.");
    const format = b.format === undefined ? "auto" : b.format;
    if (format !== "auto" && format !== "yaml" && format !== "json") return fail(400, 'format must be "yaml", "json" or "auto".');
    const onConflict = b.on_conflict === undefined ? "skip" : b.on_conflict;
    if (!ON_CONFLICT_VALUES.includes(onConflict as OnConflict)) return fail(400, `on_conflict must be one of: ${ON_CONFLICT_VALUES.join(", ")}.`);

    const parsed = parseWalletFile(b.content, format);
    if (!parsed.ok) return fail(400, parsed.error);
    const email = auth.user.email;
    const plan = await planImport(email, parsed, { onConflict: onConflict as OnConflict });
    const view = publicPlan(plan);
    if (mode === "preview") return NextResponse.json({ ok: true, mode, format: parsed.format, plan: view });

    if (plan.has_errors && b.skip_errors !== true) {
      return fail(400, "Some items in the file have errors. Fix them, or confirm that the items with errors should be skipped.", { plan: view });
    }
    const writes = plan.cards.some((c) => c.action === "create" || c.action === "update");
    if (!writes) return NextResponse.json({ ok: true, mode, applied: false, message: "Nothing to import: everything in the file is already in your wallet.", counts: plan.counts, plan: view });
    const result = await applyImport(email, plan);
    return NextResponse.json({ ok: true, mode, applied: true, counts: result.counts, cards: result.cards, deleted: result.deleted, community: result.community, plan: view });
  } catch (e) {
    return errorResponse(e);
  }
}
