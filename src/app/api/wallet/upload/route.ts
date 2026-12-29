import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { failed } from "@/lib/accounts-http";
import { parseUploadItems, runUpload } from "@/lib/import/upload";
import { TxnBadRequest } from "@/lib/txn-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY = 4_400_000; // Vercel rejects request bodies over 4.5 MB

/** The request as one plain object, from JSON or multipart/form-data. */
async function readUpload(req: NextRequest): Promise<Record<string, unknown>> {
  if (Number(req.headers.get("content-length") || 0) > MAX_BODY) throw new TxnBadRequest("The upload is too large. Send fewer files per request.", 413);
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) throw new TxnBadRequest("Could not read the form data.");
    const files: Record<string, unknown>[] = [];
    let size = 0;
    for (const v of form.getAll("file")) {
      if (typeof v === "string") throw new TxnBadRequest("The field \"file\" must be a file.");
      size += v.size;
      if (size > MAX_BODY) throw new TxnBadRequest("The upload is too large. Send fewer files per request.", 413);
      files.push({ name: v.name, content: await v.text(), card_id: form.get("card_id") ?? undefined, account_id: form.get("account_id") ?? undefined });
    }
    return { files, dry_run: form.get("dry_run") === "true" || form.get("dry_run") === "1", create_missing: form.get("create_missing") === "true" };
  }
  const text = await req.text();
  if (text.length > MAX_BODY) throw new TxnBadRequest("The upload is too large. Send fewer files per request.", 413);
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    throw new TxnBadRequest("Body must be JSON or multipart/form-data.");
  }
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new TxnBadRequest("Body must be a JSON object.");
  return b as Record<string, unknown>;
}

// POST {files:[{name, content, card_id?, account_id?, create?, mapping?, kind?, flip?, group?}], dry_run?, create_missing?}
// or multipart: file (repeatable), dry_run, create_missing, card_id, account_id (docs/29)
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser(req, "wallet:write");
    if ("error" in auth) return auth.error;
    const b = await readUpload(req);
    if (b.dry_run !== undefined && typeof b.dry_run !== "boolean") throw new TxnBadRequest("dry_run must be true or false.");
    const items = parseUploadItems(b.files ?? (b.content !== undefined ? [b] : undefined));
    const r = await runUpload(auth.user.email, items, { dryRun: b.dry_run === true, createMissing: b.create_missing === true });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return failed(e, "import the files");
  }
}
