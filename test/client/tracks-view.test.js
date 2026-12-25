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
async function bootLib(t, { storage = {}, rows = LIB, routes = {}, setup = "" } = {}) {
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
      ...routes,
    },
  });
  t.after(c.close);
  c.run('S.zoneId = S.zoneId || "z1"');
  if (setup) c.run(setup);
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.$(".ftable .frow, .lmosaic, .page .empty"));
  return c;
}
const shelf = (c, id) => c.$$(`[data-shelf="${id}"] .strip-card .card-title`).map((x) => x.textContent);

test("shelves above the table: most played, not played lately, never played", async (t) => {
  const c = await bootLib(t);
  await c.until(() => c.$$(".tshelves:not(.waiting) .tshelf").length === 3);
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
  await c.until(() => c.$('.tshelves:not(.waiting) [data-action="tshelf-play"][data-shelf="most"]'));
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
  await c.until(() => c.$$(".tshelves:not(.waiting) .tshelf").length === 3);
  c.run('cur().q = "Tune"; Library.frame = null; renderFavourites(cur())');
  assert.equal(c.$("#tShelves"), null);
  const few = await bootLib(t, { rows: LIB.slice(27, 33) }); // three played, three not
  await few.until(() => few.run("!!(cur().shelves && cur().shelves.list)"));
  assert.equal(few.$$(".tshelf").length, 0, "fewer than four for each");
});

/* ---------- the listening mosaic (listening-mosaic.js) ---------- */

// jsdom lays nothing out: the mosaic gets a size of its own, w x h
function sizeMosaic(c, w, h) {
  c.run(`{
    const was = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      return this.matches(".lmosaic, .lmosaic canvas") ? { width: ${w}, height: ${h}, left: 0, top: 0, right: ${w}, bottom: ${h}, x: 0, y: 0 } : was.call(this);
    };
    if (cur().lm) { cur().lm.w = 0; paintMosaic(cur()); }
  }`);
}
const lm = (c) => JSON.parse(c.run("JSON.stringify({ titles: cur().lm.rows.map((t) => t.title), plays: cur().lm.rows.map((t) => t.plays), rects: cur().lm.rects, w: cur().lm.w, h: cur().lm.h })"));
async function openMosaic(t, opts, [w, h] = [800, 500]) {
  const c = await bootLib(t, opts);
  sizeMosaic(c, w, h);
  c.click('[data-action="tracks-mosaic"]');
  await c.until(() => c.run("!!(cur().lm && cur().lm.rects)"));
  return c;
}
const area = (r) => r.w * r.h;

test("the listening mosaic: every track, played or not, each as large as how often it's been played", async (t) => {
  const c = await openMosaic(t);
  assert.equal(c.run('localStorage.getItem("roonweb.wall.tracks")'), "on", "remembered");
  assert.equal(c.$(".ftable"), null, "in place of the table");
  assert.equal(c.$("#fSentinel"), null, "and loads no more of the list");
  assert.ok(c.$(".lmosaic canvas"), "drawn on a canvas");
  const m = lm(c);
  assert.equal(m.titles.length, 40, "every track, the never played too");
  assert.deepEqual(m.titles.slice(0, 3), ["Tune 00", "Tune 01", "Tune 02"], "most played first");
  assert.deepEqual(m.plays, [...m.plays].sort((a, b) => b - a));
  // In proportion: 6 plays twice the size of 3; never played half of one play
  const at = (plays) => m.rects[m.plays.indexOf(plays)];
  assert.ok(Math.abs(area(at(6)) / area(at(3)) - 2) < 1e-9, "6 plays: twice 3");
  assert.ok(Math.abs(area(at(30)) / area(at(1)) - 30) < 1e-9, "30 plays: 30 times 1");
  assert.ok(Math.abs(area(at(0)) / area(at(1)) - .5) < 1e-9, "never played: half of once");
  const sizes = m.rects.map(area);
  assert.ok(sizes.every((v, i) => i === 0 || v <= sizes[i - 1] + 1e-9), "never larger than one played more");
  assert.ok(new Set(m.plays.filter(Boolean)).size === new Set(sizes.slice(0, 30).map((v) => v.toFixed(6))).size, "a size for every count of plays");
  assert.match(c.text(".page-sub"), /All 40 tracks, each as large as how often you’ve played it: 30 played, 10 never/);
  assert.equal(c.$$(".lmosaic img").filter((im) => !im.closest(".lm-pop")).length, 0, "no covers (only its album's, pointed at)");
  // Colours from deep to light and soft to vivid, every hue; names in dark or white, whichever reads better
  const tints = JSON.parse(c.run(`JSON.stringify(Array.from({ length: 3000 }, (_, i) => mosaicTint("t" + i)))`)).map((t) => {
    const [h, s, l] = t.fill.match(/^hsl\((\d+) (\d+)% (\d+)%\)$/).slice(1).map(Number);
    return { h, s, l, ink: t.ink };
  });
  const span = (f) => [Math.min(...tints.map(f)), Math.max(...tints.map(f))];
  assert.deepEqual(span((t) => t.l), [30, 82], "deep to light");
  assert.deepEqual(span((t) => t.s), [30, 72], "soft to vivid, never neon");
  assert.ok(new Set(tints.map((t) => Math.floor(t.h / 30))).size === 12, "every hue");
  assert.ok(tints.every((t) => t.h < 40 || t.h > 170 || t.l >= 46), "no muddy deep yellows or greens");
  const white = tints.filter((t) => t.ink === "#fff");
  assert.ok(white.length > 300 && white.length < 1500, `white names on the deeper ones: ${white.length}`);
  const contrast = (t) => { const y = c.run(`hslLuminance(${t.h}, ${t.s}, ${t.l})`), ink = t.ink === "#fff" ? 1 : .0098; return (Math.max(y, ink) + .05) / (Math.min(y, ink) + .05); };
  assert.ok(tints.slice(0, 400).every((t) => contrast(t) >= 4.1), "the name always reads well");
  assert.match(c.run("mosaicColour('k35', true)"), /^hsl\(\d+ (1\d|2\d|3[0-4])% (7[6-9]|8\d|9[0-2])%\)$/, "paler, never played");
  assert.equal(c.run("mosaicTint('k35', true).ink"), "#17171d");
  assert.equal(c.run("mosaicColour('k3')"), c.run("mosaicColour('k3')"), "the same for the same track each time");
  c.click('[data-action="tracks-mosaic"]');
  await c.until(() => c.$(".ftable .frow"));
  assert.equal(c.run('localStorage.getItem("roonweb.wall.tracks")'), "off");
});

test("the mosaic fills its space exactly, without overlaps, and fits it again when the window changes", async (t) => {
  const c = await openMosaic(t);
  const fills = (m) => {
    const sum = m.rects.reduce((s, r) => s + area(r), 0);
    assert.ok(Math.abs(sum - m.w * m.h) < 1e-6, `all of ${m.w} x ${m.h}: ${sum}`);
    for (const r of m.rects) assert.ok(r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.w <= m.w + 1e-6 && r.y + r.h <= m.h + 1e-6, "inside it");
    for (let i = 0; i < m.rects.length; i++) for (let j = i + 1; j < m.rects.length; j++) {
      const a = m.rects[i], b = m.rects[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      assert.ok(ox <= 1e-6 || oy <= 1e-6, `${i} and ${j} don't overlap`);
    }
  };
  fills(lm(c));
  sizeMosaic(c, 390, 700); // a phone
  const m = lm(c);
  assert.deepEqual([m.w, m.h], [390, 700]);
  fills(m);
  // As square as the treemap can: the larger ones, not long strips
  const top = m.rects.slice(0, 10).map((r) => Math.max(r.w / r.h, r.h / r.w));
  assert.ok(Math.max(...top) < 3, `nearly square: ${top.map((v) => v.toFixed(2))}`);
});

test("the treemap, on its own: exact areas, any shape, any number", async (t) => {
  const c = await bootLib(t);
  const run = (weights, w, h) => JSON.parse(c.run(`JSON.stringify(treemap(${JSON.stringify(weights)}, 0, 0, ${w}, ${h}))`));
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const many = Array.from({ length: 3000 }, () => Math.floor(1 / Math.pow(rand(), 1.2)) || .5).sort((a, b) => b - a);
  for (const [weights, w, h] of [[[1], 300, 200], [[5, 5], 100, 400], [[9, 3, 2, 1, 1, .5], 640, 360], [many, 1500, 700]]) {
    const rects = run(weights, w, h), total = weights.reduce((s, v) => s + v, 0);
    assert.equal(rects.length, weights.length);
    rects.forEach((r, i) => assert.ok(Math.abs(area(r) - (weights[i] / total) * w * h) < 1e-6 * w * h, `${weights.length}: #${i} in proportion`));
  }
  assert.deepEqual(run([], 100, 100), []);
  assert.deepEqual(run([1, 2], 0, 100), [null, null], "no room: nothing");
});

test("pointing at a track: a card with its details, and a magnifier over small ones without a cover; a click opens its menu", async (t) => {
  const c = await openMosaic(t);
  const m = lm(c), r = m.rects[4];
  c.run("showMosaicTrack(cur(), 4, [20, 30])");
  assert.equal(c.$(".lm-card").hidden, false);
  assert.match(c.text(".lm-card"), /Tune 04.*Band 4 · Record 1.*26 plays · last .*5 of 40/s);
  assert.equal(c.$(".lm-hi").hidden, false, "its rectangle outlined");
  assert.ok(Math.abs(parseFloat(c.$(".lm-hi").style.width) - r.w) < .01);
  assert.equal(c.$(".lm-lens").hidden, true, "no magnifier over a large one");
  c.run("showMosaicTrack(cur(), 35, [20, 30])");
  assert.match(c.text(".lm-card"), /Never played/);
  c.run("showMosaicTrack(cur(), -1)");
  assert.equal(c.$(".lm-card").hidden, true, "gone when the pointer leaves");
  // A click on its rectangle
  c.run(`document.querySelector(".lmosaic canvas").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: ${r.x + r.w / 2}, clientY: ${r.y + r.h / 2} }))`);
  await c.until(() => c.$("#popover button"));
  assert.match(c.text("#popover"), /Tune 04/);
  c.run("closePopover()");
  // So small: its album's cover, out of the mosaic; without one, it's magnified
  sizeMosaic(c, 160, 100);
  const small = lm(c).rects[39];
  assert.ok(Math.min(small.w, small.h) < 18, "a small one");
  c.run(`showMosaicTrack(cur(), 39, [${small.x}, ${small.y}])`);
  assert.equal(c.$(".lm-lens").hidden, true, "its cover instead");
  assert.equal(c.$(".lm-pop").hidden, false);
  c.run(`showMosaicTrack(cur(), -1); cur().lm.rows[39].image_src = null; showMosaicTrack(cur(), 39, [${small.x}, ${small.y}])`);
  assert.equal(c.$(".lm-pop").hidden, true, "no cover");
  assert.equal(c.$(".lm-lens").hidden, false, "magnified");
  assert.match(c.text(".lm-card"), /Tune 39/);
});

test("from the keyboard: the arrow keys go from track to track, in order of plays; Enter opens the menu", async (t) => {
  const c = await openMosaic(t);
  const canvas = c.$(".lmosaic canvas"), key = (k) => c.run(`document.querySelector(".lmosaic canvas").dispatchEvent(new KeyboardEvent("keydown", { key: "${k}", bubbles: true }))`);
  assert.equal(canvas.getAttribute("tabindex"), "0");
  assert.match(canvas.getAttribute("aria-label"), /40 tracks/);
  c.run('document.querySelector(".lmosaic canvas").focus()');
  assert.equal(c.run("cur().lm.focus"), 0, "Tab to it: the most played");
  assert.match(c.text(".lm-live"), /Tune 00, Band 0, 30 plays, 1 of 40/);
  key("ArrowRight"); key("ArrowRight");
  assert.equal(c.run("cur().lm.focus"), 2);
  assert.match(c.text(".lm-card"), /Tune 02/);
  key("ArrowLeft");
  assert.equal(c.run("cur().lm.focus"), 1);
  key("End");
  assert.equal(c.run("cur().lm.focus"), 39);
  key("ArrowRight");
  assert.equal(c.run("cur().lm.focus"), 39, "stays at the end");
  key("Enter");
  await c.until(() => c.$("#popover.track-card"));
  assert.match(c.text("#popover"), /Tune 39/);
  assert.ok(c.run('document.activeElement.matches(".tc-album")'), "in the card, on its album");
  c.run('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
  assert.ok(c.$("#popover").hidden);
  assert.ok(c.run('document.activeElement.matches(".lmosaic canvas")'), "back on the mosaic");
});

// Roon's search, as findByName walks it, for artists' photos: each "Band n" has the image key art-n
const BROWSE = {
  "/api/browse": (req) => {
    const b = req.body || {};
    if (b.input) return { action: "list", list: { title: "Search" }, items: [{ hint: "list", title: "Artists", item_key: `cat:${b.input}` }] };
    if (String(b.item_key).startsWith("cat:")) { const name = b.item_key.slice(4); return { action: "list", list: {}, items: [{ hint: "list", title: name, subtitle: "", item_key: `artist:${name}` }] }; }
    if (String(b.item_key).startsWith("artist:")) return { action: "list", list: { title: b.item_key.slice(7), image_key: `art-${b.item_key.slice(-1)}` }, items: [] };
    return { action: "list", list: {}, items: [] };
  },
};

test("clicking a track opens its card: its album and artists, with their pictures, to go to, and what to play", async (t) => {
  const c = await openMosaic(t, { routes: BROWSE });
  const open = (i) => {
    const r = lm(c).rects[i];
    c.run(`document.querySelector(".lmosaic canvas").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: ${r.x + r.w / 2}, clientY: ${r.y + r.h / 2} }))`);
  };
  open(4);
  await c.until(() => c.$("#popover.track-card"));
  assert.equal(c.text(".tc-title"), "Tune 04");
  // It opens where the click was: below and to its right, or turned the other way near the window's edges
  const r4 = lm(c).rects[4], at = c.$(".lm-at").style;
  assert.deepEqual([parseFloat(at.left), parseFloat(at.top)].map((v) => Math.round(v)), [Math.round(r4.x + r4.w / 2), Math.round(r4.y + r4.h / 2)], "the point clicked");
  const place = (left, top) => JSON.parse(c.run(`JSON.stringify(S.pop.place({ left: ${left}, top: ${top}, right: ${left + 1}, bottom: ${top + 1}, width: 1, height: 1 }, 400, 300))`));
  c.run("window.innerWidth = 1200; window.innerHeight = 800");
  assert.deepEqual(place(100, 200), { left: 100, top: 200 }, "its corner at the click");
  assert.deepEqual(place(1000, 200), { left: 600, top: 200 }, "to the left of it near the right edge");
  assert.deepEqual(place(100, 700), { left: 100, top: 400 }, "above it near the bottom");
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(S.pop.place({ left: 700, top: 250, right: 701, bottom: 251, width: 1, height: 1 }, 400, 700))")), { left: 700, top: 12 }, "too tall either way: inside the window");
  assert.match(c.text(".tc-head"), /5 of 40 · 3:00.*26 plays · last played/s);
  const album = c.$(".tc-album");
  assert.equal(album.dataset.title, "Record 1");
  assert.equal(album.dataset.artist, "Band 4");
  assert.match(c.text(".tc-album"), /Album\s*Record 1\s*Band 4/);
  assert.match(album.querySelector("img").getAttribute("src"), /^\/img\/t4/, "its cover");
  assert.deepEqual(c.$$(".tc-artist").map((x) => x.dataset.name), ["Band 4"]);
  assert.equal(c.text(".tc-artist .tc-initials"), "B4", "initials until Roon's photo comes");
  await c.until(() => c.$(".tc-artist img"));
  assert.match(c.$(".tc-artist img").getAttribute("src"), /^\/api\/image\/art-4\?w=240/, "the artist's photo from Roon");
  assert.ok(!c.$(".tc-artist .has-photo"), "shown once it's loaded");
  c.run('document.querySelector(".tc-artist img").dispatchEvent(new Event("load"))');
  assert.ok(c.$(".tc-artist .tc-pic.has-photo"));
  assert.deepEqual(c.$$(".tc-acts .menu-item").map((x) => x.textContent.trim()), ["Play Now", "Play From Here", "Add Next", "Queue", "Add to playlist", "Add to Listen Later"]);
  // Play Now plays it
  c.click(".tc-acts .menu-item");
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.deepEqual(c.callsTo("/api/favourites/play")[0].body.keys, ["k4"]);
  assert.ok(c.$("#popover").hidden, "and the card closes");
  // Going to the album, or the artist
  c.run("window.went = []; openAlbumByName = (title, artist) => went.push(['album', title, artist]); openArtistByName = (name) => went.push(['artist', name])");
  open(4);
  await c.until(() => c.$("#popover.track-card"));
  c.click(".tc-album");
  assert.ok(c.$("#popover").hidden, "the card closes first");
  open(7);
  await c.until(() => c.$("#popover.track-card"));
  c.click(".tc-artist");
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(went)")), [["album", "Record 1", "Band 4"], ["artist", "Band 2"]]);
  assert.equal(c.run("artistPhotos.size") >= 1, true, "photos found once, for the next time");
});

test("the mosaic's names are in regular type, not bold", async (t) => {
  const c = await openMosaic(t);
  const fonts = c.run(`(() => {
    const cv = document.querySelector(".lmosaic canvas"), fonts = [];
    cv.__ctx = new Proxy(cv.getContext("2d"), { set(o, k, v) { if (k === "font") fonts.push(v); o[k] = v; return true; } });
    cur().lm.w = 0;
    paintMosaic(cur());
    return fonts;
  })()`);
  assert.ok(fonts.length > 20, `names written: ${fonts.length}`);
  assert.deepEqual([...new Set(fonts.map((f) => f.split(" ")[0]))], ["400"]);
});


test("the mosaic reads every track, 100 at a time, up to its most", async (t) => {
  const rows = Array.from({ length: 250 }, (_, i) => ({ ...LIB[i % 40], key: `m${i}`, title: `Song ${i}`, plays: 250 - i }));
  let c = await openMosaic(t, { rows });
  assert.equal(lm(c).titles.length, 250);
  const offsets = c.callsTo("/api/favourites").filter((q) => q.query.sort === "most_played" && q.query.asc === "0").map((q) => Number(q.query.offset || 0));
  assert.deepEqual([...new Set(offsets)].sort((a, b) => a - b), [0, 100, 200]);
  c.close();
  c = await bootLib(t, { rows });
  c.run("LISTEN_MOSAIC.most = 150");
  sizeMosaic(c, 800, 500);
  c.click('[data-action="tracks-mosaic"]');
  await c.until(() => c.run("!!(cur().lm && cur().lm.rects)"));
  assert.equal(lm(c).titles.length, 150, "only the most played, when there are more");
  assert.match(c.text(".page-sub"), /The 150 played most of 250 tracks/);
});

test("the track playing now is outlined in the mosaic", async (t) => {
  const c = await openMosaic(t);
  c.run('Object.assign(zone().now_playing.three_line, { line1: "Tune 03", line2: "Band 3", line3: "Record 0" }); renderPlayer()');
  await c.until(() => c.$(".lm-now") && !c.$(".lm-now").hidden);
  assert.ok(Math.abs(parseFloat(c.$(".lm-now").style.width) - lm(c).rects[3].w) < .01);
});

test("the mosaic with no tracks says so, with none played shows them all alike; the choice is on the Settings page too", async (t) => {
  let c = await bootLib(t, { storage: { "roonweb.wall.tracks": "on" }, rows: [] });
  await c.until(() => c.$(".page .empty"));
  assert.equal(c.$(".lmosaic canvas"), null, "nothing to draw");
  assert.ok(c.run('listChoices("tracks").some((x) => x.id === "wall-tracks")'));
  c.close();
  c = await openMosaic(t, { rows: LIB.slice(30) });
  const sizes = lm(c).rects.map(area);
  assert.ok(sizes.every((v) => Math.abs(v - sizes[0]) < 1e-6), "all the same size");
  assert.match(c.text(".page-sub"), /0 played, 10 never/);
  // The list had tracks, its mosaic reads none (they went in the meantime)
  c.run("cur().every = { sig: shelvesSig(cur()), read: Promise.resolve({ rows: [], all: 0 }) }; drawTracksMosaic(cur())");
  await c.until(() => c.$(".lmosaic .empty"));
  assert.match(c.text(".lmosaic"), /No tracks here/);
  assert.equal(c.run("cur().lm"), null);
});

test("a shelf folds away to its heading, and stays folded", async (t) => {
  const c = await bootLib(t);
  await c.until(() => c.$$(".tshelves:not(.waiting) .tshelf").length === 3);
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

test("while the connector is still counting plays, the mosaic says so and the shelves wait; both come once counted", async (t) => {
  let counted = false;
  const c = await bootLib(t, {
    setup: "SHELF.recount = 60",
    routes: { "GET /api/favourites": (req) => {
      const { sort, asc, offset = 0 } = req.query, out = LIB.map((x) => (counted === true ? x : { ...x, plays: null, last_played: null }));
      if (sort === "most_played") out.sort((a, b) => ((a.plays || 0) - (b.plays || 0)) * (asc === "1" ? 1 : -1));
      return { total: out.length, rows: out.slice(Number(offset), Number(offset) + 100),
        ...(counted === true ? { counted } : counted === "no" ? { counted: false, counting: false, count_error: "history is down" } : { counted: false, counting: true }) };
    } },
  });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(c.$$(".tshelves:not(.waiting) .tshelf").length, 0, "no shelves yet");
  assert.equal(c.$$(".tshelves.waiting .tshelf").length, 3, "only their places");
  assert.ok(c.callsTo("/api/favourites").filter((q) => q.query.sort === "most_played").length > 3, "asked again");
  sizeMosaic(c, 800, 500);
  c.click('[data-action="tracks-mosaic"]');
  await c.until(() => /Counting your plays/.test(c.text(".lmosaic")));
  assert.equal(c.$(".lmosaic canvas"), null, "no mosaic of zeros");
  counted = true;
  await c.until(() => c.run("!!(cur().lm && cur().lm.rects)"));
  assert.equal(lm(c).plays[0], 30, "counted");
  // When they can't be counted, it says why
  counted = "no";
  c.run("cur().every = null; drawTracksMosaic(cur())");
  await c.until(() => /couldn’t read your play history from Roon \(history is down\)/.test(c.text(".lmosaic")));
  counted = true;
  await c.until(() => c.$(".lmosaic canvas"));
  c.click('[data-action="tracks-mosaic"]');
  await c.until(() => c.$$(".tshelves:not(.waiting) .tshelf").length);
  assert.match(c.text('[data-shelf="most"]'), /Tune 00/);
});

test("Tracks is as wide as the window, its table and its mosaic, without the image wall or sideways scrolling", async (t) => {
  const c = await bootLib(t);
  assert.ok(c.$(".page.wide.full"), "full width");
  assert.equal(c.run("fullPage('tracks')"), true);
  assert.equal(c.run("FULL_WIDTH.has('tracks')"), false, "not one of the pages with an image wall");
  assert.equal(c.$('[data-action="wall-toggle"]'), null);
  c.click('[data-action="tracks-mosaic"]');
  await c.until(() => c.$(".lmosaic"));
  assert.ok(c.$(".page.wide.full .lmosaic"));
});

test("pointing at a track in the listening mosaic pops out its album's cover, even over a large tile, with the card beside it", async (t) => {
  const c = await openMosaic(t);
  const m = lm(c), pop = () => c.$(".lm-pop");
  c.run("showMosaicTrack(cur(), 0, [5, 5])");
  assert.equal(pop().hidden, false, "the most played: its tile is large, but shows a colour, not the cover");
  const src = pop().querySelector("img").getAttribute("src");
  assert.equal(src, c.run("thumb(cur().lm.rows[0].image_src, 256)").replace(/256$/, src.split("=").pop()), "its album's cover");
  const h = parseFloat(pop().style.height), r0 = m.rects[0];
  assert.ok(Math.abs(h - Math.min(Math.max(r0.h * 1.12, 180), m.h * .4)) < .01, `a little taller than its tile, at most 2/5 of the mosaic: ${h}`);
  assert.equal(c.$(".lm-lens").hidden, true);
  const card = c.$(".lm-card"), x = parseFloat(pop().style.left), w = parseFloat(pop().style.width), cl = parseFloat(card.style.left);
  assert.ok(cl >= x + w || cl + card.offsetWidth <= x, "the card beside it");
  const last = m.rects.length - 1;
  c.run(`showMosaicTrack(cur(), ${last}, [${m.rects[last].x + 1}, ${m.rects[last].y + 1}])`);
  assert.notEqual(pop().querySelector("img").getAttribute("src"), src, "another's, for another");
  c.run("showMosaicTrack(cur(), -1)");
  assert.equal(pop().hidden, true, "gone with the pointer");
});

/* ---------- as it was last time (kept-lists.js) ---------- */

test("Tracks opens with last time's rows and shelves; what needs a key waits, and nothing is drawn twice", async (t) => {
  const c = await bootLib(t);
  await c.until(() => c.$$(".tshelves:not(.waiting) .tshelf").length === 3);
  const kept = JSON.parse(c.window.localStorage.getItem("roonweb.lastlist.tshelves"));
  assert.equal(kept.rows[0].rows[0].key, undefined);
  assert.equal(kept.rows[0].rows[0].plays, 30);
  const names = c.$$(".frow .f-name").map((e) => e.textContent), shelved = shelf(c, "most"), plays = c.$$(".frow .f-plays").map((e) => e.textContent);
  c.run("openNav('home')");
  await c.tick(20);
  const asked = c.callsTo("/api/favourites").length;
  c.run("openNav('tracks')");
  assert.deepEqual(c.$$(".frow .f-name").map((e) => e.textContent), names, "at once");
  assert.deepEqual(c.$$(".frow .f-plays").map((e) => e.textContent), plays);
  assert.deepEqual(shelf(c, "most"), shelved);
  assert.deepEqual(c.callsTo("/api/favourites").slice(asked).map((q) => q.query.sort), [names.length ? "title" : ""], "the rows are asked for first");
  const row = c.$(".frow"), card = c.$('[data-action="tshelf-quick"][data-shelf="most"][data-i="1"]');
  c.click(card);
  assert.equal(c.callsTo("/api/favourites/play").length, 0, "no key yet");
  await c.until(() => c.callsTo("/api/favourites/play").length === 1);
  assert.deepEqual(c.callsTo("/api/favourites/play")[0].body.keys, [LIB[1].key]);
  assert.ok(row.isConnected && card.isConnected, "the same rows and shelves stay as they are");
  assert.ok(c.callsTo("/api/favourites").filter((q) => q.query.sort === "most_played").every((q) => q.query.ahead === "0"), "nothing read ahead for the shelves");
});

test("the first time, the shelves' places are there from the start; an artist's tracks have none until they're known", async (t) => {
  const c = await bootLib(t);
  c.run("openNav('home'); localStorage.clear(); openNav('tracks')");
  await c.until(() => c.$(".frow"));
  assert.equal(c.$$("#tShelves .tshelf").length, 3);
  c.run("localStorage.clear(); openNarrowed({ artist: 'Ann' }, 'tracks')");
  await c.until(() => c.run("!!cur().only") && c.$(".frow"));
  assert.equal(c.$$("#tShelves.waiting .tshelf").length, 0);
});

/* ---------- the rows ---------- */

test("a row's play button plays just that track, without opening its menu, in the table and in an album's group", async (t) => {
  for (const [by, where] of [["title", ".frow > .f-play"], ["album", ".fgroup .f-line > .f-play"]]) {
    const c = await boot(t, { by });
    assert.equal(c.$$(".f-play").length, ROWS.length);
    assert.equal(c.$$(where).length, ROWS.length);
    c.click(c.$$(where)[5]);
    await c.until(() => c.callsTo("/api/favourites/play").length === 1);
    assert.deepEqual(c.callsTo("/api/favourites/play")[0].body.keys, [ROWS[5].key]);
    assert.equal(c.callsTo("/api/favourites/play")[0].body.mode, "now");
    assert.equal(c.$("#popover button"), null);
  }
});

test("a track never played has no 0; under an album's heading only another artist than the album's is named, and no year", async (t) => {
  const c = await boot(t), rows = c.$$(".frow"), cell = (i, x) => rows[i].querySelector(x).textContent.trim();
  assert.deepEqual([0, 1, 2, 3].map((i) => cell(i, ".f-plays")), ["", "1", "7", "150"]);
  assert.deepEqual([0, 8, 9].map((i) => cell(i, ".f-artist")), ["", "Guest 0", "Guest 1"]);
  assert.equal(rows.filter((x) => x.querySelector(".f-year").textContent).length, 0);
  const plain = await boot(t, { by: "title" });
  assert.equal(plain.$(".frow .f-artist").textContent.trim(), "Juno Park");
  assert.equal(plain.$(".frow .f-year").textContent, "1981");
});

test("Plays and Last played start with the most and the latest; a second click reverses", async (t) => {
  const c = await boot(t, { by: "title" });
  for (const by of ["most_played", "last_played"]) {
    for (const asc of ["0", "1"]) {
      c.click(`[data-fav-sort="${by}"]`);
      await c.until(() => c.callsTo("/api/favourites").some((q) => q.query.sort === by && q.query.asc === asc && q.query.ahead !== "0") && c.$(".frow"));
      assert.equal(c.text(".fsort.on .fsort-arrow"), asc === "1" ? "▲" : "▼");
    }
  }
});

test("while the plays are being counted the page says so, without \"Never played\"; they fill in by themselves once counted", async (t) => {
  let state = { counted: false, counting: true };
  const c = await bootLib(t, {
    setup: "SHELF.recount = 40", storage: { "roonweb.sort.tracks": '{"by":"most_played","asc":false}' },
    routes: { "GET /api/favourites": (req) => {
      const out = LIB.map((x) => (state.counted ? x : { ...x, plays: null, last_played: null })), at = Number(req.query.offset || 0);
      return { total: out.length, rows: out.slice(at, at + 25), ...state };
    } },
  });
  assert.match(c.text(".page-sub"), /40 tracks · counting your plays…/);
  assert.equal(c.$$(".fsec").length, 0);
  assert.equal(c.$(".frow .f-plays").textContent, "");
  c.run("loadFavourites(cur(), false)"); // scrolled on: both blocks are counted later
  await c.until(() => c.$$(".frow").length === 40);
  state = { counted: false, counting: false, count_error: "history is down" };
  await c.until(() => /couldn’t count your plays: history is down/.test(c.text(".page-sub")));
  state = { counted: true };
  await c.until(() => c.$(".frow .f-plays").textContent === "30");
  assert.equal(c.text(".page-sub").trim(), "40 tracks");
  assert.equal(c.$$(".frow .f-plays")[28].textContent, "2");
  assert.ok(c.$$(".fsec").length > 1);
  assert.equal(JSON.parse(c.window.localStorage.getItem("roonweb.lastlist.tracks")).rows[0].plays, 30, "kept with them");
});

test("from a shelf to the album or the artist: at the end of the track's menu, and by the artist under its cover", async (t) => {
  const rows = LIB.map((x, i) => (i ? x : { ...x, artist: "Ann Lee / Bo Ray", album_artist: "Various Artists" }));
  const c = await bootLib(t, { rows });
  await c.until(() => c.$$(".tshelves:not(.waiting) .tshelf").length === 3);
  c.run("window.went = []; openAlbumByName = (...a) => went.push(['album', ...a]); openArtistByName = (...a) => went.push(['artist', ...a]);");
  const items = () => c.$$("#popover .menu-item"), open = async () => {
    c.click('[data-action="tshelf-open"][data-shelf="most"][data-i="0"]');
    await c.until(() => items().length);
  };
  await open();
  assert.deepEqual(items().slice(-3).map((b) => b.textContent.trim()), ["Go to AlbumRecord 0", "Go to ArtistAnn Lee", "Go to ArtistBo Ray"]);
  c.click(items().at(-3));
  await open();
  c.click(items().at(-1));
  const links = c.$$('[data-shelf="most"] .strip-cell')[0].querySelectorAll(".strip-links .artist-link");
  assert.deepEqual([...links].map((b) => b.textContent), ["Ann Lee", "Bo Ray"]);
  assert.equal(c.$(".strip-card .artist-link"), null, "no button inside a button");
  c.click(links[0]);
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(went)")), [["album", "Record 0", "Various Artists"], ["artist", "Bo Ray"], ["artist", "Ann Lee"]]);
  assert.equal(items().length, 0, "the link doesn't open the menu");
  c.click(".frow");
  await c.until(() => items().length);
  assert.ok(!items().some((b) => /Go to/.test(b.textContent)), "the table's rows have links of their own");
});

test("on a page shown as it was last time a menu opens at once; what's picked waits for its key, but not for the plays to be counted", async (t) => {
  let hold = null, counted = true;
  const c = await bootLib(t, { routes: { "GET /api/favourites": async (req) => {
    if (hold) await hold.done;
    const { sort, asc } = req.query, out = LIB.map((x) => ({ ...x, key: hold ? `new-${x.key}` : x.key, ...(counted ? {} : { plays: null, last_played: null }) }));
    if (sort === "most_played" && asc === "1") out.reverse();
    const at = Number(req.query.offset || 0);
    return { total: out.length, rows: out.slice(at, at + 100), counted, counting: !counted };
  } } });
  await c.until(() => c.$$(".tshelves:not(.waiting) .tshelf").length === 3);
  const items = () => c.$$("#popover .menu-item"), item = (n) => items().find((b) => b.textContent.startsWith(n)), played = () => c.callsTo("/api/favourites/play").map((q) => q.body.keys);
  const again = async () => {
    c.run("openNav('home')");
    await c.tick(20);
    hold = {};
    hold.done = new Promise((r) => { hold.go = r; });
    c.run("openNav('tracks')");
  };
  counted = false;
  await again();
  c.click('[data-action="tshelf-open"][data-shelf="most"][data-i="1"]');
  assert.ok(item("Go to Album"), "open straight away");
  c.click(item("Play Now"));
  await c.tick(20);
  assert.equal(played().length, 0, "no key yet");
  hold.go();
  await c.until(() => played().length === 1);
  assert.deepEqual(played()[0], ["new-k1"]);
  c.click('[data-action="tshelf-play"][data-shelf="most"]');
  await c.until(() => played().length === 2);
  assert.equal(played()[1].length, 16);

  // A row's: opened before the list is in, picked after
  await again();
  c.click(c.$$(".frow")[2]);
  assert.ok(item("Play From Here"), "open straight away");
  hold.go();
  await c.until(() => !c.run("!!cur().kept"));
  c.click(item("Play From Here"));
  await c.until(() => played().length === 3);
  assert.deepEqual(played()[2].slice(0, 2), ["new-k2", "new-k3"]);
});
