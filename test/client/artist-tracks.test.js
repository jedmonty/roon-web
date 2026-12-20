"use strict";
// An artist with no albums of their own: their tracks on others' albums, where Main albums would be.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const ROWS = [
  { key: "11", title: "Arrival", artist: "ABBA", album: "Arrival", album_artist: "ABBA", length: "3:00", plays: 2 },
  { key: "12", title: "Chiquitita", artist: "ABBA", album: "Voulez-Vous", album_artist: "ABBA", length: "5:26", plays: 9 },
  { key: "13", title: "Tiger", artist: "ABBA", album: "Arrival", album_artist: "ABBA", length: "2:55", plays: 1 },
];
const many = Array.from({ length: 130 }, (_, i) => ({ key: String(100 + i), title: `Song ${i + 1}`, artist: "ABBA", album: "Box" }));
const page = (items = [], hierarchy = "browse") => `S.stack = [{ kind: "home" }, makePage({ list: { title: "Benny Andersson", subtitle: "0 Albums", count: ${items.length}, level: 3, image_key: "b" }, items: ${JSON.stringify(items)} }, { hierarchy: "${hierarchy}", round: true })]; render();`;
async function boot(t, rows, extra = {}) {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/deep/artist": () => ({ found: true, name: "Benny Andersson", genres: [], bio: null, appearances: [{ title: "Arrival", artist: "ABBA" }], similar: [] }),
    "/api/deep/artist-tracks": () => (rows ? { found: true, total: rows.length, rows } : { found: false }),
    "/api/favourites/play": () => ({ ok: true }),
    ...extra,
  } });
  t.after(c.close);
  c.run('S.zoneId = S.zoneId || "z1"');
  return c;
}
const titles = (c) => c.$$("#listBody .frow .f-name").map((x) => x.textContent);
const menu = (c, name) => c.$$("#popover button").find((b) => b.textContent.trim() === name);
const played = (c) => c.callsTo("/api/favourites/play").at(-1).body;

test("their tracks are listed above Appearances, and Play all plays them in that order", async (t) => {
  const c = await boot(t, ROWS);
  c.run(page());
  assert.match(c.text("#listBody"), /Finding their tracks/);
  await c.until(() => titles(c).length && c.$(".appears"));
  assert.equal(c.callsTo("/api/deep/artist-tracks")[0].query.name, "Benny Andersson");
  assert.deepEqual(c.$$(".page .section-title").map((h) => h.textContent), ["Tracks", "Appearances"]);
  assert.deepEqual(titles(c), ["Arrival", "Chiquitita", "Tiger"]);
  assert.equal(c.text(".at-count"), "3 tracks");
  assert.equal(c.$("#filterInput"), null, "a short list needs no filter");
  c.click(c.$('[data-action="artist-tracks-play"]'));
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.deepEqual([played(c).kind, played(c).keys, played(c).mode], ["tracks", ["11", "12", "13"], "now"]);
  c.click(c.$('[data-action="artist-tracks-menu"]'));
  await c.until(() => menu(c, "Add Next"));
  c.click(menu(c, "Add Next"));
  await c.until(() => c.callsTo("/api/favourites/play").length === 2);
  assert.equal(played(c).mode, "next");
  c.run("render()"); // coming back to the page doesn't ask again
  assert.deepEqual(titles(c), ["Arrival", "Chiquitita", "Tiger"]);
  assert.equal(c.callsTo("/api/deep/artist-tracks").length, 1);
});

test("a row has an album track's menu; a column sorts, and play follows it", async (t) => {
  const c = await boot(t, ROWS);
  c.run(page());
  await c.until(() => titles(c).length);
  c.click(c.$$("#listBody .frow")[1]);
  await c.until(() => menu(c, "Play From Here"));
  for (const name of ["Play Now", "Add Next", "Queue"]) assert.ok(menu(c, name), name);
  c.click(menu(c, "Play From Here"));
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.deepEqual(played(c).keys, ["12", "13"]);
  const by = () => c.$('[data-pl-sort="most_played"]');
  c.click(by());
  assert.deepEqual(titles(c), ["Tiger", "Arrival", "Chiquitita"]);
  c.click(by());
  assert.deepEqual(titles(c), ["Chiquitita", "Arrival", "Tiger"]);
  c.click(c.$$("#listBody .frow")[1].querySelector(".h-more"));
  await c.until(() => menu(c, "Play From Here"));
  c.click(menu(c, "Play From Here"));
  await c.until(() => c.callsTo("/api/favourites/play").length === 2);
  assert.deepEqual(played(c).keys, ["11", "13"]);
});

test("a long list has a filter, and all of it plays", async (t) => {
  const c = await boot(t, many);
  c.run(page());
  await c.until(() => c.$("#filterInput"));
  c.click(c.$('[data-action="artist-tracks-play"]'));
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.equal(played(c).keys.length, 130);
  const box = c.$("#filterInput");
  box.value = "song 13";
  box.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  await c.until(() => titles(c).length < 10);
  assert.deepEqual(titles(c), ["Song 13", "Song 130"]);
  assert.equal(c.$("#filterInput"), box, "the box stays while typing");
  c.click(c.$('[data-action="artist-tracks-play"]'));
  await c.until(() => c.callsTo("/api/favourites/play").length === 2);
  assert.deepEqual(played(c).keys, ["112", "229"], "what's shown");
});

test("an artist with albums and a composer don't ask; no tracks says so", async (t) => {
  const c = await boot(t, null);
  c.run(page([{ title: "Piano", hint: "list", item_key: "z", image_key: "p" }]));
  await c.until(() => c.$(".appears"));
  c.run(page([], "composers"));
  await c.until(() => c.$(".appears"));
  assert.equal(c.callsTo("/api/deep/artist-tracks").length, 0);
  c.run(page());
  await c.until(() => /Nothing here/.test(c.text("#listBody")));
  assert.deepEqual(c.$$(".page .section-title").map((h) => h.textContent).filter((x) => x === "Tracks"), []);
});

/* ---------- the top 10, folded up below Main albums ---------- */
const ALBUMS = [{ title: "Solo", subtitle: "Benny Andersson", hint: "list", image_key: "s", item_key: "1" }, { title: "Piano", subtitle: "Benny Andersson", hint: "list", image_key: "p", item_key: "2" }];
const topRows = (c) => c.$$("#topTracks .frow .f-name").map((x) => x.textContent);
const fold = (c) => c.$("#topTracks .fold-btn");

test("with albums of their own: the top 10 is folded up below them, asked for when it's unfolded", async (t) => {
  const c = await boot(t, null, { "/api/deep/artist-top": () => ({ found: true, by: ["popular", "played"], rows: [ROWS[1], ROWS[0], ROWS[2]] }) });
  c.run(page(ALBUMS));
  await c.until(() => c.$(".appears"));
  assert.deepEqual(c.$$(".page .section-title").map((h) => h.textContent), ["Main albums", "Tracks Top 10", "Appearances"]);
  assert.equal(fold(c).getAttribute("aria-expanded"), "false");
  assert.equal(c.$("#topBody").hidden, true);
  assert.equal(c.callsTo("/api/deep/artist-top").length, 0, "not before");
  c.click(fold(c));
  assert.match(c.text("#topBody"), /Finding their top tracks/);
  await c.until(() => topRows(c).length);
  assert.equal(c.callsTo("/api/deep/artist-top")[0].query.name, "Benny Andersson");
  assert.deepEqual(topRows(c), ["Chiquitita", "Arrival", "Tiger"], "in the connector's order");
  assert.equal(c.text("#topTracks .at-count"), "Most popular, then most played by you");
  assert.equal(c.text("#topTracks .fold-note"), "3 tracks", "fewer than ten");
  assert.equal(fold(c).getAttribute("aria-expanded"), "true");
  c.click(c.$('#topTracks [data-action="artist-tracks-play"]'));
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.deepEqual([played(c).keys, played(c).mode], [["12", "11", "13"], "now"]);
  c.click(c.$$("#topTracks .frow")[1]);
  await c.until(() => menu(c, "Play From Here"));
  c.click(menu(c, "Play From Here"));
  await c.until(() => c.callsTo("/api/favourites/play").length === 2);
  assert.deepEqual(played(c).keys, ["11", "13"]);
  c.run("render()"); // coming back: still unfolded, not asked again
  assert.equal(topRows(c).length, 3);
  c.click(fold(c));
  assert.deepEqual([topRows(c).length, c.$("#topBody").hidden], [0, true]);
  c.click(fold(c));
  assert.equal(topRows(c).length, 3);
  assert.equal(c.callsTo("/api/deep/artist-top").length, 1);
});

test("All tracks opens the Tracks page with only that artist's: its columns, filter and heart, a title that says so, and an address", async (t) => {
  const asked = [];
  const c = await boot(t, null, { "/api/favourites": ({ query: q }) => { asked.push(q); return { kind: "tracks", total: 3, offset: 0, rows: ROWS }; } });
  c.run(page(ALBUMS));
  assert.equal(c.text("#topTracks .more-btn"), "All tracks", "also while it's folded up");
  c.click(c.$('[data-action="all-artist-tracks"]'));
  await c.until(() => c.$$(".ftable .frow").length === 3);
  assert.equal(c.text(".page-title"), "Benny Andersson Tracks");
  assert.equal(c.text(".page-sub"), "3 tracks");
  assert.deepEqual([asked[0].kind, asked[0].artist, asked[0].all, asked[0].sort], ["tracks", "Benny Andersson", "1", "title"]);
  assert.equal(c.window.location.hash, "#/only/tracks/artist/Benny%20Andersson");
  c.click(c.$('[data-fav-sort="album"]'));
  await c.until(() => asked.at(-1).sort === "album");
  assert.equal(asked.at(-1).artist, "Benny Andersson");
  c.click(c.$('[data-action="fav-toggle"]'));
  await c.until(() => c.text(".page-sub") === "3 favourite tracks");
  assert.deepEqual([asked.at(-1).artist, asked.at(-1).all], ["Benny Andersson", undefined]);
  assert.equal(c.run("Library.favOn.tracks"), false, "the Tracks page keeps its own");
  c.click(c.$$(".ftable .frow")[1]);
  await c.until(() => menu(c, "Play From Here"));
  c.run('S.stack = [{ kind: "home" }]; render(); openRoute("/only/tracks/artist/Benny%20Andersson"); 0');
  await c.until(() => c.text(".page-title") === "Benny Andersson Tracks" && c.$$(".ftable .frow").length === 3);
});

test("nothing found says so and is asked for again; composers and artists with no albums have no top 10", async (t) => {
  let rows = null;
  const c = await boot(t, ROWS, { "/api/deep/artist-top": () => (rows ? { found: true, by: ["title"], rows } : { found: false }) });
  c.run(page(ALBUMS));
  c.click(fold(c));
  await c.until(() => /Couldn’t find/.test(c.text("#topBody")));
  rows = ROWS;
  c.click(fold(c));
  c.click(fold(c));
  await c.until(() => topRows(c).length);
  assert.equal(c.text("#topTracks .at-count"), "In alphabetical order");
  c.run(page(ALBUMS, "composers"));
  assert.equal(c.$("#topTracks"), null);
  c.run(page());
  assert.equal(c.$("#topTracks"), null);
});
