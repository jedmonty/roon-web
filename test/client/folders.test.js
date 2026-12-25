"use strict";
// The Folders page: a sidebar entry, folders and tracks as rows, folders that
// open one on top of another (Back goes up), and playing a folder.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const TOP = { status: "ready", path: [], count: 3, folders: [{ name: "Jazz", tracks: 1 }, { name: "Rock", tracks: 2 }], tracks: [] };
const ROCK = { status: "ready", path: ["Rock"], count: 2, folders: [], tracks: [
  { key: "1", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", file: "02 Dreams.flac" },
  { key: "2", title: "Gold Dust Woman", artist: "Fleetwood Mac", album: "Rumours", file: "11 Gold Dust Woman.flac" },
] };
const routes = (extra = {}) => ({
  "/api/folders": (req) => (JSON.parse(req.query.path).length ? ROCK : TOP),
  ...extra,
});

test("Folders is in My Library; it lists folders with their track counts", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: routes() });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="folders"]');
  await c.until(() => c.$$(".rows .row").length === 2);
  assert.equal(c.text(".page-title"), "Folders");
  assert.deepEqual(c.$$(".row-title").map((e) => e.textContent), ["Jazz", "Rock"]);
  assert.deepEqual(c.$$(".row-sub").map((e) => e.textContent), ["1 track", "2 tracks"]);
});

test("a folder opens on top of the one before; its tracks are rows; Play now plays the folder", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: routes({ "/api/folders/play": () => ({ ok: true, played: 2, total: 2 }) }) });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="folders"]');
  await c.until(() => c.$$(".rows .row").length === 2);
  c.click('.row[data-action="folder-open"][data-i="1"]');
  await c.until(() => c.text(".page-title") === "Rock" && c.$$(".rows .row").length === 2);
  assert.deepEqual(c.$$(".row-title").map((e) => e.textContent), ["Dreams", "Gold Dust Woman"]);
  c.click('[data-action="folder-play"]');
  await c.until(() => c.callsTo("/api/folders/play").length === 1);
  assert.deepEqual(c.callsTo("/api/folders/play")[0].body, { zone_id: "z1", path: ["Rock"], mode: "now" });
});

test("the Refresh button asks the connector to read the library again and shows the new tree when it's done", async (t) => {
  let asks = 0;
  const NEW = { ...TOP, count: 4, folders: [...TOP.folders, { name: "Soul", tracks: 1 }] };
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/folders": (req) => {
    if (req.query.refresh === "1") { asks = 1; return { ...TOP, refreshing: true }; }
    return asks === 0 ? TOP : ++asks < 3 ? { ...TOP, refreshing: true, done: 200, total: 400 } : NEW;
  } } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="folders"]');
  await c.until(() => c.$$(".rows .row").length === 2);
  c.click('[data-action="folder-refresh"]');
  await c.until(() => c.callsTo("/api/folders").some((x) => x.query.refresh === "1"));
  await c.until(() => c.$(".refresh-btn.spinning"));
  await c.until(() => /50%/.test(c.text(".folder-progress")), 5000);
  await c.until(() => c.$$(".rows .row").length === 3, 8000);
  assert.ok(!c.$(".refresh-btn.spinning"));
});

test("while the connector reads the library the page shows its progress and asks again", async (t) => {
  let asks = 0;
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/folders": () => (++asks < 2 ? { status: "building", done: 100, total: 400 } : TOP) } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="folders"]');
  await c.until(() => /100 of 400/.test(c.text(".folder-progress")));
  await c.until(() => c.$$(".rows .row").length === 2, 5000);
});

test("Rescan has Roon look through the music folders, says how far it is, and what it found", async (t) => {
  let asks = 0;
  const can = { ...TOP, can_rescan: true };
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/folders/rescan": () => { asks = 1; return { ok: true }; }, "/api/folders": () =>
    (!asks ? can : ++asks < 3 ? { ...can, rescan: { running: true, files: 1200 } } : { ...can, rescan: { running: false, files: 0, added: 12, offline: ["NAS"], scanned: 1 } }) } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="folders"]');
  await c.until(() => c.$(".folder-rescan"));
  c.click(".folder-rescan");
  await c.until(() => /scanning your music folders… 1,200 files so far/.test(c.text(".folder-progress")));
  assert.ok(c.$(".folder-rescan").disabled);
  await c.until(() => /12 more files\. Not connected, so not scanned: NAS\./.test(c.text("#toast")), 8000);
  assert.ok(!c.$(".folder-rescan").disabled);
});

/* ---------- menus, addresses and failures ---------- */

const menu = (c) => c.$$("#popover .menu-item > span").map((s) => s.textContent);
const choose = (c, label) => c.click(c.$$("#popover .menu-item")[menu(c).indexOf(label)]);
const played = (c) => c.callsTo("/api/folders/play").map((x) => x.body);

test("a folder's … and the ▾ beside Play now play or queue that folder; only part of a large one says so", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: routes({ "/api/folders/play": (req) => ({ ok: true, played: 1, total: req.body.mode === "queue" ? 1200 : 1 }) }) });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="folders"]');
  await c.until(() => c.$$(".rows .row").length === 2);
  c.click('[data-action="folder-more"][data-i="0"]');
  assert.deepEqual(menu(c), ["Play Now", "Queue"]);
  choose(c, "Queue");
  await c.until(() => c.text("#toast").startsWith("Queued 1 track (the first 1 of 1"));
  c.click('[data-action="folder-play-menu"]');
  choose(c, "Play Now");
  await c.until(() => played(c).length === 2 && c.text("#toast") === "Playing 1 track");
  assert.deepEqual(played(c), [{ zone_id: "z1", path: ["Jazz"], mode: "queue" }, { zone_id: "z1", path: [], mode: "now" }]);
  assert.equal(c.run("cur().path.length"), 0, "the … doesn't open the folder");
});

test("a track in a folder has the same menu as elsewhere; Play From Here goes on through the folder", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: routes({ "/api/favourites/play": () => ({ ok: true }) }) });
  t.after(c.close);
  c.run('openFolders(["Rock"], { stack: true })');
  await c.until(() => c.$('[data-action="folder-track"]'));
  c.click('[data-action="folder-track"][data-i="0"]');
  choose(c, "Play From Here");
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.deepEqual(c.callsTo("/api/favourites/play")[0].body.keys, ["1", "2"]);
  c.click('[data-action="folder-track-more"][data-i="1"]');
  assert.deepEqual(menu(c), ["Play Now", "Add Next", "Queue", "Add to playlist", "Add to Listen Later"], "nothing after the last one to go on with");
});

test("a folder's address opens it with the folders above it, for Back and the names at the top", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: routes() });
  t.after(c.close);
  c.run('openRoute("/nav/folders/Rock/Live%20%26%20Loud")');
  await c.until(() => c.$('[data-action="folder-track"]'));
  assert.equal(c.text(".page-title"), "Live & Loud");
  assert.deepEqual(c.$$(".folder-crumbs button").map((b) => b.textContent), ["Folders", "Rock"]);
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(S.stack.map((p) => p.path))")), [[], ["Rock"], ["Rock", "Live & Loud"]]);
  c.click('[data-action="folder-go"][data-up="1"]');
  await c.until(() => c.text(".page-title") === "Rock");
});

test("when the library can't be read it says why; when only reading it again failed, the folders stay", async (t) => {
  const broken = await bootClient({ zones: [makeZone()], routes: { "/api/folders": () => ({ __status: 500, body: { error: "Deep Roon <i>stopped</i>" } }) } });
  t.after(broken.close);
  broken.click('[data-action="nav"][data-id="folders"]');
  await broken.until(() => broken.text(".empty p") === "Deep Roon <i>stopped</i>");
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/folders": (req) => (req.query.refresh === "1" ? { ...TOP, refreshing: true } : c && c.callsTo("/api/folders").length > 2 ? { ...TOP, refresh_failed: "Roon is busy" } : TOP) } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="folders"]');
  await c.until(() => c.$$(".rows .row").length === 2);
  c.click('[data-action="folder-refresh"]');
  await c.until(() => c.text("#toast") === "Couldn’t read the library again: Roon is busy", 8000);
  assert.equal(c.$$(".rows .row").length, 2);
  assert.ok(!c.$(".refresh-btn.spinning"));
});
