"use strict";
// Home page: greeting, library counters, Recent activity (Played / Added),
// Zones, Genres for you, and the "not paired" message.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const shelves = {
  available: true,
  played: [{ title: "Rumours", artist: "Fleetwood Mac", at: Date.now() - 3600000, image_src: "/api/dimage/abc" }],
  added: [{ title: "Hounds of Love", artist: "Kate Bush", year: 1985, format: "FLAC 44/16" }],
};

test("Home greets, shows the library counters and links them to their pages", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await c.until(() => c.$$(".stat b").length === 4 && c.text(".stat b") === "10");
  assert.match(c.text(".page-title"), /^Good (night|morning|afternoon|evening)$/);
  assert.deepEqual(c.$$(".stat small").map((e) => e.textContent), ["Artists", "Albums", "Tracks", "Composers"]);
  assert.deepEqual(c.$$(".stat b").map((e) => e.textContent), ["10", "20", "300", "5"]);
  assert.deepEqual(c.$$(".stat").map((e) => e.dataset.id), ["artists", "albums", "tracks", "composers"]);
});

test("a library count the connector couldn't read shows a dash, and is asked for again until it arrives", async (t) => {
  let asks = 0;
  const full = { artists: 10, albums: 20, tracks: 300, composers: 5 };
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/stats": () => (++asks === 1 ? { ...full, artists: null } : full) } });
  t.after(c.close);
  await c.until(() => c.$$(".stat b").length === 4 && c.text(".stat b") === "—");
  assert.deepEqual(c.$$(".stat b").map((e) => e.textContent), ["—", "20", "300", "5"]);
  // The page's own retry (4 s on, shortened here) asks again and fills the count in
  c.run("Home.statsRetryMs = 30; loadStats(2)");
  await c.until(() => c.text(".stat b") === "10");
  assert.deepEqual(c.$$(".stat b").map((e) => e.textContent), ["10", "20", "300", "5"]);
  assert.ok(asks >= 2);
});

test("Recent activity switches between Played and Added", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/shelves": () => shelves } });
  t.after(c.close);
  await c.until(() => !c.$("#activitySec").hidden && c.$(".strip-card"));
  assert.equal(c.text(".panel-tabs .ptab.on"), "Played");
  assert.equal(c.text(".strip-card .card-title"), "Rumours");
  assert.match(c.text(".strip-card .kicker"), /^Played /);
  c.click('[data-action="activity-tab"][data-tab="added"]');
  assert.equal(c.text(".panel-tabs .ptab.on"), "Added");
  assert.equal(c.text(".strip-card .card-title"), "Hounds of Love");
  assert.equal(c.text(".strip-card .kicker"), "1985 · FLAC 44/16");
  // Cards open the album by name (as if picked from the Albums list)
  assert.equal(c.$(".strip-card").dataset.action, "open-album");
  assert.equal(c.$(".strip-card").dataset.artist, "Kate Bush");
});

test("a play only getting further doesn't make Home re-fetch Recent activity; a new track does", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/shelves": () => shelves } });
  t.after(c.close);
  await c.until(() => c.callsTo("/api/shelves").length === 1);
  c.push({ type: "history", progress: true });
  await c.tick(20);
  assert.equal(c.callsTo("/api/shelves").length, 1);
  c.push({ type: "history" });
  await c.until(() => c.callsTo("/api/shelves").length === 2);
});

test("Recent activity stays hidden when Deep Roon has no shelves", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/shelves": () => ({ available: false }) } });
  t.after(c.close);
  await c.until(() => c.$("#homeZones .zone-card"));
  assert.equal(c.$("#activitySec").hidden, true);
});

test("Zones lists every zone and tapping one selects it (remembered)", async (t) => {
  const zones = [makeZone(), makeZone({ zone_id: "z2", display_name: "Kitchen", state: "paused" })];
  const c = await bootClient({ zones });
  t.after(c.close);
  await c.until(() => c.$$("#homeZones .zone-card").length === 2);
  assert.match(c.text("#homeZones .zone-card.selected"), /Office/);
  assert.deepEqual(c.$$("#homeZones .zname").map((e) => e.textContent.trim()), ["Kitchen", "Office"], "A to Z, not Roon's order");
  assert.match(c.$$("#homeZones .zone-card")[0].textContent, /Paused/);
  c.click('[data-action="select-zone"][data-id="z2"]');
  await c.until(() => c.$("#homeZones .zone-card.selected") && /Kitchen/.test(c.text("#homeZones .zone-card.selected")));
  assert.equal(c.run("S.zoneId"), "z2");
  assert.equal(c.window.localStorage.getItem("roonweb.zone"), "z2");
  assert.match(c.text("#zoneBtn"), /Kitchen/);
});

test("Genres for you shows its tiles once the connector has them", async (t) => {
  const gfy = { available: true, days: 90, genres: [{ name: "Jazz", plays: 12, artist: "Miles Davis", image_src: "/api/dimage/j", path: ["Jazz"] }] };
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/genres-for-you": () => gfy } });
  t.after(c.close);
  await c.until(() => !c.$("#gfy").hidden);
  assert.equal(c.text("#gfy .section-title"), "Genres for you");
  assert.equal(c.text("#gfy .tile span"), "Jazz");
  assert.match(c.$("#gfy .tile").title, /12 albums played in the last 90 days/);
});

test("Without a paired Core, Home explains how to enable the extension", async (t) => {
  const c = await bootClient({ status: { type: "status", paired: false, core: null } });
  t.after(c.close);
  await c.until(() => /Connect to your Roon Core/.test(c.text("#view")));
  assert.match(c.text("#view"), /Settings → Extensions/);
  assert.equal(c.$(".stats"), null);
  assert.match(c.text("#coreStatus"), /Waiting for Roon Core/);
});

test("The sidebar shows the Core it's connected to", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  assert.match(c.text("#coreStatus"), /Connected to Test Core/);
  assert.ok(c.$("#coreStatus .dot.on"));
});
