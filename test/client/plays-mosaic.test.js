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
  assert.match(c.text(".page-sub"), /^All 20 albums, each as large as how often you’ve played its tracks: 12 played, 8 never \(dimmed\)$/);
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

test("its layout is also a choice in Settings, three for Albums and Artists; an older saved one still counts", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.artists": "plays", "roonweb.wall.albums": "on" } });
  const options = (id) => JSON.parse(c.run(`JSON.stringify(listChoices("${id}").find((x) => x.id === "wall-${id}").options.map((o) => o[0]))`));
  assert.deepEqual(options("albums"), ["off", "on", "plays"]);
  assert.deepEqual(options("artists"), ["off", "on", "plays"]);
  assert.deepEqual(options("composers"), ["off", "on"], "Composers: plays aren't counted by composer");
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
  assert.deepEqual(c.$$(".tc-acts .menu-item").map((x) => x.textContent.trim()), ["Play Now", "Add Next", "Queue", "Start Radio"], "the album menu's");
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
  assert.match(c.text(".page-sub"), /^All 20 artists, each as large as how often you’ve played its tracks: 12 played, 8 never \(dimmed\)$/);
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
  assert.equal(c.$(".tc-acts"), null, "nothing to play from here");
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
