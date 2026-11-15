"use strict";
// Roon Web's service worker. It exists so the page can be installed as an app
// and opens without a wait; it never touches Roon data. Only the page's own
// files are handled: the stamped scripts and stylesheet (app.css?v=…, which
// never change under one address) come from the cache, and the page itself
// (index.html) and the icons (no stamp, so they can change) are fetched fresh,
// falling back to the last copy when the network or the connector isn't reachable. The API, images, the live
// connection and every other site are left alone.
const CACHE = "roonweb-shell-v2";

self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  const dir = self.location.pathname.replace(/[^/]*$/, "");
  const rel = url.pathname.startsWith(dir) ? url.pathname.slice(dir.length) : null;
  if (rel === null) return;
  const fresh = (key) => (async () => {
    try {
      const r = await fetch(req);
      if (r.ok) (await caches.open(CACHE)).put(key, r.clone());
      return r;
    } catch (err) {
      return (await caches.match(key)) || Response.error();
    }
  })();
  if (req.mode === "navigate") e.respondWith(fresh(dir));
  else if (/^icons\/[\w.-]+$/.test(rel)) e.respondWith(fresh(req));
  else if (/^(js\/[\w-]+\.js|app\.css)$/.test(rel) && url.searchParams.get("v")) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const got = await fetch(req);
      if (got.ok) cache.put(req, got.clone());
      return got;
    })());
  }
});
