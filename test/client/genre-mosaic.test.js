"use strict";
// A genre's page as a mosaic of its artists (large) and albums, with the subgenres above it (genre-mosaic.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer } = require("../helpers/server");

let env;
test.before(async () => { env = await startServer({ zones: [makeZone()] }); });
test.after(stopServer);

const rows = { // every tenth without a picture
  albums: (n) => Array.from({ length: n }, (_, i) => ({ key: `a${i}`, title: `Album ${i}`, artist: `By ${i}`, image_src: i % 10 === 9 ? null : `/api/dimage/a${i}` })),
  artists: (n) => Array.from({ length: n }, (_, i) => ({ key: `r${i}`, name: `Artist ${i}`, albums: 3, image_src: i % 10 === 9 ? null : `/api/dimage/r${i}` })),
};
// A genre's page with this many of each in Deep Roon, a hundred at a time
async function boot(t, { albums = 250, artists = 40, genre = "Pop/Rock", storage = { "roonweb.genreview": "mosaic" }, favourites } = {}) {
  const all = { albums: rows.albums(albums), artists: rows.artists(artists) }, asked = [];
  const c = await bootClient({ server: env.base, zones: [makeZone()], storage, routes: {
    "/api/genre-images": () => ({ images: {} }),
    "/api/favourites": favourites || (({ query: q }) => { asked.push(q); const o = Number(q.offset); return { kind: q.kind, total: all[q.kind].length, offset: o, rows: all[q.kind].slice(o, o + 100) }; }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="genres"]');
  await c.until(() => c.$$(".genre-grid .tile").length === 7);
  c.click(`.genre-grid .tile[data-genre="${genre}"]`);
  await c.until(() => c.text(".gh-title") === genre && c.$(".gview"));
  return Object.assign(c, { asked });
}
const label = (e) => e.querySelector("b").textContent;
const kind = (c, artist) => c.$$(".gmosaic .wt").filter((e) => e.classList.contains("gm-artist") === artist).map(label);

test("whatever there is of each: all of it, in order, artists larger than albums, no overlaps, no holes but at the very end", async (t) => {
  const c = await boot(t);
  const bad = JSON.parse(c.run(`JSON.stringify((() => {
    const bad = [];
    for (const cols of [4, 6, 8, 12, 16]) for (const artists of [0, 1, 5, 40, 150]) for (const albums of [0, 1, 7, 60, 400]) {
      if (!artists && !albums) continue;
      const say = (what) => bad.push(cols + " across, " + artists + " artists, " + albums + " albums: " + what);
      const left = { artists, albums }, blocks = [];
      for (let n = 0; left.artists || left.albums; n++) {
        const b = mixBlock(cols, left, { ...left }, seededRandom(n + cols * 100 + artists + albums * 7));
        if (!b || n > 999) { say("stopped"); break; }
        for (const t of b.tiles) left[t.w > 1 ? "artists" : "albums"]--;
        blocks.push(b);
      }
      if (left.artists || left.albums) say("counts " + JSON.stringify(left));
      blocks.forEach((b, i) => {
        const taken = new Set();
        for (const t of b.tiles) for (let r = t.r; r < t.r + t.h; r++) for (let x = t.c; x < t.c + t.w; x++) {
          if (r >= b.rows || x >= cols || taken.has(r * cols + x)) say("overlap or outside");
          taken.add(r * cols + x);
        }
        const holes = b.rows * cols - taken.size;
        if (holes && i < blocks.length - 1) say("hole in block " + i);
        if (holes >= cols * 2) say("nearly empty rows at the end");
      });
    }
    return bad;
  })())`));
  assert.deepEqual(bad, []);
});

test("both run through all of it, and it waits for what isn't loaded", async (t) => {
  const c = await boot(t);
  const share = JSON.parse(c.run(`JSON.stringify((() => {
    const left = { artists: 60, albums: 600 }, seen = [];
    for (let n = 0; left.artists + left.albums; n++) { const b = mixBlock(10, left, { ...left }, seededRandom(n * 31 + 5)); for (const t of b.tiles) { left[t.w > 1 ? "artists" : "albums"]--; seen.push(t.w > 1); } }
    const half = seen.length / 2;
    return [seen.slice(0, half).filter(Boolean).length, seen.slice(half).filter(Boolean).length];
  })())`));
  assert.ok(share.every((n) => n >= 18), `artists in the first and second half: ${share}`);
  assert.equal(c.run("mixBlock(10, { artists: 60, albums: 600 }, { artists: 60, albums: 3 }, seededRandom(1))"), null);
  assert.equal(c.run("mixBlock(10, { artists: 2, albums: 20 }, { artists: 2, albums: 10 }, seededRandom(1))"), null, "nor a last block while there's more");
});

test("the switch turns the shelves into the mosaic and back, and it's remembered", async (t) => {
  const c = await boot(t, { storage: {} });
  await c.until(() => c.$("#genreShelves .shelf"));
  assert.equal(c.$(".gmosaic"), null, "shelves at first");
  c.click('.gview [data-view="mosaic"]');
  await c.until(() => c.$(".gmosaic .wt"));
  assert.equal(c.$("#genreShelves"), null);
  assert.equal(c.window.localStorage.getItem("roonweb.genreview"), "mosaic");
  assert.equal(c.$('.gview [data-view="mosaic"]').getAttribute("aria-pressed"), "true");
  c.click('.gview [data-view="shelves"]');
  assert.ok(c.$("#genreShelves .shelf") && c.$(".subgenres .subg"), "straight away");
});

test("the subgenres are pills just above the mosaic; one opens that genre, as a mosaic too", async (t) => {
  const c = await boot(t);
  await c.until(() => c.$(".gmosaic .wt"));
  const pill = c.$(".gpill[data-i]");
  assert.equal(pill.textContent, "Art Rock");
  assert.equal(c.$("#genreBar").nextElementSibling, c.$("#genreBody"));
  assert.equal(c.$(".subgenres"), null, "not at the end as well");
  c.click(pill);
  await c.until(() => c.text(".gh-title") === "Art Rock" && c.$(".gmosaic .wt"));
  assert.equal(c.asked.at(-1).genre, "Art Rock");
});

test("it has the most played albums and the artists with most albums first, more as you scroll, and says what has no picture", async (t) => {
  const c = await boot(t);
  await c.until(() => c.$(".gmosaic .wt"));
  const first = Object.fromEntries(c.asked.slice(0, 2).map((q) => [q.kind, q]));
  assert.deepEqual([first.albums.sort, first.albums.asc, first.albums.genre, first.artists.sort, first.artists.asc], ["most_played", "0", "Pop/Rock", "albums", "0"]);
  await c.until(() => !c.$("#gmSentinel")); // (without a layout the end is always near)
  const want = (what, n) => Array.from({ length: n }, (_, i) => i).filter((i) => i % 10 !== 9).map((i) => `${what} ${i}`);
  assert.deepEqual(kind(c, true), want("Artist", 40));
  assert.deepEqual(kind(c, false), want("Album", 250));
  assert.equal(c.asked.filter((q) => q.kind === "albums").length, 3);
  assert.equal(c.asked.filter((q) => q.kind === "artists").length, 1);
  assert.equal(c.text(".wall-end"), "Not in the mosaic: 4 artists and 25 albums without a picture.");
});

test("a picture opens its album or artist; Back gives the same mosaic", async (t) => {
  const c = await boot(t, { albums: 12, artists: 3 });
  await c.until(() => c.$(".gmosaic .wt"));
  c.run("window.opened = []; openArtistByName = (n) => opened.push(n); openAlbumByName = (n, by) => opened.push(n + ' / ' + by); 0");
  c.click(c.$$(".gm-artist")[1]);
  c.click(c.$$(".gmosaic .wt:not(.gm-artist)")[2]);
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(opened)")), ["Artist 1", "Album 2 / By 2"]);
  const was = c.$(".gmosaic").innerHTML, n = c.asked.length;
  c.run("render(); 0");
  assert.equal(c.$(".gmosaic").innerHTML, was, "at once, so the scroll position holds");
  assert.equal(c.asked.length, n);
});

test("without Deep Roon, or if it doesn't know the genre, it's made from Roon's own lists", async (t) => {
  for (const favourites of [() => ({ __status: 503, body: { error: "Deep Roon isn’t running", deep: false } }), () => ({ total: 0, offset: 0, rows: [] })]) {
    const c = await boot(t, { genre: "R&B", favourites });
    await c.until(() => !c.$("#gmSentinel"));
    const all = [...c.$$(".gmosaic .wt").map(label)], end = c.text(".wall-end");
    assert.ok(all.length || /2 artists and 2 albums/.test(end), `${all} ${end}`);
    assert.equal(c.run("cur().mix.deep"), false);
    assert.equal(c.run("cur().mix.artists.rows.length + cur().mix.albums.rows.length"), 4);
  }
});
