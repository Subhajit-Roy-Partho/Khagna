// Resilient HTTP layer for crawling: rotating user agents, hard per-request
// timeouts clamped to a global deadline, a single retry for transient network
// errors only, and explicit bot-wall detection. A timeout is NEVER retried:
// bot managers (Akamai at Fry's) tarpit datacenter clients, so a second attempt
// just burns the function's time budget (this caused the 300 s cron kill).

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0",
];

export type FetchResult = {
  ok: boolean;
  status: number;
  finalUrl: string;
  html: string;
  blocked: string | null;
  error?: string;
  /** The request was aborted by our own timeout (no response at all). */
  timedOut?: boolean;
  /** Not attempted: the global time budget (deadline) was already used up. */
  budgetExhausted?: boolean;
};

export const DEFAULT_TIMEOUT_MS = 12000;
/** Below this much remaining budget we do not start a new request. */
export const MIN_REQUEST_MS = 3000;

// Markers that mean "bot mitigation page", not real content.
const BLOCK_URL_PATTERNS = [
  "/blocked",
  "are-you-human",
  "challenge",
  "captcha",
  "datadome",
  "perimeterx",
  "px-captcha",
  "verify-you-are-human",
];

const BLOCK_HTML_PATTERNS = [
  /px-captcha/i,
  /perimeterx/i,
  /press\s*&\s*hold/i,
  /verify you are (a )?human/i,
  /are you a robot/i,
  /datadome/i,
  /kasada/i,
  /access denied/i,
  /request blocked/i,
];

export function detectBlock(finalUrl: string, html: string): string | null {
  const u = finalUrl.toLowerCase();
  const hit = BLOCK_URL_PATTERNS.find((p) => u.includes(p));
  if (hit) return `block-url:${hit}`;
  const m = BLOCK_HTML_PATTERNS.find((re) => re.test(html));
  if (m) return `block-html:${m.source.slice(0, 40)}`;
  return null;
}

function pickUa(seed: number): string {
  return USER_AGENTS[seed % USER_AGENTS.length];
}

export async function fetchHtml(
  url: string,
  opts: {
    timeoutMs?: number;
    retries?: number;
    seed?: number;
    referer?: string;
    /** Absolute epoch-ms deadline; no request outlives it. */
    deadline?: number;
  } = {}
): Promise<FetchResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retries = opts.retries ?? 1; // transient network errors only; never after a timeout
  let lastError = "";
  for (let attempt = 0; attempt <= retries; attempt++) {
    const remaining = opts.deadline !== undefined ? opts.deadline - Date.now() : Infinity;
    if (remaining < MIN_REQUEST_MS) {
      return {
        ok: false, status: 0, finalUrl: url, html: "", blocked: null,
        error: lastError || "time budget exhausted before the request was started",
        budgetExhausted: true,
      };
    }
    const effective = Math.min(timeoutMs, remaining);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effective);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        redirect: "follow",
        headers: {
          "User-Agent": pickUa((opts.seed ?? 0) + attempt),
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          ...(opts.referer ? { Referer: opts.referer } : {}),
        },
      });
      const finalUrl = res.url || url;
      const html = await res.text(); // inside the try: the abort timer also covers the body
      const blocked = detectBlock(finalUrl, html);
      return { ok: res.ok && !blocked, status: res.status, finalUrl, html, blocked };
    } catch (e) {
      if (controller.signal.aborted) {
        return {
          ok: false, status: 0, finalUrl: url, html: "", blocked: null,
          error: `no response within ${Math.round(effective / 1000)}s (request aborted by our timeout)`,
          timedOut: true,
        };
      }
      const cause = (e as { cause?: { code?: string; message?: string } })?.cause;
      lastError = [e instanceof Error ? e.message : String(e), cause?.code ?? cause?.message]
        .filter(Boolean)
        .join(": ");
      if (attempt < retries) await new Promise((r) => setTimeout(r, 800));
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, status: 0, finalUrl: url, html: "", blocked: null, error: lastError };
}

// NOTE on proxies: datacenter IPs (Vercel, GitHub Actions, most VPS) are blocked
// by Walmart / Sam's / Costco / Kroger bot walls. If you have a residential
// proxy, export CRAWL_PROXY=http://user:pass@host:port and route fetches through
// it with any undici ProxyAgent-compatible dispatcher. The pipeline reads the
// variable and logs whether proxy mode is on (see pipeline.ts).
export function proxyMode(): boolean {
  return Boolean(process.env.CRAWL_PROXY || process.env.HTTPS_PROXY);
}
