"use strict";
// Genres: the tile mosaic, a genre's own page (hero, Albums / Artists shelves,
// subgenres) and opening an album from a shelf (matched by title AND artist).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer } = require("../helpers/server");

let env;
test.before(async () => { env = await startServer({ zones: [makeZone()] }); });
test.after(stopServer);

const boot = () => bootClient({
  server: env.base, zones: [makeZone()],
  routes: { "/api/genre-images": () => ({ available: true, images: { Jazz: { image_src: "/api/dimage/j", artist: "Miles Davis" } } }) },
});
async function openGenres(c) {
  c.click('[data-action="nav"][data-id="genres"]');
  await c.until(() => c.$$(".genre-grid .tile").length === 7);
}
async function openGenreTile(c, name) {
  c.click(`.genre-grid .tile[data-genre="${name}"]`);
  await c.until(() => c.$(".genre-page .hero") && c.text(".hero-title") === name);
  await c.until(() => c.$("#genreShelves .shelf"));
}

// The simulated browser has no layout: say how much room the tiles have.
const room = (c, width, height) => c.run(`
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get() { return this.classList.contains("genre-grid") ? ${width} : 0; } });
  Object.defineProperty(view, "clientHeight", { configurable: true, get: () => ${height} }); 0`);
const places = (c) => c.$$(".genre-grid .tile").map((x) => x.style.gridArea);

test("Genres fills the window with tiles of different sizes, in Roon's order, arranged anew each time it's opened", async (t) => {
  const c = await boot();
  t.after(c.close);
  room(c, 1660, 900);
  await openGenres(c);
  assert.equal(c.text(".page-title"), "Genres");
  assert.ok(c.$(".page.wide.genres"), "from edge to edge");
  const names = c.$$(".genre-grid .tile").map((x) => x.dataset.genre);
  assert.deepEqual(names, c.run("cur().items.map((i) => i.title)"));
  const spans = places(c).map((a) => a.match(/span (\d) \/ span (\d)/).slice(1).join("x"));
  assert.ok(spans.includes("2x2") && spans.includes("1x1"), `large and small ones: ${spans}`);
  const first = places(c);
  await openGenreTile(c, "R&B");
  c.window.history.back();
  await c.until(() => c.$$(".genre-grid .tile").length === 7);
  assert.deepEqual(places(c), first, "the same on the way back");
  const others = new Set([1, 2, 3, 4, 5, 6].map((seed) => { c.run(`cur().seed = ${seed}; fitGenres(cur())`); return places(c).join(); }));
  assert.ok(others.size > 1, "not always the same arrangement");
});

test("whatever the number of genres and the window's size, the tiles leave no holes", async (t) => {
  const c = await boot();
  t.after(c.close);
  const lay = (n, w, h, gap = 24, seed = n + w) => JSON.parse(c.run(`JSON.stringify(layGenres(${n}, ${w}, ${h}, ${gap}, ${seed}))`));
  for (const [w, h, gap] of [[366, 560, 12], [796, 900, 12], [1090, 540], [1660, 850], [2290, 1210], [3160, 1210], [640, 90]]) {
    for (const n of [1, 2, 3, 4, 5, 8, 13, 20, 24, 40, 100]) {
      const { cols, rows, tiles } = lay(n, w, h, gap), seen = new Set();
      for (const x of tiles) for (let r = x.r; r < x.r + x.h; r++) for (let k = x.c; k < x.c + x.w; k++) { assert.ok(r < rows && k < cols); seen.add(`${r},${k}`); }
      assert.equal(tiles.length, n);
      assert.equal(tiles.reduce((s, x) => s + x.w * x.h, 0), cols * rows, `${n} genres in ${w} × ${h}: no overlaps`);
      assert.equal(seen.size, cols * rows, `${n} genres in ${w} × ${h}: no holes`);
      assert.ok(tiles.every((x, i) => !i || tiles[i - 1].r < x.r || (tiles[i - 1].r === x.r && tiles[i - 1].c < x.c)), "in reading order, for the keyboard");
    }
  }
  const high = (f) => Math.round(f.rows * f.row + (f.rows - 1) * 24);
  for (const n of [1, 3, 8, 20]) assert.equal(high(lay(n, 1660, 850)), 850, `${n} genres end at the bottom of the window`);
  assert.ok(lay(4, 1660, 850).side > 1.5 * lay(20, 1660, 850).side, "fewer genres: larger tiles");
  assert.ok(high(lay(100, 1090, 540)) > 540 && lay(100, 1090, 540).side > 180, "too many for the window: it scrolls rather than making them tiny");
});

test("filtering Genres lets the ones left fill the window", async (t) => {
  const c = await boot();
  t.after(c.close);
  room(c, 1660, 900);
  await openGenres(c);
  const cols = () => Number(c.$(".genre-grid").style.getPropertyValue("--n")), all = cols();
  c.run(`cur().filter = "jazz"; renderListBody(cur())`);
  assert.equal(c.$$(".genre-grid .tile").length, 1);
  assert.ok(cols() < all);
});

test("genre tiles get their artist photo as it arrives", async (t) => {
  const c = await boot();
  t.after(c.close);
  await openGenres(c);
  await c.until(() => c.$('.tile[data-genre="Jazz"] img'));
  assert.equal(c.$('.tile[data-genre="Jazz"]').title, "Photo: Miles Davis");
  assert.match(c.$('.tile[data-genre="Jazz"] img').srcset, /\/api\/dimage\/j\?w=400 400w, .*w=1280 1280w/, "a larger file for a larger tile");
  assert.equal(c.$('.tile[data-genre="Blues"] img'), null);
});

test("a genre page has a hero, Play now, shelves of albums and artists, and subgenres", async (t) => {
  const c = await boot();
  t.after(c.close);
  await openGenres(c);
  await openGenreTile(c, "Pop/Rock");
  assert.equal(c.text(".hero-kicker"), "Genre");
  assert.ok(c.$('.genre-page .hero [data-action="page-play"]'));
  assert.deepEqual(c.$$("#genreShelves .shelf-head h2").map((h) => h.textContent), ["Albums in your library", "Artists in your library"]);
  assert.equal(c.text('#shelf-albums .card-title'), "Rumours");
  assert.equal(c.text(".subgenres .subg span"), "Art Rock");
  // a subgenre says what it belongs to
  c.click(".subgenres .subg");
  await c.until(() => c.text(".hero-title") === "Art Rock");
  assert.equal(c.text(".hero-kicker"), "Subgenre of Pop/Rock");
});

test("a genre's banner is an album's or artist's without a picture: words on a blurred photo of the genre, or else the first cover", async (t) => {
  for (const [photo, want] of [[true, "/api/dimage/j"], [false, "/api/image/al1"]]) {
    const c = await bootClient({ server: env.base, zones: [makeZone()], routes: {
      "/api/genre-images": (req) => ({ available: true, images: Object.fromEntries(req.body.names.map((n) => [n, photo ? { image_src: "/api/dimage/j", artist: "Miles Davis" } : null])) }),
      "/api/genre-shelves": () => ({ albums: [{ title: "One", subtitle: "Someone", image_key: "al1" }], artists: [], albums_total: 1, artists_total: 0 }),
    } });
    t.after(c.close);
    await openGenres(c);
    await openGenreTile(c, "R&B");
    await c.until(() => c.$(".hero-bg").style.backgroundImage);
    assert.ok(c.$(".hero-bg").style.backgroundImage.includes(want));
    assert.equal(c.$$(".hero img").length, 0);
    assert.ok(c.$('.hero-text .split [data-action="page-play"]') && c.$(".hero-titlerow .wall-toggle"));
  }
});

test("picking one of two same-named albums opens the right one (title and artist)", async (t) => {
  const c = await boot();
  t.after(c.close);
  await openGenres(c);
  await openGenreTile(c, "R&B");
  const cards = c.$$('#shelf-albums [data-action="genre-open"]');
  assert.deepEqual(cards.map((x) => `${x.dataset.title} / ${x.dataset.sub}`), ["Greatest Hits / Sly & The Family Stone", "Greatest Hits / Simply Red"]);
  c.click(cards[1]);
  await c.until(() => c.$(".hero-title") && c.text(".hero-sub") === "Simply Red");
  assert.deepEqual(c.$$(".row .row-title").map((r) => r.textContent), ["Holding Back the Years", "Stars"]);
  // Back returns to the genre, not the genre's Albums list it passed through
  c.window.history.back();
  await c.until(() => c.$(".genre-page .hero"));
  assert.equal(c.text(".hero-title"), "R&B");
});

test("More on a shelf opens the Albums or Artists page with only that genre: its sorting, heart and image wall, and a title that says so", async (t) => {
  const asked = [], rows = {
    albums: [{ key: "1", title: "Stars", artist: "Simply Red", year: 1991, image_src: "/api/dimage/s" }, { key: "2", title: "Fresh", artist: "Sly", year: 1973, image_src: "/api/dimage/f" }],
    artists: [{ key: "3", name: "Simply Red", albums: 4, image_src: "/api/dimage/r" }],
  };
  const c = await bootClient({
    server: env.base, zones: [makeZone()], storage: { "roonweb.wall.artists": "on" },
    routes: { "/api/genre-images": () => ({ images: {} }), "/api/favourites": ({ query: q }) => { asked.push(q); return { kind: q.kind, total: rows[q.kind].length, offset: 0, rows: rows[q.kind] }; } },
  });
  t.after(c.close);
  await openGenres(c);
  await openGenreTile(c, "R&B");
  c.click('[data-action="genre-more"][data-kind="albums"]');
  await c.until(() => c.text(".page-title") === "R&B Albums" && c.$$(".card").length === 2);
  assert.ok(asked.every((q) => q.genre === "R&B" && q.all === "1"));
  assert.ok(c.$('[data-fav-sort="released"]') && c.$("#libFilter") && c.$(".wall-toggle"));
  assert.equal(c.window.location.hash, "#/only/genre/R%26B");
  // The heart: the genre's favourites, on this page only
  c.click('[data-action="fav-toggle"]');
  await c.until(() => c.text(".page-sub") === "2 favourite albums");
  assert.equal(asked.at(-1).genre, "R&B");
  assert.equal(asked.at(-1).all, undefined);
  assert.equal(c.text(".page-title"), "R&B Albums");
  assert.equal(c.$('[data-action="fav-toggle"]').getAttribute("aria-pressed"), "true");
  assert.equal(c.run("Library.favOn.albums"), false, "the Albums page keeps its own");
  c.window.history.back();
  await c.until(() => c.$("#genreShelves .shelf"));
  c.click('[data-action="genre-more"][data-kind="artists"]');
  await c.until(() => c.text(".page-title") === "R&B Artists" && c.$(".wt"));
  assert.equal(c.window.location.hash, "#/only/artists/genre/R%26B");
  // …and at that address
  c.run('S.stack = [{ kind: "home" }]; render(); openRoute("/only/artists/genre/R%26B"); 0');
  await c.until(() => c.text(".page-title") === "R&B Artists" && c.$(".wt"));
});

test("without Deep Roon, or if it doesn't know the genre, More opens Roon's own list of its albums", async (t) => {
  let answer = () => ({ __status: 503, body: { error: "Deep Roon isn’t running", deep: false } });
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: { "/api/genre-images": () => ({ images: {} }), "/api/favourites": () => answer() } });
  t.after(c.close);
  await openGenres(c);
  await openGenreTile(c, "R&B");
  c.click('[data-action="genre-more"][data-kind="albums"]');
  await c.until(() => c.text(".page-title") === "Albums" && c.$$(".card").length === 2);
  c.window.history.back();
  await c.until(() => c.$("#genreShelves .shelf"));
  answer = () => ({ kind: "albums", total: 0, offset: 0, rows: [] });
  c.click('[data-action="genre-more"][data-kind="albums"]');
  await c.until(() => c.text(".page-title") === "Albums" && c.$$(".card").length === 2);
});

/* ---------- genre pills on artist and album pages ---------- */

// An artist page whose info lists genres (pills), on top of Home.
async function artistWithPills(c, genres) {
  c.run(`S.stack = [S.stack[0], makePage({ list: { title: "Peter Gabriel", subtitle: "9 Albums", count: 1, level: 3, image_key: "pg" }, items: [{ title: "So", subtitle: "Peter Gabriel", hint: "list", item_key: "z", image_key: "so" }] }, { hierarchy: "browse", round: true })]; render(); navigated(cur(), "/artist/Peter%20Gabriel");`);
  await c.until(() => c.$$(".gchip").length === genres.length);
}
const bootPills = (genres) => bootClient({
  server: env.base, zones: [makeZone()],
  routes: {
    "/api/genre-images": () => ({ available: false, images: {} }),
    "/api/deep/artist": () => ({ found: true, name: "Peter Gabriel", genres, bio: null, appearances: [], similar: [] }),
    "/api/search-overview": () => ({ sections: [] }),
  },
});

test("a genre pill opens that genre's page directly (no search), on top of the artist", async (t) => {
  const c = await bootPills(["Pop/Rock", "Art Rock"]);
  t.after(c.close);
  await artistWithPills(c, ["Pop/Rock", "Art Rock"]);
  assert.equal(c.$('.gchip[data-name="Art Rock"]').title, "Go to Art Rock");
  c.click('.gchip[data-name="Art Rock"]');
  await c.until(() => c.text(".hero-title") === "Art Rock");
  assert.equal(c.text(".hero-kicker"), "Subgenre of Pop/Rock");
  assert.equal(c.window.location.hash, "#/genre/Pop%2FRock/Art%20Rock");
  assert.equal(c.callsTo("/api/search-overview").length, 0, "no search");
  await c.until(() => c.text("#shelf-albums .card-title") === "So");
  assert.deepEqual(c.callsTo("/api/genre-shelves").at(-1).body.path, ["Pop/Rock", "Art Rock"]);
  // Back returns to the artist, not to a Genres list
  c.window.history.back();
  await c.until(() => c.text(".hero-title") === "Peter Gabriel");
});

test("a top-level genre pill works too, and its own pages (subgenres) open from it", async (t) => {
  const c = await bootPills(["Pop/Rock"]);
  t.after(c.close);
  await artistWithPills(c, ["Pop/Rock"]);
  c.click('.gchip[data-name="Pop/Rock"]');
  await c.until(() => c.text(".hero-title") === "Pop/Rock");
  assert.equal(c.text(".hero-kicker"), "Genre");
  c.click(".subgenres .subg"); // Art Rock
  await c.until(() => c.text(".hero-title") === "Art Rock");
  assert.equal(c.text(".hero-kicker"), "Subgenre of Pop/Rock");
  assert.equal(c.window.location.hash, "#/genre/Pop%2FRock/Art%20Rock");
});

test("a genre page opened from a pill can be reloaded from its address", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: { "/api/genre-images": () => ({ available: false, images: {} }) }, url: "http://192.168.5.133:3000/#/genre/Pop%2FRock/Art%20Rock" });
  t.after(c.close);
  await c.until(() => c.text(".hero-title") === "Art Rock");
  assert.equal(c.text(".hero-kicker"), "Subgenre of Pop/Rock");
});

test("a Genres for you tile walks Roon's Genres browser to that genre", async (t) => {
  const gfy = { available: true, days: 90, genres: [
    { name: "Art Rock", plays: 9, artist: "Peter Gabriel", image_src: null, path: ["Pop/Rock", "Art Rock"] },
    { name: "Zydeco", plays: 3, artist: "Somebody", image_src: null, path: ["Pop/Rock", "Zydeco"] },
  ] };
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: {
    "/api/genre-images": () => ({ available: false, images: {} }),
    "/api/genres-for-you": () => gfy,
  } });
  t.after(c.close);
  await c.until(() => c.$$("#gfy .tile").length === 2);
  c.click('#gfy .tile[data-idx="0"]');
  await c.until(() => c.text(".hero-title") === "Art Rock");
  assert.equal(c.text(".hero-kicker"), "Subgenre of Pop/Rock");
  assert.equal(c.window.location.hash, "#/nav/genres/Pop%2FRock/Art%20Rock");
  // A step that isn't there any more stops the walk and says so.
  c.click('[data-action="nav"][data-id="home"]');
  await c.until(() => c.$$("#gfy .tile").length === 2);
  c.click('#gfy .tile[data-idx="1"]');
  await c.until(() => /Couldn’t find Zydeco in Genres/.test(c.text("#toast")));
  assert.equal(c.text(".hero-title"), "Pop/Rock");
});

test("an address whose page has gone opens as far as it can and says so", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: { "/api/genre-images": () => ({ available: false, images: {} }) }, url: "http://192.168.5.133:3000/#/nav/genres/Pop%2FRock/Nope" });
  t.after(c.close);
  await c.until(() => /Couldn’t find “Nope” any more/.test(c.text("#toast")));
  assert.equal(c.text(".hero-title"), "Pop/Rock");
});

test("a genre Roon doesn't have falls back to search, and says so", async (t) => {
  const c = await bootPills(["Zydeco"]);
  t.after(c.close);
  await artistWithPills(c, ["Zydeco"]);
  c.click('.gchip[data-name="Zydeco"]');
  await c.until(() => /Couldn’t open the genre “Zydeco”; showing search results/.test(c.text("#toast")));
  await c.until(() => c.callsTo("/api/search-overview").some((x) => x.body.query === "Zydeco"));
});

test("pointing at a genre's tile with a mouse pops its photo out whole, with its name; not on a tile without one", async (t) => {
  const c = await boot();
  t.after(c.close);
  await openGenres(c);
  await c.until(() => c.$('.genre-grid .tile[data-genre="Jazz"] img'));
  // No layout or pictures here: the page in sight is 1000 x 650 from (240, 56); the tile 400 x 200; the photo square
  c.run(`{
    const tile = document.querySelector('.genre-grid .tile[data-genre="Jazz"]'), im = tile.querySelector("img");
    view.getBoundingClientRect = () => ({ left: 240, top: 56, right: 1240, bottom: 706, width: 1000, height: 650 });
    tile.getBoundingClientRect = () => ({ left: 300, top: 100, right: 700, bottom: 300, width: 400, height: 200 });
    Object.defineProperty(im, "naturalWidth", { value: 500 }); Object.defineProperty(im, "naturalHeight", { value: 500 });
    window.over = (el, type = "pointerover", related = null) => { const e = new MouseEvent(type, { bubbles: true, relatedTarget: related }); Object.defineProperty(e, "pointerType", { value: "mouse" }); el.dispatchEvent(e); };
  }`);
  c.run(`over(document.querySelector('.genre-grid .tile[data-genre="Jazz"] img'))`);
  const pop = c.$(".wall-pop"), px = (k) => parseFloat(pop.style[k]);
  assert.equal(pop.hidden, false);
  assert.ok(Math.abs(px("height") - 224) < .01 && Math.abs(px("width") - 224) < .01, `the whole photo, a little taller than its tile: ${px("width")} x ${px("height")}`);
  assert.equal(pop.querySelector(".wp-name b").textContent, "Jazz", "with its name");
  c.run(`over(document.querySelector('.genre-grid .tile[data-genre="Jazz"]'), "pointerout", document.body)`);
  assert.equal(pop.hidden, true, "gone when the pointer leaves");
  const bare = c.$$(".genre-grid .tile").find((x) => !x.querySelector("img"));
  c.run(`over(document.querySelector('.genre-grid .tile[data-genre="${bare.dataset.genre}"]'))`);
  assert.equal(pop.hidden, true, "no photo: no pop-out");
});
