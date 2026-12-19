"use strict";
// Finding your way in a big library: the A–Z button, the filter box, and
// Recently added / Most played on Albums.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer, stubDeep } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");

// 1,300 invented albums, 50 for each letter, and their artists
const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const many = Array.from({ length: 1300 }, (_, i) => ({ key: String(i), title: `${L[Math.floor(i / 50)]}lbum ${String(i).padStart(4, "0")}`, artist: `Artist ${i % 7}`, year: 2000 }));
const bigTools = () => {
  const t = libraryTools();
  const cut = (rows, a) => ({ total: rows.length, offset: a.offset, rows: rows.slice(a.offset, a.offset + 100) });
  t.roon_library = (a) => cut(many.filter((x) => !a.text || x.title.toLowerCase().includes(a.text.toLowerCase())).sort((x, y) => (x.title < y.title ? -1 : 1) * (a.ascending ? 1 : -1)), a);
  return t;
};
let env;
test.before(async () => { env = await startServer({ zones: [makeZone()], deep: bigTools() }); });
test.after(stopServer);
test.beforeEach(() => stubDeep(env.deep, bigTools()));

async function open(t, id = "albums", opts = {}) {
  const c = await bootClient({ server: env.base, zones: [makeZone()], ...opts });
  t.after(c.close);
  c.click(`[data-action="nav"][data-id="${id}"]`);
  await c.until(() => c.run("cur().kind") === "favs" && c.run("cur().items"));
  return c;
}
const titles = (c) => c.$$(".grid .card-title").map((e) => e.textContent);
const jump = (c, letter) => { c.click('[data-action="letters"]'); c.click(`#popover [data-letter="${letter}"]`); };
async function type(c, text) {
  const el = c.$("#libFilter");
  el.focus();
  el.value = text;
  el.dispatchEvent(new c.window.Event("input", { bubbles: true }));
}

test("A–Z jumps to a letter; Show earlier adds what comes before it; scrolling on adds what follows", async (t) => {
  const c = await open(t);
  assert.equal(titles(c)[0], "Album 0000");
  c.click('[data-action="letters"]');
  assert.equal(c.$$("#popover [data-letter]").length, 27);
  c.click('#popover [data-letter="M"]');
  assert.equal(c.$("#popover").hidden, true);
  await c.until(() => titles(c)[0] === "Mlbum 0600");
  assert.equal(c.text(".page-sub"), "1,300 albums");
  await c.run("loadFavourites(cur(), false)");
  assert.equal(titles(c).length, 200);
  assert.equal(titles(c).at(-1), "Plbum 0799");
  c.click('[data-action="fav-earlier"]');
  await c.until(() => titles(c).length === 300);
  assert.equal(titles(c)[0], "Klbum 0500");
  // Cards still open and play the right album after rows were put in front
  c.click(c.$$(".grid [data-fav-play]")[100]);
  await c.until(() => env.deep.calls.some((x) => x.tool === "roon_play"));
  assert.equal(env.deep.calls.find((x) => x.tool === "roon_play").args.key, "600");
});

test("Show earlier stops at the start of the list without repeating rows", async (t) => {
  const c = await open(t);
  jump(c, "B");
  await c.until(() => titles(c)[0] === "Blbum 0050");
  c.click('[data-action="fav-earlier"]');
  await c.until(() => titles(c)[0] === "Album 0000");
  assert.equal(titles(c).length, 150);
  assert.equal(new Set(titles(c)).size, 150);
  assert.equal(c.$('[data-action="fav-earlier"]'), null);
});

test("at the end of the list there's nothing more to load", async (t) => {
  const c = await open(t);
  jump(c, "Z");
  await c.until(() => titles(c)[0] === "Zlbum 1250");
  assert.equal(titles(c).length, 50);
  assert.equal(c.$("#fSentinel"), null);
});

test("another sort starts at the top again; A–Z shows only for a long list sorted by name", async (t) => {
  const c = await open(t);
  jump(c, "M");
  await c.until(() => titles(c)[0] === "Mlbum 0600");
  c.click('[data-fav-sort="released"]');
  await c.until(() => c.text(".fsort.on") === "Year▲" && titles(c).length);
  assert.equal(c.run("cur().start"), 0);
  assert.equal(c.$('[data-action="letters"]'), null, "letters mean nothing in order of year");
  c.click('[data-fav-sort="artist"]');
  await c.until(() => c.$('[data-action="letters"]'));
  const d = await open(t, "artists");
  assert.equal(d.$('[data-action="letters"]'), null, "three artists need no letters");
});

test("a jump that fails says so and leaves the list as it was", async (t) => {
  const c = await open(t, "albums", { routes: { "/api/favourites/jump": () => ({ __status: 503, body: { error: "Deep Roon isn’t running" } }) } });
  jump(c, "M");
  await c.until(() => c.text("#toast") === "Deep Roon isn’t running");
  assert.equal(titles(c)[0], "Album 0000");
  assert.equal(c.document.body.classList.contains("busy"), false);
});

test("the filter box keeps only matching rows, and typing goes on undisturbed while they come in", async (t) => {
  const c = await open(t);
  const box = c.$("#libFilter");
  assert.equal(box.placeholder, "Filter albums");
  type(c, "qlb");
  await c.until(() => c.text(".page-sub") === "50 albums matching “qlb”");
  assert.equal(titles(c)[0], "Qlbum 0800");
  assert.equal(c.$("#libFilter"), box, "the same box, never redrawn");
  assert.equal(c.document.activeElement, box);
  type(c, "nothing like it");
  await c.until(() => /Nothing matches “nothing like it”/.test(c.text(".empty")));
  type(c, "");
  await c.until(() => c.text(".page-sub") === "1,300 albums");
});

test("only the last thing typed counts, even when an earlier answer comes in later", async (t) => {
  let slow;
  const rows = (title) => ({ kind: "albums", total: 1, offset: 0, rows: [{ key: "1", title, artist: "A" }] });
  const c = await open(t, "albums", { routes: { "GET /api/favourites": ({ query }) => query.q === "slow" ? new Promise((r) => { slow = () => r(rows("Slow")); }) : rows(query.q || "All") } });
  type(c, "slow");
  await c.until(() => slow);
  type(c, "fast");
  await c.until(() => titles(c)[0] === "fast");
  slow();
  await c.run("new Promise((r) => setTimeout(r, 30))");
  assert.equal(titles(c)[0], "fast");
  assert.equal(c.document.body.classList.contains("busy"), false);
});

test("a filter keeps to the favourites when the heart is on, and to the sort", async (t) => {
  const c = await open(t, "albums", { storage: { "roonweb.fav.albums": "on", "roonweb.sort.albums": '{"by":"title","asc":false}' } });
  type(c, "lbum 12");
  await c.until(() => /matching/.test(c.text(".page-sub")));
  assert.equal(titles(c)[0], "Zlbum 1299");
  const args = env.deep.calls.filter((x) => x.tool === "roon_library" && x.args.text).at(0).args;
  assert.deepEqual(args, { favorites: true, text: "lbum 12", sort: "title", ascending: false, limit: 100, offset: 0 });
  assert.match(c.text(".page-sub"), /favourite albums matching “lbum 12”/);
});

test("Recently added and Most played start with the newest and the most played; a second click reverses", async (t) => {
  const c = await open(t);
  assert.deepEqual(c.$$(".fsortbar .fsort").map((b) => b.textContent), ["Album▲", "Artist", "Year", "Recently added", "Most played"]);
  c.click('[data-fav-sort="added"]');
  await c.until(() => c.text(".fsort.on") === "Recently added▼" && titles(c).length);
  const last = () => env.deep.calls.filter((x) => x.tool === "roon_library" && x.args.offset === 0).at(-1).args;
  assert.deepEqual([last().sort, last().ascending], ["added", false]);
  c.click('[data-fav-sort="added"]');
  await c.until(() => c.text(".fsort.on") === "Recently added▲" && last().ascending === true);
  c.click('[data-fav-sort="most_played"]');
  await c.until(() => c.text(".fsort.on") === "Most played▼" && last().sort === "most_played");
});

test("chosen in Settings, Recently added starts with the newest too", async (t) => {
  const c = await open(t);
  c.run('choiceById("sort-albums").set("added")');
  assert.deepEqual(JSON.parse(c.window.localStorage.getItem("roonweb.sort.albums")), { by: "added", asc: false });
  c.run('choiceById("sort-albums").set("artist")');
  assert.equal(c.run('libSort("albums").by'), "artist");
});

test("what's typed in the filter can't put markup on the page", async (t) => {
  const c = await open(t);
  type(c, "<b id=evil>x</b>");
  await c.until(() => /Nothing matches/.test(c.text(".empty") || ""));
  assert.equal(c.$("#evil"), null);
});
