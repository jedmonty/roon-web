"use strict";
// Roon Web's service worker. It exists so the page can be installed as an app
// and opens without a wait; it never touches Roon data. Only the page's own
// files are handled: the stamped scripts and stylesheet (app.css?v=…, which
// never change under one address) come from the cache, and the page itself
// (index.html) is fetched fresh, falling back to the last copy when the
// network or the connector isn't reachable. The API, images, the live
// connection and every other site are left alone.
const CACHE = "roonweb-shell-v1";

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
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh.ok) (await caches.open(CACHE)).put(dir, fresh.clone());
        return fresh;
      } catch (err) {
        return (await caches.match(dir)) || Response.error();
      }
    })());
  } else if (/^(js\/[\w-]+\.js|app\.css|icons\/[\w.-]+)$/.test(rel) && (url.searchParams.get("v") || rel.startsWith("icons/"))) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const fresh = await fetch(req);
      if (fresh.ok) cache.put(req, fresh.clone());
      return fresh;
    })());
  }
});
