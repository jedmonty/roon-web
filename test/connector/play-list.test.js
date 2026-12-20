"use strict";
// Play and Shuffle on the Tracks page (/api/favourites/play-list): the whole list as it's sorted and
// filtered, read from Deep Roon a block at a time, then played through roon_play_tracks.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");
const { SHUFFLE_MAX } = require("../../features/library");

const zone = { zone_id: "z1", display_name: "Office", state: "playing", settings: {}, outputs: [{ output_id: "o1", display_name: "Office", volume: { type: "number", value: 40 } }] };
let env;
test.before(async () => { env = await startServer({ zones: [zone], deep: libraryTools({ big: 250 }) }); });
test.after(stopServer);
test.beforeEach(() => { stubDeep(srv.deep, libraryTools({ big: 250 })); srv.deep.invalidate("lib:"); });
const play = (query, body = {}) => api(env.base, `/api/favourites/play-list?${new URLSearchParams(query)}`, { zone_id: "z1", ...body });
const sent = () => srv.deep.calls.filter((c) => c.tool === "roon_play_tracks").map((c) => c.args);
const keysSent = () => sent().flatMap((a) => a.keys);
const ALL = Array.from({ length: 250 }, (_, i) => String(1000 + i));

test("Play: the list in its order, from the start, replacing the queue", async () => {
  const r = await play({ kind: "tracks", all: "1", sort: "title", asc: "1" });
  assert.equal(r.status, 200, r.body.error);
  assert.equal(r.body.count, 250);
  assert.ok("undo" in r.body, "with Undo, as other plays that replace the queue");
  assert.deepEqual(keysSent(), ALL);
  assert.deepEqual(sent().map((a) => a.mode), ["now", "queue", "queue", "queue", "queue"], "the first part plays now, the rest follow");
  const read = srv.deep.calls.filter((c) => c.tool === "roon_tracks").map((c) => c.args);
  assert.ok(read.every((a) => a.sort === "title" && a.ascending === true), "in the page's sort");
});

test("Play keeps to the filter and the sort way", async () => {
  await play({ kind: "tracks", all: "1", sort: "title", asc: "0", q: "Track 00" });
  assert.deepEqual(keysSent(), ["1008", "1007", "1006", "1005", "1004", "1003", "1002", "1001", "1000"]);
});

test("Shuffle: drawn from all of the list, each track once, in a new order", async () => {
  const r = await play({ kind: "tracks", all: "1", sort: "title", asc: "1" }, { shuffle: true });
  assert.equal(r.status, 200, r.body.error);
  const keys = keysSent();
  assert.equal(r.body.count, Math.min(SHUFFLE_MAX, 250));
  assert.equal(keys.length, r.body.count);
  assert.equal(new Set(keys).size, keys.length, "no track twice");
  assert.ok(keys.every((k) => ALL.includes(k)));
  assert.ok(keys.some((k) => Number(k) >= 1200), "from the end of the list too");
  assert.notDeepEqual(keys, ALL.slice(0, keys.length), "not in the list's order");
});

test("only lists of tracks, and only with something in them", async () => {
  assert.equal((await play({ kind: "albums", sort: "title" })).status, 400);
  const r = await play({ kind: "tracks", all: "1", sort: "title", q: "nothing like this" });
  assert.equal(r.status, 404);
  assert.deepEqual(sent(), []);
});
