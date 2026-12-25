"use strict";
// History: Roon's play history as a table (Played, Track name, Artist, Album,
// Length, Heard, plus Year / Plays / Last played / Format as space allows),
// filled in from album details, with play actions on each row.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer, srv } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");

let env;
test.before(async () => {
  env = await startServer({ zones: [makeZone()], deep: libraryTools() });
  await srv.refreshTrackExtras(); // what the connector does ~20 s after starting
});
test.after(stopServer);

async function openHistory(c) {
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$$(".hrow").length === 3);
}
const cells = (row) => Object.fromEntries([...row.children].map((e) => [e.className.split(" ").pop(), e.textContent.trim()]));

test("History lists Roon's plays, newest first, with what was heard", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openHistory(c);
  assert.equal(c.text(".page-title"), "History");
  assert.equal(c.text(".page-sub"), "3 plays");
  const first = cells(c.$$(".hrow")[0]);
  assert.match(first["h-name"] || c.$$(".hrow")[0].querySelector(".h-name").textContent, /Dreams/);
  assert.equal(first["h-artist"], "Fleetwood Mac");
  assert.equal(first["h-album"], "Rumours");
  assert.equal(first["h-pct"], "100%");
  assert.equal(cells(c.$$(".hrow")[1])["h-pct"], "20%");
});

test("History's columns: Played, Track, Artist, Album, then Year, Plays, Last played, Format, then Length and Heard", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openHistory(c);
  const head = [...c.$(".hhead").children].map((e) => e.textContent.trim());
  assert.deepEqual(head, ["Played▼", "", "Track name", "Artist", "Album/Show", "Year", "Plays", "Last played", "Format", "Length", "Heard", ""]);
});

const plays = (extra = {}) => ({ source: "roon", total: 4, items: [
  { id: "0", at: 4000, title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", album_key: "1", track_key: "1", percent: 100, length: "4:14", year: 1977, plays: 12, last_played: 3000 },
  { id: "1", at: 3000, title: "Abba Song", artist: "ABBA", album: "Arrival", album_key: "2", track_key: "2", percent: 40, length: "3:00", year: 1976, plays: 2, last_played: 2000 },
  { id: "2", at: 2000, title: "Zebra", artist: "Beck", album: "Odelay", album_key: "3", track_key: "3", percent: 90, length: "1:02:03", year: 1996, plays: 5, last_played: 1000 },
  { id: "3", at: 1000, title: "No Details", artist: "Cher", album: "Believe", percent: 70 },
], ...extra });
const order = (c) => c.$$(".hrow .h-name").map((e) => e.textContent);
const playRoutes = () => ({ "/api/history": () => plays(), "/api/track-extras": () => ({ pending: false, extras: [] }) });

test("History's headings sort: ▲, ▼, then back to newest first", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: playRoutes() });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$$(".hrow").length === 4);
  assert.deepEqual(order(c), ["Dreams", "Abba Song", "Zebra", "No Details"], "newest first to begin with");
  assert.equal(c.$('[data-h-sort="at"]').getAttribute("aria-sort"), "descending");
  c.click('[data-h-sort="title"]');
  assert.deepEqual(order(c), ["Abba Song", "Dreams", "No Details", "Zebra"]);
  assert.equal(c.text('[data-h-sort="title"] .fsort-arrow'), "▲");
  assert.equal(c.$('[data-h-sort="at"]').getAttribute("aria-sort"), "none");
  c.click('[data-h-sort="title"]');
  assert.deepEqual(order(c), ["Zebra", "No Details", "Dreams", "Abba Song"]);
  c.click('[data-h-sort="title"]');
  assert.deepEqual(order(c), ["Dreams", "Abba Song", "Zebra", "No Details"], "a third click: newest first");
  c.click('[data-h-sort="at"]');
  assert.deepEqual(order(c), ["No Details", "Zebra", "Abba Song", "Dreams"], "Played: oldest first");
  c.click('[data-h-sort="at"]');
  assert.deepEqual(order(c), ["Dreams", "Abba Song", "Zebra", "No Details"]);
});

test("History sorts by plays, length (1:02:03 is longer than 4:14) and heard; a play without a value stays last", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: playRoutes() });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$$(".hrow").length === 4);
  c.click('[data-h-sort="most_played"]');
  assert.deepEqual(order(c), ["Abba Song", "Zebra", "Dreams", "No Details"]);
  c.click('[data-h-sort="most_played"]');
  assert.deepEqual(order(c), ["Dreams", "Zebra", "Abba Song", "No Details"], "reversed, and the one without a count still last");
  c.click('[data-h-sort="length"]');
  assert.deepEqual(order(c), ["Abba Song", "Dreams", "Zebra", "No Details"]);
  c.click('[data-h-sort="percent"]');
  assert.deepEqual(order(c), ["Abba Song", "No Details", "Zebra", "Dreams"]);
});

test("sorting loads more of the history first (up to 2,000) and says so; a row's menu is for the play clicked", async (t) => {
  const row = (n) => ({ id: String(n), at: 100000 - n, title: `Song ${String(n).padStart(4, "0")}`, artist: "A", album: "B", percent: 50 });
  const pages = [];
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/history": (req) => { const o = Number(req.query.offset), l = Number(req.query.limit); pages.push([o, l]); return { source: "roon", total: 3000, items: Array.from({ length: Math.min(l, 3000 - o) }, (_, k) => row(o + k)) }; },
    "/api/track-extras": () => ({ pending: false, extras: [] }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$$(".hrow").length === 100);
  c.click('[data-h-sort="title"]');
  await c.until(() => /^Sorted from the most recent 2,000 of 3,000 plays$/.test(c.text(".page-sub")), 8000);
  assert.deepEqual(pages.slice(1).map((p) => p[0]), [100, 600, 1100, 1600], "in chunks of 500, up to 2,000");
  assert.equal(c.$$(".hrow").length, 2000);
  assert.equal(c.text(".hrow .h-name"), "Song 0000");
  c.click('[data-h-sort="title"]'); // Z to A
  c.click(c.$$(".hrow")[0]);
  await c.until(() => !c.$("#popover").hidden);
  assert.equal(c.text("#popover .pop-title"), "Song 1999");
});

test("clicking a play's row opens its menu where you clicked", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: playRoutes() });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$$(".hrow").length === 4);
  const r = c.place(c.$$(".hrow")[1], { left: 200, top: 300, width: 700, height: 56 });
  c.click(r.querySelector(".h-name"), { x: 450, y: 320 });
  await c.until(() => !c.$("#popover").hidden);
  assert.equal(c.text("#popover .pop-title"), "Abba Song");
  assert.equal(c.$("#popover").style.top, "300px");
  assert.equal(c.$("#popover").style.left, "434px", "16px left of the click");
  assert.deepEqual(c.$$("#popover .menu-item span").map((s) => s.textContent), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to playlist", "Add to Listen Later", "Find in library"]);
});

test("the headings stay pinned while the list scrolls, on phones too", () => {
  const css = require("fs").readFileSync(require("path").join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.htable \.hhead \{ position: sticky; top: 0; z-index: 3; background: var\(--bg\); \}/);
  assert.match(css, /@media \(max-width: 820px\) \{[^@]*\.hhead \{ display: flex; gap: 18px; flex-wrap: wrap; \}/);
});

test("History asks for the missing lengths, years and formats, and fills them in", async (t) => {
  for (const k of Object.keys(srv.albumCache)) delete srv.albumCache[k]; // a first visit: no album looked up yet
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openHistory(c);
  // First visit: the albums haven't been looked up yet, so the page asks for them
  await c.until(() => c.callsTo("/api/track-extras").length);
  const asked = c.callsTo("/api/track-extras")[0].body.items;
  assert.deepEqual(asked.map((x) => x.album_key).sort(), ["101", "101", "102"]);
  // The connector looks the albums up in the background; next time the rows are complete
  await c.until(() => srv.albumCache["101"] && srv.albumCache["102"], 3000);
  c.close();
  const c2 = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c2.close);
  await openHistory(c2);
  const dreams = cells(c2.$$(".hrow")[0]);
  assert.equal(dreams["h-len"], "4:14");
  assert.equal(dreams["f-year"], "1977");
  assert.equal(dreams["f-format"], "FLAC 96kHz 24bit"); // album "FLAC 96/24" spelt out
  assert.equal(dreams["f-plays"], "2"); // every play counts, however short (as Roon's own count does)
  assert.match(c2.$$(".hrow")[0].querySelector(".f-last").title, /\d/); // exact date on hover
});

test("details arriving later update just their rows, not the whole table", async (t) => {
  let ready = false;
  const row = (i, extra) => ({ id: String(i), at: Date.now() - i * 60000, title: `Song ${i}`, artist: "A", album: "B", percent: 100, album_key: String(i), track_key: String(i), ...extra });
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/history": () => ({ source: "roon", total: 3, items: [row(0), row(1, { length: "3:00", year: 1999 }), row(2)] }),
    "/api/track-extras": (req) => ({ pending: !ready, extras: req.body.items.map(() => (ready ? { length: "4:00", year: 2001, plays: 1 } : {})) }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$$(".hrow").length === 3);
  const untouched = c.$$(".hrow")[1];
  ready = true;
  await c.run("fillHistoryExtras(cur())");
  await c.until(() => c.$$(".hrow")[0].querySelector(".h-len").textContent === "4:00");
  assert.equal(c.$$(".hrow")[2].querySelector(".f-year").textContent, "2001");
  assert.equal(c.$$(".hrow")[1], untouched, "a row with nothing new isn't redrawn");
  assert.equal(c.$$(".hrow")[1].querySelector(".h-len").textContent, "3:00");
});

test("a play's menu plays the track or finds it in the library", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/history": () => ({ source: "roon", total: 1, items: [{ id: "1", at: Date.now() - 60000, title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", percent: 80, length: "4:14", album_key: "101", track_key: "301", year: 1977, plays: 2, format: "FLAC" }] }),
    "/api/history/play": () => ({ action: "message", message: "Playing Dreams" }),
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => ({ sections: [] }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$(".hrow"));
  c.click(".hrow [data-hmore]");
  await c.until(() => !c.$("#popover").hidden);
  assert.deepEqual(c.$$("#popover .menu-item span").map((s) => s.textContent), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to playlist", "Add to Listen Later", "Find in library"]);
  c.click(c.$$("#popover .menu-item")[1]);
  await c.until(() => c.callsTo("/api/history/play").length);
  assert.deepEqual(c.callsTo("/api/history/play")[0].body,
    { session: c.run("S.session"), zone_id: "z1", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", action: "Add Next" });
  c.click(".hrow [data-hmore]");
  await c.until(() => !c.$("#popover").hidden);
  c.click(c.$$("#popover .menu-item")[6]);
  await c.until(() => c.$(".search-page"));
  assert.equal(c.callsTo("/api/browse").at(-1).body.input, "Dreams Fleetwood Mac");
});

test("Roon Web's own history (Deep Roon down) shows length in seconds and asks for nothing more", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/history": () => ({ source: "local", total: 1, items: [{ id: 1, at: Date.now() - 120000, zone: "Office", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", length: 254, percent: 50 }] }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$(".hrow"));
  assert.equal(c.text(".page-sub"), "1 play recorded by Roon Web");
  assert.equal(c.text(".hrow .h-len"), "4:14");
  assert.match(c.$(".hrow .h-when").title, /Office/);
  assert.equal(c.callsTo("/api/track-extras").length, 0);
});

test("where the columns don't fit, the line under the track name has the artist and album links", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/history": () => ({ source: "roon", total: 1, items: [{ id: 1, at: Date.now(), title: "Sophie", artist: "Various Artists", track_artist: "Goodshirt", album: "The Great New Zealand Songbook", album_key: "9", length: "3:45", year: 2010, percent: 99 }] }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$(".hrow"));
  const line = c.$(".hrow .h-mobile");
  assert.deepEqual([...line.querySelectorAll('[data-action="open-artist"]')].map((b) => b.dataset.name), ["Goodshirt"], "the performer, not Various Artists");
  const album = line.querySelector('[data-action="open-album"]');
  assert.deepEqual([album.dataset.title, album.dataset.artist], ["The Great New Zealand Songbook", "Various Artists"]);
  assert.equal(c.text(".hrow .h-artist"), "Goodshirt");
});

test("a row's artists and album open their own pages", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/history": () => ({ source: "local", total: 1, items: [{ id: 1, at: Date.now(), title: "Islands in the Stream", artist: "Kenny Rogers / Dolly Parton", album: "Eyes That See in the Dark", length: 254, percent: 50 }] }),
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => ({ sections: [] }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$(".hrow"));
  const artists = c.$$('.hrow .h-artist [data-action="open-artist"]');
  assert.deepEqual(artists.map((b) => b.dataset.name), ["Kenny Rogers", "Dolly Parton"], "each artist is its own link");
  const album = c.$('.hrow .h-album [data-action="open-album"]');
  assert.deepEqual([album.dataset.title, album.dataset.artist], ["Eyes That See in the Dark", "Kenny Rogers"]);
  // Clicking looks the album up by name (not a search page); here it isn't found, so it falls back to search
  c.click(album);
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Eyes That See in the Dark"));
  assert.equal(c.$$("#popover:not([hidden])").length, 0, "no track menu: the link isn't the row");
});
