"use strict";
// The image wall: Albums, Artists and Composers as a mosaic of pictures,
// in the list's order (public/js/wall.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer, stubDeep } = require("../helpers/server");
const { block, libraryTools } = require("../helpers/library");

// 1,300 invented albums, 50 for each letter; every tenth has no cover. And 30 artists, 3 without a photo.
const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const albums = Array.from({ length: 1300 }, (_, i) => ({ key: String(i), title: `${L[Math.floor(i / 50)]}lbum ${String(i).padStart(4, "0")}`, artist: `Artist ${i % 7}`, year: 2000, ...(i % 10 === 9 ? {} : { image: `c${i}` }) }));
const artists = Array.from({ length: 30 }, (_, i) => ({ key: `a${i}`, name: `Person ${String(i).padStart(2, "0")}`, albums_in_library: 30 - i, ...(i % 10 === 4 ? {} : { image: `p${i}` }) }));
const tools = () => {
  const t = libraryTools(), by = (rows, name) => (a) => block(rows.filter((x) => !a.text || x[name].toLowerCase().includes(a.text.toLowerCase())).sort((x, y) => (x[name] < y[name] ? -1 : 1) * (a.ascending ? 1 : -1)), a);
  return { ...t, roon_library: by(albums, "title"), roon_artists: by(artists, "name") };
};
let env;
test.before(async () => { env = await startServer({ zones: [makeZone()], deep: tools() }); });
test.after(stopServer);
test.beforeEach(() => stubDeep(env.deep, tools()));

const composers = Array.from({ length: 40 }, (_, i) => ({ title: `Composer ${String(i).padStart(2, "0")}`, subtitle: "2 Compositions", hint: "list", item_key: `k${i}`, ...(i % 2 ? { image_key: `i${i}` } : i % 4 ? { image_src: `/api/dimage/d${i}` } : {}) }));
const boot = async (t, o = {}) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], ...o });
  t.after(c.close);
  return c;
};
const open = async (c, id) => {
  c.click(`[data-action="nav"][data-id="${id}"]`);
  await c.until(() => c.run("wallId(cur())") === id && c.run("!!cur().items") && c.$(".wt, .card"));
};
const label = (e) => e.getAttribute("aria-label");
const names = (c) => c.$$(".wt").map((e) => e.querySelector(".wt-name b").textContent);
const shown = (from, to) => albums.slice(from, to).filter((x) => x.image).map((x) => x.title);

/* ---------- the mosaic ---------- */

test("whatever the number of pictures and squares across: all of them, in order, no overlaps, no holes but at the very end", async (t) => {
  const c = await boot(t);
  const lay = (n, cols, people, more = false) => JSON.parse(c.run(`JSON.stringify(wallBlocks(Array.from({ length: ${n} }, (_, i) => i * 2), ${cols}, ${people}, ${n * 31 + cols}, ${more}))`));
  for (const people of [false, true]) for (const cols of [3, 4, 5, 8, 11, 18]) for (const n of [1, 2, 3, 5, 9, 16, 31, 50, 77, 200, 431]) {
    const blocks = lay(n, cols, people), what = `${n} ${people ? "photos" : "covers"}, ${cols} across`;
    assert.deepEqual(blocks.flatMap((b) => b.tiles.map((x) => x.place)), Array.from({ length: n }, (_, i) => i * 2), `${what}: each once, in the list's order`);
    blocks.forEach((b, i) => {
      const seen = new Set();
      b.tiles.forEach((x, k) => {
        const before = b.tiles[k - 1];
        assert.ok(!before || before.r < x.r || (before.r === x.r && before.c < x.c), `${what}: left to right, then down`);
        for (let r = x.r; r < x.r + x.h; r++) for (let q = x.c; q < x.c + x.w; q++) { assert.ok(r < b.rows && q < cols && !seen.has(`${r},${q}`), `${what}: no overlaps`); seen.add(`${r},${q}`); }
        if (!people) assert.equal(x.w, x.h, "a cover is never cut off");
      });
      const empty = b.rows * cols - seen.size;
      if (i < blocks.length - 1 || n >= cols * 4) assert.ok(empty <= (i < blocks.length - 1 ? 0 : 1), `${what}: ${empty} empty in block ${i + 1} of ${blocks.length}`);
    });
    if (n >= 50) assert.ok(new Set(blocks.flatMap((b) => b.tiles.map((x) => `${x.w}x${x.h}`))).size >= 2, `${what}: different sizes`);
  }
  // With more to come, enough is kept back for a good last block
  const some = lay(100, 8, false, true).flatMap((b) => b.tiles).length;
  assert.ok(some > 40 && some <= 100 - 16, `${some} of 100`);
  assert.deepEqual(lay(4, 8, false, true), []);
});

test("the squares: about 150 px, smaller on a phone, larger on a very wide page or for a short list", async (t) => {
  const c = await boot(t);
  const cols = (...a) => c.run(`wallColumns(${a})`);
  assert.deepEqual([cols(343, 500, 4, 0), cols(700, 800, 8, 0), cols(1330, 600, 8, 0), cols(3160, 1100, 8, 0)], [3, 4, 8, 18]);
  const side = (n) => (w) => (w - (n - 1) * 8) / n;
  assert.ok(side(cols(1330, 600, 8, 6))(1330) > 200, "six pictures: larger ones");
  assert.ok(side(cols(1330, 600, 8, 1))(1330) < 330, "…within reason");
  assert.equal(cols(1330, 600, 8, 900), 8, "a long one: as usual");
});

/* ---------- on the pages ---------- */

test("the button beside the title turns Albums into a wall: covers only, in the list's order; a cover opens its album", async (t) => {
  const c = await boot(t);
  await open(c, "albums");
  const btn = () => c.$(".title-row .wall-toggle");
  assert.equal(btn().getAttribute("aria-pressed"), "false");
  assert.ok(c.$(".fgrid .card-title"), "with names until you choose");
  c.click(".wall-toggle");
  assert.equal(btn().getAttribute("aria-pressed"), "true");
  assert.equal(c.document.activeElement, btn(), "the keyboard's place is kept");
  assert.equal(c.$(".card"), null);
  assert.equal(c.text(".fsort.on"), "Album▲", "sorting stays");
  const got = names(c);
  assert.ok(got.length > 40);
  assert.deepEqual(got, shown(0, 100).slice(0, got.length));
  const first = c.$(".wt");
  assert.equal(label(first), "Album 0000 by Artist 0", "said by a screen reader");
  assert.deepEqual([...first.querySelector(".wt-name").children].map((e) => e.textContent), ["Album 0000", "Artist 0"], "shown when you point at it");
  assert.equal(first.hasAttribute("title"), false, "not in a second box beside it");
  assert.match(first.querySelector("img").getAttribute("srcset"), /\/api\/dimage\/c0\?w=256 256w.*w=1280 1280w/);
  c.click(c.$$(".wt")[10]); // the tenth has no cover: this is the next
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Album 0011"));
  // …and back to names
  await open(c, "albums");
  assert.ok(c.$(".wt"), "remembered");
  assert.equal(c.window.localStorage.getItem("roonweb.wall.albums"), "on");
  c.click(".wall-toggle");
  assert.ok(c.$(".card") && !c.$(".wall"));
  assert.equal(c.window.localStorage.getItem("roonweb.wall.albums"), "off");
});

test("each page remembers its own; Tracks has no wall, and an album list opened from Discover keeps its names", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  await open(c, "albums");
  assert.ok(c.$(".wt"));
  await open(c, "artists");
  assert.ok(c.$(".card") && !c.$(".wt"));
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.$(".frow"));
  assert.equal(c.$(".wall-toggle"), null);
  c.run("openNarrowed({ decade: 2000 }); 0");
  await c.until(() => c.$(".card"));
  assert.equal(c.$(".wall-toggle"), null);
});

test("more of the list is added at the end; the pictures there stay as they are", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  await open(c, "albums");
  const before = c.$$(".wblock");
  await c.run("loadFavourites(cur(), false)");
  const after = c.$$(".wblock");
  assert.ok(after.length > before.length && before.every((b, i) => after[i] === b));
  while (c.$("#fSentinel")) await c.run("loadFavourites(cur(), false)");
  const every = JSON.parse(c.run("JSON.stringify(cur().wall.blocks.flatMap((b) => b.tiles.map((t) => cur().items[t.place].title)))"));
  assert.deepEqual(every, shown(0, 1300), "to the end, each once");
  assert.equal(c.text(".wall-end"), "130 albums without a picture aren’t on the wall.");
});

test("A–Z and Show earlier: the letter comes first, and what's before it is added above without a hole", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  await open(c, "albums");
  c.click('[data-action="letters"]');
  c.click('#popover [data-letter="M"]');
  await c.until(() => names(c)[0] === "Mlbum 0600");
  const there = c.$$(".wt").map((e) => [label(e), e.style.gridArea].join());
  c.click('[data-action="fav-earlier"]');
  await c.until(() => names(c)[0] === "Klbum 0500");
  const now = c.$$(".wt").map((e) => [label(e), e.style.gridArea].join());
  assert.deepEqual(now.slice(-there.length), there, "the ones there keep their arrangement");
  assert.deepEqual(names(c).slice(0, -there.length), shown(500, 600));
  assert.ok(c.run("cur().wall.blocks.every((b) => !b.empty)"));
  c.click(c.$$(".wt").find((e) => label(e).startsWith("Mlbum 0600"))); // still opens the right one
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Mlbum 0600"));
});

test("another order or a filter makes another wall", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.artists": "on" } });
  await open(c, "artists");
  const people = (list) => list.filter((x) => x.image).map((x) => x.name);
  assert.deepEqual(names(c), people(artists));
  assert.equal(c.$(".wt-name").textContent, "Person 00", "a person: just the name");
  assert.equal(c.text(".wall-end"), "3 artists without a picture aren’t on the wall.");
  c.click('[data-fav-sort="name"]');
  await c.until(() => names(c)[0] === "Person 29");
  assert.deepEqual(names(c), people([...artists].reverse()));
  await c.run(`filterLibrary(cur(), "person 1")`);
  assert.deepEqual(names(c), people([...artists].reverse().filter((x) => /Person 1/.test(x.name))));
  assert.equal(c.text(".wall-end"), "1 artist without a picture isn’t on the wall.");
  c.click(".wt");
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Person 19"));
});

test("Composers too: Roon's own list, with its filter; a photo opens the composer, and Back gives the same wall", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.composers": "on" }, routes: {
    "/api/browse": ({ body: b }) => (b.item_key ? { action: "list", list: { title: composers.find((x) => x.item_key === b.item_key).title, level: 1, count: 1 }, items: [{ title: "Suite", hint: "list", item_key: "s" }] }
      : { action: "list", list: { title: "Composers", count: 40, level: 0 }, items: composers }),
    "/api/action": () => ({ list: { title: "Composers", count: 40, level: 0 }, items: composers.map((x) => ({ ...x, item_key: `new-${x.item_key}` })) }),
  } });
  await open(c, "composers");
  const pictured = composers.filter((x) => x.image_key || x.image_src).map((x) => x.title), places = () => c.$$(".wt").map((e) => [label(e), e.style.gridArea].join()), first = places();
  assert.deepEqual(names(c), pictured);
  assert.equal(c.text(".wall-end"), "10 composers without a picture aren’t on the wall.");
  assert.match(c.$(".wt img").getAttribute("src"), /^\/api\/image\/i1\?w=400$/, "Roon's picture");
  c.click(c.$$(".wt")[3]);
  await c.until(() => /Composer 05/.test(c.text(".page-title, .hero-title")));
  c.window.history.back();
  await c.until(() => c.$(".wt"));
  await c.until(() => c.run("cur().items[0].item_key") === "new-k0");
  assert.deepEqual(places(), first);
  c.run(`cur().filter = "composer 0"; renderListBody(cur())`);
  assert.deepEqual(names(c), pictured.filter((x) => /Composer 0/.test(x)));
});

test("Settings has the same choices", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.artists": "on" } });
  c.click("#settingsBtn");
  await c.until(() => c.$('[data-choice="wall-albums"]'));
  const on = () => ["albums", "artists", "composers"].map((id) => c.$(`[data-choice="wall-${id}"]:checked`).value);
  assert.deepEqual(on(), ["off", "on", "off"]);
  const el = c.$('[data-choice="wall-composers"][value="on"]');
  el.checked = true;
  el.dispatchEvent(new c.window.Event("change", { bubbles: true }));
  assert.deepEqual(on(), ["off", "on", "on"]);
  assert.equal(c.window.localStorage.getItem("roonweb.wall.composers"), "on");
});

/* ---------- your place on it ---------- */

// The simulated browser has no layout: a wall this wide, 300 px below the top of the page, under a bar of 50.
function layOut(c, width) {
  const view = c.$("#view"), H = c.window.HTMLElement.prototype, size = { width };
  let top = 0;
  Object.defineProperty(view, "scrollTop", { configurable: true, get: () => top, set: (v) => { top = Math.max(0, v); } });
  Object.defineProperty(H, "offsetHeight", { configurable: true, get() { return this.matches(".fsortbar") ? 50 : 0; } });
  H.getBoundingClientRect = function () {
    const wall = this.matches(".wall");
    return { top: wall ? 350 - top : 50, bottom: 0, left: 0, right: 0, width: wall ? size.width : 0, height: 0 };
  };
  return { view, size };
}
// Where a picture is on the screen, worked out from the blocks and tiles on the page
const atTop = (c, title) => {
  const w = c.run("({ step: cur().wall.side + cur().wall.gap })");
  let row = 0;
  for (const b of c.$$(".wblock")) {
    const t = [...b.children].find((x) => label(x).startsWith(title));
    if (t) return 300 - c.$("#view").scrollTop + (row + parseInt(t.style.gridArea, 10) - 1) * w.step;
    row += Math.max(...[...b.children].map((x) => { const [r, , h] = x.style.gridArea.match(/\d+/g).map(Number); return r - 1 + h; }));
  }
  return null;
};

test("Back returns to the same pictures at the same place; another width keeps the one at the top in view", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  const { view, size } = layOut(c, 1330);
  await open(c, "albums");
  for (let i = 0; i < 4; i++) await c.run("loadFavourites(cur(), false)");
  view.scrollTop = 4321;
  const title = c.run("cur().items[wallPlace(cur()).n].title"), at = atTop(c, title);
  assert.ok(at > -600 && at < 200, `${at}`);
  c.run("openNarrowed({ decade: 2000 }); 0");
  await c.until(() => c.$(".card"));
  c.window.history.back();
  await c.until(() => c.$(".wt"));
  assert.equal(Math.round(atTop(c, title)), Math.round(at));
  assert.equal(view.scrollTop, 4321);
  for (const [width, cols] of [[1200, 8], [700, 4], [2400, 15]]) {
    size.width = width;
    c.run("fitWall(cur())");
    assert.equal(c.run("cur().wall.cols"), cols);
    assert.equal(c.$(".wall").style.getPropertyValue("--n"), String(cols));
    const y = atTop(c, title);
    assert.ok(y > -600 && y < 200, `${width} wide: still there (${y})`);
  }
});

test("switching between names and wall keeps your place in the list", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  const { view } = layOut(c, 1330);
  await open(c, "albums");
  await c.run("loadFavourites(cur(), false)");
  view.scrollTop = 2000;
  c.run("window.kept = null; { const was = returnToPlace; window.returnToPlace = (p) => { window.kept = { ...p.place }; was(p); }; } 0");
  c.run("keepPlace(cur(), barHeight()); 0");
  const n = c.run("cur().place.n");
  assert.ok(atTop(c, c.run(`cur().items[${n}].title`)) >= 50, "one that isn't behind the bar");
  c.click(".wall-toggle");
  assert.equal(c.run("kept.n"), n);
  assert.ok(c.$$(".fgrid .grid > *")[n], "the same album, among the covers");
});

test("far-off blocks are taken out of a long wall and keep their stated height", async (t) => {
  const c = await boot(t);
  c.run(`document.querySelector("#view").innerHTML = '<div class="wall">' + Array.from({ length: 12 }, () => '<div class="wblock" style="height: 500px"><button class="wt"></button></div>').join("") + "</div>"; 0`);
  c.run("windowing.reset(); windowing.watch(view.querySelector('.wall')); 0");
  assert.equal(c.run("!!windowing.observer"), false, "twelve rows are a short list");
  c.run("windowing.watch(view.querySelector('.wall'), WALL.swap); 0");
  assert.equal(c.run("!!windowing.observer"), true, "…but a long wall");
  c.run("windowing.changed([{ target: view.querySelectorAll('.wblock')[5], isIntersecting: false, boundingClientRect: { height: 499.7 } }]); 0");
  assert.equal(c.$(".wall").children[5].className, "wph");
  assert.equal(c.$(".wph").style.height, "500px");
  c.run("windowing.inflate(view.querySelector('.wph')); 0");
  assert.equal(c.$$(".wblock").length, 12);
});
