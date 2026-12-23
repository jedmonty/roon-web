"use strict";
// Roon Web's service worker. It exists so the page can be installed as an app
// and opens without a wait; it never touches Roon data (only cover images, below). The page's own
// files are handled: the stamped script, stylesheet and fonts (app.css?v=…, which
// never change under one address) come from the cache, and the page itself
// (index.html) and the icons (no stamp, so they can change) are fetched fresh,
// falling back to the last copy when the network or the connector isn't reachable. The rest of the API, the
// live connection and every other site are left alone.
//
// Cover images (/api/image/… and /api/dimage/…) are kept too, in their own cache: a cover's address never
// changes what it shows, so a copy is used without asking again. That keeps covers on screen when the
// browser's own HTTP cache has let go of them, and when the connector can't be reached. The cache holds at
// most IMAGE_MAX covers, oldest first out.
const CACHE = "roonweb-shell-v3";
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
// Covers are asked for three at a time. The browser opens at most six connections to the connector, and what
// this fetches goes on when its page has let go of it: with all six taken, a click would wait for covers.
const COVERS_AT_ONCE = 3;
let coversNow = 0;
const coversWaiting = [];
const coverTurn = () => (coversNow < COVERS_AT_ONCE ? (coversNow++, null) : new Promise((go) => coversWaiting.push(go)));
const coverDone = () => { const next = coversWaiting.shift(); if (next) next(); else coversNow--; };
async function cover(req) {
  const cache = await caches.open(IMAGES);
  const hit = await cache.match(req.url, { ignoreVary: true });
  if (hit) return hit;
  let r;
  await coverTurn();
  try { r = await fetch(req); } catch (err) { return Response.error(); } finally { coverDone(); }
  if (r.ok) { await cache.put(req.url, r.clone()); trimImages(cache).catch(() => {}); }
  return r;
}

// Keep this version of a file; the ones before it are never asked for again.
async function replaceFile(cache, req, r) {
  await cache.put(req, r);
  const { pathname, search } = new URL(req.url);
  for (const k of await cache.keys()) {
    const old = new URL(k.url);
    if (old.pathname === pathname && old.search !== search) await cache.delete(k);
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.destination === "image" && isCover(url)) return e.respondWith(cover(req));
  const fresh = (key) => (async () => {
    try {
      const r = await fetch(req);
      if (r.ok) (await caches.open(CACHE)).put(key, r.clone());
      return r;
    } catch (err) {
      return (await caches.match(key)) || Response.error();
    }
  })();
  if (req.mode === "navigate") e.respondWith(fresh("/"));
  else if (/^\/icons\/[\w.-]+$/.test(url.pathname)) e.respondWith(fresh(req));
  else if (/^\/(js\/[\w-]+\.js|app\.css|fonts\/[\w-]+\.woff2)$/.test(url.pathname) && url.searchParams.get("v")) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const got = await fetch(req);
      if (got.ok) e.waitUntil(replaceFile(cache, req, got.clone()));
      return got;
    })());
  }
});
