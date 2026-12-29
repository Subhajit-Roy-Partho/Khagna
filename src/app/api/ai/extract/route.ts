import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import type { ImagePart } from "@/lib/ai/providers";
import { RelayError, rateLimited } from "@/lib/ai/relay";
import { chatFor } from "@/lib/ai/request";
import { serverLlmStatus } from "@/lib/ai/server-llm";
import { htmlToText } from "@/lib/ai/html";
import { SCAN_PROMPT, parseScan, scanUserPrompt } from "@/lib/ai/scan";
import { redactForModel } from "@/lib/redact";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_IMAGES = 6;
const MAX_TEXT = 40_000;
const MAX_BODY = 4_400_000; // Vercel rejects request bodies over 4.5 MB

const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// GET -> whether Khagna provides a model, and how much of today's quota is used. Never any key.
export async function GET() {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    return json({ ok: true, builtin: await serverLlmStatus(auth.user.email) });
  } catch {
    console.error("[ai.extract] status failed");
    return json({ ok: false, error: "Something went wrong. Please try again." }, 500);
  }
}

// POST {mode:"test"|"extract", builtin:true | provider, baseUrl?, model, apiKey, images?: [{mime, base64}], text?, card_hint?}
// SESSION ONLY (agents cannot use it). A user's key arrives with the request, is used once and is never stored or logged.
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    if (rateLimited(auth.user.email)) return json({ ok: false, error: "Too many requests. Wait a few minutes." }, 429);

    const body = await req.text();
    if (body.length > MAX_BODY) return json({ ok: false, error: "The upload is too large. Send fewer or smaller images." }, 413);
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(body) as Record<string, unknown>;
    } catch {
      return json({ ok: false, error: "Invalid request." }, 400);
    }

    if (b.mode === "test") {
      const r = await chatFor(auth.user.email, b, { system: "Reply with the single word OK.", prompt: "Say OK.", images: [], maxTokens: 400 });
      return json({ ok: true, ms: r.ms, reply: r.text.trim().slice(0, 40) });
    }

    const rawImages = Array.isArray(b.images) ? b.images : [];
    const rawText = typeof b.text === "string" ? b.text : "";
    if (!rawImages.length && !rawText.trim()) return json({ ok: false, error: "Add a picture or some page text." }, 400);
    if (rawImages.length > MAX_IMAGES) return json({ ok: false, error: `At most ${MAX_IMAGES} images per request.` }, 400);
    const images: ImagePart[] = [];
    for (const x of rawImages) {
      const o = (x ?? {}) as Record<string, unknown>;
      const mime = String(o.mime ?? "");
      const base64 = String(o.base64 ?? "");
      if (!MIMES.has(mime) || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length < 100) return json({ ok: false, error: "One of the images is not a supported picture (JPEG, PNG, WebP or GIF)." }, 400);
      images.push({ mime: mime as ImagePart["mime"], base64 });
    }
    // numbers are stripped here even if the browser already did it
    const text = rawText ? redactForModel(htmlToText(rawText.slice(0, MAX_BODY))) : "";
    if (text.length > MAX_TEXT) return json({ ok: false, error: "That is too much text for one request. Send it in smaller parts." }, 413);
    const hint = typeof b.card_hint === "string" ? redactForModel(b.card_hint.slice(0, 80)) : "";
    const prompt = scanUserPrompt({ text, hint, today: new Date().toISOString().slice(0, 10), images: images.length });
    const r = await chatFor(auth.user.email, b, { system: SCAN_PROMPT, prompt, images, maxTokens: 16000 });
    if (!r.text.trim() && r.finish === "length") {
      return json({ ok: false, error: "The model ran out of room before answering. Send less at a time, or pick a model without long 'thinking'." }, 502);
    }
    const parsed = parseScan(r.text);
    if (!parsed.ok) return json({ ok: false, error: parsed.error }, 422);
    return json({ ok: true, scan: parsed.scan, warnings: parsed.warnings, meta: { ms: r.ms, input_tokens: r.inputTokens ?? null, output_tokens: r.outputTokens ?? null, truncated: r.finish === "length" } });
  } catch (e) {
    if (e instanceof RelayError) return json({ ok: false, error: e.message }, e.status === 504 ? 504 : e.status >= 500 ? 502 : e.status);
    console.error("[ai.extract] unexpected error"); // never log the request: it holds keys, images and statement text
    return json({ ok: false, error: "Something went wrong. Please try again." }, 500);
  }
}
