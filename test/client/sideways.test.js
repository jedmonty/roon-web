"use strict";
// Albums, Artists and Composers scrolling across instead of down (public/js/sideways.js): the
// choice, the strip, the image wall turned a quarter, and loading, places and keys along the strip.
// jsdom lays nothing out: sizes and places are given where a test needs them (c.place).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer, stubDeep } = require("../helpers/server");
const { block, libraryTools } = require("../helpers/library");

// 400 invented albums, and 30 artists
const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const albums = Array.from({ length: 400 }, (_, i) => ({ key: String(i), title: `${L[Math.floor(i / 16)]}lbum ${String(i).padStart(4, "0")}`, artist: `Artist ${i % 7}`, year: 1960 + (i % 50), image: `c${i}` }));
const artists = Array.from({ length: 30 }, (_, i) => ({ key: `a${i}`, name: `Person ${String(i).padStart(2, "0")}`, albums_in_library: 3, image: `p${i}` }));
const tools = () => {
  const t = libraryTools(), by = (rows, name) => (a) => block(rows.filter((x) => !a.text || x[name].toLowerCase().includes(a.text.toLowerCase())).sort((x, y) => (x[name] < y[name] ? -1 : 1) * (a.ascending ? 1 : -1)), a);
  return { ...t, roon_library: by(albums, "title"), roon_artists: by(artists, "name") };
};
let env;
test.before(async () => { env = await startServer({ zones: [makeZone()], deep: tools() }); });
test.after(stopServer);
test.beforeEach(() => stubDeep(env.deep, tools()));

const boot = async (t, o = {}) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], ...o });
  t.after(c.close);
  return c;
};
const open = async (c, id) => {
  c.click(`[data-action="nav"][data-id="${id}"]`);
  await c.until(() => c.run("wallId(cur())") === id && c.run("!!cur().items") && c.$(".wt, .card"));
};
// Give an element a scroll position that can be set, and room to scroll (jsdom has neither).
const scrollable = (el, { width = 1000, height = 500, content = 20000 } = {}) => {
  let left = 0;
  Object.defineProperty(el, "scrollLeft", { get: () => left, set: (v) => { left = Math.max(0, Math.min(content - width, v)); }, configurable: true });
  for (const [k, v] of Object.entries({ clientWidth: width, clientHeight: height, scrollWidth: content, offsetHeight: height + 16 })) Object.defineProperty(el, k, { value: v, configurable: true });
  return el;
};

/* ---------- the choice ---------- */

test("the button beside the title scrolls Albums across: one strip of covers, the end marker in it; remembered", async (t) => {
  const c = await boot(t);
  await open(c, "albums");
  const btn = () => c.$(".title-row .sideways-toggle");
  assert.equal(btn().getAttribute("aria-pressed"), "false");
  assert.equal(c.$(".hstrip"), null, "down, until you choose");
  assert.deepEqual(c.$$(".title-btns > button").map((b) => b.dataset.action), ["fav-toggle", "wall-toggle", "plays-mosaic", "sideways-toggle"]);
  c.click(".sideways-toggle");
  assert.equal(btn().getAttribute("aria-pressed"), "true");
  assert.equal(btn().getAttribute("aria-label"), "Scrolls horizontally; scroll vertically instead");
  assert.equal(c.document.activeElement, btn(), "the keyboard's place is kept");
  assert.equal(c.window.localStorage.getItem("roonweb.sideways.albums"), "on");
  const strip = c.$(".fgrid > .hstrip");
  assert.ok(strip, "the list is a strip under the sort bar");
  assert.ok(c.$(".fgrid > .fsortbar"), "…which stays above it");
  assert.deepEqual([...strip.children].map((e) => e.className), ["grid", "sentinel", "spinner"], "the marker for more is at its end");
  assert.equal(c.$$(".fav-body > .sentinel").length, 0, "…not below it");
  assert.equal(strip.querySelectorAll(".card").length, 100);
  assert.equal(c.text(".fsort.on"), "Album▲", "sorting stays");
  // More comes in at the end of the strip
  await c.run("loadFavourites(cur(), false)");
  assert.equal(c.$$(".hstrip .grid > .card").length, 200);
  // …and back, also for the next visit
  await open(c, "albums");
  assert.ok(c.$(".hstrip"), "remembered");
  c.click(".sideways-toggle");
  assert.equal(c.$(".hstrip"), null);
  assert.ok(c.$(".fgrid > .grid"));
  assert.equal(c.window.localStorage.getItem("roonweb.sideways.albums"), "off");
});

test("each page has its own; Tracks has none; Settings has it with the others of each list", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sideways.artists": "on" } });
  await open(c, "artists");
  assert.ok(c.$(".hstrip .card.round"), "Artists across");
  await open(c, "albums");
  assert.equal(c.$(".hstrip"), null, "Albums still down");
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.run("cur().favKind") === "tracks" && c.$(".frow"));
  assert.equal(c.$(".sideways-toggle"), null);
  assert.equal(c.$(".hstrip"), null);
  c.click("#settingsBtn");
  await c.until(() => c.$(".set-row"));
  for (const id of ["albums", "artists", "composers"]) {
    const on = c.$(`input[data-choice="sideways-${id}"]:checked`);
    assert.equal(on.value, id === "artists" ? "on" : "off", id);
  }
  assert.deepEqual(c.$$('input[data-choice="sideways-albums"]').map((x) => x.closest("label").textContent.trim()), ["Vertical", "Horizontal"]);
  const across = c.$('input[data-choice="sideways-albums"][value="on"]');
  across.checked = true;
  across.dispatchEvent(new c.window.Event("change", { bubbles: true }));
  assert.equal(c.window.localStorage.getItem("roonweb.sideways.albums"), "on");
  assert.equal(c.run("Sideways.on.albums"), true);
});

test("rows of covers: as many as fit the strip's height, at least two and at most eight", async (t) => {
  const c = await boot(t);
  const rows = (h, w) => c.run(`stripRows(${h}, ${w})`);
  assert.deepEqual([rows(500, 1600), rows(780, 1600), rows(1300, 2560), rows(353, 375), rows(120, 1600), rows(5000, 1600)], [2, 3, 5, 2, 2, 8]);
  const page = await (async () => { await open(c, "albums"); c.click(".sideways-toggle"); return c.$(".hstrip"); })();
  scrollable(page, { height: 760 });
  page.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 776, width: 1000, height: 776.4 });
  Object.defineProperty(c.$("#view"), "clientWidth", { value: 1600, configurable: true }); // a computer's window
  c.run("fitStrip()");
  assert.equal(page.style.getPropertyValue("--rows"), "3");
  assert.equal(page.style.getPropertyValue("--h"), "760.4px", "its height without the scroll bar, not rounded");
});

/* ---------- moving along it ---------- */

test("a mouse wheel over the strip moves it across, until its end; a touchpad's sideways swipe is left alone", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sideways.albums": "on" } });
  await open(c, "albums");
  const strip = scrollable(c.$(".hstrip"));
  const wheel = (o) => { const e = new c.window.WheelEvent("wheel", { bubbles: true, cancelable: true, ...o }); c.$(".hstrip .card button").dispatchEvent(e); return e.defaultPrevented; };
  assert.equal(wheel({ deltaY: 120 }), true);
  assert.equal(strip.scrollLeft, 120);
  assert.equal(wheel({ deltaY: 3, deltaMode: 1 }), true, "in lines");
  assert.equal(strip.scrollLeft, 240);
  assert.equal(wheel({ deltaY: -1000 }), true);
  assert.equal(strip.scrollLeft, 0);
  assert.equal(wheel({ deltaY: -100 }), false, "at the start: the page may go up instead");
  assert.equal(wheel({ deltaX: 80, deltaY: 10 }), false, "sideways already");
  assert.equal(wheel({ deltaY: 100, ctrlKey: true }), false, "zooming");
  strip.scrollLeft = 19000;
  assert.equal(wheel({ deltaY: 100 }), false, "at the end");
});

test("Page Up / Page Down, Home and End move the strip; not while typing in the filter box", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sideways.albums": "on" } });
  await open(c, "albums");
  const strip = scrollable(c.$(".hstrip"));
  const key = (k, el = c.$(".hstrip .card button")) => el.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  key("PageDown");
  assert.equal(strip.scrollLeft, 900);
  key("PageDown"); key("PageUp");
  assert.equal(strip.scrollLeft, 900);
  key("End");
  assert.equal(strip.scrollLeft, 19000);
  key("Home");
  assert.equal(strip.scrollLeft, 0);
  key("PageDown", c.$("#libFilter"));
  assert.equal(strip.scrollLeft, 0, "the filter box keeps its keys");
});

test("the strip is what loading more and windowing watch, and they look sideways", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sideways.albums": "on" } });
  const made = [];
  c.window.IntersectionObserver = class { constructor(cb, o) { made.push(o); } observe() {} unobserve() {} disconnect() {} };
  await open(c, "albums");
  c.run("renderFavourites(cur())");
  const strip = c.$(".hstrip");
  const pagerOne = made.filter((o) => o.rootMargin === "2000px").pop();
  assert.equal(pagerOne.root, strip, "the end marker is watched in the strip");
  // Windowing starts at 300 covers
  await c.run("loadFavourites(cur(), false)");
  await c.run("loadFavourites(cur(), false)");
  const windowOne = made.filter((o) => o.rootMargin === "0px 3000px").pop();
  assert.ok(windowOne, "covers far to the left or right are put away");
  assert.equal(windowOne.root, c.$(".hstrip"));
  // The pager goes straight on when the marker is still near the strip's right end
  const s = c.$("#fSentinel");
  c.place(c.$(".hstrip"), { left: 200, top: 300, width: 1000, height: 500 });
  c.place(s, { left: 2500, top: 300, width: 1, height: 1 });
  const n = c.run("cur().items.length");
  c.run("pager.added(cur(), '#fSentinel', () => loadFavourites(cur(), false), true)");
  await c.until(() => c.run("cur().items.length") > n);
});

test("a cover far along is put away as a same-width placeholder in a wall's strip", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sideways.albums": "on", "roonweb.wall.albums": "on" } });
  await open(c, "albums");
  const b = c.$(".wblock");
  assert.match(b.getAttribute("style"), /^width:calc\(\d+ \* \(var\(--sq\) \+ var\(--g\)\) - var\(--g\)\)$/);
  c.run("windowing.observer = { observe() {}, unobserve() {} }");
  c.run(`windowing.deflate(document.querySelector(".wblock"), 520)`);
  const ph = c.$(".wall > .wph");
  assert.equal(ph.style.width, b.style.width);
  assert.equal(ph.style.height, "", "its height is the strip's");
});

/* ---------- the image wall, turned ---------- */

test("the wall across: the same blocks with rows and columns swapped, read from the top down, side by side", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  await open(c, "albums");
  const down = JSON.parse(c.run("JSON.stringify(cur().wall.blocks[0].tiles.slice(0, 12))"));
  assert.equal(c.run("cur().wall.across"), false);
  c.click(".sideways-toggle");
  assert.ok(c.$(".hstrip > .wall"), "the wall is the strip's");
  assert.equal(c.run("cur().wall.across"), true, "laid out again, for the strip");
  const tiles = JSON.parse(c.run("JSON.stringify(cur().wall.blocks[0].tiles.slice(0, 12))"));
  const shown = c.$$(".wblock")[0].querySelectorAll(".wt, .wl");
  tiles.forEach((x, i) => assert.equal(shown[i].style.gridArea, `${x.c + 1} / ${x.r + 1} / span ${x.w} / span ${x.h}`, `tile ${i}: a row of the layout is a column here`));
  assert.ok(down.length && tiles.length);
  // Back down: as before
  c.click(".sideways-toggle");
  assert.equal(c.run("cur().wall.across"), false);
  const first = c.$(".wblock").querySelectorAll(".wt, .wl")[0], x = JSON.parse(c.run("JSON.stringify(cur().wall.blocks[0].tiles[0])"));
  assert.equal(first.style.gridArea, `${x.r + 1} / ${x.c + 1} / span ${x.h} / span ${x.w}`);
});

test("the wall's squares across are worked out from the strip's height, without its scroll bar", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on", "roonweb.sideways.albums": "on" } });
  await open(c, "albums");
  const strip = scrollable(c.$(".hstrip"), { height: 600 });
  strip.getBoundingClientRect = () => ({ left: 0, top: 100, right: 1000, bottom: 716.5, width: 1000, height: 616.5 });
  c.run("cur().wall = null; drawWall(cur())");
  assert.equal(c.run("cur().wall.width"), 600.5);
  assert.equal(c.run("cur().wall.cols"), c.run("wallColumns(600.5, 1000, 8, 0)"));
  assert.equal(strip.style.getPropertyValue("--h"), "600.5px");
});

/* ---------- places ---------- */

test("Back's place along the strip: the cover first in view, and how far it was from the strip's start", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sideways.albums": "on" } });
  await open(c, "albums");
  const strip = scrollable(c.$(".hstrip"));
  c.place(strip, { left: 200, top: 300, width: 1000, height: 500 });
  const cards = c.$$(".hstrip .grid > .card"), at = (k) => 200 + Math.floor(k / 2) * 180 - strip.scrollLeft; // two rows, 180 px a column
  cards.forEach((el, k) => { el.getBoundingClientRect = () => ({ left: at(k), right: at(k) + 160, top: 300, bottom: 540, width: 160, height: 240 }); });
  strip.scrollLeft = 1850; // column 10 starts 50 px before the strip's start, and is still in view
  c.run("keepPlace(cur())");
  assert.equal(c.run("cur().side"), 1850);
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(cur().place)")), { n: 20, top: -50 });
  strip.scrollLeft = 0;
  c.run("returnToPlace(cur())");
  assert.equal(strip.scrollLeft, 1850);
  // From down to across: the same cover first
  c.run("cur().side = 0; cur().place = { n: 31, top: 0 }; returnToPlace(cur())");
  assert.equal(strip.scrollLeft, 15 * 180, "its column at the start");
});

test("A–Z starts the strip at the letter; what's before it comes in to the left, keeping what's in view where it was", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sideways.albums": "on" } });
  await open(c, "albums");
  c.click('[data-action="letters"]');
  c.click('#popover [data-letter="M"]');
  await c.until(() => c.run("cur().start") > 0 && c.$(".hstrip #fEarlier"));
  assert.deepEqual([...c.$(".hstrip").children].map((e) => e.id || e.className).slice(0, 2), ["fEarlier", "grid"], "the marker for what's before it at the strip's start");
  assert.equal(c.$(".hstrip .card-title").textContent, "Mlbum 0192");
  // As the strip nears its start: what was in view stays put, the earlier ones come in to the left of it
  const strip = scrollable(c.$(".hstrip"), { content: 9000 });
  strip.scrollLeft = 500;
  const start = c.run("cur().start");
  const later = c.window.HTMLElement.prototype;
  Object.defineProperty(later, "scrollWidth", { get() { return this.classList.contains("hstrip") ? (c.run("cur().items.length") / 2) * 180 : 0; }, configurable: true });
  t.after(() => delete later.scrollWidth);
  let left = 0;
  Object.defineProperty(later, "scrollLeft", { get() { return this.classList.contains("hstrip") ? left : 0; }, set(v) { if (this.classList.contains("hstrip")) left = v; }, configurable: true });
  t.after(() => delete later.scrollLeft);
  left = 500;
  const before = 100 / 2 * 180 - 500;
  c.run("loadEarlier(cur())");
  await c.until(() => c.run("cur().start") < start);
  assert.equal(c.$(".hstrip").scrollWidth - left, before, "the same distance from the end");
});

/* ---------- Composers: Roon's own list ---------- */

const composers = Array.from({ length: 40 }, (_, i) => ({ title: `Composer ${String(i).padStart(2, "0")}`, subtitle: "2 Compositions", hint: "list", item_key: `k${i}`, image_key: `i${i}` }));
const composersRoutes = (items = composers) => ({ "/api/browse": () => ({ action: "list", list: { title: "Composers", count: items.length, level: 0 }, items }) });

test("Composers across: Roon's list is the strip, below its filter box; with the wall too", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sideways.composers": "on" }, routes: composersRoutes() });
  await open(c, "composers");
  assert.ok(c.$("#listBody.hstrip > .grid .card.round"));
  assert.ok(c.$(".list-wrap > .toolbar #filterInput"), "the filter box stays above");
  assert.equal(c.$(".sideways-toggle").getAttribute("aria-pressed"), "true");
  c.click(".wall-toggle");
  assert.ok(c.$("#listBody.hstrip > .wall .wt"));
  c.click(".sideways-toggle");
  assert.equal(c.$(".hstrip"), null);
  assert.ok(c.$("#listBody > .wall"), "down again");
  // Nothing matching: no strip for the message
  c.click(".sideways-toggle");
  c.run(`cur().filter = "nobody"; renderListBody(cur())`);
  assert.equal(c.$(".hstrip"), null);
  assert.match(c.text("#listBody"), /Nothing matches/);
});

test("a list of more than one section stays down: a strip is one list", async (t) => {
  const items = [{ title: "Baroque", hint: "header" }, ...composers.slice(0, 5), { title: "Romantic", hint: "header" }, ...composers.slice(5, 10)];
  const c = await boot(t, { storage: { "roonweb.sideways.composers": "on" }, routes: composersRoutes(items) });
  await open(c, "composers");
  assert.equal(c.$(".hstrip"), null);
  assert.equal(c.$$("#listBody > .section-title").length, 2);
});
