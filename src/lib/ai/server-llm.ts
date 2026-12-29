// The model Khagna provides when the operator sets KHAGNA_LLM_API_KEY (docs/29), so users need no key of their own.
// SERVER ONLY: the key is read from the environment and never leaves this process except towards the provider.
import { getDb, initDb } from "../db";
import { presetOf, type AiConfig, type ImagePart } from "./providers";
import { RelayError, relayChat, type RelayResult } from "./relay";

export const SERVER_PROVIDER = "opencode_go";
export const DEFAULT_MODEL = "deepseek-v4.1-flash";
const DEFAULT_PER_USER = 40;
const DEFAULT_GLOBAL = 1000;
const GLOBAL_USER = "*";

const limit = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v !== undefined && v.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
};
export const limits = () => ({ perUser: limit(process.env.KHAGNA_LLM_DAILY_PER_USER, DEFAULT_PER_USER), global: limit(process.env.KHAGNA_LLM_DAILY_GLOBAL, DEFAULT_GLOBAL) });
const today = () => new Date().toISOString().slice(0, 10);

function config(): AiConfig | null {
  const apiKey = process.env.KHAGNA_LLM_API_KEY?.trim();
  if (!apiKey) return null;
  return { provider: SERVER_PROVIDER, model: process.env.KHAGNA_LLM_MODEL?.trim() || DEFAULT_MODEL, apiKey };
}

export type ServerLlmStatus = { available: false } | { available: true; provider: string; model: string; limit: number; used: number };

/** What the page may know: never the key. */
export async function serverLlmStatus(email: string): Promise<ServerLlmStatus> {
  const cfg = config();
  if (!cfg) return { available: false };
  await initDb();
  const r = (await getDb().execute({ sql: "SELECT n FROM llm_usage WHERE user_email=? AND day=?", args: [email, today()] })).rows[0] as unknown as { n?: number } | undefined;
  return { available: true, provider: presetOf(cfg.provider)?.label ?? cfg.provider, model: cfg.model, limit: limits().perUser, used: Number(r?.n ?? 0) };
}

/** Count one call, atomically; false when the day's cap is reached. */
async function take(user: string, day: string, max: number): Promise<boolean> {
  if (max <= 0) return false;
  const r = await getDb().execute({
    sql: "INSERT INTO llm_usage (user_email, day, n) VALUES (?,?,1) ON CONFLICT(user_email, day) DO UPDATE SET n=n+1 WHERE llm_usage.n < ?",
    args: [user, day, max],
  });
  return r.rowsAffected > 0;
}

export async function reserveCall(email: string): Promise<void> {
  await initDb();
  const day = today();
  const { perUser, global } = limits();
  if (!(await take(email, day, perUser))) throw new RelayError(429, `You have used today's ${perUser} reads with the built-in model. Try again tomorrow, or set up your own AI provider.`);
  if (!(await take(GLOBAL_USER, day, global))) {
    await getDb().execute({ sql: "UPDATE llm_usage SET n=n-1 WHERE user_email=? AND day=? AND n>0", args: [email, day] });
    throw new RelayError(429, "The built-in model has reached its limit for today. Try again tomorrow, or set up your own AI provider.");
  }
}

/** One call to the built-in model, counted against the quotas. Provider error text is not passed to the client. */
export async function serverChat(email: string, input: { system: string; prompt: string; images: ImagePart[]; maxTokens?: number }): Promise<RelayResult> {
  const cfg = config();
  if (!cfg) throw new RelayError(400, "No built-in model is configured. Set up your own AI provider.");
  await reserveCall(email);
  try {
    return await relayChat(cfg, input);
  } catch (e) {
    if (e instanceof RelayError && e.status !== 504) {
      console.error("[ai] the built-in model call failed", e.status);
      throw new RelayError(502, "The built-in model is not available right now. Try again in a minute, or set up your own AI provider.");
    }
    throw e;
  }
}
