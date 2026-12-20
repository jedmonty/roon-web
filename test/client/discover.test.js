"use strict";
// The Discover page: the mosaic's bands are always full, and its tiles open and play the right things.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const KINDS = ["artist", "collab", "genre", "album", "musician", "work", "label", "decade"];
const tile = (kind, i) => ({
  id: `${kind}:${i}`, kind, title: kind === "decade" ? null : `${kind} ${i}`, image_src: `/api/dimage/p${kind}${i}`, artist: "Ida Marsh", key: `${i}a`,
  ...(kind === "collab" ? { artists: ["Ida Marsh", "Olin Reyes"], album: "Harbour" } : {}), ...(kind === "work" ? { artists: ["Mara Quill"] } : {}),
  ...(kind === "album" ? { why: "month", year: 1977 } : {}), ...(/genre|label|decade/.test(kind) ? { decade: 1970 } : {}),
});
const deck = (n, from = 0) => Array.from({ length: n }, (_, i) => tile(KINDS[i % KINDS.length], from + i));
const open = async (answer) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/discover": answer, "/api/favourites": () => ({ total: 1, rows: [{ key: "9", title: "So", artist: "X" }] }), "/api/favourites/play": () => ({ ok: true }) } });
  opened.push(c);
  c.run('openNav("discover")');
  return c;
};
const opened = [];
test.afterEach(() => Promise.all(opened.splice(0).map((c) => c.close()))); // also after a failure: an open page keeps the tests from ending

test("every pattern fills its width exactly, for every number of columns", async () => {
  const c = await open(() => ({ available: true, tiles: [] }));
  const wide = { B: 2, T: 1, P: 1 };
  const mosaic = JSON.parse(c.run("JSON.stringify(MOSAIC)"));
  for (const [n, patterns] of Object.entries(mosaic)) for (const p of patterns) assert.equal([...p].reduce((s, b) => s + wide[b], 0), Number(n), `${p} in ${n} columns`);
  assert.deepEqual([343, 800, 1100, 1600, 2400].map((w) => c.run(`mosaicColumns(${w})`)), [2, 3, 4, 6, 8]);
  await c.until(() => /Nothing to discover yet/.test(c.text("#mosaicEnd")));
  await c.close();
});

test("tiles show with what they are, nothing twice, and Discover is marked in the sidebar", async () => {
  const c = await open(() => ({ available: true, tiles: deck(80) }));
  await c.until(() => c.$$(".dt").length);
  const ids = c.$$(".dt .dt-art").map((b) => b.dataset.d);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(c.text(".nav-item.active"), "Discover");
  const label = (k) => (c.$(`.k-${k} .dt-art`) || { getAttribute: () => "" }).getAttribute("aria-label");
  assert.match(label("album"), /^Released this month in 1977: album/);
  assert.match(label("genre"), /^Genre: 1970s genre/);
  await c.close();
});

test("a wider page is laid out again with the same tiles", async () => {
  const c = await open(() => ({ available: true, tiles: deck(80) }));
  await c.until(() => c.$$(".dt").length);
  for (const n of [2, 5, 8]) {
    const r = JSON.parse(c.run(`(() => { const s = Discover.set, before = s.tiles.length - s.left.length; layAgain(s, ${n}); const on = s.bands.flatMap((b) => b.tiles.map((t) => t.tile.n)); return JSON.stringify({ before, on, left: s.left.length, all: s.tiles.length }); })()`));
    assert.ok(r.on.length >= Math.min(r.before, r.all - 12), `${n} columns show as many`);
    assert.equal(new Set(r.on).size, r.on.length);
    assert.equal(r.on.length + r.left, r.all, "none is lost");
  }
  await c.close();
});

test("a genre from one decade opens its albums, at an address of its own; an album plays by its key", async () => {
  const c = await open(() => ({ available: true, tiles: deck(80) }));
  await c.until(() => c.$(".k-genre .dt-art") && c.$(".k-album .hover-play"));
  c.click(".k-album .hover-play");
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.equal(c.callsTo("/api/favourites/play")[0].body.kind, "album");
  c.click(".k-genre .dt-art");
  await c.until(() => c.$(".fgrid .card"));
  const q = c.callsTo("/api/favourites")[0].query;
  assert.match(q.genre, /^genre \d+$/);
  assert.equal(q.decade, "1970");
  assert.match(c.text(".page-title"), /^1970s genre/);
  assert.match(c.window.location.hash, /^#\/only\/genre\/genre%20\d+\/1970$/);
  assert.equal(c.$(".fav-toggle"), null);
  await c.close();
});

test("leaving and coming back keeps the selection; Shuffle brings another, and one that fails leaves this one", async () => {
  let n = 0, broken = false;
  const c = await open(() => (broken ? { __status: 500, body: { error: "Roon is busy" } } : { available: true, tiles: deck(80, 1000 * n++) }));
  await c.until(() => c.$$(".dt").length);
  const shows = (from) => c.$$(".dt .dt-art").every((b) => { const i = Number((/(\d+)$/.exec(b.getAttribute("aria-label")) || [0, from])[1]); return i >= from && i < from + 100; });
  assert.ok(shows(0));
  c.run('openNav("home")');
  assert.equal(c.$$(".dt").length, 0);
  c.run('openNav("discover")');
  assert.ok(c.$$(".dt").length && shows(0));
  const asked = () => c.callsTo("/api/discover").length;
  broken = true;
  const before = asked();
  c.click('[data-action="discover-shuffle"]');
  await c.until(() => asked() > before && !c.run("Discover.shuffling"));
  assert.ok(c.$$(".dt").length && shows(0));
  broken = false;
  c.click('[data-action="discover-shuffle"]');
  await c.until(() => c.$$(".dt").length && !shows(0));
  assert.equal(c.text("#announce"), "Another selection");
  await c.close();
});

test("more tiles are asked for as they run out, until hardly any are new", async () => {
  let asked = 0;
  const c = await open(() => ({ available: true, tiles: deck(40, 20 * Math.min(asked++, 3)) }));
  await c.until(() => c.$$(".dt").length);
  c.run("moreDiscover(cur())"); // as scrolling down does; nothing has a height here, so it goes on to the end
  await c.until(() => /That’s this selection/.test(c.text("#mosaicEnd")));
  const shown = c.$$(".dt .dt-art").map((b) => b.dataset.d);
  assert.equal(new Set(shown).size, shown.length);
  assert.ok(asked >= 4 && shown.length > 80, `${asked} asked, ${shown.length} shown`);
  await c.close();
});

test("being back at the end of a list before the browser saw its marker leave still brings more", async () => {
  const c = await open(() => ({ available: true, tiles: [] }));
  await c.until(() => c.text("#mosaicEnd"));
  const loads = c.run(`(() => {
    let loads = 0;
    const was = window.IntersectionObserver;
    // Like a real one: it says where a marker is when it starts watching, and after that only when it comes or goes
    window.IntersectionObserver = class { constructor(cb) { this.cb = cb; } observe() { this.cb([{ isIntersecting: true }]); } disconnect() {} };
    $("#mosaicEnd").innerHTML = sentinelHTML("discSentinel");
    $("#discSentinel").getBoundingClientRect = () => ({ top: 99999 }); // far off just after the new ones went in
    pager.added(cur(), "#discSentinel", () => loads++, true);
    window.IntersectionObserver = was;
    return loads;
  })()`);
  assert.equal(loads, 1);
  await c.close();
});

test("what Roon sends is text, never markup", async () => {
  const bad = '<img src=x onerror="window.hacked=1">';
  const c = await open(() => ({ available: true, tiles: deck(80).map((t) => ({ ...t, title: t.title && bad + t.title, artist: bad, ...(t.artists ? { artists: [bad] } : {}) })) }));
  await c.until(() => c.$$(".dt").length);
  assert.equal(c.$$('.mosaic img[src="x"]').length, 0);
  await c.close();
});

test("without Deep Roon it says so; a failed ask can be tried again", async () => {
  const off = await open(() => ({ available: false, deep: false, tiles: [] }));
  await off.until(() => /needs Deep Roon/.test(off.text("#mosaicEnd")));
  await off.close();
  let asked = 0;
  const c = await open(() => (++asked === 1 ? { __status: 500, body: { error: "Roon is busy" } } : { available: true, tiles: deck(80) }));
  await c.until(() => /Roon is busy/.test(c.text("#mosaicEnd")));
  c.click("#mosaicEnd .chip");
  await c.until(() => c.$$(".dt").length);
  await c.close();
});
