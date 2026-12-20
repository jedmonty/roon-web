"use strict";
// Finding your way in a big library: the A–Z button, the filter box, and
// Recently added / Most played on Albums.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer, stubDeep } = require("../helpers/server");
const { block, libraryTools } = require("../helpers/library");

// 1,300 invented albums, 50 for each letter, and their artists
const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const many = Array.from({ length: 1300 }, (_, i) => ({ key: String(i), title: `${L[Math.floor(i / 50)]}lbum ${String(i).padStart(4, "0")}`, artist: `Artist ${i % 7}`, year: 2000 }));
const bigTools = () => {
  const t = libraryTools();
  t.roon_library = (a) => block(many.filter((x) => !a.text || x.title.toLowerCase().includes(a.text.toLowerCase())).sort((x, y) => (x.title < y.title ? -1 : 1) * (a.ascending ? 1 : -1)), a);
  return t;
};
let env;
test.before(async () => { env = await startServer({ zones: [makeZone()], deep: bigTools() }); });
test.after(stopServer);
test.beforeEach(() => stubDeep(env.deep, bigTools()));

async function open(t, id = "albums", opts = {}) {
  const c = await bootClient({ server: env.base, zones: [makeZone()], ...opts });
  t.after(c.close);
  c.click(`[data-action="nav"][data-id="${id}"]`);
  await c.until(() => c.run("cur().kind") === "favs" && c.run("cur().items"));
  return c;
}
const titles = (c) => c.$$(".grid .card-title").map((e) => e.textContent);
const jump = (c, letter) => { c.click('[data-action="letters"]'); c.click(`#popover [data-letter="${letter}"]`); };
async function type(c, text) {
  const el = c.$("#libFilter");
  el.focus();
  el.value = text;
  el.dispatchEvent(new c.window.Event("input", { bubbles: true }));
}

test("A–Z jumps to a letter; scrolling up adds what comes before it, scrolling on what follows", async (t) => {
  const c = await open(t);
  assert.equal(titles(c)[0], "Album 0000");
  c.click('[data-action="letters"]');
  assert.equal(c.$$("#popover [data-letter]").length, 27);
  c.click('#popover [data-letter="M"]');
  assert.equal(c.$("#popover").hidden, true);
  await c.until(() => titles(c)[0] === "Mlbum 0600");
  assert.equal(c.text(".page-sub"), "1,300 albums");
  await c.run("loadFavourites(cur(), false)");
  assert.equal(titles(c).length, 200);
  assert.equal(titles(c).at(-1), "Plbum 0799");
  c.run("loadEarlier(cur())"); // as the list nears its start
  await c.until(() => titles(c).length === 300);
  assert.equal(titles(c)[0], "Klbum 0500");
  // Cards still open and play the right album after rows were put in front
  c.click(c.$$(".grid [data-fav-play]")[100]);
  await c.until(() => env.deep.calls.some((x) => x.tool === "roon_play"));
  assert.equal(env.deep.calls.find((x) => x.tool === "roon_play").args.key, "600");
});

test("loading what's before a letter stops at the start of the list without repeating rows", async (t) => {
  const c = await open(t);
  jump(c, "B");
  await c.until(() => titles(c)[0] === "Blbum 0050");
  c.run("loadEarlier(cur())"); // as the list nears its start
  await c.until(() => titles(c)[0] === "Album 0000");
  assert.equal(titles(c).length, 200);
  assert.equal(new Set(titles(c)).size, 200);
  assert.equal(c.$("#fEarlier"), null, "no marker at the start");
});

test("after A–Z the list scrolls back by itself: a marker before the letter's rows loads the ones before it, keeping what's on screen still", async (t) => {
  // A stand-in IntersectionObserver that can say a marker is near
  const watchers = [];
  const c = await open(t);
  c.window.IntersectionObserver = class {
    constructor(cb, o) { Object.assign(this, { cb, o, targets: new Set() }); watchers.push(this); }
    observe(el) { this.targets.add(el); }
    unobserve(el) { this.targets.delete(el); }
    disconnect() { this.targets.clear(); }
  };
  const near = (sel) => { const el = c.$(sel); for (const w of watchers) if (w.targets.has(el)) w.cb([{ target: el, isIntersecting: true }]); };
  assert.equal(c.$("#fEarlier"), null, "from the start: nothing before it");
  assert.equal(c.$('[data-action="fav-earlier"]'), null, "no button");
  jump(c, "M");
  await c.until(() => titles(c)[0] === "Mlbum 0600");
  const marker = c.$("#fEarlier");
  assert.ok(marker, "a marker before the letter's rows");
  assert.equal(marker.nextElementSibling.className, "grid");
  const w = watchers.find((x) => x.targets.has(marker));
  assert.equal(w.o.root, c.$("#view"));
  assert.equal(w.o.rootMargin, "2000px", "as far ahead as loading more at the end");
  assert.equal(c.$$(".more-btn").length, 0);
  // What's on screen stays still: the same distance from the end of the list
  let top = 0;
  const height = () => 5000 + c.$$(".grid .card").length * 40; // 40 px a row
  Object.defineProperty(c.$("#view"), "scrollTop", { get: () => top, set: (v) => { top = v; }, configurable: true });
  Object.defineProperty(c.$("#view"), "scrollHeight", { get: height, configurable: true });
  top = 400;
  near("#fEarlier");
  await c.until(() => titles(c)[0] === "Klbum 0500");
  assert.equal(height(), 13000);
  assert.equal(height() - top, 9000 - 400);
  // Asked while more is loading at the end: it waits, then loads
  const ending = c.run("cur().loading = true, cur().start");
  near("#fEarlier");
  assert.equal(c.run("cur().start"), ending, "not yet");
  c.run("cur().loading = false");
  await c.run("loadFavourites(cur(), false)");
  await c.until(() => titles(c)[0] === "Ilbum 0400");
  assert.ok(titles(c).length >= 400, "both: 100 more before, and more after");
  // Back at the start of the list: no marker, nothing more to watch
  while (c.run("cur().start") > 0) { const s = c.run("cur().start"); near("#fEarlier"); await c.until(() => c.run("cur().start") < s); }
  await c.until(() => titles(c)[0] === "Album 0000");
  assert.equal(c.$("#fEarlier"), null);
  assert.equal(new Set(titles(c)).size, titles(c).length, "no row twice");
});

test("the covers before a letter get a grid of their own, so the letter's start a row; the cover at the top of the screen stays exactly there", async (t) => {
  const c = await open(t);
  jump(c, "M");
  await c.until(() => titles(c)[0] === "Mlbum 0600");
  assert.equal(c.$$(".grid").length, 1);
  // A page of covers 40 px apart, scrolled `top` px (jsdom lays nothing out)
  let top = 0;
  Object.defineProperty(c.$("#view"), "scrollTop", { get: () => top, set: (x) => { top = x; }, configurable: true });
  const proto = c.window.HTMLElement.prototype, rect = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function () {
    if (this.id === "view") return { top: 0, bottom: 800, left: 0, right: 1000, height: 800, width: 1000 };
    const k = c.$$(".grid > .card").indexOf(this), y = k * 40 - top;
    return k < 0 ? rect.call(this) : { top: y, bottom: y + 40, left: 0, right: 160, height: 40, width: 160 };
  };
  t.after(() => { proto.getBoundingClientRect = rect; });
  top = 410; // Mlbum 0610 first on screen, 10 px of it scrolled away
  await c.run("loadEarlier(cur())");
  assert.deepEqual(c.$$(".grid").map((g) => g.className), ["grid before", "grid"]);
  assert.equal(c.$(".grid.before .card-title").textContent, "Klbum 0500");
  assert.equal(c.$(".grid:not(.before) .card-title").textContent, "Mlbum 0600", "the letter's covers start a grid, and so a row");
  assert.equal(top, 4410, "Mlbum 0610 still first, still 10 px of it scrolled away");
  await c.run("loadEarlier(cur())");
  assert.equal(c.$$(".grid.before .card").length, 200, "one grid before, growing at its start");
  assert.equal(top, 8410);
  // More at the end goes on the letter's grid; a new sort is one grid again
  await c.run("loadFavourites(cur(), false)");
  assert.equal(c.$$(".grid:not(.before) .card").length, 200);
  c.click('[data-fav-sort="artist"]');
  await c.until(() => c.run("cur().items && cur().start === 0"));
  assert.equal(c.run("cur().jumped"), null);
  assert.equal(c.$$(".grid").length, 1);
});

test("a letter in the middle of one of Deep Roon's blocks of 100 still comes first, and every row after it can be reached", async (t) => {
  const c = await open(t);
  jump(c, "L"); // row 550
  await c.until(() => titles(c)[0] === "Llbum 0550");
  while (c.$("#fSentinel")) {
    const had = titles(c).length;
    await c.run("loadFavourites(cur(), false)");
    assert.ok(titles(c).length > had);
  }
  assert.deepEqual(titles(c), many.slice(550).map((x) => x.title), "each once, in order, to the end");
});

// Give the page sizes: `head` px of title and filter box, then the sort bar
function layOut(c, head) {
  const view = c.$("#view"), H = c.window.HTMLElement.prototype;
  let top = 0;
  Object.defineProperty(view, "scrollTop", { configurable: true, get: () => top, set: (v) => { top = Math.max(0, v); } });
  H.getBoundingClientRect = function () {
    const at = this === view ? 50 : this.matches(".fsortbar, .fhead") ? 50 + Math.max(0, head - top) : 0; // (the bar stays at the top once it gets there)
    return { top: at, bottom: at, left: 0, right: 0, width: 0, height: 0 };
  };
  return view;
}
test("the letter is scrolled to the top of the page, under the sort bar, wherever you were", async (t) => {
  const c = await open(t);
  const view = layOut(c, 300);
  view.scrollTop = 4000;
  jump(c, "M");
  await c.until(() => titles(c)[0] === "Mlbum 0600" && view.scrollTop === 300);
  view.scrollTop = 0; // and from the top, where the title and filter box would fill a phone's screen
  jump(c, "T");
  await c.until(() => titles(c)[0] === "Tlbum 0950" && view.scrollTop === 300);
});

// A list as a browser lays it out: a card that has been drawn (or is told to be) has its own height,
// 210 px or 230 with a long name; any other is guessed at 240. One card to a row, 200 px below the top.
function layOutCards(c) {
  const view = c.$("#view"), H = c.window.HTMLElement.prototype, drawn = new WeakSet();
  let top = 0;
  Object.defineProperty(view, "scrollTop", { configurable: true, get: () => top, set: (v) => { top = Math.max(0, v); } });
  const high = (el, i) => (drawn.has(el) || el.style.contentVisibility === "visible" ? (i % 3 ? 210 : 230) : 240);
  H.getBoundingClientRect = function () {
    const box = (y, height) => ({ top: y, bottom: y + height, left: 0, right: 0, width: 0, height });
    if (this === view) return box(50, 700);
    if (!this.matches(".fgrid .grid > *")) return box(0, 0);
    const all = [...this.parentNode.children], i = all.indexOf(this);
    return box(all.slice(0, i).reduce((y, el, k) => y + high(el, k), 250 - top), high(this, i));
  };
  return { view, draw: () => c.$$(".fgrid .grid > *").forEach((el) => drawn.add(el)) };
}
test("Back from a page opened deep in a long list returns to the same album, at the same place on the screen", async (t) => {
  const c = await open(t);
  await c.run("loadFavourites(cur(), false)");
  const { view, draw } = layOutCards(c);
  const card = (title) => c.$$(".grid .card").find((el) => el.querySelector(".card-title").textContent === title);
  const at = (title) => card(title).getBoundingClientRect().top;
  for (const [title, off] of [["Clbum 0120", 130], ["Dlbum 0151", -40]]) { // whole, and partly above the screen
    draw(); // scrolled through
    view.scrollTop += at(title) - 50 - off;
    assert.equal(at(title), 50 + off);
    c.run("openNarrowed({ decade: 2000 }); 0");
    await c.until(() => c.text(".page-title") !== "Albums" && c.$(".grid .card"));
    c.window.history.back();
    await c.until(() => c.text(".page-title") === "Albums" && card(title));
    assert.equal(at(title), 50 + off, title);
    // What the browser draws next, around the screen, is at its real height already: nothing moves
    const cards = c.$$(".grid .card"), n = cards.indexOf(card(title));
    assert.ok(cards.slice(n - 5, n + 8).every((el) => el.style.contentVisibility === "visible"));
    assert.notEqual(cards[0].style.contentVisibility, "visible", "the rest waits, as before");
  }
});

test("if the letter's rows can't be read, the list stays as it was", async (t) => {
  const c = await open(t, "albums", { routes: { "/api/favourites/jump": () => ({ offset: 1250, total: 1300 }) } });
  stubDeep(env.deep, { ...bigTools(), roon_library: (a) => { if (a.offset >= 1200) throw new Error("Roon is busy"); return bigTools().roon_library(a); } });
  jump(c, "Z");
  await c.until(() => /Roon is busy/.test(c.text("#toast")));
  assert.equal(titles(c)[0], "Album 0000");
  assert.deepEqual([c.run("cur().start"), c.run("cur().kind")], [0, "favs"], "not swapped for Roon's plain list");
});

test("two letters picked in a row: the last one counts, though the first answers later", async (t) => {
  const c = await open(t, "albums", { routes: { "/api/favourites/jump": async ({ query }) => {
    if (query.letter === "D") await new Promise((r) => setTimeout(r, 150));
    return { offset: query.letter === "D" ? 150 : 600, total: 1300 };
  } } });
  jump(c, "D");
  jump(c, "M");
  await c.until(() => titles(c)[0] === "Mlbum 0600");
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(titles(c)[0], "Mlbum 0600");
  assert.equal(c.document.body.classList.contains("busy"), false);
});

test("at the end of the list there's nothing more to load", async (t) => {
  const c = await open(t);
  jump(c, "Z");
  await c.until(() => titles(c)[0] === "Zlbum 1250");
  assert.equal(titles(c).length, 50);
  assert.equal(c.$("#fSentinel"), null);
});

test("another sort starts at the top again; A–Z shows only for a long list sorted by name", async (t) => {
  const c = await open(t);
  jump(c, "M");
  await c.until(() => titles(c)[0] === "Mlbum 0600");
  c.click('[data-fav-sort="released"]');
  await c.until(() => c.text(".fsort.on") === "Year▲" && titles(c).length);
  assert.equal(c.run("cur().start"), 0);
  assert.equal(c.$('[data-action="letters"]'), null, "letters mean nothing in order of year");
  c.click('[data-fav-sort="artist"]');
  await c.until(() => c.$('[data-action="letters"]'));
  const d = await open(t, "artists");
  assert.equal(d.$('[data-action="letters"]'), null, "three artists need no letters");
});

test("a jump that fails says so and leaves the list as it was", async (t) => {
  const c = await open(t, "albums", { routes: { "/api/favourites/jump": () => ({ __status: 503, body: { error: "Deep Roon isn’t running" } }) } });
  jump(c, "M");
  await c.until(() => c.text("#toast") === "Deep Roon isn’t running");
  assert.equal(titles(c)[0], "Album 0000");
  assert.equal(c.document.body.classList.contains("busy"), false);
});

test("the filter box keeps only matching rows, and typing goes on undisturbed while they come in", async (t) => {
  const c = await open(t);
  const box = c.$("#libFilter");
  assert.equal(box.placeholder, "Filter albums");
  type(c, "qlb");
  await c.until(() => c.text(".page-sub") === "50 albums matching “qlb”");
  assert.equal(titles(c)[0], "Qlbum 0800");
  assert.equal(c.$("#libFilter"), box, "the same box, never redrawn");
  assert.equal(c.document.activeElement, box);
  type(c, "nothing like it");
  await c.until(() => /Nothing matches “nothing like it”/.test(c.text(".empty")));
  type(c, "");
  await c.until(() => c.text(".page-sub") === "1,300 albums");
});

test("only the last thing typed counts, even when an earlier answer comes in later", async (t) => {
  let slow;
  const rows = (title) => ({ kind: "albums", total: 1, offset: 0, rows: [{ key: "1", title, artist: "A" }] });
  const c = await open(t, "albums", { routes: { "GET /api/favourites": ({ query }) => query.q === "slow" ? new Promise((r) => { slow = () => r(rows("Slow")); }) : rows(query.q || "All") } });
  type(c, "slow");
  await c.until(() => slow);
  type(c, "fast");
  await c.until(() => titles(c)[0] === "fast");
  slow();
  await c.run("new Promise((r) => setTimeout(r, 30))");
  assert.equal(titles(c)[0], "fast");
  assert.equal(c.document.body.classList.contains("busy"), false);
});

test("a filter keeps to the favourites when the heart is on, and to the sort", async (t) => {
  const c = await open(t, "albums", { storage: { "roonweb.fav.albums": "on", "roonweb.sort.albums": '{"by":"title","asc":false}' } });
  type(c, "lbum 12");
  await c.until(() => /matching/.test(c.text(".page-sub")));
  assert.equal(titles(c)[0], "Zlbum 1299");
  const args = env.deep.calls.filter((x) => x.tool === "roon_library" && x.args.text).at(0).args;
  assert.deepEqual(args, { favorites: true, text: "lbum 12", sort: "title", ascending: false, limit: 100, offset: 0 });
  assert.match(c.text(".page-sub"), /favourite albums matching “lbum 12”/);
});

test("Recently added and Most played start with the newest and the most played; a second click reverses", async (t) => {
  const c = await open(t);
  assert.deepEqual(c.$$(".fsortbar .fsort").map((b) => b.textContent), ["Album▲", "Artist", "Year", "Recently added", "Most played"]);
  c.click('[data-fav-sort="added"]');
  await c.until(() => c.text(".fsort.on") === "Recently added▼" && titles(c).length);
  const last = () => env.deep.calls.filter((x) => x.tool === "roon_library" && x.args.offset === 0).at(-1).args;
  assert.deepEqual([last().sort, last().ascending], ["added", false]);
  c.click('[data-fav-sort="added"]');
  await c.until(() => c.text(".fsort.on") === "Recently added▲" && last().ascending === true);
  c.click('[data-fav-sort="most_played"]');
  await c.until(() => c.text(".fsort.on") === "Most played▼" && last().sort === "most_played");
});

test("chosen in Settings, Recently added starts with the newest too", async (t) => {
  const c = await open(t);
  c.run('choiceById("sort-albums").set("added")');
  assert.deepEqual(JSON.parse(c.window.localStorage.getItem("roonweb.sort.albums")), { by: "added", asc: false });
  c.run('choiceById("sort-albums").set("artist")');
  assert.equal(c.run('libSort("albums").by'), "artist");
});

test("what's typed in the filter can't put markup on the page", async (t) => {
  const c = await open(t);
  type(c, "<b id=evil>x</b>");
  await c.until(() => /Nothing matches/.test(c.text(".empty") || ""));
  assert.equal(c.$("#evil"), null);
});
