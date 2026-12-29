import { NextRequest, NextResponse } from "next/server";
import { uploadAggressive } from "@/lib/cloudinary";
import { requireUser } from "@/lib/require-user";
import { failFrom } from "@/lib/reporter";

const MAX_BYTES = 8 * 1024 * 1024;
// Allowance for the multipart envelope around the file, checked before the body is parsed.
const ENVELOPE_ALLOWANCE = 256 * 1024;

class TooLarge extends Error {}

const ascii = (b: Buffer, from: number, to: number) => b.subarray(from, to).toString("latin1");

/** Image types accepted, each with the leading bytes a real file of that type starts with. */
const IMAGE_TYPES: { type: string; sniff: (b: Buffer) => boolean }[] = [
  { type: "image/jpeg", sniff: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/png", sniff: (b) => ascii(b, 0, 8) === "\x89PNG\r\n\x1a\n" },
  { type: "image/gif", sniff: (b) => ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a" },
  { type: "image/webp", sniff: (b) => ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP" },
];

// POST multipart/form-data with `file` field (an image, 8 MB at most, signed-in users only).
// Returns an aggressively compressed URL.
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;

    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > MAX_BYTES + ENVELOPE_ALLOWANCE) throw new TooLarge();

    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string" || typeof (file as Blob).arrayBuffer !== "function") {
      return NextResponse.json({ ok: false, error: "no file" }, { status: 400 });
    }
    if ((file as Blob).size > MAX_BYTES) throw new TooLarge();

    const buf = Buffer.from(await (file as Blob).arrayBuffer());
    if (buf.length > MAX_BYTES) throw new TooLarge();
    const declaredType = String((file as Blob).type || "").toLowerCase();
    const match = IMAGE_TYPES.find((t) => t.type === declaredType && t.sniff(buf));
    if (!match) {
      return NextResponse.json({ ok: false, error: "Upload a JPEG, PNG, GIF or WebP image." }, { status: 415 });
    }

    const { url } = await uploadAggressive(buf, "khagna");
    return NextResponse.json({ ok: true, url });
  } catch (e: unknown) {
    if (e instanceof TooLarge) {
      return NextResponse.json({ ok: false, error: "Image must be 8 MB or smaller." }, { status: 413 });
    }
    return failFrom(e, "upload");
  }
}
