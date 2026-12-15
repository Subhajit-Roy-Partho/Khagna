import { getDb, initDb } from "../db";
import { pricePerKg } from "../units";
import { TEMPE_STORES } from "./stores-tempe";
import { CATALOG } from "./catalog";
import { RETAILERS } from "./retailers";
import { extractOffers } from "./retailers";
import { fetchHtml, proxyMode, DEFAULT_TIMEOUT_MS, MIN_REQUEST_MS } from "./http";
import { llmEnabled, normalizeTitle } from "./llm";
import { serpEnabled, fetchShoppingOffers, type MerchantOffer, type ShoppingResponse } from "./serpapi";
import type {
  CatalogEntry,
  CrawlAttempt,
  PipelineSummary,
  RetailerId,
} from "./types";

export const ALL_RETAILERS: RetailerId[] = ["walmart", "samsclub", "costco", "frys", "target"];

export type PipelineOptions = {
  retailers?: RetailerId[];
  queries?: string[]; // catalog keys or free-text queries
  limit?: number; // offers kept per retailer×query
  timeoutMs?: number; // hard per-request timeout (default 12000, never retried after a timeout)
  /**
   * Global wall-clock budget for the whole run (ms). No new fetch is started once it is
   * used up; remaining work is recorded as status "skipped". The API route sets this
   * below the function's maxDuration so the platform never kills a run mid-flight.
   * 60% goes to direct crawling, the rest to the SerpApi backfill. Unset = unlimited (CLI).
   */
  budgetMs?: number;
  dryRun?: boolean;
  useLlm?: boolean;
  useSerp?: boolean; // Google Shopping backfill for blocked retailers (needs SERPAPI_KEY)
  seedOnly?: boolean;
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// Retailers are crawled in parallel (different hosts), but item/price upserts do
// select-then-insert, so they run one at a time to avoid duplicate item rows.
let dbChain: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = dbChain.then(fn, fn);
  dbChain = run.catch(() => undefined);
  return run;
}

/** After this many consecutive timeouts/blocks a retailer is not hit again in the same run. */
const HOSTILE_LIMIT = 2;

// Normalized comparison value: per-kg for weights, per-package otherwise.
function normValue(o: { price: number; unit: string }): number {
  if (o.unit === "piece") return o.price;
  const ppk = pricePerKg(o.price, o.unit);
  return isFinite(ppk) ? ppk : o.price;
}

function resolveQueries(queries?: string[]): CatalogEntry[] {
  if (!queries || queries.length === 0) return CATALOG;
  return queries.map((q) => {
    const hit = CATALOG.find((c) => c.key === q.toLowerCase());
    if (hit) return hit;
    return {
      key: q.toLowerCase().replace(/\s+/g, "-"),
      query: q,
      name_en: q,
      name_bn: "",
      name_alt: "",
      category: "grocery",
      base_unit: "kg" as const,
    };
  });
}

async function ensureStore(key: string): Promise<number> {
  const db = getDb();
  const seed = TEMPE_STORES.find((s) => s.key === key)!;
  const existing = await db.execute({
    sql: "SELECT id FROM stores WHERE address=? LIMIT 1",
    args: [seed.address],
  });
  if (existing.rows[0]) return Number((existing.rows[0] as unknown as { id: number }).id);
  const r = await db.execute({
    sql: "INSERT INTO stores (name, city, address, lat, lng, phone, is_online, image_url) VALUES (?,?,?,?,?,?,0,'')",
    args: [seed.name, seed.city, seed.address, seed.lat, seed.lng, seed.phone],
  });
  return Number(r.lastInsertRowid);
}

async function ensureItem(entry: CatalogEntry, imageUrl: string): Promise<{ id: number; created: boolean }> {
  const db = getDb();
  const existing = await db.execute({
    sql: "SELECT id, image_url FROM items WHERE lower(name_en)=lower(?) LIMIT 1",
    args: [entry.name_en],
  });
  if (existing.rows[0]) {
    const row = existing.rows[0] as unknown as { id: number; image_url: string };
    if (!row.image_url && imageUrl) {
      await db.execute({ sql: "UPDATE items SET image_url=? WHERE id=?", args: [imageUrl, row.id] });
    }
    return { id: Number(row.id), created: false };
  }
  const r = await db.execute({
    sql: "INSERT INTO items (name_en, name_bn, name_alt, category, image_url, base_unit) VALUES (?,?,?,?,?,?)",
    args: [entry.name_en, entry.name_bn, entry.name_alt, entry.category, imageUrl, entry.base_unit],
  });
  return { id: Number(r.lastInsertRowid), created: true };
}

async function upsertScraped(
  itemId: number,
  storeId: number,
  price: number,
  unit: string,
  inStock: boolean,
  note: string,
  imageUrl: string
): Promise<void> {
  const db = getDb();
  const existing = await db.execute({
    sql: "SELECT id FROM prices WHERE item_id=? AND store_id=? AND is_online=1 LIMIT 1",
    args: [itemId, storeId],
  });
  if (existing.rows[0]) {
    await db.execute({
      sql: "UPDATE prices SET price=?, unit=?, stock_level=?, updated_at=datetime('now'), source='scraped', note=?, image_url=? WHERE id=?",
      args: [
        price, unit, inStock ? "in_stock" : "out_of_stock", note, imageUrl,
        Number((existing.rows[0] as unknown as { id: number }).id),
      ],
    });
  } else {
    await db.execute({
      sql: "INSERT INTO prices (item_id, store_id, price, unit, quality, stock_level, is_online, source, note, image_url) VALUES (?,?,?,?,?,?,1,'scraped',?,?)",
      args: [itemId, storeId, price, unit, 4, inStock ? "in_stock" : "out_of_stock", note, imageUrl],
    });
  }
}

async function logRun(  retailer: string,
  query: string,
  status: string,
  found: number,
  upserted: number,
  error: string,
  sampleUrl: string
) {
  const db = getDb();
  await db.execute({
    sql: "INSERT INTO crawl_runs (retailer, query, status, items_found, prices_upserted, finished_at, error, sample_url) VALUES (?,?,?,?,?,datetime('now'),?,?)",
    args: [retailer, query, status, found, upserted, error, sampleUrl],
  });
}

export async function runPipeline(opts: PipelineOptions = {}): Promise<PipelineSummary> {
  const startedAt = Date.now();
  const budgetMs = opts.budgetMs && opts.budgetMs > 0 ? opts.budgetMs : undefined;
  await initDb();
  const retailers = (opts.retailers ?? ALL_RETAILERS).filter((r) => ALL_RETAILERS.includes(r));
  const entries = resolveQueries(opts.queries);
  const limit = opts.limit ?? 6;
  const dryRun = opts.dryRun ?? false;
  const useLlm = (opts.useLlm ?? true) && llmEnabled() && !dryRun;
  const serpOn = (opts.useSerp ?? true) && serpEnabled() && !dryRun;

  const fullDeadline = budgetMs ? startedAt + budgetMs : undefined;
  const directDeadline = budgetMs ? startedAt + Math.round(budgetMs * (serpOn ? 0.6 : 1)) : undefined;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  console.log(
    `Crawl plan: ${retailers.join(",")} × ${entries.length} queries (limit ${limit}, dryRun=${dryRun}, llm=${useLlm}, serp=${serpOn}, proxy=${proxyMode()}, timeout=${timeoutMs}ms, budget=${budgetMs ?? "none"}ms)`
  );

  // 1. Seed Tempe stores (real locations) — always, even for dry runs.
  // "other" stores (no crawlable storefront) seed regardless of retailer filter.
  const storeIds: Record<string, number> = {};
  let storesUpserted = 0;
  for (const s of TEMPE_STORES) {
    if (s.retailer !== "other" && !retailers.includes(s.retailer as RetailerId)) continue;
    const before = await getDb().execute({
      sql: "SELECT id FROM stores WHERE address=? LIMIT 1",
      args: [s.address],
    });
    const id = await ensureStore(s.key);
    storeIds[s.key] = id;
    if (before.rows.length === 0) storesUpserted++;
  }

  const summary: PipelineSummary = {
    retailers,
    queries: entries.map((e) => e.query),
    attempts: [],
    storesUpserted,
    itemsUpserted: 0,
    pricesUpserted: 0,
    dryRun,
  };
  if (opts.seedOnly) return summary;

  // 2. Crawl retailers in parallel (each retailer's queries stay sequential + polite).
  let seed = 0;
  async function crawlRetailer(retailer: RetailerId): Promise<void> {
    const cfg = RETAILERS[retailer];
    // one store row per retailer acts as the price anchor for that retailer's offers
    const anchorKey = TEMPE_STORES.find((s) => s.retailer === retailer)?.key;
    const storeId = anchorKey ? storeIds[anchorKey] : undefined;
    let hostile = 0; // consecutive timeout/blocked results
    let breaker = ""; // non-empty once the circuit is open for this retailer
    for (const entry of entries) {
      const url = cfg.searchUrl(entry.query);
      const attempt: CrawlAttempt = { retailer, query: entry.query, status: "ok", offers: [], sampleUrl: url };
      let didFetch = false;
      if (breaker) {
        attempt.status = "skipped";
        attempt.error = `Skipped: ${breaker}; not retried in this run (circuit breaker).`;
      } else if (directDeadline !== undefined && directDeadline - Date.now() < MIN_REQUEST_MS) {
        attempt.status = "skipped";
        attempt.error = "Skipped: time budget for direct crawling exhausted.";
      } else {
        didFetch = true;
        try {
          const res = await fetchHtml(url, { seed: seed++, timeoutMs, deadline: directDeadline });
          if (res.budgetExhausted) {
            attempt.status = "skipped";
            attempt.error = "Skipped: time budget for direct crawling exhausted.";
          } else if (res.timedOut) {
            attempt.status = "timeout";
            attempt.error = `Timeout: ${res.error}. Typical of a bot-manager tarpit / blocked datacenter IP; not retried.`;
          } else if (res.blocked) {
            attempt.status = "blocked";
            attempt.blockReason = res.blocked;
            attempt.error = `Bot wall (${res.blocked}); no prices extracted. See docs/05-crawler-guide.md.`;
          } else if (res.status === 403 || res.status === 429) {
            attempt.status = "blocked";
            attempt.blockReason = `http-${res.status}`;
            attempt.error = `Blocked: HTTP ${res.status}; no prices extracted. See docs/05-crawler-guide.md.`;
          } else if (!res.ok) {
            attempt.status = "error";
            attempt.error = res.status ? `HTTP ${res.status}` : `Network error: ${res.error ?? "unknown"}`;
          } else {
            const { offers } = extractOffers(res.html, retailer, limit);
            attempt.offers = offers;
            if (!offers.length) {
              attempt.status = "empty";
              attempt.error = "Page fetched but no product/price data found in markup.";
            }
          }
        } catch (e) {
          attempt.status = "error";
          attempt.error = e instanceof Error ? e.message : String(e);
        }
        if (attempt.status === "timeout" || attempt.status === "blocked") {
          hostile++;
          if (hostile >= HOSTILE_LIMIT) {
            breaker = `${attempt.status} on ${hostile} consecutive requests${attempt.blockReason ? ` (${attempt.blockReason})` : ""}`;
          }
        } else if (attempt.status !== "skipped") {
          hostile = 0;
        }
      }

      // 3. Optional LLM normalization for ambiguous titles (first offer only, to save tokens).
      if (useLlm && attempt.offers.length > 0 && (directDeadline === undefined || directDeadline - Date.now() > 10000)) {
        const first = attempt.offers[0];
        const norm = await normalizeTitle(first.title, cfg.label);
        if (norm) {
          first.brand = norm.brand || first.brand;
          if (norm.size_text) first.sizeText = norm.size_text;
          attempt.offers[0] = { ...first, via: `${first.via}+llm` };
        }
      }

      // 4. Upsert to Turso (never in dry-run; never write fake/simulated prices).
      // One row per item×store: keep the CHEAPEST offer by normalized value
      // (per-kg for weights, per-package otherwise) — Khagna exists to show the best option.
      let upserted = 0;
      if (!dryRun && attempt.offers.length > 0 && storeId) {
        upserted = await serialize(async () => {
          const { id: itemId, created } = await ensureItem(entry, attempt.offers[0].imageUrl);
          if (created) summary.itemsUpserted++;
          const best = attempt.offers.reduce((a, b) => (normValue(a) <= normValue(b) ? a : b));
          const note =
            `${cfg.label} · best of ${attempt.offers.length} · ${best.title}${best.brand ? ` · ${best.brand}` : ""} · ${best.url}`.slice(0, 400);
          await upsertScraped(itemId, storeId, best.price, best.unit, best.inStock, note, best.imageUrl);
          summary.pricesUpserted += 1;
          return 1;
        });
      }

      if (!dryRun) {
        await logRun(retailer, entry.query, attempt.status, attempt.offers.length, upserted, attempt.error ?? "", url);
      }
      summary.attempts.push(attempt);
      console.log(
        `[${retailer}] "${entry.query}": ${attempt.status} (${attempt.offers.length} offers, ${upserted} upserted)${attempt.blockReason ? ` — ${attempt.blockReason}` : ""}${attempt.error && attempt.status !== "blocked" ? ` — ${attempt.error}` : ""}`
      );
      if (didFetch) await sleep(1500); // politeness delay between real requests
    }
  }
  await Promise.all(retailers.map((r) => crawlRetailer(r)));

  // 5. Google Shopping backfill (SerpApi): one call per query covers every
  // blocked retailer at once. Only fills gaps — retailers whose direct attempt
  // above found zero offers. Skipped entirely without SERPAPI_KEY.
  if (serpOn) {
    console.log(`SerpApi backfill: ${entries.length} queries`);
    let serpFails = 0; // consecutive SerpApi failures; 2 in a row stops the phase
    for (const entry of entries) {
      let resp: ShoppingResponse;
      if (serpFails >= 2) {
        resp = { offers: [], error: "SerpApi failed twice in a row; remaining queries skipped", budgetExhausted: true };
      } else {
        resp = await fetchShoppingOffers(entry.query, 2, { deadline: fullDeadline });
        serpFails = resp.error ? serpFails + 1 : 0;
      }
      const { offers, error } = resp;
      const byRetailer = new Map<RetailerId, MerchantOffer[]>();
      for (const o of offers) {
        if (!retailers.includes(o.retailer)) continue;
        byRetailer.set(o.retailer, [...(byRetailer.get(o.retailer) ?? []), o]);
      }
      for (const retailer of retailers) {
        const anchorKey = TEMPE_STORES.find((s) => s.retailer === retailer)?.key;
        const storeId = anchorKey ? storeIds[anchorKey] : undefined;
        if (!storeId) continue;
        const direct = summary.attempts.find((a) => a.retailer === retailer && a.query === entry.query);
        if (direct && direct.offers.length > 0) continue; // direct crawl already won
        const mine = byRetailer.get(retailer) ?? [];
        const attempt: CrawlAttempt = {
          retailer,
          query: entry.query,
          status: mine.length
            ? "ok"
            : resp.budgetExhausted
              ? "skipped"
              : resp.timedOut
                ? "timeout"
                : error
                  ? "error"
                  : "empty",
          offers: mine.map((o) => ({
            url: o.url,
            title: o.title,
            brand: o.merchant,
            price: o.price,
            unit: o.unit,
            sizeText: o.sizeText,
            imageUrl: o.imageUrl,
            inStock: true,
            via: "google-shopping",
          })),
          sampleUrl: `google-shopping:${entry.query}`,
          error: mine.length ? undefined : error ?? "No matching merchant offers.",
        };
        let upserted = 0;
        if (mine.length) {
          upserted = await serialize(async () => {
            const { id: itemId, created } = await ensureItem(entry, mine[0].imageUrl);
            if (created) summary.itemsUpserted++;
            const best = mine.reduce((a, b) => (normValue(a) <= normValue(b) ? a : b));
            const note =
              `${RETAILERS[retailer].label} · via Google Shopping · ${best.title} · ${best.url}`.slice(0, 400);
            await upsertScraped(itemId, storeId, best.price, best.unit, true, note, best.imageUrl);
            summary.pricesUpserted += 1;
            return 1;
          });
        }
        await logRun(retailer, entry.query, attempt.status, mine.length, upserted, attempt.error ?? "", attempt.sampleUrl ?? "");
        summary.attempts.push(attempt);
        console.log(`[serp:${retailer}] "${entry.query}": ${attempt.status} (${mine.length} offers, ${upserted} upserted)`);
      }
      if (!resp.budgetExhausted) await sleep(500);
    }
  }
  summary.elapsedMs = Date.now() - startedAt;
  summary.budgetMs = budgetMs;
  return summary;
}
