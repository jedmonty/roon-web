"use strict";
// Roon Web's own play history (used when Deep Roon can't read Roon's): a play
// is recorded when a track starts playing; how far it got is kept up to date.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.ROONWEB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-hist-"));
const History = require("../../history");

const zone = (over = {}, np = {}) => ({
  zone_id: "z1", display_name: "Office", state: "playing", ...over,
  now_playing: { seek_position: 0, length: 200, image_key: "i", three_line: { line1: "Dreams", line2: "Fleetwood Mac", line3: "Rumours" }, ...np },
});
const fresh = () => { const h = new History(); h.entries = []; h.nextId = 1; return h; };

test("a track that starts playing is recorded once, with zone, title, artist and album", () => {
  const h = fresh();
  h.observeZone(zone());
  h.observeZone(zone({}, { seek_position: 5 }));
  assert.equal(h.entries.length, 1);
  assert.deepEqual(
    (({ zone: z, title, artist, album, length }) => ({ zone: z, title, artist, album, length }))(h.entries[0]),
    { zone: "Office", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", length: 200 });
});

test("a paused or stopped zone records nothing", () => {
  const h = fresh();
  h.observeZone(zone({ state: "paused" }));
  h.observeZone(zone({ state: "stopped" }, { three_line: { line1: "Other", line2: "", line3: "" } }));
  assert.equal(h.entries.length, 0);
});

test("how much was heard follows the seek position (as a percentage)", () => {
  const h = fresh();
  h.observeZone(zone());
  h.observeSeek("z1", 50);
  h.observeSeek("z1", 100);
  assert.equal(h.page(0, 10).items[0].percent, 50);
  h.observeSeek("z1", 40); // seeking back doesn't lower it
  assert.equal(h.page(0, 10).items[0].percent, 50);
});

test("a new track is a new play; the same track starting over (repeat) counts again", () => {
  const h = fresh();
  const z = zone();
  h.observeZone(z);
  h.observeSeek("z1", 195, z);
  h.observeSeek("z1", 1, z); // back to the start after nearly finishing
  assert.equal(h.entries.length, 2);
  h.observeZone(zone({}, { three_line: { line1: "Go Your Own Way", line2: "Fleetwood Mac", line3: "Rumours" } }));
  assert.equal(h.entries.length, 3);
  assert.deepEqual(h.page(0, 10).items.map((e) => e.title), ["Go Your Own Way", "Dreams", "Dreams"]);
});

test("pages come newest first with the total", () => {
  const h = fresh();
  for (const t of ["A", "B", "C"]) h.observeZone(zone({}, { three_line: { line1: t, line2: "", line3: "" } }));
  const p = h.page(1, 1);
  assert.equal(p.total, 3);
  assert.deepEqual(p.items.map((e) => e.title), ["B"]);
});

test("it says what changed: a new play is 'start', a play getting further is 'progress'", () => {
  const kinds = [];
  const h = new History((k) => kinds.push(k)); h.entries = [];
  const z = zone();
  h.observeZone(z);
  for (let s = 1; s <= 30; s++) h.observeSeek("z1", s, z); // 30 s of a 200 s track: 15%
  assert.deepEqual(kinds, ["start", "progress", "progress", "progress"], "one per 5% step, not one per second");
  clearTimeout(h.saveTimer);
});

test("during continuous playback it still saves (the save isn't pushed back by every update)", async () => {
  const fileOf = path.join(process.env.ROONWEB_DATA_DIR, "history.json");
  const keep = History.SAVE_EVERY;
  History.SAVE_EVERY = 60;
  try {
    try { fs.unlinkSync(fileOf); } catch {}
    const h = fresh();
    const z = zone({}, { length: 100 });
    h.observeZone(z);
    // a change every 20 ms for 300 ms: with a resetting timer this would never save
    for (let s = 1; s <= 15; s++) { h.observeSeek("z1", s * 5, z); await new Promise((r) => setTimeout(r, 20)); }
    for (let i = 0; i < 50 && !fs.existsSync(fileOf); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(fs.existsSync(fileOf), "saved while changes kept coming");
    await new Promise((r) => setTimeout(r, 200));
    h.flush();
    assert.equal(JSON.parse(fs.readFileSync(fileOf, "utf8")).entries[0].played, 75);
  } finally { History.SAVE_EVERY = keep; }
});

test("the history is saved to the data folder and read back", () => {
  const h = fresh();
  h.observeZone(zone());
  h.flush();
  const again = new History();
  assert.equal(again.entries[0].title, "Dreams");
  assert.equal(again.nextId, 2);
});

/* ---------- gaps in the log (the queue panel's "Played earlier" needs to know) ---------- */

const titled = (title, over = {}) => zone(over, { three_line: { line1: title, line2: "X", line3: "Y" } });
const gaps = (h) => h.playsIn("z1").map((p) => [p.title, p.missed]).reverse();

test("a play says whether others may have been missed before it: the first one seen, and the first after losing the Core", () => {
  const h = fresh();
  h.observeZone(titled("A"));
  h.observeZone(titled("B"));
  h.missedSome(); // paired again: still on B, so nothing was missed
  h.observeZone(titled("B"));
  h.observeZone(titled("C"));
  h.missedSome(); // paired again: on something else
  h.observeZone(titled("F"));
  h.observeZone(titled("G"));
  assert.deepEqual(gaps(h), [["A", true], ["B", false], ["C", false], ["F", true], ["G", false]]);
});

test("a zone first seen paused or stopped still has a gap before its first play; a zone that went away has one when it's back", () => {
  const h = fresh();
  h.observeZone({ ...zone(), state: "stopped", now_playing: null });
  h.observeZone(titled("A", { state: "paused" }));
  h.observeZone(titled("B"));
  h.forgetZone("z1");
  h.observeZone(titled("D"));
  assert.deepEqual(gaps(h), [["B", true], ["D", true]]);
});

test("a zone's plays: newest first, only that zone's, with how much was heard", () => {
  const h = fresh();
  h.observeZone(titled("A"));
  h.observeSeek("z1", 100);
  h.observeZone({ ...titled("Elsewhere"), zone_id: "z2" });
  h.observeZone(titled("B"));
  assert.deepEqual(h.playsIn("z1").map((p) => [p.title, p.percent]), [["B", 0], ["A", 50]]);
  assert.equal(h.playsIn("z1", 1).length, 1);
});
