/* ==========================================================================
   PEEL & STEAL — Service Worker
   - Navigations: network-first with a cached paper fallback (Start works
     offline). On a network slower than NAV_TIMEOUT_MS the cached shell is
     shown at once and the network answer still refreshes the cache.
   - Static buckets (/assets/*, /art/*, /sfx/*, /fonts/*, /icons/*):
     cache-first, capped at 300 entries (oldest first out). Icons and fonts
     are not hashed: bump VERSION when they change.
   - /api/* is NEVER cached — game state must always come from the server.
   ========================================================================== */

const VERSION = "peel-and-steal-v4";
const NAV_TIMEOUT_MS = 4000;
const NAV_CACHE = `${VERSION}-nav`;
const ASSET_CACHE = `${VERSION}-assets`;
const MAX_ASSET_ENTRIES = 300;

const STATIC_PREFIXES = ["/assets/", "/art/", "/sfx/", "/fonts/", "/icons/"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(NAV_CACHE);
        await cache.addAll(["/", "/index.html"]);
      } catch {
        /* offline at install — runtime caching will fill in later */
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== NAV_CACHE && key !== ASSET_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  // Cache keys iterate in insertion order — evict the oldest first.
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
}

async function handleNavigation(request) {
  const cache = await caches.open(NAV_CACHE);
  const cachedShell = async () =>
    (await cache.match(request)) || (await cache.match("/index.html")) || (await cache.match("/"));

  const network = fetch(request).then(async (response) => {
    if (response && response.ok) {
      await cache.put("/index.html", response.clone());
    }
    return response;
  });
  network.catch(() => {}); // the race below may stop listening to it

  // Party wifi can hang for a long time: after NAV_TIMEOUT_MS show the cached
  // shell if there is one, otherwise keep waiting for the network.
  const slow = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS)).then(
    async () => (await cachedShell()) || network,
  );

  try {
    return await Promise.race([network, slow]);
  } catch {
    const cached = await cachedShell();
    if (cached) return cached;
    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
        `<meta name="viewport" content="width=device-width, initial-scale=1">` +
        `<title>PEEL &amp; STEAL — Offline</title></head>` +
        `<body style="margin:0;min-height:100vh;display:grid;place-items:center;` +
        `background:#EBDCBA;color:#3A2A1C;font-family:sans-serif;text-align:center;padding:24px">` +
        `<main><h1 style="letter-spacing:.06em">PEEL &amp; STEAL</h1>` +
        `<p>The studio table is offline — reconnect to keep unboxing.</p></main></body></html>`,
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
}

async function handleStatic(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      await cache.put(request, response.clone());
      await trimCache(ASSET_CACHE, MAX_ASSET_ENTRIES);
    }
    return response;
  } catch {
    return new Response("", { status: 504, statusText: "Offline" });
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Cross-origin (Google Fonts, CDN art upgrades): never cache, pass through.
  if (url.origin !== self.location.origin) return;

  // NEVER cache the API — authoritative game state only comes from the wire.
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(handleStatic(request));
  }
});
