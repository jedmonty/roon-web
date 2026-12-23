"use strict";
// The service worker's cover-image cache (public/sw.js), run against stand-ins
// for the worker's globals: covers are kept and answered from the cache, other
// requests are left to the browser, and the cache is bounded.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const CODE = fs.readFileSync(path.join(__dirname, "..", "..", "public", "sw.js"), "utf8");

function boot() {
  const handlers = {};
  const stores = new Map(); // cache name -> Map(url -> Response)
  const fetches = [];
  const cacheOf = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async (key) => { const r = m.get(typeof key === "string" ? key : key.url); return r ? r.clone() : undefined; },
      put: async (key, r) => { m.delete(typeof key === "string" ? key : key.url); m.set(typeof key === "string" ? key : key.url, r); },
      keys: async () => [...m.keys()].map((url) => ({ url })),
      delete: async (k) => m.delete(typeof k === "string" ? k : k.url),
    };
  };
  const ctx = {
    self: { location: new URL("https://site.example/sw.js"), addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {}, clients: { claim: async () => {} } },
    caches: { open: async (n) => cacheOf(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n),
      match: async (k) => { for (const n of stores.keys()) { const r = await cacheOf(n).match(k); if (r) return r; } } },
    fetch: async (req) => { fetches.push(req.url); return ctx.reply(req); },
    reply: () => new Response("img", { status: 200 }),
    Response, URL,
  };
  vm.runInNewContext(CODE, ctx);
  const ask = (url, o = {}) => {
    const e = { request: { method: "GET", url, destination: "image", mode: "no-cors", ...o }, respondWith(p) { this.answer = p; }, waitUntil(p) { this.waiting = p; } };
    handlers.fetch(e);
    return e;
  };
  return { ctx, ask, stores, fetches, handlers };
}

test("a cover is kept and then answered without asking again", async () => {
  const w = boot();
  const url = "https://site.example/api/dimage/abc123?w=256";
  const first = w.ask(url);
  assert.equal(await (await first.answer).text(), "img");
  assert.equal(w.fetches.length, 1);
  const again = w.ask(url);
  assert.equal(await (await again.answer).text(), "img");
  assert.equal(w.fetches.length, 1, "the second look came from the cache");
});

test("a failed answer isn't kept", async () => {
  const w = boot();
  w.ctx.reply = () => new Response("", { status: 404 });
  await w.ask("https://site.example/api/image/missing").answer;
  assert.equal((w.stores.get("roonweb-img-v1") || new Map()).size, 0);
});

test("only cover images loaded by the page are handled: other requests are left alone", () => {
  const w = boot();
  assert.equal(w.ask("https://site.example/api/dimage/abc", { destination: "" }).answer, undefined, "a fetch(), not an <img>");
  assert.equal(w.ask("https://site.example/api/ping", { destination: "" }).answer, undefined);
  assert.equal(w.ask("https://site.example/api/dimage/abc/extra").answer, undefined);
  assert.equal(w.ask("https://other.example/api/image/k1").answer, undefined, "another site's");
  assert.equal(w.ask("https://other.example/photo.jpg").answer, undefined);
  assert.equal(w.ask("https://site.example/api/image/k", { method: "POST" }).answer, undefined);
});

test("the cache holds at most 2000 covers, the oldest going first", async () => {
  const w = boot();
  for (let i = 0; i < 2100; i++) await w.ask(`https://site.example/api/dimage/k${i}?w=64`).answer;
  await new Promise((r) => setTimeout(r, 50)); // the trim runs after the answer
  const kept = w.stores.get("roonweb-img-v1");
  assert.ok(kept.size <= 2000, `kept ${kept.size}`);
  assert.ok(!kept.has("https://site.example/api/dimage/k0?w=64"), "the oldest went");
  assert.ok(kept.has("https://site.example/api/dimage/k2099?w=64"), "the newest stayed");
});

test("a new worker keeps the cover cache and clears old ones", async () => {
  const w = boot();
  w.stores.set("roonweb-img-v1", new Map([["x", new Response("")]]));
  w.stores.set("roonweb-shell-v3", new Map());
  w.stores.set("old-cache", new Map());
  let wait;
  w.handlers.activate({ waitUntil: (p) => { wait = p; } });
  await wait;
  assert.deepEqual([...w.stores.keys()].sort(), ["roonweb-img-v1", "roonweb-shell-v3"]);
});

/* ---------- the page's own files ---------- */

const shell = (w) => [...(w.stores.get("roonweb-shell-v3") || new Map()).keys()].map((u) => u.replace("https://site.example", "")).sort();

test("a stamped file is fetched once; its next version takes its place, and leaves other files alone", async () => {
  const w = boot();
  const file = (p) => w.ask(`https://site.example${p}`, { destination: "script" });
  for (const p of ["/js/core.js?v=1", "/app.css?v=1"]) { const e = file(p); await e.answer; await e.waiting; }
  await file("/js/core.js?v=1").answer;
  assert.equal(w.fetches.length, 2, "the second look came from the cache");
  const e = file("/js/core.js?v=2");
  await e.answer; await e.waiting;
  assert.deepEqual(shell(w), ["/app.css?v=1", "/js/core.js?v=2"]);
  assert.equal(file("/js/core.js").answer, undefined, "one without a stamp is the browser's business");
});

test("a stamped file that can't be had isn't kept, so the old version stays", async () => {
  const w = boot();
  const first = w.ask("https://site.example/js/core.js?v=1");
  await first.answer; await first.waiting;
  w.ctx.reply = () => new Response("", { status: 404 });
  const e = w.ask("https://site.example/js/core.js?v=2");
  assert.equal((await e.answer).status, 404);
  assert.equal(e.waiting, undefined);
  assert.deepEqual(shell(w), ["/js/core.js?v=1"]);
});

test("the page and the icons are always asked for, with the last copy for when the connector can't be reached", async () => {
  const w = boot();
  const page = () => w.ask("https://site.example/album/Rumours", { mode: "navigate", destination: "document" }).answer;
  const icon = () => w.ask("https://site.example/icons/icon-192.png").answer;
  w.ctx.reply = () => { throw new TypeError("no network"); };
  assert.equal((await page()).type, "error", "never opened before: nothing to show");
  w.ctx.reply = (req) => new Response(req.url.endsWith(".png") ? "icon" : "page", { status: 200 });
  await page(); await icon();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(w.fetches.length, 3);
  w.ctx.reply = () => { throw new TypeError("no network"); };
  assert.equal(await (await page()).text(), "page", "whatever address it was opened at");
  assert.equal(await (await icon()).text(), "icon");
});

test("a cover that can't be fetched is an image error, not a broken worker", async () => {
  const w = boot();
  w.ctx.reply = () => { throw new TypeError("no network"); };
  assert.equal((await w.ask("https://site.example/api/image/k1").answer).type, "error");
});

test("covers are fetched three at a time, so a click always has a connection; a failed one gives its turn away", async () => {
  const w = boot(), waiting = [];
  w.ctx.reply = () => new Promise((done, fail) => waiting.push({ done, fail }));
  const asks = [0, 1, 2, 3, 4].map((n) => w.ask(`https://site.example/api/dimage/c${n}?w=256`));
  const settle = () => new Promise((r) => setTimeout(r, 5));
  await settle();
  assert.equal(w.fetches.length, 3);
  waiting[0].done(new Response("img", { status: 200 }));
  waiting[1].fail(new Error("offline"));
  await settle();
  assert.equal(w.fetches.length, 5);
  for (const x of waiting) x.done(new Response("img", { status: 200 }));
  assert.equal(await (await asks[4].answer).text(), "img");
  w.ask("https://site.example/api/dimage/c9?w=256");
  await settle();
  assert.equal(w.fetches.length, 6, "all turns were given back");
});
