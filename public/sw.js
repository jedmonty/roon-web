"use strict";
// Roon Web's service worker. It exists so the page can be installed as an app
// and opens without a wait; it never touches Roon data (only cover images, below). The page's own
// files are handled: the stamped scripts and stylesheet (app.css?v=…, which
// never change under one address) come from the cache, and the page itself
// (index.html) and the icons (no stamp, so they can change) are fetched fresh,
// falling back to the last copy when the network or the connector isn't reachable. The rest of the API, the
// live connection and every other site are left alone.
//
// Cover images (/api/image/… and /api/dimage/…, from this site's connector or, on a hosted copy of the
// site, from the connector at home) are kept too, in their own cache: a cover's address never changes
// what it shows, so a copy is used without asking again. That keeps covers on screen when the browser's own
// HTTP cache has let go of them, and when the connector can't be reached. The cache holds at most IMAGE_MAX
// covers, oldest first out. A hosted copy's images come from another origin, which a page's <img> can only
// read as an "opaque" response (not cacheable without a heavy quota charge); the worker asks for those
// itself with CORS (the connector allows it) and answers the page with that.
const CACHE = "roonweb-shell-v2";
const IMAGES = "roonweb-img-v1";
const IMAGE_MAX = 2000;
let imagePuts = 0;
const isCover = (url) => /^\/api\/d?image\/[\w-]+$/.test(url.pathname);

self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && k !== IMAGES) await caches.delete(k);
    await self.clients.claim();
  })());
});

// The oldest covers go once there are more than IMAGE_MAX (checked every 50 additions).
async function trimImages(cache) {
  if (++imagePuts % 50) return;
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - IMAGE_MAX))) await cache.delete(k);
}
async function cover(req, url) {
  const cache = await caches.open(IMAGES);
  const hit = await cache.match(req.url, { ignoreVary: true });
  if (hit) return hit;
  let r;
  try {
    r = url.origin === self.location.origin
      ? await fetch(req)
      : await fetch(req.url, { mode: "cors", credentials: "omit" }).catch(() => fetch(req)); // an older connector: no CORS, no copy kept
  } catch (err) { return Response.error(); }
  if (r.ok && r.type !== "opaque") { await cache.put(req.url, r.clone()); trimImages(cache).catch(() => {}); }
  return r;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (req.destination === "image" && isCover(url)) return e.respondWith(cover(req, url));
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
