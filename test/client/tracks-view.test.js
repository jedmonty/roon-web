"use strict";
// The Tracks page's list (public/js/tracks-view.js): tracks under their album's cover, headings for
// letters, years, times and plays, the plays bar, the high-resolution badge, the playing mark, and
// Play and Shuffle for the whole list.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const DAY = 864e5, NOW = Date.now();
// Invented tracks: three albums of four, in album order; plays and last played vary
const ALBUMS = [["Amber Rooms", "Juno Park", 1981], ["Blue Harbour", "The Lanterns", 1994], ["Cedar", "Various Artists", 2003]];
const ROWS = ALBUMS.flatMap(([album, by, year], a) => Array.from({ length: 4 }, (_, k) => ({
  key: String(a * 10 + k), title: `${"ABCDEFGHIJKL"[a * 4 + k]}song ${a}${k}`, album, album_artist: by,
  artist: by === "Various Artists" ? `Guest ${k}` : by, year, plays: [0, 1, 7, 150][k], length: "3:00",
  last_played: [null, NOW - 30 * DAY, NOW - 2 * DAY, NOW - 400 * DAY][k],
  format: ["FLAC 44.1kHz 16bit", "FLAC 96kHz 24bit", "DSD 2.8MHz", "MP3 320kbps"][k], image_src: `/img/${a}`,
})));
async function boot(t, { by = "album", rows = ROWS, np, total = 7424 } = {}) {
  const c = await bootClient({
    zones: [makeZone(np ? { now_playing: { three_line: np } } : {})],
    storage: { "roonweb.sort.tracks": JSON.stringify({ by, asc: true }) },
    routes: {
      "GET /api/favourites": (req) => ({ total, rows: req.query.offset > 0 ? [] : rows }),
      "POST /api/favourites/play-list": (req) => ({ ok: true, count: req.body.shuffle ? 250 : 1000, undo: null }),
    },
  });
  t.after(c.close);
  c.run('S.zoneId = S.zoneId || "z1"');
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.$(".ftable .frow"));
  return c;
}
const names = (els) => els.map((x) => x.textContent.trim());

test("sorted by album, each album's tracks come under its cover, shown once", async (t) => {
  const c = await boot(t);
  const groups = c.$$(".ftable.grouped > .fgroup");
  assert.equal(groups.length, 3);
  assert.deepEqual(names(c.$$(".fgroup .fg-album")), ["Amber Rooms", "Blue Harbour", "Cedar"]);
  assert.equal(groups[0].querySelectorAll(".frow").length, 4);
  assert.equal(c.$$(".fg-art img").length, 3, "one cover for each album, not each track");
  const cover = groups[1].querySelector(".fg-art");
  assert.equal(cover.dataset.action, "open-album");
  assert.equal(cover.dataset.title, "Blue Harbour");
  assert.match(groups[2].querySelector(".fg-sub").textContent, /Various Artists.*2003/);
  assert.equal(c.$$(".fsec").length, 0, "no headings in album groups");
  assert.ok(c.$(".fhead .fh-covers [data-fav-sort='album']"), "the Album sort heads the covers' column");
  // On a phone, a row under its cover names only a guest artist, not the album again
  assert.equal(groups[0].querySelector(".f-mobile"), null);
  assert.equal(groups[2].querySelector(".frow .f-mobile").textContent.trim(), "Guest 0");
});

test("by artist, groups only where Roon keeps an album's tracks together", async (t) => {
  const c = await boot(t, { by: "artist" });
  assert.equal(c.$$(".fgroup").length, 3, "runs of four: grouped");
  const mixed = ROWS.map((r, i) => ({ ...r, album: `Single ${i}` }));
  const d = await boot(t, { by: "artist", rows: mixed });
  assert.equal(d.$$(".fgroup").length, 0, "every track a different album: a plain table");
  assert.equal(d.$$(".ftable .frow").length, 12);
  assert.ok(d.$(".frow .f-art"), "with each track's own cover");
  assert.equal(d.$$(".fsec").length, 0, "and no headings");
});

test("more rows join the last album's group, then start their own", async (t) => {
  const c = await boot(t, { total: 20 });
  const more = [
    { ...ROWS[8], key: "90", title: "Mid song" }, // more of Cedar
    { ...ROWS[0], key: "91", title: "Nsong", album: "Dusk", album_artist: "Ida Marsh", artist: "Ida Marsh" },
  ];
  await c.run(`(() => { const p = cur(), from = p.items.length; p.items.push(...${JSON.stringify(more)}); appendFavourites(p, from); })()`);
  const groups = c.$$(".ftable > .fgroup");
  assert.deepEqual(names(groups.map((g) => g.querySelector(".fg-album"))), ["Amber Rooms", "Blue Harbour", "Cedar", "Dusk"]);
  assert.equal(groups[2].querySelectorAll(".frow").length, 5, "Mid song went into Cedar's group");
  assert.deepEqual(c.$$(".frow").map((r) => Number(r.dataset.favTrack)), [...Array(14).keys()], "rows in order, each its own item");
});

test("headings: a letter, a year, a time or a count of plays starts each section", async (t) => {
  const byName = await boot(t, { by: "title", rows: [...ROWS].sort((a, b) => (a.title < b.title ? -1 : 1)) });
  assert.deepEqual(names(byName.$$(".fsec")), [..."ABCDEFGHIJKL"]);
  assert.equal(byName.$(".fsec").getAttribute("role"), "heading");
  assert.ok(byName.$(".fsec + .frow"), "each heading right before its first track");

  const byYear = await boot(t, { by: "released" });
  assert.deepEqual(names(byYear.$$(".fsec")), ["1981", "1994", "2003"]);

  const recent = [...ROWS].sort((a, b) => (b.last_played || 0) - (a.last_played || 0));
  const byLast = await boot(t, { by: "last_played", rows: recent });
  const heads = names(byLast.$$(".fsec"));
  assert.equal(heads[0], "This week");
  assert.equal(heads.at(-1), "Never played");
  assert.ok(heads.includes(String(new Date(NOW - 400 * DAY).getFullYear())), "over a year ago: its year");
  assert.equal(new Set(heads).size, heads.length, "each once");

  const byPlays = await boot(t, { by: "most_played", rows: [...ROWS].sort((a, b) => b.plays - a.plays) });
  assert.deepEqual(names(byPlays.$$(".fsec")), ["Played 100 times or more", "Played 5 to 9 times", "Played once", "Never played"]);
});

test("when it was last played, in words", async (t) => {
  const c = await boot(t);
  const at = (d) => c.run(`playedWhen(${d.getTime()}, new Date(2026, 11, 21, 15))`);
  assert.equal(at(new Date(2026, 11, 21, 9)), "Today");
  assert.equal(at(new Date(2026, 11, 20, 23)), "Yesterday");
  assert.equal(at(new Date(2026, 11, 16)), "This week");
  assert.equal(at(new Date(2026, 11, 2)), c.run("new Date(2026, 11, 2).toLocaleDateString(undefined, { month: 'long' })"));
  assert.equal(at(new Date(2026, 0, 5)), c.run("new Date(2026, 0, 5).toLocaleDateString(undefined, { month: 'long' })"));
  assert.equal(c.run(`playedWhen(${new Date(2025, 11, 25).getTime()}, new Date(2026, 2, 10))`), c.run("new Date(2025, 11, 25).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })"), "last year: with its year");
  assert.equal(at(new Date(2025, 11, 25)), "2025", "12 months ago or more: the year");
  assert.equal(at(new Date(2023, 4, 1)), "2023");
  assert.equal(c.run("playedWhen(null)"), "Never played");
});

test("a badge for high-resolution files, and a bar for plays", async (t) => {
  const c = await boot(t);
  const badge = (f) => c.run(`hiResBadge(${JSON.stringify(f)})`);
  assert.equal(badge("FLAC 44.1kHz 16bit"), "", "CD quality: none");
  assert.equal(badge("MP3 320kbps"), "");
  assert.equal(badge("FLAC 96kHz 24bit"), "24/96");
  assert.equal(badge("FLAC 88.2kHz 24bit"), "24/88.2");
  assert.equal(badge("FLAC 44.1kHz 24bit"), "24/44.1");
  assert.equal(badge("DSD 2.8MHz"), "DSD64");
  assert.equal(badge("DSD 5.6MHz 1bit"), "DSD128");
  assert.equal(badge("DSD256"), "DSD256");
  const first = c.$(".fgroup");
  assert.deepEqual(names([...first.querySelectorAll(".fbadge")]), ["24/96", "DSD64"]);
  const bars = [...first.querySelectorAll(".f-plays")].map((p) => p.querySelector(".pbar"));
  assert.equal(bars[0], null, "never played: no bar");
  const p = bars.slice(1).map((b) => Number(b.style.getPropertyValue("--p")));
  assert.ok(p[0] > 0 && p[0] < p[1] && p[1] < p[2] && p[2] <= 1, `longer for more plays: ${p}`);
});

test("the track playing now is marked, and the mark follows what plays", async (t) => {
  const c = await boot(t, { np: { line1: "Fsong 11", line2: "The Lanterns", line3: "Blue Harbour" } });
  assert.deepEqual(names(c.$$(".frow.playing .f-name")), ["Fsong 11"]);
  c.run('Object.assign(zone().now_playing.three_line, { line1: "Asong 00", line3: "Amber Rooms" }); renderPlayer()');
  await c.until(() => c.$(".frow.playing .f-name")?.textContent === "Asong 00");
  assert.equal(c.$$(".frow.playing").length, 1);
  c.run('Object.assign(zone().now_playing.three_line, { line1: "Asong 00", line3: "Another Album" }); renderPlayer()');
  await c.until(() => !c.$(".frow.playing"));
});

test("Play and Shuffle play the whole list, as it's sorted and filtered", async (t) => {
  const c = await boot(t);
  c.click('[data-action="tracks-play"]');
  await c.until(() => c.callsTo("/api/favourites/play-list").length);
  let call = c.callsTo("/api/favourites/play-list").at(-1);
  assert.deepEqual([call.query.kind, call.query.sort, call.query.asc, call.body.shuffle, call.body.zone_id], ["tracks", "album", "1", false, "z1"]);
  await c.until(() => /Playing 1,000 tracks/.test(c.text("#toast") || ""));
  c.run('cur().q = "song"');
  c.click('[data-action="tracks-shuffle"]');
  await c.until(() => c.callsTo("/api/favourites/play-list").length === 2);
  call = c.callsTo("/api/favourites/play-list").at(-1);
  assert.equal(call.body.shuffle, true);
  assert.equal(call.query.q, "song");
  await c.until(() => /Shuffling 250 tracks/.test(c.text("#toast") || ""));
});

/* ---------- shelves and the listening mosaic ---------- */

// 40 invented tracks: the first 30 played (30 times down to once), every third of those not for a year; 10 never played
const LIB = Array.from({ length: 40 }, (_, i) => ({
  key: `k${i}`, title: `Tune ${String(i).padStart(2, "0")}`, artist: `Band ${i % 5}`, album: `Record ${Math.floor(i / 4)}`, album_artist: `Band ${i % 5}`,
  plays: i < 30 ? 30 - i : 0, last_played: i < 30 ? NOW - (i % 3 === 0 ? 400 : 2) * DAY : null, length: "3:00", image_src: `/img/t${i}`,
}));
async function bootLib(t, { storage = {}, rows = LIB } = {}) {
  const c = await bootClient({
    zones: [makeZone()],
    storage: { "roonweb.sort.tracks": JSON.stringify({ by: "title", asc: true }), ...storage },
    routes: {
      "GET /api/favourites": (req) => {
        const { sort, asc, offset = 0 } = req.query, out = rows.slice();
        if (sort === "most_played") out.sort((a, b) => (a.plays - b.plays) * (asc === "1" ? 1 : -1));
        return { total: out.length, rows: out.slice(Number(offset), Number(offset) + 100) };
      },
      "/api/favourites/play": () => ({ ok: true }),
    },
  });
  t.after(c.close);
  c.run('S.zoneId = S.zoneId || "z1"');
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.$(".ftable .frow, .lmosaic"));
  return c;
}
const shelf = (c, id) => c.$$(`[data-shelf="${id}"] .strip-card .card-title`).map((x) => x.textContent);

test("shelves above the table: most played, not played lately, never played", async (t) => {
  const c = await bootLib(t);
  await c.until(() => c.$$(".tshelf").length === 3);
  assert.deepEqual(c.$$(".tshelf .tshelf-title").map((h) => h.textContent), ["Your most played", "Not played lately", "Never played"]);
  assert.deepEqual(shelf(c, "most"), LIB.slice(0, 16).map((x) => x.title), "the 16 played most, most first");
  assert.equal(c.$('[data-shelf="most"] .kicker').textContent, "30 plays");
  assert.deepEqual(shelf(c, "lately"), ["Tune 18", "Tune 21", "Tune 24", "Tune 27"], "played often but long ago, and not already on the shelf above");
  const never = shelf(c, "never");
  assert.equal(never.length, 10);
  assert.ok(never.every((n) => Number(n.slice(5)) >= 30), "only tracks never played");
  assert.notDeepEqual(never, never.slice().sort(), "in a shuffled order");
  assert.ok(c.$("#tShelves + .ftable"), "above the table");
});

test("a shelf plays: all of it, one track, or the track's menu", async (t) => {
  const c = await bootLib(t);
  await c.until(() => c.$('[data-action="tshelf-play"][data-shelf="most"]'));
  c.click('[data-action="tshelf-play"][data-shelf="most"]');
  await c.until(() => c.callsTo("/api/favourites/play").length === 1);
  assert.deepEqual(c.callsTo("/api/favourites/play")[0].body.keys, LIB.slice(0, 16).map((x) => x.key));
  assert.equal(c.callsTo("/api/favourites/play")[0].body.mode, "now");
  c.click('[data-action="tshelf-quick"][data-shelf="lately"][data-i="1"]');
  await c.until(() => c.callsTo("/api/favourites/play").length === 2);
  assert.deepEqual(c.callsTo("/api/favourites/play")[1].body.keys, ["k21"]);
  c.click('[data-action="tshelf-open"][data-shelf="most"][data-i="0"]');
  await c.until(() => c.$("#popover button"));
  assert.ok(c.$$("#popover button").some((b) => b.textContent.includes("Play From Here")));
});

test("no shelves while filtering, nor when too few tracks for them", async (t) => {
  const c = await bootLib(t);
  await c.until(() => c.$$(".tshelf").length === 3);
  c.run('cur().q = "Tune"; Library.frame = null; renderFavourites(cur())');
  assert.equal(c.$("#tShelves"), null);
  const few = await bootLib(t, { rows: LIB.slice(27, 33) }); // three played, three not
  await few.until(() => few.run("!!(cur().shelves && cur().shelves.list)"));
  assert.equal(few.$$(".tshelf").length, 0, "fewer than four for each");
});

test("the listening mosaic: the most played, larger the more they've been played", async (t) => {
  const c = await bootLib(t);
  c.click('[data-action="tracks-mosaic"]');
  await c.until(() => c.$(".lm-tile"));
  assert.equal(c.run('localStorage.getItem("roonweb.wall.tracks")'), "on", "remembered");
  assert.equal(c.$(".ftable"), null, "in place of the table");
  assert.equal(c.$("#fSentinel"), null, "and loads no more of the list");
  const tiles = c.$$(".lm-tile");
  assert.equal(tiles.length, 30, "only tracks that have been played");
  assert.deepEqual(tiles.slice(0, 3).map((x) => x.dataset.title), ["Tune 00", "Tune 01", "Tune 02"], "most played first");
  const size = (x) => Number(x.className.match(/lm-s(\d)/)[1]);
  assert.deepEqual(tiles.map(size), [...tiles.map(size)].sort((a, b) => b - a), "never smaller before larger");
  assert.equal(size(tiles[0]), 3);
  assert.equal(size(tiles.at(-1)), 1);
  assert.match(tiles[0].getAttribute("aria-label"), /Tune 00, Band 0, 30 plays/);
  assert.equal(tiles[0].querySelector(".lm-name").textContent, "Tune 00", "the name on it");
  assert.equal(c.$$(".lmosaic img").length, 0, "no covers: the tracks of an album would all look the same");
  const colour = (x) => x.style.getPropertyValue("--c");
  assert.match(colour(tiles[0]), /^hsl\(\d+ \d+% (7[89]|8\d)%\)$/, "a light colour");
  assert.ok(new Set(tiles.map(colour)).size > 20, "of many hues");
  assert.equal(c.run(`mosaicColour("k3")`), colour(tiles[3]), "the same for the same track each time");
  assert.match(c.text(".page-sub"), /Your 30 most played tracks/);
  c.click(tiles[4]);
  await c.until(() => c.$("#popover button"));
  assert.match(c.text("#popover"), /Tune 04/);
  c.click('[data-action="tracks-mosaic"]');
  await c.until(() => c.$(".ftable .frow"));
  assert.equal(c.run('localStorage.getItem("roonweb.wall.tracks")'), "off");
});

test("the mosaic with nothing played says so; the choice is on the Settings page too", async (t) => {
  const c = await bootLib(t, { storage: { "roonweb.wall.tracks": "on" }, rows: LIB.slice(30) });
  await c.until(() => c.$(".lmosaic .empty"));
  assert.match(c.text(".lmosaic"), /Nothing played yet/);
  assert.ok(c.run('listChoices("tracks").some((x) => x.id === "wall-tracks")'));
});

test("a shelf folds away to its heading, and stays folded", async (t) => {
  const c = await bootLib(t);
  await c.until(() => c.$$(".tshelf").length === 3);
  const fold = (id) => c.$(`[data-action="tshelf-fold"][data-shelf="${id}"]`);
  assert.equal(fold("lately").getAttribute("aria-expanded"), "true");
  c.click(fold("lately"));
  assert.equal(fold("lately").getAttribute("aria-expanded"), "false");
  assert.equal(c.$("#tshelf-lately").hidden, true, "its covers are put away");
  assert.ok(c.$('[data-shelf="lately"].closed'));
  assert.equal(c.$("#tshelf-most").hidden, false, "the others stay open");
  assert.ok(c.$('[data-action="tshelf-play"][data-shelf="lately"]'), "it can still be played");
  assert.equal(c.run('localStorage.getItem("roonweb.tshelf.lately")'), "closed");
  // Remembered when the page is drawn again
  c.run("Library.frame = null; renderFavourites(cur())");
  await c.until(() => c.$("#tshelf-lately"));
  assert.equal(c.$("#tshelf-lately").hidden, true);
  c.click(fold("lately"));
  assert.equal(c.$("#tshelf-lately").hidden, false);
  assert.equal(c.run('localStorage.getItem("roonweb.tshelf.lately")'), "open");
});
