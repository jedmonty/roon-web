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
  assert.deepEqual(head, ["Played", "", "Track name", "Artist", "Album/Show", "Year", "Plays", "Last played", "Format", "Length", "Heard", ""]);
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
  assert.deepEqual(c.$$("#popover .menu-item span").map((s) => s.textContent), ["Play Now", "Add Next", "Queue", "Start Radio", "Find in library"]);
  c.click(c.$$("#popover .menu-item")[1]);
  await c.until(() => c.callsTo("/api/history/play").length);
  assert.deepEqual(c.callsTo("/api/history/play")[0].body,
    { session: c.run("S.session"), zone_id: "z1", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", action: "Add Next" });
  c.click(".hrow [data-hmore]");
  await c.until(() => !c.$("#popover").hidden);
  c.click(c.$$("#popover .menu-item")[4]);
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
