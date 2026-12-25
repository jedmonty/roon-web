"use strict";
// The Albums and Artists pages' listening mosaic (public/js/listening-mosaic.js): their third layout,
// beside the covers (or photos) and the image wall; each album or artist sized by its tracks' plays,
// drawn as its cover or photo, with the same pointer, keys and cards as the Tracks page's.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const DAY = 864e5, NOW = Date.now();
// Invented albums and artists: the first 12 played (most first, at random in the list), the rest never
const PLAYS = [90, 0, 45, 30, 0, 22, 15, 0, 12, 10, 8, 0, 6, 5, 0, 4, 3, 0, 0, 0];
const ALBUMS = PLAYS.map((plays, i) => ({
  key: `al${i}`, title: `Album ${String(i).padStart(2, "0")}`, artist: i === 3 ? "Juno Park / Vera Stone" : `Artist ${i % 4}`, year: 1990 + i,
  format: "FLAC 44.1kHz 16bit", image_src: `/api/dimage/c${i}`, plays, last_played: plays ? NOW - 3 * DAY : null,
}));
const ARTISTS = PLAYS.map((plays, i) => ({
  key: `ar${i}`, name: `Artist ${String(i).padStart(2, "0")}`, albums: i % 3, image_src: i === 2 ? null : `/api/dimage/p${i}`, plays, last_played: plays ? NOW - 3 * DAY : null,
}));

async function boot(t, { id = "albums", storage = {}, counted = true, counting = true, np } = {}) {
  const c = await bootClient({
    zones: [makeZone(np ? { now_playing: { three_line: np } } : {})],
    storage,
    routes: {
      "GET /api/favourites": (req) => {
        const rows = req.query.kind === "artists" ? ARTISTS : ALBUMS, offset = Number(req.query.offset || 0);
        return { total: rows.length, rows: rows.slice(offset, offset + 100), ...(counted ? { counted: true } : { counted: false, counting }) };
      },
      "/api/favourites/play": () => ({ ok: true }),
    },
  });
  t.after(c.close);
  c.run('S.zoneId = S.zoneId || "z1"');
  // jsdom lays nothing out: the mosaic is 800 x 500
  c.run(`{
    const was = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return this.matches(".lmosaic, .lmosaic canvas") ? { width: 800, height: 500, left: 0, top: 0, right: 800, bottom: 500, x: 0, y: 0 } : was.call(this);
    };
  }`);
  c.click(`[data-action="nav"][data-id="${id}"]`);
  await c.until(() => c.$(".fgrid .card, .wall, .lmosaic"));
  return c;
}
const ready = (c) => c.until(() => c.run("!!(cur().lm && cur().lm.rects)"));
const lm = (c) => JSON.parse(c.run("JSON.stringify({ kind: cur().lm.kind, keys: cur().lm.rows.map((t) => t.key), rects: cur().lm.rects })"));
// Tiles of a given shape: each time it's opened the mosaic has another layout
const shapeTiles = (c, tiles) => c.run(`for (const [i, r] of Object.entries(${JSON.stringify(tiles)})) cur().lm.rects[i] = r; 0`);
const clickTile = (c, i) => {
  const r = lm(c).rects[i];
  c.run(`document.querySelector(".lmosaic canvas").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: ${r.x + r.w / 2}, clientY: ${r.y + r.h / 2} }))`);
};

test("Albums and Artists have a third layout, the listening mosaic: each as large as its tracks' plays", async (t) => {
  const c = await boot(t);
  assert.ok(c.$(".fgrid .card"), "covers and names to start with");
  assert.equal(c.$(".plays-toggle").getAttribute("aria-pressed"), "false");
  c.click(".plays-toggle");
  await ready(c);
  const m = lm(c), area = (r) => r.w * r.h;
  assert.equal(m.kind, "albums");
  assert.deepEqual(m.keys.slice(0, 4), ["al0", "al2", "al3", "al5"], "the most played first");
  assert.ok(Math.abs(area(m.rects[0]) / area(m.rects[1]) - 2) < .01, "90 plays: twice the area of 45");
  assert.ok(Math.abs(area(m.rects[0]) / area(m.rects[19]) - 180) < 1, "one never played counts as half a play");
  assert.equal(c.run('localStorage.getItem("roonweb.wall.albums")'), "plays", "remembered");
  assert.equal(c.$(".plays-toggle").getAttribute("aria-pressed"), "true");
  assert.equal(c.$(".sideways-toggle"), null, "it doesn't scroll, either way");
  assert.equal(c.$(".fsortbar"), null, "nor sort: it's in order of plays");
  assert.match(c.text(".page-sub"), /^All 20 albums, each as large as how often you’ve played its tracks: 12 played, 8 never$/);
  assert.match(c.$(".lmosaic canvas").getAttribute("aria-label"), /Your 20 albums, each as large as how often you've played its tracks/);
  // Off again: back to the layout before, the covers or the image wall
  c.click(".plays-toggle");
  await c.until(() => c.$(".fgrid .card"));
  assert.equal(c.run('localStorage.getItem("roonweb.wall.albums")'), "off");
  c.click('[data-action="wall-toggle"]');
  await c.until(() => c.$(".wall"));
  c.click(".plays-toggle");
  await c.until(() => c.$(".lmosaic canvas"));
  assert.equal(c.$('[data-action="wall-toggle"]').getAttribute("aria-pressed"), "false", "one or the other");
  c.click(".plays-toggle");
  await c.until(() => c.$(".wall"));
  assert.equal(c.run('localStorage.getItem("roonweb.wall.albums")'), "on");
  // Or the image wall's button, straight from the mosaic
  c.click(".plays-toggle");
  await c.until(() => c.$(".lmosaic canvas"));
  c.click('[data-action="wall-toggle"]');
  await c.until(() => c.$(".wall"));
  assert.equal(c.run("Wall.plays.albums"), false);
});

test("the layout: split at random, small ones between large ones, every area still in proportion, filling it exactly", async (t) => {
  const c = await boot(t);
  // 300 weights as plays come: a few large, many small, a third never played (half a play)
  const weights = Array.from({ length: 300 }, (_, i) => (i % 3 === 2 ? .5 : Math.max(1, Math.round(400 / (i + 1) ** 1.1))));
  const lay = (seed) => JSON.parse(c.run(`JSON.stringify(mosaicLayout(${JSON.stringify(weights)}, 0, 0, 900, 500, ${seed}))`));
  const r = lay(7), total = weights.reduce((s, v) => s + v, 0);
  const area = r.reduce((s, q) => s + q.w * q.h, 0);
  assert.ok(Math.abs(area - 900 * 500) < .01, "fills it");
  r.forEach((q, i) => assert.ok(Math.abs(q.w * q.h - (weights[i] / total) * 900 * 500) < 1e-6, `area ${i} in proportion`));
  assert.ok(r.every((q) => q.x >= -1e-9 && q.y >= -1e-9 && q.x + q.w <= 900 + 1e-9 && q.y + q.h <= 500 + 1e-9), "inside it");
  const overlap = (p, q) => Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) > 1e-6 && Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) > 1e-6;
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) assert.ok(!overlap(r[i], r[j]), `${i} and ${j} apart`);
  // Not in order of size: some smaller one is wholly left of, or above, a larger one
  const before = (p, q) => p.x + p.w <= q.x + 1e-9 || p.y + p.h <= q.y + 1e-9;
  assert.ok(r.some((q, i) => r.some((p, j) => j > i && weights[j] < weights[i] && before(p, q))), "small ones among the large");
  // Nor in a few long rows: many places where a rectangle starts across
  assert.ok(new Set(r.map((q) => Math.round(q.x))).size > 40);
  assert.deepEqual(lay(7), r, "the same seed, the same layout");
  assert.notDeepEqual(lay(8), r, "another seed, another");
  const worst = r.filter((q) => Math.min(q.w, q.h) > 4).map((q) => Math.max(q.w / q.h, q.h / q.w)).sort((p, q) => p - q);
  assert.ok(worst[Math.floor(worst.length / 2)] < 2.5, "most near square");
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(mosaicLayout([3, 0, 1], 0, 0, 40, 40, 1))"))[1], null, "nothing for a weight of 0");
});

test("its layout is also a choice in Settings, three for Albums, Artists and Composers; an older saved one still counts", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.artists": "plays", "roonweb.wall.albums": "on" } });
  const options = (id) => JSON.parse(c.run(`JSON.stringify(listChoices("${id}").find((x) => x.id === "wall-${id}").options.map((o) => o[0]))`));
  assert.deepEqual(options("albums"), ["off", "on", "plays"]);
  assert.deepEqual(options("artists"), ["off", "on", "plays"]);
  assert.deepEqual(options("composers"), ["off", "on", "plays"]);
  assert.equal(c.run('listChoices("albums").find((x) => x.id === "wall-albums").get()'), "on");
  assert.equal(c.run('listChoices("artists").find((x) => x.id === "wall-artists").get()'), "plays");
  c.run('listChoices("albums").find((x) => x.id === "wall-albums").set("plays")');
  assert.deepEqual([c.run("Wall.on.albums"), c.run("Wall.plays.albums"), c.run('localStorage.getItem("roonweb.wall.albums")')], [false, true, "plays"]);
  c.run('listChoices("composers").find((x) => x.id === "wall-composers").set("on")');
  assert.equal(c.run('localStorage.getItem("roonweb.wall.composers")'), "on");
});

test("each album is its cover, loaded at about the size it's drawn, the largest first, a few at once", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" } });
  await ready(c);
  const loading = () => JSON.parse(c.run("JSON.stringify([...Pics.cache.keys()])"));
  const m = lm(c), size = (r) => [64, 128, 256, 400, 640].find((s) => s >= Math.max(r.w, r.h)) || 640;
  const first = m.keys.slice(0, 8).map((k, i) => `${ALBUMS.find((a) => a.key === k).image_src}@${size(m.rects[i])}`);
  assert.deepEqual(loading(), first, "the 8 largest, each at its size");
  assert.ok(c.run("Pics.cache.get(" + JSON.stringify(first[0]) + ").im.src").endsWith(`/api/dimage/c0?w=${size(m.rects[0])}`), "asked of the connector at that size");
  c.run(`Pics.cache.get(${JSON.stringify(first[0])}).im.dispatchEvent(new Event("load"))`);
  assert.equal(loading().length, 9, "one done: the next one starts");
  assert.equal(c.run(`loadedPic("/api/dimage/c0", 64) === Pics.cache.get(${JSON.stringify(first[0])}).im`), true, "a larger one does for a smaller size");
  assert.equal(c.run('loadedPic("/api/dimage/c1", 64)'), null);
});

test("pointing at an album says how often its tracks are played; clicking it opens its card where you click", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" } });
  await ready(c);
  c.run("showMosaicTrack(cur(), 2, [20, 20])");
  assert.match(c.text(".lm-card"), /Album 03.*Juno Park \/ Vera Stone · 1993.*30 plays · last .*3 of 20/s);
  c.run("showMosaicTrack(cur(), -1)");
  clickTile(c, 2);
  await c.until(() => c.$("#popover.track-card"));
  assert.equal(c.text(".tc-title"), "Album 03");
  assert.match(c.text(".tc-head"), /3 of 20 · FLAC 44.1kHz 16bit.*30 plays of its tracks · last played/s);
  const album = c.$(".tc-album");
  assert.deepEqual([album.dataset.title, album.dataset.artist], ["Album 03", "Juno Park"], "to its page (as album links go: by its first artist)");
  assert.match(album.querySelector("img").getAttribute("src"), /^\/api\/dimage\/c3\?w=/, "its cover");
  assert.deepEqual(c.$$(".tc-artist").map((x) => x.dataset.name), ["Juno Park", "Vera Stone"], "each artist, to theirs");
  assert.deepEqual(c.$$(".tc-acts .menu-item").map((x) => x.textContent.trim()), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to Listen Later"], "the album menu's");
  c.click(".tc-acts .menu-item");
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.deepEqual(c.callsTo("/api/favourites/play")[0].body, { zone_id: "z1", kind: "album", key: "al3", mode: "now" });
  assert.ok(c.$("#popover").hidden, "and the card closes");
  // From the keyboard: Enter opens it, at the middle of the album
  c.run('document.querySelector(".lmosaic canvas").focus()');
  c.run('document.querySelector(".lmosaic canvas").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))');
  assert.match(c.text(".lm-live"), /^Album 02, Artist 2, 45 plays, 2 of 20$/);
  c.run('document.querySelector(".lmosaic canvas").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))');
  await c.until(() => c.$("#popover.track-card:not([hidden])"));
  assert.equal(c.text(".tc-title"), "Album 02");
});

test("an artist's card: their photo, to their page, and all their tracks", async (t) => {
  const c = await boot(t, { id: "artists", storage: { "roonweb.wall.artists": "plays" } });
  await ready(c);
  assert.equal(lm(c).kind, "artists");
  assert.match(c.text(".page-sub"), /^All 20 artists, each as large as how often you’ve played its tracks: 12 played, 8 never$/);
  c.run("showMosaicTrack(cur(), 0, [20, 20])");
  assert.match(c.text(".lm-card"), /Artist 00.*90 plays.*1 of 20/s);
  c.run("showMosaicTrack(cur(), 1, [20, 20])");
  assert.match(c.text(".lm-card"), /Artist 02.*2 albums here.*45 plays/s);
  c.run("showMosaicTrack(cur(), -1)");
  c.run("window.went = []; openArtistByName = (name) => went.push(['artist', name]); openNarrowed = (only, kind) => went.push([kind, only.artist])");
  clickTile(c, 1);
  await c.until(() => c.$("#popover.track-card"));
  assert.equal(c.text(".tc-title"), "Artist 02");
  assert.match(c.text(".tc-plays"), /45 plays of their tracks · last played/);
  assert.equal(c.text(".tc-big .tc-initials"), "A0", "no photo: their initials");
  assert.deepEqual(c.$$(".tc-acts .menu-item").map((x) => x.textContent.trim()), ["Add to Listen Later"], "nothing to play from here");
  c.click(".tc-tracks");
  assert.ok(c.$("#popover").hidden);
  clickTile(c, 0);
  await c.until(() => c.$("#popover.track-card:not([hidden])"));
  assert.match(c.$(".tc-big img").getAttribute("src"), /^\/api\/dimage\/p0\?w=256/, "their photo");
  c.click(".tc-big");
  assert.deepEqual(c.run("JSON.stringify(went)"), JSON.stringify([["tracks", "Artist 02"], ["artist", "Artist 00"]]));
});

test("two copies of an album in Roon are one tile: its plays added up, those by its name once; the copy played most", async (t) => {
  ALBUMS[3].plays_by_name = 2; // (of its 30)
  ALBUMS.push({ key: "al98", title: "album 03", artist: "Juno Park / Vera Stone", year: 2001, image_src: "/api/dimage/c98", plays: 12, plays_by_name: 2, last_played: NOW - DAY });
  t.after(() => { ALBUMS.pop(); delete ALBUMS[3].plays_by_name; });
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" } });
  await ready(c);
  const rows = JSON.parse(c.run("JSON.stringify(cur().lm.rows)"));
  assert.equal(rows.length, 20, "one tile");
  const a = rows.find((r) => r.key === "al3");
  assert.deepEqual([a.plays, a.copies, a.year, a.image_src, a.last_played], [28 + 10 + 2, 2, 1993, "/api/dimage/c3", NOW - DAY], "the copy played most, with the plays of both");
  assert.match(c.text(".page-sub"), /All 20 albums/);
  const i = rows.indexOf(rows.find((r) => r.key === "al3"));
  c.run(`showMosaicTrack(cur(), ${i}, [20, 20])`);
  assert.match(c.text(".lm-card"), /Juno Park \/ Vera Stone · 1993 · 2 copies.*40 plays/s);
  c.run("showMosaicTrack(cur(), -1)");
  clickTile(c, i);
  await c.until(() => c.$("#popover.track-card"));
  assert.match(c.text(".tc-head"), /2 copies, this one played most.*40 plays of its tracks/s);
  c.click(".tc-acts .menu-item");
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.equal(c.callsTo("/api/favourites/play")[0].body.key, "al3", "Play Now plays that copy");
});

test("two artists of the same name in Roon are one tile: their plays counted once, their albums added up", async (t) => {
  ARTISTS.push({ key: "ar99", name: "artist 02 ", albums: 4, image_src: null, plays: 45, last_played: NOW - DAY });
  t.after(() => ARTISTS.pop());
  const c = await boot(t, { id: "artists", storage: { "roonweb.wall.artists": "plays" } });
  await ready(c);
  const rows = JSON.parse(c.run("JSON.stringify(cur().lm.rows)"));
  assert.equal(rows.length, 20, "one tile for the name");
  const a = rows.find((r) => r.name === "Artist 02");
  assert.deepEqual([a.key, a.plays, a.albums, a.image_src, a.last_played], ["ar2", 45, 6, null, NOW - DAY], "the first one's, with the albums of both and the latest play");
  assert.equal(rows.filter((r) => /artist 02/i.test(r.name)).length, 1);
  assert.match(c.text(".page-sub"), /All 20 artists/);
});

test("while the plays are being counted, or can't be, it says so; meanwhile the covers show the albums", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" }, counted: false });
  await c.until(() => /Counting your plays/.test(c.text(".lmosaic")));
  const cant = await boot(t, { storage: { "roonweb.wall.albums": "plays" }, counted: false, counting: false });
  await cant.until(() => /couldn’t read your play history/.test(cant.text(".lmosaic")));
  assert.match(cant.text(".lmosaic"), /the covers and names show your albums meanwhile/);
});

test("the album playing now is outlined: of two of that name, the one by the artist playing", async (t) => {
  ALBUMS[5].title = "Album 03"; // two called "Album 03", by different artists
  t.after(() => { ALBUMS[5].title = "Album 05"; });
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" }, np: { line1: "A song", line2: "Vera Stone", line3: "Album 03" } });
  await ready(c);
  await c.until(() => !c.$(".lm-now").hidden);
  const r = lm(c).rects[lm(c).keys.indexOf("al3")];
  assert.ok(Math.abs(parseFloat(c.$(".lm-now").style.left) - r.x) < .01);
  assert.ok(Math.abs(parseFloat(c.$(".lm-now").style.top) - r.y) < .01);
});

/* ---------- zooming ---------- */

const zoomOf = (c) => JSON.parse(c.run("JSON.stringify({ ...lmZoom(cur().lm), most: cur().lm.most })"));
const wheel = (c, x, y, deltaY, o = {}) => c.run(`(() => {
  const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, deltaY: ${deltaY}, ...${JSON.stringify(o)} });
  document.querySelector(".lmosaic canvas").dispatchEvent(e);
  return e.defaultPrevented;
})()`);
const ptr = (c, type, x, y, id = 1, kind = "mouse") => c.run(`(() => {
  const e = new MouseEvent("${type}", { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: 0, buttons: ${type === "pointerup" ? 0 : 1} });
  Object.defineProperty(e, "pointerId", { value: ${id} });
  Object.defineProperty(e, "pointerType", { value: "${kind}" });
  document.querySelector(".lmosaic canvas").dispatchEvent(e);
})()`);
const shown = (c, i) => JSON.parse(c.run(`JSON.stringify(onScreen(cur().lm, cur().lm.rects[${i}]))`));
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-3, `${what}: ${a} ≠ ${b}`);

test("the wheel zooms around the pointer; never out past all of it, nor moved off an edge", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" } });
  await ready(c);
  assert.deepEqual(zoomOf(c).s, 1);
  assert.equal(c.text(".lm-z-at"), "1×");
  assert.equal(c.$('.lm-zoom [data-by="out"]').getAttribute("aria-disabled"), "true");
  assert.equal(wheel(c, 200, 100, 100), false, "all the way out, turning it on is the page's: it scrolls, if it can");
  const under = c.run("mosaicIndexAt(cur().lm, 200, 100)");
  assert.equal(wheel(c, 200, 100, -400), true);
  let z = zoomOf(c);
  near(z.s, Math.min(2, Math.exp(1.2)), "in by the turn (at most twice at once)");
  near(z.x, 200 - 200 * z.s, "the point under the pointer stays");
  near(z.y, 100 - 100 * z.s, "…both ways");
  assert.equal(c.run("mosaicIndexAt(cur().lm, 200, 100)"), under, "the same album under it");
  await c.until(() => c.text(".lm-z-at") === "2×");
  assert.ok(c.$(".lmosaic").classList.contains("zoomed"));
  for (let k = 0; k < 20; k++) wheel(c, 790, 490, -100000);
  z = zoomOf(c);
  assert.ok(z.most >= 4 && z.most <= 50);
  near(z.s, z.most, "no further than its most");
  assert.ok(z.x <= 0 && z.x >= 800 - 800 * z.s && z.y <= 0 && z.y >= 500 - 500 * z.s, "inside");
  await c.until(() => c.$('.lm-zoom [data-by="in"]').getAttribute("aria-disabled") === "true");
  // Sideways (a trackpad's): moves it, as far as the edge
  wheel(c, 400, 250, 0, { deltaX: 30 });
  near(zoomOf(c).x, z.x - 30, "moved");
  wheel(c, 400, 250, 0, { deltaX: 1e6 });
  near(zoomOf(c).x, 800 - 800 * z.s, "no further than the edge");
  wheel(c, 400, 250, 0, { deltaX: -1e6 });
  near(zoomOf(c).x, 0, "…either way");
  for (let k = 0; k < 20; k++) wheel(c, 400, 250, 100000);
  assert.deepEqual(zoomOf(c), { s: 1, x: 0, y: 0, most: z.most }, "all of it again");
  // Zoomed in, what's under the pointer and what a click opens are where it's seen
  wheel(c, 400, 250, -800);
  const i = c.run("mosaicIndexAt(cur().lm, 400, 250)"), q = shown(c, i), name = ALBUMS.find((a) => a.key === lm(c).keys[i]).title;
  assert.ok(q.w > lm(c).rects[i].w * 1.5, "larger");
  assert.ok(q.x <= 400 && q.x + q.w > 400 && q.y <= 250 && q.y + q.h > 250, "the one seen under the pointer");
  c.run(`showMosaicTrack(cur(), ${i}, [400, 250])`);
  const hi = c.$(".lm-hi").style;
  near(parseFloat(hi.left), Math.max(0, q.x), "outlined where it's seen");
  near(parseFloat(hi.width), Math.min(800, q.x + q.w) - Math.max(0, q.x), "(what's in sight of it)");
  c.run("showMosaicTrack(cur(), -1)");
  c.run(`document.querySelector(".lmosaic canvas").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: ${q.x + q.w / 2}, clientY: ${q.y + q.h / 2} }))`);
  await c.until(() => c.$("#popover.track-card"));
  assert.equal(c.text(".tc-title"), name);
});

test("zoomed in, a drag moves it and opens nothing; two fingers pinch it; the buttons and keys zoom", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" } });
  await ready(c);
  // A drag all the way out is still a click
  ptr(c, "pointerdown", 300, 200);
  ptr(c, "pointermove", 250, 180);
  ptr(c, "pointerup", 250, 180);
  assert.deepEqual([zoomOf(c).s, zoomOf(c).x], [1, 0]);
  c.click('.lm-zoom [data-by="in"]');
  await c.until(() => zoomOf(c).s === 2);
  assert.deepEqual([zoomOf(c).x, zoomOf(c).y], [-400, -250], "around the middle");
  // A move of a few pixels is still a click; more is a drag
  ptr(c, "pointerdown", 300, 200);
  ptr(c, "pointermove", 302, 201);
  assert.equal(zoomOf(c).x, -400);
  ptr(c, "pointermove", 250, 180);
  assert.deepEqual([zoomOf(c).x, zoomOf(c).y], [-450, -270], "moved with the pointer");
  assert.ok(c.$(".lmosaic").classList.contains("dragging"));
  ptr(c, "pointerup", 250, 180);
  assert.ok(!c.$(".lmosaic").classList.contains("dragging"));
  c.run('document.querySelector(".lmosaic canvas").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 250, clientY: 180 }))');
  assert.ok(!c.$("#popover.track-card:not([hidden])"), "the click ending a drag opens nothing");
  // Two fingers: apart half as far again, zoomed half as far again, around where they are
  c.click('.lm-zoom [data-by="fit"]');
  await c.until(() => zoomOf(c).s === 1);
  ptr(c, "pointerdown", 100, 100, 2, "touch");
  ptr(c, "pointerdown", 300, 100, 3, "touch");
  ptr(c, "pointermove", 400, 100, 3, "touch");
  let z = zoomOf(c);
  near(z.s, 1.5, "pinched");
  near(z.x, 250 - 200 * 1.5, "the point between them stays between them");
  ptr(c, "pointerup", 400, 100, 3, "touch");
  ptr(c, "pointermove", 80, 90, 2, "touch"); // the one left moves it
  near(zoomOf(c).x, z.x - 20, "one finger left: moved");
  ptr(c, "pointerup", 80, 90, 2, "touch");
  // The keys: 0 all of it, + and − around the one chosen; the arrows bring the chosen one into sight
  const key = (k) => c.run(`document.querySelector(".lmosaic canvas").dispatchEvent(new KeyboardEvent("keydown", { key: "${k}", bubbles: true }))`);
  key("0");
  await c.until(() => zoomOf(c).s === 1);
  key("+");
  await c.until(() => zoomOf(c).s === 2);
  key("+");
  await c.until(() => zoomOf(c).s === 4);
  for (const i of [19, 0, 10]) {
    key({ 19: "End", 0: "Home", 10: "PageDown" }[i]);
    const q = shown(c, i);
    if (q.w <= 800 && q.h <= 500) assert.ok(q.x >= -1e-6 && q.y >= -1e-6 && q.x + q.w <= 800 + 1e-6 && q.y + q.h <= 500 + 1e-6, `${i} in sight: ${JSON.stringify(q)}`);
    else near(q.x + q.w / 2, 400, `${i}, larger than the mosaic, in the middle`);
  }
  key("-");
  await c.until(() => zoomOf(c).s === 2);
  assert.equal(c.$('.lm-zoom [data-by="fit"]').getAttribute("aria-disabled"), "false");
});

test("zoomed in, covers in sight come larger, once it's still; those out of sight don't; the oldest are let go", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" } });
  await ready(c);
  c.run("Pics.cache.forEach((p) => { p.ok = true; }); Pics.busy = 0; Pics.queue = []");
  const before = new Set(JSON.parse(c.run("JSON.stringify([...Pics.cache.keys()])")));
  const r = lm(c).rects[15]; // into a small one
  for (let k = 0; k < 3; k++) wheel(c, r.x + r.w / 2, r.y + r.h / 2, -400);
  const wanted = () => JSON.parse(c.run("JSON.stringify([...Pics.cache.keys(), ...Pics.queue.map((p) => p.k)])")).filter((k) => !before.has(k));
  assert.deepEqual(wanted(), [], "not while it moves");
  await c.until(() => wanted().length);
  const m = lm(c), inSight = m.rects.map((_, i) => shown(c, i)).map((q) => q.x < 800 && q.y < 500 && q.x + q.w > 0 && q.y + q.h > 0);
  for (const k of wanted()) {
    const i = m.keys.findIndex((key) => k.startsWith(`${ALBUMS.find((a) => a.key === key).image_src}@`));
    assert.ok(inSight[i], `${k} is in sight`);
    const q = shown(c, i);
    assert.equal(k.split("@")[1], String([64, 128, 256, 400, 640].find((s) => s >= Math.max(q.w, q.h)) || 640), "at the size it's seen");
  }
  // Past what's kept, the oldest not in sight go
  c.run(`LISTEN_MOSAIC.pixels = 64 * 64 * 2;
    Pics.cache.clear();
    for (const k of ["a@64", "b@64", "c@64", "d@64"]) Pics.cache.set(k, { ok: true, px: 64 * 64 });
    forgetPics(new Set(["a@64"]))`);
  assert.deepEqual(JSON.parse(c.run("JSON.stringify([...Pics.cache.keys()])")), ["a@64", "d@64"]);
});

/* ---------- Composers ---------- */

const COMPOSERS = PLAYS.map((plays, i) => ({
  key: `co${i}`, name: `Composer ${String(i).padStart(2, "0")}`, works: i % 3, image_src: i === 4 ? null : `/api/dimage/q${i}`, plays, last_played: plays ? NOW - 2 * DAY : null,
}));
async function bootComposers(t, storage = {}) {
  const c = await bootClient({
    zones: [makeZone()], storage,
    routes: {
      "/api/browse": () => ({ action: "list", list: { title: "Composers", count: 20, level: 0 }, items: COMPOSERS.map((x, i) => ({ title: x.name, subtitle: "2 Compositions", hint: "list", item_key: `k${i}` })) }),
      "GET /api/favourites": (req) => {
        const offset = Number(req.query.offset || 0);
        return { total: COMPOSERS.length, rows: COMPOSERS.slice(offset, offset + 100), counted: true };
      },
    },
  });
  t.after(c.close);
  c.run(`{
    const was = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return this.matches(".lmosaic, .lmosaic canvas") ? { width: 800, height: 500, left: 0, top: 0, right: 800, bottom: 500, x: 0, y: 0 } : was.call(this);
    };
  }`);
  c.click('[data-action="nav"][data-id="composers"]');
  await c.until(() => c.run("wallId(cur())") === "composers" && c.$(".card, .lmosaic"));
  return c;
}

test("Composers has the listening mosaic too: each classical composer as large as how often their music is played", async (t) => {
  const c = await bootComposers(t);
  assert.ok(c.$(".card"), "portraits and names to start with");
  c.click(".plays-toggle");
  await ready(c);
  const m = lm(c);
  assert.equal(m.kind, "composers");
  assert.deepEqual(m.keys.slice(0, 3), ["co0", "co2", "co3"], "most played first");
  const asked = c.callsTo("/api/favourites")[0].query;
  assert.deepEqual([asked.kind, asked.all, asked.sort, asked.asc], ["composers", "1", "name", "1"], "all the classical composers");
  assert.match(c.text(".page-sub"), /^All 20 composers, each as large as how often you’ve played their music: 12 played, 8 never$/);
  assert.equal(c.run('localStorage.getItem("roonweb.wall.composers")'), "plays");
  assert.ok(!c.$("#filterInput") && !c.$(".sideways-toggle"), "no filter box or scrolling across over it");
  // Pointing at one, and its card
  c.run("showMosaicTrack(cur(), 1, [20, 20])");
  assert.match(c.text(".lm-card"), /Composer 02.*2 works.*45 plays · last .*2 of 20/s);
  c.run("showMosaicTrack(cur(), -1)");
  c.run("window.went = []; openComposerByName = (n) => went.push(n)");
  clickTile(c, 1);
  await c.until(() => c.$("#popover.track-card"));
  assert.equal(c.text(".tc-title"), "Composer 02");
  assert.match(c.text(".tc-head"), /2 of 20.*45 plays of their music · last played/s);
  assert.equal(c.text(".tc-artist .tc-what"), "Composer");
  c.click(".tc-artist");
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(went)")), ["Composer 02"], "to their page");
  // The heart: only the favourites
  c.run("Library.favOn.composers = true");
  assert.equal(c.run("String(mosaicQuery(cur()))"), "kind=composers");
  c.run("Library.favOn.composers = false");
  // Off again: the portraits
  c.click(".plays-toggle");
  await c.until(() => c.$(".card"));
  assert.equal(c.run('localStorage.getItem("roonweb.wall.composers")'), "off");
});

test("pointing at a cover or photo brings it out of the mosaic whole, larger than its tile, with the card beside it", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" } });
  await ready(c);
  shapeTiles(c, { 0: { x: 0, y: 0, w: 290, h: 400 }, [ALBUMS.length - 1]: { x: 770, y: 470, w: 20, h: 18 } });
  const m = lm(c), pop = () => c.$(".lm-pop"), box = (el) => ["left", "top", "width", "height"].map((k) => parseFloat(el.style[k]));
  // A small one: the smallest size, over its middle, inside the mosaic
  const i = m.rects.length - 1, r = m.rects[i];
  c.run(`showMosaicTrack(cur(), ${i}, [${r.x + 1}, ${r.y + 1}])`);
  assert.equal(pop().hidden, false);
  assert.equal(c.$(".lm-lens").hidden, true, "no magnifier: the cover itself instead");
  let [x, y, w, h] = box(pop());
  assert.deepEqual([w, h], [180, 180], "a cover: square, until it's loaded and known");
  assert.ok(x >= 4 && y >= 4 && x + w <= 796 && y + h <= 496, "inside the mosaic");
  const cx = Math.max(0, r.x) + r.w / 2;
  assert.ok(Math.abs(x + w / 2 - cx) < 1 || x === 4 || x + w === 796, "over its middle");
  const src = ALBUMS.find((a) => a.key === m.keys[i]).image_src;
  assert.match(pop().querySelector("img").getAttribute("src"), new RegExp(`^${src}\\?w=(256|400)$`), "its cover, at the size it's shown");
  // The card beside it, not over it
  const card = c.$(".lm-card"), cl = parseFloat(card.style.left);
  assert.equal(card.hidden, false);
  assert.ok(cl >= x + w || cl + card.offsetWidth <= x, "beside it");
  // A large one: a little larger than its tile; then, loaded, in its own shape (a wide photo, wide)
  const r0 = m.rects[0];
  c.run("showMosaicTrack(cur(), 0, [5, 5])");
  [x, y, w, h] = box(pop());
  near(h, Math.min(Math.max(r0.h * 1.12, 180), 200), `a little taller than its tile (${r0.h}), at most 2/5 of the mosaic's 500`);
  c.run(`{ const im = document.querySelector(".lm-pop img"); Object.defineProperty(im, "naturalWidth", { value: 600 }); Object.defineProperty(im, "naturalHeight", { value: 300 }); im.onload(); }`);
  const [, , w2, h2] = box(pop());
  assert.ok(Math.abs(w2 / h2 - 2) < 1e-6, "in its own shape: all of it");
  // Gone with the pointer; none for tracks, or for one without a picture
  c.run("showMosaicTrack(cur(), -1)");
  assert.equal(pop().hidden, true);
  ARTISTS[0].image_src = null;
  t.after(() => { ARTISTS[0].image_src = "/api/dimage/p0"; });
  const a = await boot(t, { id: "artists", storage: { "roonweb.wall.artists": "plays" } });
  await ready(a);
  a.run("showMosaicTrack(cur(), 0, [5, 5])");
  assert.equal(a.$(".lm-pop").hidden, true, "no photo: outlined, as before");
  assert.equal(a.$(".lm-hi").hidden, false);
});

test("a cover all of which its tile shows, large, isn't popped out; a tall sliver's is as large as its height says", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.albums": "plays" } });
  await ready(c);
  shapeTiles(c, { 0: { x: 0, y: 0, w: 378, h: 375 }, 1: { x: 400, y: 100, w: 5, h: 170 } });
  const pop = c.$(".lm-pop"), size = () => [pop.style.width, pop.style.height].map((v) => Math.round(parseFloat(v)));
  c.run("showMosaicTrack(cur(), 0, [5, 5])");
  assert.equal(pop.hidden, true, "square, in a nearly square tile");
  assert.equal(c.$(".lm-hi").hidden, false, "outlined instead");
  assert.equal(c.$(".lm-card").hidden, false);
  c.run("cur().lm.shapes.set(0, 2); showMosaicTrack(cur(), 0, [5, 5])");
  assert.equal(pop.hidden, false, "a wide one was cut to fit that tile");
  assert.deepEqual(size(), [400, 200]);
  c.run("showMosaicTrack(cur(), 1, [401, 150])");
  assert.equal(pop.hidden, false);
  assert.deepEqual(size(), [190, 190], "12% taller than the sliver, more than the least there is");
});

test("a popped-out picture: a little taller than its tile, at most 2/5 of the frame's height, in its own shape, inside the frame", async (t) => {
  const c = await boot(t);
  const box = (tile, frame, a) => JSON.parse(c.run(`JSON.stringify(popOutBox(${JSON.stringify(tile)}, ${JSON.stringify(frame)}, ${a}))`));
  const frame = { x: 0, y: 0, w: 1600, h: 1000 };
  let p = box({ x: 500, y: 300, w: 250, h: 250 }, frame, 1);
  assert.deepEqual([p.w, p.h], [280, 280], "12% taller (and as wide, square)");
  assert.deepEqual([p.x + p.w / 2, p.y + p.h / 2], [625, 425], "over its middle");
  p = box({ x: 500, y: 300, w: 700, h: 600 }, frame, 1.5);
  assert.deepEqual([p.w, p.h], [600, 400], "no more than 2/5 of the frame's height, even if smaller than its tile: a photo cut to fit, whole");
  assert.equal(box({ x: 500, y: 300, w: 600, h: 600 }, frame, 1), null, "none when all of it's in its tile already, as large");
  assert.ok(box({ x: 500, y: 300, w: 600, h: 300 }, frame, 1), "but one cut to fit comes out, smaller");
  p = box({ x: 500, y: 300, w: 8, h: 8 }, frame, 1);
  assert.deepEqual([p.w, p.h], [180, 180], "a tiny one's large enough to see");
  p = box({ x: 500, y: 300, w: 200, h: 100 }, { x: 0, y: 0, w: 1600, h: 300 }, 1);
  assert.deepEqual([p.w, p.h], [120, 120], "the least gives way to 2/5 of a low frame");
  p = box({ x: 500, y: 300, w: 300, h: 200 }, frame, 3);
  near(p.h, 224, "a wide photo: as tall");
  near(p.w, 672, "…and as wide as it is");
  p = box({ x: 1550, y: 950, w: 50, h: 50 }, { x: 100, y: 60, w: 1500, h: 950 }, 1);
  assert.deepEqual([p.x + p.w, p.y + p.h], [1596, 1006], "kept inside the frame");
  assert.deepEqual([p.ox, p.oy], [1575 - p.x, 975 - p.y], "growing from the tile's middle");
});
