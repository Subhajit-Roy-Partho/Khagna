/* Khagna service worker.
 * Strategy:
 *  - /_next/static/*  cache-first (content-hashed, immutable)
 *  - page navigations network-first (4 s), fall back to the last copy, then /offline
 *  - GET /api/cards|stores|items|prices|crawl  network-first (5 s), fall back to the last
 *    copy and tag it with `x-khagna-cache: 1` so the UI can say "saved data"
 *  - /wallet/cheatsheet is kept for offline use (the page asks via a CACHE_PAGE message; the data itself is
 *    a localStorage snapshot made by the page, never stored here)
 *  - never touches non-GET, /api/auth/*, /api/upload, other origins, or Next RSC/dev requests
 * Bump VERSION to drop every old cache on the next activation.
 */
const VERSION = "v2";
const STATIC = `khagna-static-${VERSION}`;
const PAGES = `khagna-pages-${VERSION}`;
const API = `khagna-api-${VERSION}`;
const KEEP = new Set([STATIC, PAGES, API]);
const PRECACHE = ["/offline", "/icons/icon-192.png", "/icons/icon-512.png"];
const API_CACHEABLE = /^\/api\/(cards|stores|items|prices|crawl)(\/|$|\?)/;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)));
  // no skipWaiting here: the page asks for it (update toast) so users are not reloaded mid-task
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("khagna-") && !KEEP.has(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

// pages that may be kept for offline use; matched by exact path so any ?query is ignored
const OFFLINE_PAGES = new Set(["/wallet/cheatsheet"]);

self.addEventListener("message", (event) => {
  const d = event.data;
  if (d === "SKIP_WAITING") self.skipWaiting();
  else if (d && d.type === "CACHE_PAGE" && OFFLINE_PAGES.has(d.path)) {
    // the HTML shell is the same for everyone (data comes from the API), so it is safe to keep
    event.waitUntil(
      fetch(d.path, { credentials: "same-origin" })
        .then((res) => (res.status === 200 && res.type === "basic" ? caches.open(PAGES).then((c) => c.put(d.path, res)) : undefined))
        .catch(() => {})
    );
  }
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > max) await Promise.all(keys.slice(0, keys.length - max).map((k) => cache.delete(k)));
}

async function networkFirst(request, cacheName, ms, maxEntries) {
  const cache = await caches.open(cacheName);
  try {
    const res = await withTimeout(fetch(request), ms);
    if (res && res.status === 200 && res.type === "basic") {
      cache.put(request, res.clone()).then(() => trim(cacheName, maxEntries)).catch(() => {});
    }
    return res;
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith("/api/auth/") || path.startsWith("/api/upload")) return;
  if (path.startsWith("/_next/webpack-hmr") || url.searchParams.has("_rsc")) return;
  if (request.headers.get("range")) return;

  if (path.startsWith("/_next/static/") || path.startsWith("/icons/")) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.status === 200) cache.put(request, res.clone());
        return res;
      })
    );
    return;
  }

  if (request.mode === "navigate") {
    // an offline page is stored under its bare path, so /wallet/cheatsheet?source=shortcut finds it too
    const req = OFFLINE_PAGES.has(path) && url.search ? new Request(url.origin + path) : request;
    event.respondWith(
      networkFirst(req, PAGES, 4000, 30).catch(async () => (await caches.match("/offline")) || Response.error())
    );
    return;
  }

  if (API_CACHEABLE.test(path + url.search)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(API);
        try {
          const res = await withTimeout(fetch(request), 5000);
          if (res && res.status === 200) cache.put(request, res.clone()).then(() => trim(API, 40)).catch(() => {});
          return res;
        } catch (err) {
          const hit = await cache.match(request);
          if (!hit) throw err;
          const headers = new Headers(hit.headers);
          headers.set("x-khagna-cache", "1");
          return new Response(await hit.blob(), { status: 200, statusText: "OK", headers });
        }
      })()
    );
  }
});
