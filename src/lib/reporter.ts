// Helpers shared by community offers, extra benefits and suggestions: the anonymous reporter
// identity, public-text hygiene and strict date / URL checks. Server-only (node:crypto).
import { createHmac } from "node:crypto";
import { ValidationError, noCardNumber } from "./wallet-validate";

/** Salted HMAC of the e-mail: the only identity ever stored next to shared content. Never returned to clients. */
export function reporterHash(email: string): string {
  const secret = process.env.NEXTAUTH_SECRET || "khagna-dev-reporter-fallback";
  return createHmac("sha256", secret).update(String(email).trim().toLowerCase()).digest("hex");
}

export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Strip control/bidi/zero-width characters and any HTML, collapse whitespace, cap length. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, " ")
    .replace(/<[^>]*>?/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Text that is shared publicly must not carry personal identifiers (card numbers, e-mails, phone-like runs). */
export function publicText(v: unknown, label: string, max: number): string {
  const s = cleanText(v, max);
  noCardNumber(s, label);
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(s)) throw new ValidationError(`${label} must not contain an e-mail address.`);
  if (/\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.test(s)) throw new ValidationError(`${label} must not contain a phone or account number.`);
  return s;
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isRealDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** https-only URL, <= max chars, no credentials, a real host name (no IP literal / localhost). "" is allowed. */
export function httpsUrl(v: unknown, label: string, max = 300): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v !== "string") throw new ValidationError(`${label} must be text.`);
  const s = v.trim();
  if (!s) return "";
  if (s.length > max) throw new ValidationError(`${label} must be at most ${max} characters.`);
  if (/[\u0000- \u007f-\u009f<>"'`\\]/.test(s)) throw new ValidationError(`${label} must be a plain https:// link.`);
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new ValidationError(`${label} must be a valid https:// link.`);
  }
  const host = u.hostname;
  if (u.protocol !== "https:" || !host.includes(".") || u.username || u.password || /^[\d.]+$/.test(host) || host.startsWith("[") || host.endsWith(".local") || host.endsWith(".internal"))
    throw new ValidationError(`${label} must be a public https:// link.`);
  return s;
}

/** An expected failure with an HTTP status (404 missing target, 409 conflict, 429 rate limit, ...). */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const NO_STORE = { "Cache-Control": "private, no-store" };

export function jsonOk(body: Record<string, unknown>, status = 200): Response {
  return Response.json({ ok: true, ...body }, { status, headers: NO_STORE });
}

export function jsonFail(status: number, error: string): Response {
  return Response.json({ ok: false, error }, { status, headers: NO_STORE });
}

/** ValidationError -> 400, ApiError -> its status; anything else is logged and becomes a generic 500 (no internals leak). */
export function failFrom(e: unknown, tag = "api"): Response {
  if (e instanceof ValidationError) return jsonFail(400, e.message);
  if (e instanceof ApiError) return jsonFail(e.status, e.message);
  console.error(`[${tag}]`, e instanceof Error ? e.message : "error");
  return jsonFail(500, "Server error. Please try again.");
}

/** Small JSON object body (<= max chars); anything else becomes {}. Non-object / unparsable JSON also becomes {}. */
export async function readJsonBody(req: Request, max = 20_000): Promise<Record<string, unknown>> {
  const text = await req.text().catch(() => "");
  if (!text || text.length > max) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Positive integer from a path/query value, or null. */
export function posInt(v: unknown): number | null {
  const n = typeof v === "string" && /^\d{1,12}$/.test(v) ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const likeEsc = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);
