import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { applyRulesToExisting } from "@/lib/txn-rules-store";
import { handleError, readJsonBody } from "@/lib/txn-http";
import { TxnBadRequest } from "@/lib/txn-store";

export const dynamic = "force-dynamic";

// POST { rule_id?: number, dry_run?: boolean }: apply the rules (or one rule) to the caller's UNREVIEWED rows
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const b = await readJsonBody(req, 5_000, true);
    let ruleId: number | undefined;
    if (b.rule_id !== undefined && b.rule_id !== null) {
      if (typeof b.rule_id !== "number" || !Number.isSafeInteger(b.rule_id) || b.rule_id <= 0) throw new TxnBadRequest("rule_id must be a rule id.");
      ruleId = b.rule_id;
    }
    if (b.dry_run !== undefined && typeof b.dry_run !== "boolean") throw new TxnBadRequest("dry_run must be true or false.");
    return NextResponse.json({ ok: true, ...(await applyRulesToExisting(auth.user.email, { ruleId, dryRun: b.dry_run === true })) });
  } catch (e) {
    return handleError(e, "apply the rules");
  }
}
