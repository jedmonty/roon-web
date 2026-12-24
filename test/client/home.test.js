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
  assert.equal(c.text("#activityStrip .title-link"), "Rumours");
  assert.match(c.text(".strip-card .kicker"), /^Played /);
  c.click('[data-action="activity-tab"][data-tab="added"]');
  assert.equal(c.text(".panel-tabs .ptab.on"), "Added");
  assert.equal(c.text("#activityStrip .title-link"), "Hounds of Love");
  assert.equal(c.text(".strip-card .kicker"), "1985 · FLAC 44/16");
  // The menu is for the album of the tab that shows
  c.click(".strip-card");
  await c.until(() => c.$("#popover .menu-item"));
  assert.equal(c.text("#popover .pop-title"), "Hounds of Love");
  assert.equal(c.text(".strip-links .artist-link"), "Kate Bush");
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

/* ---------- as it was last time, at once ---------- */
const kept = (over = {}) => ({ "roonweb.lasthome": JSON.stringify({ saved: Date.now() - 3600000, stats: { artists: 9, albums: 19, tracks: 299, composers: 4 },
  shelves: { ...shelves, played: [{ title: "Tusk", artist: "Fleetwood Mac", at: Date.now() - 7200000 }] },
  mixes: { available: true, mixes: [{ key: "m", name: "Old Mix", with: [] }] }, ...over }) });
const never = () => new Promise(() => {});

test("Home shows what it showed last time before the connector answers, then brings it up to date in place", async (t) => {
  let letGo;
  const held = new Promise((r) => { letGo = r; });
  const c = await bootClient({ zones: [makeZone()], storage: kept(), routes: { "/api/stats": async () => { await held; return { artists: 10, albums: 20, tracks: 300, composers: 5 }; }, "/api/shelves": async () => { await held; return shelves; }, "/api/mixes": never } });
  t.after(c.close);
  await c.until(() => c.$(".strip-card"));
  assert.equal(c.text(".stat b"), "9");
  assert.equal(c.text("#activityStrip .card-title"), "Tusk");
  assert.equal(c.text("#mixStrip .card-title"), "Old Mix");
  const page = c.$(".page.home");
  await c.until(() => c.callsTo("/api/stats").length && c.callsTo("/api/shelves").length);
  letGo();
  await c.until(() => c.text(".stat b") === "10" && c.text("#activityStrip .card-title") === "Rumours");
  assert.equal(c.$(".page.home"), page, "it wasn't drawn again from the start");
  for (const p of ["/api/stats", "/api/shelves", "/api/mixes", "/api/genres-for-you"]) assert.equal(c.callsTo(p).length, 1, `${p} is asked for once`);
  await c.until(() => /Rumours/.test(c.window.localStorage.getItem("roonweb.lasthome")));
  assert.match(c.window.localStorage.getItem("roonweb.lasthome"), /Old Mix/, "what hasn't come yet is kept as it was");
});

test("before the connector has said whether it's paired, Home doesn't tell you to set it up; if it isn't, it does", async (t) => {
  const c = await bootClient({ status: { type: "status", paired: false, core: null }, storage: kept() });
  t.after(c.close);
  c.run("S.known = false; S.paired = false; render()");
  assert.equal(c.$(".home ol"), null);
  assert.equal(c.text(".stat b"), "9");
  assert.equal(c.$("#homeZones").textContent, "", "nor that there are no zones");
  c.push({ type: "status", paired: false, core: null });
  assert.ok(c.$(".home ol"), "the steps to connect it");
});

test("Deep Roon still starting leaves last time's; a week later, or unreadable, it isn't used", async (t) => {
  const off = { "/api/shelves": () => ({ available: false }), "/api/mixes": () => ({ available: false, mixes: [] }) };
  const c = await bootClient({ zones: [makeZone()], storage: kept(), routes: off });
  t.after(c.close);
  await c.until(() => c.callsTo("/api/shelves").length && c.$("#homeZones .zone-card"));
  await c.tick(20);
  assert.equal(c.text("#activityStrip .card-title"), "Tusk");
  assert.equal(c.$("#mixesSec").hidden, false);
  for (const storage of [kept({ saved: Date.now() - 8 * 86400000 }), { "roonweb.lasthome": "{" }, { "roonweb.lasthome": "null" }]) {
    const d = await bootClient({ zones: [makeZone()], storage, routes: off });
    await d.until(() => d.text(".stat b") === "10");
    assert.equal(d.$("#activitySec").hidden, true);
    d.close();
  }
});

test("a track played while Recent activity is on its way has it asked for once more", async (t) => {
  const answers = [];
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/shelves": () => new Promise((r) => answers.push(r)) } });
  t.after(c.close);
  await c.until(() => answers.length === 1);
  c.push({ type: "history" });
  c.push({ type: "history" });
  await c.tick(20);
  assert.equal(answers.length, 1);
  answers[0](shelves);
  await c.until(() => answers.length === 2);
});
