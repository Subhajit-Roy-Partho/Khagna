import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { PROVIDERS, type AiConfig, type ImagePart, type ProviderId } from "@/lib/ai/providers";
import { RelayError, rateLimited, relayChat } from "@/lib/ai/relay";
import { SYSTEM_PROMPT, parseExtraction, userPrompt } from "@/lib/ai/extract";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_IMAGES = 6;
const MAX_BODY = 4_400_000; // Vercel rejects request bodies over 4.5 MB

const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// POST /api/ai/extract  {mode:"test"|"extract", provider, baseUrl?, model, apiKey, images?: [{mime, base64}], card_hint?}
// SESSION ONLY (agents cannot use it). The key arrives with the request, is used once and is never stored or logged.
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    if (rateLimited(auth.user.email)) return json({ ok: false, error: "Too many requests. Wait a few minutes." }, 429);

    const text = await req.text();
    if (text.length > MAX_BODY) return json({ ok: false, error: "The upload is too large. Send fewer or smaller images." }, 413);
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return json({ ok: false, error: "Invalid request." }, 400);
    }
    const provider = String(b.provider ?? "") as ProviderId;
    if (!PROVIDERS.some((p) => p.id === provider)) return json({ ok: false, error: "Unknown provider." }, 400);
    const cfg: AiConfig = {
      provider,
      baseUrl: typeof b.baseUrl === "string" ? b.baseUrl.trim().slice(0, 300) : "",
      model: String(b.model ?? "").trim(),
      apiKey: String(b.apiKey ?? "").trim(),
    };

    if (b.mode === "test") {
      const r = await relayChat(cfg, { system: "Reply with the single word OK.", prompt: "Say OK.", images: [], maxTokens: 400 });
      return json({ ok: true, ms: r.ms, reply: r.text.trim().slice(0, 40) });
    }

    const rawImages = Array.isArray(b.images) ? b.images : [];
    if (!rawImages.length) return json({ ok: false, error: "Add at least one image." }, 400);
    if (rawImages.length > MAX_IMAGES) return json({ ok: false, error: `At most ${MAX_IMAGES} images per request.` }, 400);
    const images: ImagePart[] = [];
    for (const x of rawImages) {
      const o = (x ?? {}) as Record<string, unknown>;
      const mime = String(o.mime ?? "");
      const base64 = String(o.base64 ?? "");
      if (!MIMES.has(mime) || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length < 100) return json({ ok: false, error: "One of the images is not a supported picture (JPEG, PNG, WebP or GIF)." }, 400);
      images.push({ mime: mime as ImagePart["mime"], base64 });
    }
    const hint = typeof b.card_hint === "string" ? b.card_hint.slice(0, 80) : "";
    const r = await relayChat(cfg, { system: SYSTEM_PROMPT, prompt: userPrompt({ cardName: hint, today: new Date().toISOString().slice(0, 10) }), images, maxTokens: 12000 });
    if (!r.text.trim() && r.finish === "length") {
      return json({ ok: false, error: "The model ran out of room before answering. Pick a model without long 'thinking' or send fewer pages." }, 502);
    }
    const parsed = parseExtraction(r.text);
    if (!parsed.ok) return json({ ok: false, error: parsed.error }, 422);
    return json({ ok: true, extraction: parsed.extraction, warnings: parsed.warnings, meta: { ms: r.ms, input_tokens: r.inputTokens ?? null, output_tokens: r.outputTokens ?? null, truncated: r.finish === "length" } });
  } catch (e) {
    if (e instanceof RelayError) return json({ ok: false, error: e.message }, e.status === 504 ? 504 : e.status >= 500 ? 502 : e.status);
    console.error("[ai.extract] unexpected error"); // never log the request: it holds the key and the images
    return json({ ok: false, error: "Something went wrong. Please try again." }, 500);
  }
}
