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
  await c.until(() => c.$(".genre-hero") && c.text(".gh-title") === name);
  await c.until(() => c.$("#genreShelves .shelf"));
}

test("Genres shows a tile mosaic: every 6 tiles make two full rows (3rd and 5th wide)", async (t) => {
  const c = await boot();
  t.after(c.close);
  await openGenres(c);
  assert.equal(c.text(".page-title"), "Genres");
  const wide = c.$$(".genre-grid .tile").map((x) => x.classList.contains("wide"));
  assert.deepEqual(wide, [false, false, true, false, true, false, false]);
  assert.ok(c.$(".page.wide"), "Genres uses the full width");
});

test("genre tiles get their artist photo as it arrives", async (t) => {
  const c = await boot();
  t.after(c.close);
  await openGenres(c);
  await c.until(() => c.$('.tile[data-genre="Jazz"] img'));
  assert.equal(c.$('.tile[data-genre="Jazz"]').title, "Photo: Miles Davis");
  assert.equal(c.$('.tile[data-genre="Blues"] img'), null);
});

test("a genre page has a hero, Play now, shelves of albums and artists, and subgenres", async (t) => {
  const c = await boot();
  t.after(c.close);
  await openGenres(c);
  await openGenreTile(c, "Pop/Rock");
  assert.equal(c.text(".gh-kicker"), "Genre");
  assert.ok(c.$('.genre-hero [data-action="page-play"]'));
  assert.deepEqual(c.$$("#genreShelves .shelf-head h2").map((h) => h.textContent), ["Albums in your library", "Artists in your library"]);
  assert.equal(c.text('#shelf-albums .card-title'), "Rumours");
  assert.equal(c.text(".subgenres .subg span"), "Art Rock");
  // a subgenre says what it belongs to
  c.click(".subgenres .subg");
  await c.until(() => c.text(".gh-title") === "Art Rock");
  assert.equal(c.text(".gh-kicker"), "Subgenre of Pop/Rock");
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
  await c.until(() => c.$(".genre-hero"));
  assert.equal(c.text(".gh-title"), "R&B");
});

test("More on a shelf opens the genre's full Albums list", async (t) => {
  const c = await boot();
  t.after(c.close);
  await openGenres(c);
  await openGenreTile(c, "R&B");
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
  await c.until(() => c.text(".gh-title") === "Art Rock");
  assert.equal(c.text(".gh-kicker"), "Subgenre of Pop/Rock");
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
  await c.until(() => c.text(".gh-title") === "Pop/Rock");
  assert.equal(c.text(".gh-kicker"), "Genre");
  c.click(".subgenres .subg"); // Art Rock
  await c.until(() => c.text(".gh-title") === "Art Rock");
  assert.equal(c.text(".gh-kicker"), "Subgenre of Pop/Rock");
  assert.equal(c.window.location.hash, "#/genre/Pop%2FRock/Art%20Rock");
});

test("a genre page opened from a pill can be reloaded from its address", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: { "/api/genre-images": () => ({ available: false, images: {} }) }, url: "http://192.168.5.133:3000/#/genre/Pop%2FRock/Art%20Rock" });
  t.after(c.close);
  await c.until(() => c.text(".gh-title") === "Art Rock");
  assert.equal(c.text(".gh-kicker"), "Subgenre of Pop/Rock");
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
  await c.until(() => c.text(".gh-title") === "Art Rock");
  assert.equal(c.text(".gh-kicker"), "Subgenre of Pop/Rock");
  assert.equal(c.window.location.hash, "#/nav/genres/Pop%2FRock/Art%20Rock");
  // A step that isn't there any more stops the walk and says so.
  c.click('[data-action="nav"][data-id="home"]');
  await c.until(() => c.$$("#gfy .tile").length === 2);
  c.click('#gfy .tile[data-idx="1"]');
  await c.until(() => /Couldn’t find Zydeco in Genres/.test(c.text("#toast")));
  assert.equal(c.text(".gh-title"), "Pop/Rock");
});

test("an address whose page has gone opens as far as it can and says so", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: { "/api/genre-images": () => ({ available: false, images: {} }) }, url: "http://192.168.5.133:3000/#/nav/genres/Pop%2FRock/Nope" });
  t.after(c.close);
  await c.until(() => /Couldn’t find “Nope” any more/.test(c.text("#toast")));
  assert.equal(c.text(".gh-title"), "Pop/Rock");
});

test("a genre Roon doesn't have falls back to search, and says so", async (t) => {
  const c = await bootPills(["Zydeco"]);
  t.after(c.close);
  await artistWithPills(c, ["Zydeco"]);
  c.click('.gchip[data-name="Zydeco"]');
  await c.until(() => /Couldn’t open the genre “Zydeco”; showing search results/.test(c.text("#toast")));
  await c.until(() => c.callsTo("/api/search-overview").some((x) => x.body.query === "Zydeco"));
});
