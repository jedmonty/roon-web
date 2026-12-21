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
const letters = (c) => c.$$(".wl").map((e) => e.textContent).join("");
// Each letter tile with the picture after it: "A Album 0000"
const starts = (c) => c.$$(".wl").map((e) => {
  const all = c.$$(".wl, .wt"), next = all[all.indexOf(e) + 1];
  return `${e.textContent} ${next ? next.querySelector("b").textContent : ""}`;
});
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

test("each page remembers its own; Tracks has its listening mosaic instead of a wall; the albums of a genre or decade are shown as Albums is", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  await open(c, "albums");
  assert.ok(c.$(".wt"));
  await open(c, "artists");
  assert.ok(c.$(".card") && !c.$(".wt"));
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.$(".frow"));
  assert.equal(c.$('[data-action="wall-toggle"]'), null);
  assert.ok(c.$('[data-action="tracks-mosaic"]'));
  c.run("openNarrowed({ decade: 2000 }); 0");
  await c.until(() => c.$(".wt"));
  c.click(".wall-toggle");
  assert.ok(c.$(".card") && !c.$(".wt"));
  await open(c, "albums");
  assert.ok(c.$(".card"), "one choice for both");
});

test("more of the list is added at the end; the pictures there stay as they are", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  await open(c, "albums");
  const before = c.$$(".wblock");
  await c.run("loadFavourites(cur(), false)");
  const after = c.$$(".wblock");
  assert.ok(after.length > before.length && before.every((b, i) => after[i] === b));
  while (c.$("#fSentinel")) await c.run("loadFavourites(cur(), false)");
  const every = JSON.parse(c.run("JSON.stringify(cur().wall.blocks.flatMap((b) => b.tiles.filter((t) => !t.letter).map((t) => cur().items[t.place].title)))"));
  assert.deepEqual(every, shown(0, 1300), "to the end, each once");
  assert.equal(c.text(".wall-end"), "130 albums without a picture aren’t on the wall.");
  assert.equal(letters(c), L, "every letter once, however much was loaded at a time");
});

/* ---------- the letters ---------- */

test("sorted by a name: a tile with the letter before the first picture of each; by year: the year; by anything else: none", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  await open(c, "albums");
  assert.deepEqual(starts(c), ["A Album 0000", "B Blbum 0050"]);
  const a = c.$(".wl");
  assert.equal(a.tagName, "DIV", "nothing to click");
  assert.equal(a.getAttribute("role"), "heading");
  assert.match(a.style.gridArea, /^1 \/ 1 \/ span 1 \/ span 1$/, "a small one, at the very start");
  c.click('[data-fav-sort="title"]');
  await c.until(() => names(c)[0] === "Zlbum 1298");
  assert.equal(starts(c)[0], "Z Zlbum 1298", "Z to A too");
  c.click('[data-fav-sort="artist"]');
  await c.until(() => c.text(".fsort.on") === "Artist▲" && c.$(".wl"));
  c.click('[data-fav-sort="released"]');
  await c.until(() => c.text(".fsort.on") === "Year▲" && c.$(".wl"));
  assert.match(letters(c), /^20\d\d( |$)/, "by year: the year");
  assert.ok(c.$(".wl").classList.contains("year"), "in smaller type");
  for (const by of ["added", "most_played"]) {
    c.click(`[data-fav-sort="${by}"]`);
    await c.until(() => c.$(`.fsort.on[data-fav-sort="${by}"]`) && c.$(".wt"));
    assert.equal(c.$(".wl"), null, by);
  }
});

// What the page works out for these names, sorted by artist, when they come in parts ending at these places
const marks = (c, list, ends = [list.length], o = {}) => JSON.parse(c.run(`(() => {
  const all = ${JSON.stringify(list)}.map((n) => (typeof n === "string" ? { artist: n, image_src: "x" } : n)), letters = new Map(), ends = ${JSON.stringify(ends)};
  let next = 0, certain = [];
  for (const end of ends) {
    const page = { kind: "favs", favKind: "albums", start: 0, sort: { by: "artist", asc: true }, ...${JSON.stringify(o)} };
    for (const p of [...letters.keys()]) if (p >= next) letters.delete(p);
    const sure = markLetters(page, all.slice(0, end).map((x, i) => ({ x, i })), letters, page.start + next, page.start + end);
    certain.push(sure); next = Math.min(sure, end);
  }
  return JSON.stringify({ at: [...letters].map(([p, l]) => l + p).join(" "), certain });
})()`));

test("letters follow the list's own order: The, last names, accents, digits, other alphabets, and what has no picture", async (t) => {
  const c = await boot(t), at = (...a) => marks(c, ...a).at;
  assert.equal(at(["10cc", "1975", "Abba", "The Animals", "The Beatles", "Blur", "Can"]), "#0 A2 B4 C6", "The doesn't count here");
  assert.equal(at(["Ride", "Slint", "The Animals", "The Beatles", "The Cure", "Tool"]), "R0 S1 T2", "…and here it does");
  assert.equal(at(["Johann Sebastian Bach", "Béla Bartók", "Johannes Brahms", "Frédéric Chopin", "Antonín Dvořák", "Edward Elgar"]), "B0 C3 D4 E5", "by last name");
  assert.equal(at(["Dido", "Édith", "Eels", "Faust"]), "D0 E1 F3");
  assert.equal(at(["Yes", "ZZ Top", "Кино", "Мумий"]), "Y0 Z1 …2");
  assert.equal(at([{ artist: "Abba" }, "Air", { artist: "Blur" }, "Can"]), "A1 C3", "before the first one with a picture; none, no letter");
  assert.equal(at(["Can", "Blur", "Air"], [3], { sort: { by: "artist", asc: false } }), "C0 B1 A2");
  assert.equal(at(["Kinks", "Lamb", "Low", "Muse"], [4], { start: 500 }), "L501 M503", "started halfway the K's: K waits for its first rows");
  assert.equal(at(["Muse", "Neu"], [2], { start: 600, jumped: { place: 600, letter: "M" } }), "M600 N601", "jumped to M: that's where it starts");
});

test("sorted by year: each year once, also with gaps, albums without a year, and one out of its place", async (t) => {
  const c = await boot(t);
  const at = (years, asc = true, ends) => marks(c, years.map((year) => ({ year, image_src: "x" })), ends, { sort: { by: "released", asc } });
  assert.equal(at([1959, 1969, 1969, 1970, 1991, 2000, 2000, 2001]).at, "19590 19691 19703 19914 20005 20017");
  assert.equal(at([2024, 2019, 2019, 1999], false).at, "20240 20191 19993");
  assert.equal(at([null, null, 1968, 1971]).at, "No year0 19682 19713");
  assert.equal(at([1971, 1968, null], false).at, "19710 19681 No year2");
  assert.equal(at([1971, 1972, 2011, 1972, null, 1972, 1983]).at, "19710 19721 19836", "a reissue's year, and one without, halfway 1972");
  assert.deepEqual(at([1970, 1970, 1970, 1970, null, null, 1970, 1970, 1971], true, [6, 7, 9]), { at: "19700 19718", certain: [4, 4, 9] }, "a few without at the end of what's loaded: wait for what follows");
  assert.deepEqual(at([null, null, null], true, [2, 3]), { at: "No year0", certain: [2, 3] }, "…but not at the start of the list");
  const tail = [1972, 1971, ...Array(40).fill(null)];
  assert.deepEqual(at(tail, false, [12, 32, 42]), { at: "19720 19711 No year2", certain: [2, 32, 42] }, "…nor when there are many: that's the end of the list");
  assert.equal(marks(c, [{ name: "x", year: 1970, image_src: "x" }], [1], { favKind: "artists", sort: { by: "albums", asc: true } }).at, "");
});

test("the mosaic with a tile for every year: small, in order and without holes, also where years have few albums", async (t) => {
  const c = await boot(t);
  for (const cols of [3, 8, 15]) {
    const starts = []; // 1950: 4 albums, 1951: 5 … up to 12 a year, and again
    for (let p = 0, i = 0; p < 400; p += 4 + (i++ % 9)) starts.push([p, String(1950 + i)]);
    const blocks = JSON.parse(c.run(`JSON.stringify(wallBlocks(Array.from({ length: 400 }, (_, i) => i), ${cols}, false, 77, false, new Map(${JSON.stringify(starts)})))`));
    const tiles = blocks.flatMap((b) => b.tiles);
    assert.deepEqual(tiles.filter((x) => x.letter).map((x) => [x.place, x.letter]), starts, `${cols} across`);
    assert.ok(tiles.every((x) => !x.letter || x.w * x.h === 1), `${cols} across: small`);
    blocks.slice(0, -1).forEach((b) => assert.equal(b.tiles.reduce((n, x) => n + x.w * x.h, 0), b.rows * cols, `${cols} across: no holes`));
  }
});

test("a loaded part that ends with names that could be under two letters waits for what comes next", async (t) => {
  const c = await boot(t), list = ["Ida", "Juno", ...Array(60).fill("The Lanterns"), "Mara"];
  assert.deepEqual(marks(c, list, [40, 62, 63]), { at: "I0 J1 L2 M62", certain: [2, 2, 63] });
  assert.deepEqual(marks(c, ["Ida", "Juno", "Lamb"]), { at: "I0 J1 L2", certain: [3] });
});

test("the mosaic with letters: in the list's order, on small places, without holes", async (t) => {
  const c = await boot(t);
  for (const people of [false, true]) for (const cols of [3, 5, 8, 15]) {
    const blocks = JSON.parse(c.run(`JSON.stringify(wallBlocks(Array.from({ length: 400 }, (_, i) => i), ${cols}, ${people}, 77, false, new Map([0, 1, 30, 31, 90, 200, 333, 399].map((p, i) => [p, "ABCDEFGH"[i]]))))`));
    const tiles = blocks.flatMap((b) => b.tiles), what = `${people ? "photos" : "covers"}, ${cols} across`;
    assert.deepEqual(tiles.filter((x) => !x.letter).map((x) => x.place), Array.from({ length: 400 }, (_, i) => i), what);
    assert.equal(tiles.filter((x) => x.letter).map((x) => x.letter).join(""), "ABCDEFGH", what);
    tiles.forEach((x, i) => { if (x.letter) assert.ok(!tiles[i + 1].letter && tiles[i + 1].place === x.place && x.w * x.h === 1, `${what}: ${x.letter}`); });
    blocks.slice(0, -1).forEach((b) => assert.equal(b.tiles.reduce((n, x) => n + x.w * x.h, 0), b.rows * cols, `${what}: no holes`));
  }
});

test("A–Z, then scrolling up: the letter comes first, and what's before it is added above without a hole", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  await open(c, "albums");
  c.click('[data-action="letters"]');
  c.click('#popover [data-letter="M"]');
  await c.until(() => names(c)[0] === "Mlbum 0600");
  assert.equal(starts(c)[0], "M Mlbum 0600");
  const there = c.$$(".wt").map((e) => [label(e), e.style.gridArea].join());
  c.run("loadEarlier(cur())"); // as the list nears its start
  await c.until(() => names(c)[0] === "Klbum 0500");
  const now = c.$$(".wt").map((e) => [label(e), e.style.gridArea].join());
  assert.deepEqual(now.slice(-there.length), there, "the ones there keep their arrangement");
  assert.deepEqual(names(c).slice(0, -there.length), shown(500, 600));
  assert.ok(c.run("cur().wall.blocks.every((b) => !b.empty)"));
  assert.deepEqual(starts(c).slice(0, 2), ["L Llbum 0550", "M Mlbum 0600"], "…with their letters, M still once; whether the K's start here isn't known yet");
  c.run("loadEarlier(cur())"); // as the list nears its start
  await c.until(() => names(c)[0] === "Ilbum 0400");
  assert.deepEqual(starts(c).slice(0, 4), ["J Jlbum 0450", "K Klbum 0500", "L Llbum 0550", "M Mlbum 0600"]);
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
  assert.equal(starts(c)[0], "C Composer 01", "letters too: Roon's composers are always by name");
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
  const w = { step: c.run("cur().wall.side + cur().wall.gap") };
  let row = 0;
  for (const b of c.$$(".wblock")) {
    const t = [...b.children].find((x) => x.matches(".wt") && label(x).startsWith(title));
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
  await c.until(() => c.run("cur().only && cur().items") && c.$(".wt"));
  c.window.history.back();
  await c.until(() => !c.run("cur().only") && c.$(".wt"));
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

test("pointing at a picture on the wall with a mouse pops it out whole, with its name; it goes when the pointer leaves", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "on" } });
  c.click('[data-action="nav"][data-id="albums"]');
  await c.until(() => c.$(".wall .wt img"));
  const tile = c.$(".wall .wt img").closest(".wt");
  // jsdom lays nothing out and loads no pictures: the page in sight is 1000 x 650 from (240, 56); the tile 300 x 300; its picture wide
  c.run(`{
    const view = document.getElementById("view"), tile = document.querySelector(".wall .wt img").closest(".wt"), im = tile.querySelector("img");
    view.getBoundingClientRect = () => ({ left: 240, top: 56, right: 1240, bottom: 706, width: 1000, height: 650 });
    tile.getBoundingClientRect = () => ({ left: 300, top: 100, right: 600, bottom: 400, width: 300, height: 300 });
    Object.defineProperty(im, "naturalWidth", { value: 640 }); Object.defineProperty(im, "naturalHeight", { value: 480 });
    window.over = (el, type = "pointerover", kind = "mouse", related = null) => { const e = new MouseEvent(type, { bubbles: true, relatedTarget: related }); Object.defineProperty(e, "pointerType", { value: kind }); el.dispatchEvent(e); };
  }`);
  c.run('over(document.querySelector(".wall .wt img"), "pointerover", "touch")');
  assert.ok(!c.$(".wall-pop") || c.$(".wall-pop").hidden, "not for a touch");
  c.run('over(document.querySelector(".wall .wt img"))');
  const pop = c.$(".wall-pop"), px = (k) => parseFloat(pop.style[k]);
  assert.equal(pop.hidden, false);
  assert.ok(Math.abs(px("height") - 260) < .01, `2/5 of the 650 in sight, as 12% taller would be more: ${px("height")}`);
  assert.ok(Math.abs(px("width") - 260 * 640 / 480) < .01, "in its own shape");
  assert.ok(Math.abs(px("top") + px("height") / 2 - 250) < .01, "over the tile's middle");
  assert.equal(pop.querySelector("img").src, tile.querySelector("img").src, "the picture the tile has");
  assert.equal(pop.querySelector(".wp-name b").textContent, tile.querySelector(".wt-name b").textContent, "with its name");
  c.run('over(document.querySelector(".wall .wt img"), "pointerout", "mouse", document.querySelector(".wall .wt img").closest(".wt"))');
  assert.equal(pop.hidden, false, "moving within the tile keeps it");
  c.run('over(document.querySelector(".wall .wt img"), "pointerout", "mouse", document.body)');
  assert.equal(pop.hidden, true, "gone when the pointer leaves");
  c.run('over(document.querySelector(".wall .wt img")); document.getElementById("view").dispatchEvent(new Event("scroll"))');
  assert.equal(pop.hidden, true, "and when the page scrolls");
});
