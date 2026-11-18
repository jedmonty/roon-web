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
    self: { location: new URL("https://site.example/roon/sw.js"), addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {}, clients: { claim: async () => {} } },
    caches: { open: async (n) => cacheOf(n), keys: async () => [...stores.keys()], match: async () => undefined, delete: async (n) => stores.delete(n) },
    fetch: async (req, init) => { fetches.push({ url: typeof req === "string" ? req : req.url, init }); return ctx.reply(req); },
    reply: () => new Response("img", { status: 200 }),
    Response, URL,
  };
  vm.runInNewContext(CODE, ctx);
  const ask = (url, o = {}) => {
    const e = { request: { method: "GET", url, destination: "image", mode: "no-cors", ...o }, respondWith(p) { this.answer = p; } };
    handlers.fetch(e);
    return e;
  };
  return { ctx, ask, stores, fetches, handlers };
}

test("a cover from the site's own connector is kept and then answered without asking again", async () => {
  const w = boot();
  const url = "https://site.example/api/dimage/abc123?w=256";
  const first = w.ask(url);
  assert.equal(await (await first.answer).text(), "img");
  assert.equal(w.fetches.length, 1);
  const again = w.ask(url);
  assert.equal(await (await again.answer).text(), "img");
  assert.equal(w.fetches.length, 1, "the second look came from the cache");
});

test("a cover from the connector at home (another origin) is asked for with CORS, so it can be kept", async () => {
  const w = boot();
  const url = "http://192.168.1.5:3000/api/image/k1?w=340";
  const e = w.ask(url);
  await e.answer;
  assert.deepEqual(JSON.parse(JSON.stringify(w.fetches[0].init)), { mode: "cors", credentials: "omit" });
  assert.equal(w.stores.get("roonweb-img-v1").size, 1);
  w.ask(url);
  assert.equal(w.fetches.length, 1, "kept for next time");
});

test("answers that can't be kept (a failure, an opaque response) aren't", async () => {
  const w = boot();
  w.ctx.reply = () => new Response("", { status: 404 });
  await w.ask("https://site.example/api/image/missing").answer;
  assert.equal((w.stores.get("roonweb-img-v1") || new Map()).size, 0);
  const opaque = { ok: true, type: "opaque", clone() { return this; } };
  w.ctx.reply = () => opaque;
  const r = await w.ask("http://192.168.1.5:3000/api/image/k2").answer;
  assert.equal(r, opaque, "the page still gets it");
  assert.equal((w.stores.get("roonweb-img-v1") || new Map()).size, 0);
});

test("an older connector that refuses CORS still shows its covers (just not kept)", async () => {
  const w = boot();
  let n = 0;
  w.ctx.fetch = async (req, init) => { n++; if (init && init.mode === "cors") throw new TypeError("blocked"); return new Response("img"); };
  const r = await w.ask("http://192.168.1.5:3000/api/image/k3").answer;
  assert.equal(await r.text(), "img");
  assert.equal(n, 2);
});

test("only cover images loaded by the page are handled: other requests are left alone", () => {
  const w = boot();
  assert.equal(w.ask("https://site.example/api/dimage/abc", { destination: "" }).answer, undefined, "a fetch(), not an <img>");
  assert.equal(w.ask("https://site.example/api/ping", { destination: "" }).answer, undefined);
  assert.equal(w.ask("https://site.example/api/dimage/abc/extra").answer, undefined);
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
  w.stores.set("roonweb-shell-v2", new Map());
  w.stores.set("old-cache", new Map());
  let wait;
  w.handlers.activate({ waitUntil: (p) => { wait = p; } });
  await wait;
  assert.deepEqual([...w.stores.keys()].sort(), ["roonweb-img-v1", "roonweb-shell-v2"]);
});
