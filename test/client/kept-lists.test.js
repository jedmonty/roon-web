"use strict";
// Albums, Artists and Composers as they were last time, at once (public/js/kept-lists.js), long lists of
// covers drawn in portions (lists.js, windowing.js), and covers in two sizes (components.js coverSizes).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const album = (n, o = {}) => ({ key: `k${n}`, title: `Album ${n}`, artist: "Ann", year: 1990, format: null, image_src: `/api/dimage/c${n}`, plays: n, last_played: null, ...o });
const composer = (n, o = {}) => ({ title: `Anton C${String(n).padStart(3, "0")}`, subtitle: "2 Compositions", hint: "list", item_key: `r${n}`, image_src: `/api/dimage/p${n}`, ...o });
const list = (items) => ({ action: "list", list: { title: "Composers", count: items.length, level: 0 }, items });
const saved = (c, id) => JSON.parse(c.window.localStorage.getItem(`roonweb.lastlist.${id}`));
const open = (c, id) => c.click(`[data-action="nav"][data-id="${id}"]`);
const titles = (c) => c.$$("#view .card-title").map((e) => e.textContent);
// Answers that wait to be let go, one after the other
function held(path) {
  const waiting = [];
  return { routes: { [path]: () => new Promise((r) => waiting.push(r)) }, waiting };
}
const boot = async (t, o) => {
  const c = await bootClient({ zones: [makeZone()], ...o });
  t.after(c.close);
  await c.until(() => c.$("#homeZones .zone-card"));
  return c;
};

test("Albums opens with last time's covers; the same ones get their keys without being drawn again", async (t) => {
  const h = held("/api/favourites"), rows = [1, 2, 3].map((n) => album(n));
  const c = await boot(t, { routes: { ...h.routes, "/api/favourites/play": () => ({ ok: true }) } });
  open(c, "albums");
  assert.ok(c.$("#view .spinner"), "nothing kept yet");
  h.waiting.shift()({ total: 3, rows });
  await c.until(() => titles(c).length === 3);
  assert.equal(saved(c, "albums").rows[0].key, undefined);
  open(c, "home");
  open(c, "albums");
  assert.deepEqual(titles(c), ["Album 1", "Album 2", "Album 3"], "at once");
  const card = c.$("#view .card");
  c.click('[data-fav-play="1"]');
  await c.tick(20);
  assert.equal(c.callsTo("/api/favourites/play").length, 0, "playing one waits for its key");
  h.waiting.shift()({ total: 3, rows: rows.map((x) => ({ ...x, key: `new${x.key}`, plays: 99 })) });
  await c.until(() => c.callsTo("/api/favourites/play").length === 1);
  assert.equal(c.callsTo("/api/favourites/play")[0].body.key, "newk2");
  assert.equal(c.$("#view .card"), card, "not drawn again");
  assert.equal(c.run("cur().kept"), null);
});

test("a changed list takes last time's place; another order, the heart's list or an old copy isn't shown from it", async (t) => {
  const h = held("/api/favourites");
  const c = await boot(t, { routes: h.routes });
  open(c, "albums");
  h.waiting.shift()({ total: 2, rows: [album(1), album(2)] });
  await c.until(() => titles(c).length === 2);
  open(c, "home"); open(c, "albums");
  h.waiting.shift()({ total: 2, rows: [album(0), album(2)] });
  await c.until(() => titles(c)[0] === "Album 0");
  assert.equal(saved(c, "albums").rows[0].title, "Album 0");
  c.click('[data-fav-sort="artist"]');
  h.waiting.pop()({ total: 1, rows: [album(5)] });
  await c.until(() => titles(c)[0] === "Album 5");
  c.window.localStorage.setItem("roonweb.lastlist.albums", JSON.stringify({ ...saved(c, "albums"), ask: "kind=albums&all=1&sort=title&asc=1" }));
  open(c, "home"); open(c, "albums");
  assert.ok(c.$("#view .spinner") && !titles(c).length, "kept in another order");
  h.waiting.shift()({ total: 1, rows: [album(5)] });
  await c.until(() => titles(c).length === 1);
  c.window.localStorage.setItem("roonweb.lastlist.albums", JSON.stringify({ ...saved(c, "albums"), saved: Date.now() - 8 * 86400000 }));
  open(c, "home"); open(c, "albums");
  assert.equal(titles(c).length, 0, "over a week old");
});

test("left before the list was in: it's complete on the way back", async (t) => {
  const h = held("/api/favourites");
  const c = await boot(t, { routes: h.routes });
  open(c, "artists");
  h.waiting.shift()({ total: 1, rows: [{ key: "a", name: "Ann", albums: 1, image_src: null }] });
  await c.until(() => titles(c).length === 1);
  open(c, "home"); open(c, "artists");
  c.run("S.stack.push({ kind: 'settings' }); ++S.token");
  h.waiting.shift()({ total: 2, rows: [{ key: "a", name: "Ann", albums: 1, image_src: null }, { key: "b", name: "Bob", albums: 1, image_src: null }] });
  await c.tick(20);
  c.run("popTo(0)");
  assert.deepEqual(titles(c), ["Ann", "Bob"]);
});

test("Composers opens with all of last time's; opening one waits for Roon's keys, and the filter box keeps what's typed", async (t) => {
  const h = held("/api/browse"), people = Array.from({ length: 60 }, (_, n) => composer(n));
  const c = await boot(t, { routes: h.routes });
  open(c, "composers");
  h.waiting.shift()(list(people));
  await c.until(() => titles(c).length === 60);
  assert.equal(saved(c, "composers").rows[0].item_key, undefined);
  open(c, "home"); open(c, "composers");
  assert.equal(titles(c).length, 60);
  assert.equal(c.text(".page-sub"), "60 composers");
  assert.equal(c.run("location.hash"), "#/nav/composers");
  const box = c.$("#filterInput");
  c.run(`cur().filter = "C01"; renderListBody(cur())`);
  c.click("#view .card .art");
  await c.tick(20);
  assert.equal(h.waiting.length, 1, "only the list is asked for so far");
  h.waiting.shift()(list([...people.map((x) => ({ ...x, item_key: `new${x.item_key}` })), composer(60)]));
  await c.until(() => h.waiting.length === 1);
  assert.equal(c.callsTo("/api/browse").at(-1).body.item_key, "newr10");
  assert.equal(c.text(".page-sub"), "61 composers");
  assert.equal(c.$("#filterInput"), box, "the filter box is still the same one");
  assert.equal(titles(c).length, 10);
});

test("Composers that can't be read says so, also when last time's were showing", async (t) => {
  let fail = false;
  const c = await boot(t, { routes: { "/api/browse": () => (fail ? { __status: 500, body: { error: "Roon is busy" } } : list([composer(1)])) } });
  open(c, "composers");
  await c.until(() => titles(c).length === 1);
  fail = true;
  open(c, "home"); open(c, "composers");
  await c.until(() => /Roon is busy/.test(c.text("#view")));
});

test("of a long list of covers the first 100 are drawn, the others when they come near, or when Back or a letter goes there", async (t) => {
  const people = Array.from({ length: 500 }, (_, n) => composer(n));
  const c = await boot(t, { routes: { "/api/browse": () => list(people) } });
  const proto = c.window.HTMLElement.prototype, rect = proto.getBoundingClientRect;
  t.after(() => { proto.getBoundingClientRect = rect; });
  let top = 0; // 10 covers a row, each 200 high
  Object.defineProperty(c.$("#view"), "scrollTop", { get: () => top, set: (v) => { top = v; }, configurable: true });
  proto.getBoundingClientRect = function () {
    if (this.id === "view") return { top: 0, bottom: 800, height: 800, left: 0, right: 1000, width: 1000 };
    const k = this.parentElement && this.parentElement.matches(".grid") ? [...this.parentElement.children].indexOf(this) : -1;
    if (k < 0) return rect.call(this);
    const y = Math.floor(k / 10) * 200 - top;
    return { top: y, bottom: y + 200, height: 200, left: 0, right: 100, width: 100 };
  };
  const watched = new Set();
  let near;
  c.window.IntersectionObserver = class { constructor(f) { near = f; } observe(el) { watched.add(el); } unobserve(el) { watched.delete(el); } disconnect() {} };
  open(c, "composers");
  await c.until(() => c.$("#view .card"));
  assert.equal(c.$$("#view .grid > .card").length, 100);
  assert.equal(c.$$("#view .grid > .wph").length, 400, "a place for each of the others");
  assert.equal(c.$("#view .wph").style.height, "200px");
  const place = c.$$("#view .grid > .wph")[150], n = [...place.parentElement.children].indexOf(place), at = place.parentElement.children;
  assert.ok(watched.has(place), "it's told when a place comes near");
  near([{ target: place, isIntersecting: true, boundingClientRect: { height: 200 } }]);
  assert.equal(at[n].querySelector(".card-title").textContent, "Anton C250");
  c.run("jumpInList(cur(), 'Z')"); // (all are under C: the end of the list)
  assert.equal(top, 49 * 200);
  const last = c.$("#view .grid").lastElementChild;
  assert.ok(last.matches(".card"), "drawn at once");
  assert.equal(last.querySelector(".card-title").textContent, "Anton C499");
  assert.equal(last.querySelector("[data-i]").dataset.i, "499");
  assert.ok(c.$$("#view .grid > .wph").length > 300, "not those passed over");
});

test("covers in the lists come in two sizes for the browser to choose from", async (t) => {
  const c = await boot(t, { routes: { "/api/favourites": () => ({ total: 2, rows: [album(1), album(2, { image_src: "https://x.example/a.jpg" })] }) } });
  open(c, "albums");
  await c.until(() => titles(c).length === 2);
  const [a, b] = c.$$("#view .card img");
  assert.equal(a.getAttribute("srcset"), "/api/dimage/c1?w=256 256w, /api/dimage/c1?w=400 400w");
  assert.match(a.getAttribute("sizes"), /^auto, /);
  assert.ok(a.outerHTML.indexOf("loading=") < a.outerHTML.indexOf("sizes="), "sizes=auto is for lazy pictures");
  assert.equal(b.getAttribute("srcset"), null, "only the one size");
});
