"use strict";
// The Live Radio page: your stations, categories, local and popular ones, and what narrows them.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");

const key = (n) => String(n).padStart(32, "a");
const st = (n, name, over = {}) => ({ key: key(n), name, place: "Paris, France", about: "", image_src: `/api/dimage/${n}`, mine: false, ...over });
const TOP = { available: true, mine: [st(1, "Harbour FM", { mine: true })], categories: [{ key: key(90), name: "Music" }, { key: key(91), name: "News & Talk" }], languages: ["English", "French"] };
const list = (stations, over = {}) => ({ filtered: true, categories: [], stations, most: 100, languages: ["English", "French"], ...over });
const answers = (req) => (req.query.category ? list([st(5, "Jazz <b>One")], { categories: [{ key: key(92), name: "Jazz" }] })
  : req.query.distance ? list([st(2, "Near FM")]) : list(Array.from({ length: 30 }, (_, i) => st(10 + i, `Popular ${i}`, i ? {} : { ad_free: true, image_src: null }))));

const opened = [];
test.afterEach(() => Promise.all(opened.splice(0).map((c) => c.close())));
async function boot(o = {}) {
  const c = await bootClient({ zones: [makeZone()], url: "http://192.168.5.133:3000/#/nav/radio", ...o, routes: { "/api/radio": () => structuredClone(TOP), "/api/radio/stations": answers,
    "/api/radio/play": () => ({ ok: true }), "/api/radio/mine": (req) => ({ ok: true, mine: req.body.on }), ...o.routes } });
  opened.push(c);
  return c;
}
const at = (c) => c.window.location.hash;
const names = (c, sec) => c.$$(`${sec} .rd-card .card-title`).map((x) => x.textContent);
const ready = (c) => c.until(() => c.$(".rd-popular .rd-card") && c.$(".rd-local .rd-card"));
const choose = (c, id, value) => { const s = c.$(`[data-radio="${id}"]`); s.value = value; s.dispatchEvent(new c.window.Event("change", { bubbles: true })); };

test("your stations, the categories, and the local and popular ones; a click plays", async () => {
  const c = await boot();
  await ready(c);
  assert.equal(c.text(".nav-item.active"), "Live Radio");
  assert.deepEqual(names(c, ".rd-mine"), ["Harbour FM"]);
  assert.deepEqual(c.$$(".rd-cats .tile").map((t) => t.textContent.trim()), ["Music", "News & Talk"]);
  assert.equal(names(c, ".rd-popular").length, 24);
  assert.equal(c.$$(".rd-tag").length, 1);
  assert.equal(c.$(".rd-popular .rd-card img").closest(".rd-card").querySelector(".card-title").textContent, "Popular 1", "no logo: initials");
  c.click(".rd-all");
  assert.equal(names(c, ".rd-popular").length, 30);
  c.click(".rd-local .rd-card .art");
  await c.until(() => c.callsTo("/api/radio/play").length);
  assert.equal(c.callsTo("/api/radio/play")[0].body.key, key(2));
  await c.until(() => /Playing Near FM/.test(c.text("#toast")));
});

test("the heart puts a station in My stations and takes it out", async () => {
  const c = await boot();
  await ready(c);
  c.click(".rd-local .rd-heart");
  await c.until(() => names(c, ".rd-mine").length === 2);
  assert.deepEqual(c.callsTo("/api/radio/mine")[0].body, { key: key(2), on: true });
  assert.equal(c.$(".rd-local .rd-heart").getAttribute("aria-pressed"), "true");
  c.click(c.$$(".rd-mine .rd-heart")[1]);
  await c.until(() => names(c, ".rd-mine").length === 1);
  assert.equal(c.$(".rd-local .rd-heart").getAttribute("aria-pressed"), "false");
});

test("distance, language and adverts narrow the lists, and are remembered", async () => {
  const c = await boot();
  await ready(c);
  const asked = () => c.callsTo("/api/radio/stations").map((x) => x.query);
  choose(c, "distance", "25");
  await c.until(() => asked().some((q) => q.distance === "25"));
  choose(c, "language", "French");
  await c.until(() => asked().some((q) => q.language === "French" && !q.distance));
  c.click(".rd-adfree");
  await c.until(() => asked().some((q) => q.ad_free === "1" && q.language === "French" && q.distance === "25"));
  assert.equal(c.$(".rd-adfree").getAttribute("aria-pressed"), "true");
  assert.deepEqual(JSON.parse(c.window.localStorage.getItem("roonweb.radio")), { distance: 25, language: "French", adFree: true });
});

test("a category has its own page, with an address and a way back", async () => {
  const c = await boot();
  await ready(c);
  c.click(".rd-cats .tile");
  await c.until(() => c.$(".rd-chips"));
  assert.equal(at(c), `#/nav/radio/Music~~${key(90)}`);
  assert.equal(c.text(".radio h1"), "Music");
  assert.deepEqual(names(c, "#rdBody"), ["Jazz <b>One"]);
  c.click(".rd-chips .chip");
  await c.until(() => c.text(".radio h1") === "Jazz" && c.$(".rd-card"));
  assert.equal(c.text(".folder-crumbs"), "Live Radio / Music");
  c.window.history.back();
  await c.until(() => c.text(".radio h1") === "Music");
  c.window.history.back();
  await c.until(() => c.text(".radio h1") === "Live Radio" && c.$(".rd-mine"));

  const direct = await boot({ url: `http://192.168.5.133:3000/#/nav/radio/Music~~${key(90)}/Jazz~~07` });
  await direct.until(() => direct.$(".rd-card"));
  assert.equal(direct.text(".radio h1"), "Jazz");
  assert.equal(direct.callsTo("/api/radio/stations")[0].query.category, "07", "Roon's ids are of any length");
});

test("the filter box narrows what's on the page", async () => {
  const c = await boot();
  await ready(c);
  const box = c.$("#rdFilter");
  box.value = "popular 29";
  box.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  assert.deepEqual(names(c, "#rdBody"), ["Popular 29"], "also one that wasn't shown yet");
  assert.match(c.text(".rd-local .rd-note"), /None matches/);
});

test("a list Roon refuses says so, and the others stay", async () => {
  const c = await boot({ routes: { "/api/radio/stations": (req) => (req.query.distance ? { __status: 500, body: { error: "InvalidRequest" } } : answers(req)) } });
  await c.until(() => c.$(".rd-popular .rd-card") && c.$(".rd-local .rd-note"));
  assert.match(c.text(".rd-local .rd-note"), /InvalidRequest/);
  assert.equal(names(c, ".rd-mine").length, 1);
});

test("Deep Roon without Roon Web's addition: stations and categories, and why there's no more", async () => {
  const c = await boot({ routes: { "/api/radio/stations": () => list([], { filtered: false }) } });
  await c.until(() => c.$("#rdBody > .rd-note"));
  assert.equal(c.$(".rd-local"), null);
  assert.equal(c.$(".rd-adfree"), null);
  assert.equal(c.$$(".rd-cats .tile").length, 2);
});

test("without Deep Roon: Roon's own list of your stations", async () => {
  const c = await boot({ routes: { "/api/radio": () => ({ available: false }),
    "/api/browse": () => ({ action: "list", list: { title: "My Live Radio", count: 1, level: 0 }, items: [{ title: "Radio Nowhere", item_key: "r1", hint: "action" }], offset: 0 }) } });
  await c.until(() => c.callsTo("/api/browse").length && /Radio Nowhere/.test(c.text("#view")));
  await tick();
  assert.equal(c.callsTo("/api/browse")[0].body.hierarchy, "internet_radio");
  assert.equal(at(c), "#/nav/radio");
});
