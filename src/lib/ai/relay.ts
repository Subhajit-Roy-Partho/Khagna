// Server-side relay to an LLM provider (docs/25). The browser keeps the holder's API key on their device and sends it
// with each request; this file forwards it ONCE and keeps nothing: no storage, no logging of keys, prompts or images.
//
// Safety: HTTPS only, port 443, and the address is checked AT CONNECT TIME (a custom `lookup`) so a hostname that
// resolves to a private / loopback / metadata address is refused even if DNS changes between a check and the call.
// Redirects are never followed. Response size and time are capped.
import https from "node:https";
import net from "node:net";
import dns from "node:dns";
import { buildRequest, endpointRoot, parseReply, upstreamError, wireKindOf, type AiConfig, type ImagePart } from "./providers";

export class RelayError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const MAX_RESPONSE_BYTES = 2_000_000;
const TIMEOUT_MS = 55_000;

export function isPrivateAddress(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === "::" || s === "::1") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return isPrivateAddress(mapped[1]);
    if (/^::ffff:[0-9a-f]+:[0-9a-f]+$/.test(s) || s.startsWith("64:ff9b:")) return true; // v4-mapped / NAT64: refuse outright
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith("ff");
  }
  return true; // not an address we understand
}

/** Validate the destination URL's shape (no network access). Throws RelayError. */
export function assertSafeUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new RelayError(400, "The endpoint address is not a valid URL.");
  }
  if (u.protocol !== "https:") throw new RelayError(400, "The endpoint must use https://.");
  if (u.username || u.password) throw new RelayError(400, "The endpoint must not contain a username or password.");
  if (u.port && u.port !== "443") throw new RelayError(400, "Only the standard HTTPS port is allowed.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new RelayError(400, "That address is not reachable from the server.");
  }
  if (net.isIP(host) && isPrivateAddress(host)) throw new RelayError(400, "That address is not reachable from the server.");
  return u;
}

const safeLookup: https.RequestOptions["lookup"] = (hostname, options, cb) => {
  dns.lookup(hostname, { ...(options as dns.LookupOptions), all: true }, (err, addrs) => {
    if (err) return (cb as (e: Error | null) => void)(err);
    const list = addrs as dns.LookupAddress[];
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
      return (cb as (e: Error | null) => void)(new RelayError(400, "That address is not reachable from the server."));
    }
    // hand back the first address in whichever shape the caller asked for
    if ((options as dns.LookupOptions).all) return (cb as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    return (cb as unknown as (e: null, a: string, f: number) => void)(null, list[0].address, list[0].family);
  });
};

type Raw = { status: number; text: string };

function post(url: URL, headers: Record<string, string>, body: string): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        method: "POST", hostname: url.hostname.replace(/^\[|\]$/g, ""), port: 443, path: `${url.pathname}${url.search}`,
        headers: { ...headers, "Content-Length": Buffer.byteLength(body), "User-Agent": "khagna-ai-relay/1" },
        lookup: safeLookup, timeout: TIMEOUT_MS,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > MAX_RESPONSE_BYTES) {
            res.destroy();
            reject(new RelayError(502, "The provider's reply was too large."));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", () => reject(new RelayError(502, "The connection to the provider broke.")));
      }
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new RelayError(504, "The provider took too long to answer. Try fewer pages or a faster model."));
    });
    req.on("error", (e) => reject(e instanceof RelayError ? e : new RelayError(502, "Could not reach the provider.")));
    req.end(body);
  });
}

export type RelayResult = { text: string; finish: string; inputTokens?: number; outputTokens?: number; ms: number };

export async function relayChat(
  cfg: AiConfig,
  input: { system: string; prompt: string; images: ImagePart[]; maxTokens?: number }
): Promise<RelayResult> {
  if (!cfg.apiKey || cfg.apiKey.length < 8 || cfg.apiKey.length > 400 || /[\s\r\n]/.test(cfg.apiKey)) throw new RelayError(400, "Enter a valid API key.");
  if (!cfg.model || cfg.model.length > 120 || !/^[\w./:@+-]+$/.test(cfg.model)) throw new RelayError(400, "Enter a valid model name.");
  const root = endpointRoot(cfg);
  if (!root) throw new RelayError(400, "Enter the provider's endpoint address.");
  assertSafeUrl(root);
  const built = buildRequest(cfg, input);
  const url = assertSafeUrl(built.url);
  const t0 = Date.now();
  const raw = await post(url, built.headers, JSON.stringify(built.body));
  const ms = Date.now() - t0;
  if (raw.status < 200 || raw.status >= 300) throw new RelayError(raw.status === 401 || raw.status === 403 ? 400 : 502, upstreamError(raw.status, raw.text, cfg.apiKey));
  let json: unknown;
  try {
    json = JSON.parse(raw.text);
  } catch {
    throw new RelayError(502, "The provider did not return JSON. Check the endpoint address.");
  }
  const r = parseReply(wireKindOf(cfg.provider), json);
  return { ...r, ms };
}

// --- tiny per-instance rate limit (the key is the caller's own; this only stops the relay being hammered) ---
const hits = new Map<string, number[]>();
export function rateLimited(email: string, max = 20, windowMs = 10 * 60_000): boolean {
  const now = Date.now();
  const list = (hits.get(email) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    hits.set(email, list);
    return true;
  }
  list.push(now);
  hits.set(email, list);
  if (hits.size > 5000) hits.clear();
  return false;
}
