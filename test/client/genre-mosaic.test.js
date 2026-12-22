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
  albums: (n) => Array.from({ length: n }, (_, i) => ({ key: `a${i}`, title: `Album ${i}`, artist: `Artist ${i % 60}`, plays: 1000 - i, image_src: i % 10 === 9 ? null : `/api/dimage/a${i}` })),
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
  await c.until(() => c.text(".hero-title") === genre && c.$("#genreView .wall-toggle"));
  return Object.assign(c, { asked });
}
const label = (e) => e.querySelector("b").textContent;
const kind = (c, artist) => c.$$(".gmosaic .wt").filter((e) => e.classList.contains("gm-artist") === artist).map(label);

const layout = (c, cols, clusters, loose, seed = 5) => JSON.parse(c.run(`JSON.stringify(mixLayout(${cols}, ${JSON.stringify(clusters)}, ${JSON.stringify(loose)}, seededRandom(${seed})))`));
// n artists, with so many albums each (over and over), and loose albums
function many(n, sizes, loose) {
  let album = 0;
  const list = (k) => Array.from({ length: k }, () => album++);
  return [Array.from({ length: n }, (_, i) => ({ artist: i, albums: list(sizes[i % sizes.length]) })), list(loose)];
}
const apart = (a, b) => Math.max(a.r - b.r - b.h, b.r - a.r - a.h, a.c - b.c - b.w, b.c - a.c - a.w) + 1; // 1: side by side

test("everything is in it once, artists larger than albums, nothing overlapping, and no gaps above the end", async (t) => {
  const c = await boot(t);
  for (const cols of [4, 5, 8, 12]) for (const [n, sizes, loose] of [[1, [0], 0], [1, [30], 0], [0, [], 9], [5, [1, 2], 0], [40, [0, 1, 7, 3, 12], 10], [80, [1], 0]]) {
    const [clusters, extra] = many(n, sizes, loose), { rows, tiles } = layout(c, cols, clusters, extra), what = `${cols} across, ${n} artists of ${sizes}, ${loose} loose`;
    const all = clusters.flatMap((g) => g.albums).concat(extra), taken = new Set();
    assert.deepEqual(tiles.filter((x) => x.kind === "albums").map((x) => x.n).sort((a, b) => a - b), all, what);
    assert.deepEqual(tiles.filter((x) => x.kind === "artists").map((x) => x.n).sort((a, b) => a - b), clusters.map((g) => g.artist), what);
    for (const x of tiles) {
      assert.ok(x.kind === "artists" ? x.w >= 2 && x.h >= 2 : x.w * x.h <= 2, what);
      for (let r = x.r; r < x.r + x.h; r++) for (let k = x.c; k < x.c + x.w; k++) {
        assert.ok(k < cols && r < rows && !taken.has(r * cols + k), `overlap or outside: ${what}`);
        taken.add(r * cols + k);
      }
    }
    let gaps = 0;
    for (let k = 0; k < cols; k++) for (let r = rows - 1, under = false; r >= 0; r--) { if (taken.has(r * cols + k)) under = true; else if (under) gaps++; }
    assert.equal(gaps, 0, what);
  }
});

test("an artist's albums are around them, the first nearest; one with many albums is larger", async (t) => {
  const c = await boot(t), [clusters, extra] = many(60, [2, 5, 0, 12, 3], 6);
  const { tiles } = layout(c, 10, clusters, extra), album = new Map(tiles.filter((x) => x.kind === "albums").map((x) => [x.n, x]));
  let beside = 0, all = 0;
  for (const p of tiles.filter((x) => x.kind === "artists")) {
    const { albums } = clusters[p.n], far = albums.map((n) => apart(p, album.get(n)));
    assert.equal(p.w >= 3 && p.h >= 3, albums.length === 12);
    assert.ok(far.every((d) => d <= 5), `artist ${p.n}: ${far}`);
    beside += far.filter((d) => d <= 1).length;
    all += far.length;
  }
  assert.ok(beside / all > .75, `${beside} of ${all} right beside them`);
});

test("whose album it is: the artist, the first of several who's here, or none (loose); by plays; without pictures left out", async (t) => {
  const c = await boot(t), pic = { image_src: "/api/dimage/x" };
  const artists = [{ name: "Zero", ...pic }, { name: "Destiny’s Child", ...pic }, { name: "Crosby, Stills & Nash", ...pic }, { name: "Faceless" }, { name: "Zero", ...pic }];
  const albums = [["A", "destiny's child", 5], ["B", "Nobody / Zero", 1], ["C", "Crosby, Stills & Nash", 2], ["D", "Various Artists", 9], ["E", "Faceless", 3], ["F", "Faceless", 4], ["G", "Someone", 1], ["H", "Destiny’s Child", 8], ["I", "Zero", 1, true]]
    .map(([title, artist, plays, none]) => ({ title, artist, plays, ...(none ? {} : pic) }));
  const m = JSON.parse(c.run(`JSON.stringify(mixClusters(${JSON.stringify(artists)}, ${JSON.stringify(albums)}))`));
  assert.deepEqual(m.clusters.map((g) => [g.artist, g.albums.map((i) => albums[i].title).join("")]), [[1, "HA"], [null, "FE"], [2, "C"], [0, "B"]]);
  assert.equal(m.loose.map((i) => albums[i].title).join(""), "DG");
  assert.deepEqual(m.without, { artists: 1, albums: 1 });
});

test("the mosaic button turns the shelves into the mosaic and back, and it's remembered", async (t) => {
  const c = await boot(t, { storage: {} });
  await c.until(() => c.$("#genreShelves .shelf"));
  assert.equal(c.$(".gmosaic"), null, "shelves at first");
  assert.equal(c.$("#genreView .wall-toggle").getAttribute("aria-pressed"), "false");
  assert.ok(c.$(".hero .hero-title + #genreView"), "beside the name, in the banner");
  c.click("#genreView .wall-toggle");
  await c.until(() => c.$(".gmosaic .wt"));
  assert.equal(c.$("#genreShelves"), null);
  assert.equal(c.window.localStorage.getItem("roonweb.genreview"), "mosaic");
  assert.equal(c.$("#genreView .wall-toggle").getAttribute("aria-pressed"), "true");
  c.click("#genreView .wall-toggle");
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
  await c.until(() => c.text(".hero-title") === "Art Rock" && c.$(".gmosaic .wt"));
  assert.equal(c.asked.at(-1).genre, "Art Rock");
});

test("all of the genre is read, drawn as you scroll, and it says what has no picture", async (t) => {
  const c = await boot(t);
  await c.until(() => c.$(".gmosaic .wt"));
  const first = Object.fromEntries(c.asked.filter((q) => q.offset === "0").map((q) => [q.kind, q]));
  assert.deepEqual([first.albums.sort, first.albums.asc, first.albums.genre, first.artists.sort], ["most_played", "0", "Pop/Rock", "albums"]);
  assert.equal(c.asked.filter((q) => q.kind === "albums").length, 3);
  await c.until(() => !c.$("#gmSentinel")); // (without a layout the end is always near)
  assert.equal(kind(c, true).length, 36);
  assert.equal(new Set(kind(c, true)).size, 36);
  assert.equal(new Set(kind(c, false)).size, 225);
  assert.equal(kind(c, false).length, 225);
  assert.equal(c.text("#genreMosaic .wall-end"), "Not in the mosaic: 4 artists and 25 albums without a picture.");
});

test("a picture opens its album or artist; Back gives the same mosaic", async (t) => {
  const c = await boot(t, { albums: 12, artists: 3 });
  await c.until(() => c.$(".gmosaic .wt"));
  c.run("window.opened = []; openArtistByName = (n) => opened.push(n); openAlbumByName = (n, by) => opened.push(n + ' / ' + by); 0");
  c.click('.gm-artist[data-n="1"]');
  c.click('.gmosaic .wt[data-kind="albums"][data-n="2"]');
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(opened)")), ["Artist 1", "Album 2 / Artist 2"]);
  const was = c.$(".gmosaic").innerHTML, n = c.asked.length;
  c.run("render(); 0");
  assert.equal(c.$(".gmosaic").innerHTML, was, "at once, so the scroll position holds");
  assert.equal(c.asked.length, n);
});

test("without Deep Roon, or if it doesn't know the genre, it's made from Roon's own lists", async (t) => {
  for (const favourites of [() => ({ __status: 503, body: { error: "Deep Roon isn’t running", deep: false } }), () => ({ total: 0, offset: 0, rows: [] })]) {
    const c = await boot(t, { genre: "R&B", favourites });
    await c.until(() => !c.$("#gmSentinel"));
    const all = [...c.$$(".gmosaic .wt").map(label)], end = c.text("#genreMosaic .wall-end");
    assert.ok(all.length || /2 artists and 2 albums/.test(end), `${all} ${end}`);
    assert.equal(c.run("cur().mix.deep"), false);
    assert.equal(c.run("cur().mix.artists.rows.length + cur().mix.albums.rows.length"), 4);
  }
});

test("the button beside it scrolls the mosaic across: the same one turned a quarter, remembered; not on the shelves", async (t) => {
  const c = await boot(t, { albums: 30, artists: 8 });
  await c.until(() => !c.$("#gmSentinel"));
  assert.equal(c.$(".hstrip"), null, "down at first");
  c.click("#genreView .sideways-toggle");
  await c.until(() => c.$("#genreMosaic.hstrip .wt"));
  assert.equal(c.window.localStorage.getItem("roonweb.sideways.genre"), "on");
  assert.equal(c.$("#genreView .sideways-toggle").getAttribute("aria-pressed"), "true");
  assert.match(c.$(".wblock").getAttribute("style"), /^width:/);
  const x = JSON.parse(c.run("JSON.stringify(cur().mix.tiles.find((t) => t.kind === 'artists'))"));
  const style = c.$(`.gm-artist[data-n="${x.n}"]`).getAttribute("style").replace(/ /g, "");
  assert.ok(style.includes(`grid-area:${x.c + 1}/${(x.r % 6) + 1}/span${x.w}/span${x.h}`), "rows and columns swapped");
  assert.equal(c.$$(".gmosaic .wt").length, 27 + 8);
  c.click("#genreView .wall-toggle");
  await c.until(() => c.$("#genreShelves .shelf"));
  assert.equal(c.$("#genreView .sideways-toggle"), null);
  assert.equal(c.$(".hstrip"), null);
});
