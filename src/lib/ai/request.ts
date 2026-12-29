// One request shape for every server route that talks to a model: the built-in one, or the user's own provider and key.
import { PROVIDERS, type AiConfig, type ImagePart, type ProviderId } from "./providers";
import { RelayError, relayChat, type RelayResult } from "./relay";
import { serverChat } from "./server-llm";

export type ChatInput = { system: string; prompt: string; images: ImagePart[]; maxTokens?: number };

/** b.builtin === true uses Khagna's model (quota applies); otherwise provider, model and apiKey come with the request. */
export async function chatFor(email: string, b: Record<string, unknown>, input: ChatInput): Promise<RelayResult> {
  if (b.builtin === true) return serverChat(email, input);
  const provider = String(b.provider ?? "") as ProviderId;
  if (!PROVIDERS.some((p) => p.id === provider)) throw new RelayError(400, "Unknown provider.");
  const cfg: AiConfig = {
    provider,
    baseUrl: typeof b.baseUrl === "string" ? b.baseUrl.trim().slice(0, 300) : "",
    model: String(b.model ?? "").trim(),
    apiKey: String(b.apiKey ?? "").trim(),
  };
  return relayChat(cfg, input);
}
