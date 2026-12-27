// LLM providers the statement / screenshot reader can talk to (docs/25). Pure: builds the HTTP request and reads
// the reply for three wire formats. Used by the server relay; the client only needs the presets and labels.
//
//  - "openai"    chat/completions (OpenAI, OpenCode Go, OpenRouter, Groq, Mistral, any OpenAI-compatible server)
//  - "gemini"    Google generateContent
//  - "anthropic" Messages API
//
// The API key is NEVER stored by Khagna's server: the browser keeps it on the device and sends it with each request.

export type WireKind = "openai" | "gemini" | "anthropic";

export type ProviderId = "opencode_go" | "openai" | "gemini" | "anthropic" | "openrouter" | "custom";

export type ProviderPreset = {
  id: ProviderId;
  label: string;
  kind: WireKind;
  /** fixed endpoint root ("" = the user types one) */
  baseUrl: string;
  /** suggested vision-capable models (the user may type any) */
  models: string[];
  help: string;
  keyHelp: string;
};

export const PROVIDERS: ProviderPreset[] = [
  {
    id: "opencode_go", label: "OpenCode Go", kind: "openai", baseUrl: "https://opencode.ai/zen/go/v1",
    models: ["qwen3.8-flash", "kimi-k3.2-flash", "deepseek-v4.1-flash", "qwen3.8-max", "glm-5.4"],
    help: "OpenCode Go subscription. Models that accept images work for screenshots and statements.",
    keyHelp: "Create a key in the OpenCode console.",
  },
  {
    id: "openai", label: "OpenAI", kind: "openai", baseUrl: "https://api.openai.com/v1",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"], help: "OpenAI API.", keyHelp: "platform.openai.com > API keys.",
  },
  {
    id: "gemini", label: "Google Gemini", kind: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"], help: "Google AI Studio (Gemini API).", keyHelp: "aistudio.google.com > Get API key.",
  },
  {
    id: "anthropic", label: "Anthropic Claude", kind: "anthropic", baseUrl: "https://api.anthropic.com/v1",
    models: ["claude-haiku-5-5", "claude-sonnet-5-5"], help: "Anthropic API.", keyHelp: "console.anthropic.com > API keys.",
  },
  {
    id: "openrouter", label: "OpenRouter", kind: "openai", baseUrl: "https://openrouter.ai/api/v1",
    models: ["google/gemini-2.5-flash", "openai/gpt-4o-mini", "anthropic/claude-haiku-5-5"], help: "One key, many models.", keyHelp: "openrouter.ai > Keys.",
  },
  {
    id: "custom", label: "Other (OpenAI-compatible)", kind: "openai", baseUrl: "",
    models: [], help: "Any server that speaks the OpenAI chat/completions format (Groq, Mistral, Together, your own). HTTPS only; private addresses are blocked.", keyHelp: "The key your provider gave you.",
  },
];

export const presetOf = (id: string): ProviderPreset | undefined => PROVIDERS.find((p) => p.id === id);

export type AiConfig = {
  provider: ProviderId;
  /** only used for provider "custom" (presets have a fixed endpoint) */
  baseUrl?: string;
  model: string;
  apiKey: string;
};

export type ImagePart = { mime: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; base64: string };

export type BuiltRequest = { url: string; headers: Record<string, string>; body: unknown };

const trimSlash = (s: string) => s.replace(/\/+$/, "");

/** Endpoint root for a config: the preset's fixed URL, or the custom one. */
export function endpointRoot(cfg: Pick<AiConfig, "provider" | "baseUrl">): string {
  const p = presetOf(cfg.provider);
  return trimSlash(p && p.id !== "custom" ? p.baseUrl : cfg.baseUrl ?? "");
}

export function wireKindOf(provider: string): WireKind {
  return presetOf(provider)?.kind ?? "openai";
}

export function buildRequest(
  cfg: AiConfig,
  input: { system: string; prompt: string; images: ImagePart[]; maxTokens?: number; sessionId?: string }
): BuiltRequest {
  const root = endpointRoot(cfg);
  const maxTokens = input.maxTokens ?? 8000;
  const kind = wireKindOf(cfg.provider);
  if (kind === "gemini") {
    return {
      url: `${root}/models/${encodeURIComponent(cfg.model)}:generateContent`,
      headers: { "x-goog-api-key": cfg.apiKey, "Content-Type": "application/json" },
      body: {
        systemInstruction: { parts: [{ text: input.system }] },
        contents: [{ role: "user", parts: [{ text: input.prompt }, ...input.images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.base64 } }))] }],
        generationConfig: { temperature: 0, maxOutputTokens: maxTokens, responseMimeType: "application/json" },
      },
    };
  }
  if (kind === "anthropic") {
    return {
      url: `${root}/messages`,
      headers: { "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: {
        model: cfg.model, max_tokens: maxTokens, temperature: 0, system: input.system,
        messages: [{ role: "user", content: [...input.images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.base64 } })), { type: "text", text: input.prompt }] }],
      },
    };
  }
  const headers: Record<string, string> = { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" };
  // OpenCode's gateway refuses requests without a session id header (checked 2026-12-27)
  if (cfg.provider === "opencode_go") headers["x-opencode-session"] = input.sessionId || cryptoId();
  return {
    url: `${root}/chat/completions`,
    headers,
    body: {
      model: cfg.model,
      temperature: 0,
      // reasoning models spend part of this budget thinking, so leave plenty of room
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: input.system },
        { role: "user", content: [{ type: "text", text: input.prompt }, ...input.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.base64}` } }))] },
      ],
    },
  };
}

function cryptoId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID() : `khagna-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** The reply text from a provider's JSON, or "" when there is none (blocked, empty, out of tokens). */
export function parseReply(kind: WireKind, json: unknown): { text: string; finish: string; inputTokens?: number; outputTokens?: number } {
  const j = (json ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : undefined);
  if (kind === "gemini") {
    const cand = ((j.candidates as Record<string, unknown>[] | undefined) ?? [])[0] ?? {};
    const parts = (((cand.content as Record<string, unknown> | undefined)?.parts as Record<string, unknown>[] | undefined) ?? []);
    const u = (j.usageMetadata ?? {}) as Record<string, unknown>;
    return { text: parts.map((p) => String(p.text ?? "")).join(""), finish: String(cand.finishReason ?? ""), inputTokens: num(u.promptTokenCount), outputTokens: num(u.candidatesTokenCount) };
  }
  if (kind === "anthropic") {
    const blocks = (j.content as Record<string, unknown>[] | undefined) ?? [];
    const u = (j.usage ?? {}) as Record<string, unknown>;
    return { text: blocks.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join(""), finish: String(j.stop_reason ?? ""), inputTokens: num(u.input_tokens), outputTokens: num(u.output_tokens) };
  }
  const ch = ((j.choices as Record<string, unknown>[] | undefined) ?? [])[0] ?? {};
  const msg = (ch.message ?? {}) as Record<string, unknown>;
  const content = msg.content;
  const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((c) => String((c as Record<string, unknown>).text ?? "")).join("") : "";
  const u = (j.usage ?? {}) as Record<string, unknown>;
  return { text, finish: String(ch.finish_reason ?? ""), inputTokens: num(u.prompt_tokens), outputTokens: num(u.completion_tokens) };
}

/** A short, safe message for an upstream error body (never echoes the key). */
export function upstreamError(status: number, bodyText: string, apiKey: string): string {
  let msg = "";
  try {
    const j = JSON.parse(bodyText) as Record<string, unknown>;
    const e = j.error as Record<string, unknown> | string | undefined;
    msg = typeof e === "string" ? e : String((e as Record<string, unknown> | undefined)?.message ?? j.message ?? "");
  } catch {
    msg = bodyText;
  }
  if (apiKey) msg = msg.split(apiKey).join("[key]");
  msg = msg.replace(/\s+/g, " ").trim().slice(0, 240);
  if (status === 401 || status === 403) return `The provider rejected the key (${status}). Check the key and that it has access to this model.${msg ? ` (${msg})` : ""}`;
  if (status === 404) return `The provider does not know this model or endpoint (404).${msg ? ` (${msg})` : ""}`;
  if (status === 429) return `The provider is rate limiting this key (429). Try again in a minute.${msg ? ` (${msg})` : ""}`;
  return `The provider returned ${status}.${msg ? ` ${msg}` : ""}`;
}
