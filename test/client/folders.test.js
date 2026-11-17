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
