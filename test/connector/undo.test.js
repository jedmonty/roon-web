"use strict";
// Undo: what Play Now (or Clear) took out of a zone's queue comes back, from the same place.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv, FakeBrowse, FakeTransport } = require("../helpers/server");
const { UNDO, replaces } = require("../../features/undo");

// A zone whose queue behaves like Roon's: Play Now empties it, and the new track shows as playing a moment later.
let env, roon;
// `keeps`: Play Now goes in front of what was waiting instead.
function fakeRoon({ tracks = 5, state = "playing", seek = 74, unknown = [], zone = {}, keeps = false } = {}) {
  const rows = (keys) => keys.map((key) => ({ key, title: `Track ${key}` }));
  const r = { queue: rows(Array.from({ length: tracks }, (_, i) => String(101 + i))), unknown: new Set(unknown), fail: null };
  const show = (z) => srv.state.zones.set("z1", { zone_id: "z1", display_name: "Office", settings: {}, outputs: [], ...zone, ...z });
  const playing = (q, st, pos) => show({ state: st, now_playing: q[0] && { seek_position: pos, three_line: { line1: q[0].title } } });
  r.start = (q) => {
    r.queue = keeps ? [...q, ...r.queue.slice(1)] : q;
    setTimeout(() => { if (roon === r) playing(q, "playing", 0); }, 15); // (not into the next test)
  };
  r.keys = () => r.queue.map((x) => x.key);
  const transport = srv.state.transport = new FakeTransport(), browse = srv.state.browse = new FakeBrowse();
  browse.actionsRun.push = (a) => { Array.prototype.push.call(browse.actionsRun, a); if (replaces(a.action)) r.start([{ key: "1", title: a.target }]); };
  r.transport = transport; r.browse = browse;
  stubDeep(srv.deep, {
    roon_queue: async () => { if (r.reading) await r.reading; return { left: r.queue.length, rows: r.queue.slice(0, 200).map((x, i) => ({ n: i + 1, item: `o${i}`, ...x })) }; },
    roon_queue_clear: () => { r.queue = r.queue.slice(0, 1); return { ok: true }; },
    roon_play_tracks: async ({ keys, mode }) => {
      if (r.fail) throw new Error(r.fail);
      const gone = keys.filter((k) => r.unknown.has(k));
      if (gone.length) throw new Error(`Roon doesn't know ${gone.length} of the ${keys.length} tracks (keys ${gone.join(", ")})`);
      if (r.onPlay) await r.onPlay(keys, mode);
      if (mode === "now") r.start(rows(keys)); else r.queue = [...r.queue, ...rows(keys)];
      return { count: keys.length };
    },
    roon_play: () => { r.start([{ key: "1", title: "New album 1" }, { key: "2", title: "New album 2" }]); return { started: true }; },
    roon_mixes: () => ({ mixes: [{ key: "m1", kind: "artist", name: "A Mix" }] }),
    roon_play_mix: () => { r.start([{ key: "3", title: "Mix 1" }]); return { ok: true }; },
  });
  playing(r.queue, state, seek);
  return (roon = r);
}
const post = (p, body = {}) => api(env.base, p, { zone_id: "z1", ...body });
const playAlbum = () => post("/api/favourites/play", { kind: "album", key: "9", mode: "now" });
const undo = (u, more) => post("/api/queue/undo", { ...u, ...more });
const played = () => srv.deep.calls.filter((c) => c.tool === "roon_play_tracks").map((c) => [c.args.mode, c.args.keys.length]);
const moves = () => roon.transport.calls.map((c) => [c.name, ...c.args.slice(1)]);
const all = (n) => Array.from({ length: n }, (_, i) => String(101 + i));

test.before(async () => { env = await startServer(); Object.assign(UNDO, { pollMs: 5, startMs: 400 }); });
test.after(stopServer);

test("Play Now, then Undo: the queue is back in its order, at the same place in the track", async () => {
  fakeRoon();
  const r = await playAlbum();
  assert.equal(r.status, 200);
  assert.deepEqual(roon.keys(), ["1", "2"], "the new album has replaced it");
  const u = await undo(r.body.undo);
  assert.deepEqual(u.body, { ok: true, restored: 5, total: 5 });
  assert.deepEqual(roon.keys(), all(5));
  assert.deepEqual(moves(), [["seek", "absolute", 74]], "and it goes on playing");
});

test("where Play Now leaves the waiting tracks in place, none of them comes back twice", async () => {
  fakeRoon({ keeps: true });
  const { body } = await playAlbum();
  assert.deepEqual(roon.keys(), ["1", "2", "102", "103", "104", "105"]);
  await undo(body.undo);
  assert.deepEqual(roon.keys(), all(5));
});

test("a queue that was paused comes back paused", async () => {
  fakeRoon({ state: "paused", seek: 30 });
  await undo((await playAlbum()).body.undo);
  assert.deepEqual(roon.keys(), all(5));
  assert.deepEqual(moves(), [["seek", "absolute", 30], ["control", "pause"]]);
});

test("every way to replace the queue offers Undo; adding to it doesn't even read it", async () => {
  const at = async (hierarchy, path) => (await post("/api/browse", { session: "u", hierarchy, path })).body;
  const ways = {
    "a cover's play button": async () => post("/api/quickplay", { session: "u", hierarchy: "albums", item_key: (await at("albums", [])).items[0].item_key, restore_level: 0 }),
    "Start Radio": async () => post("/api/quickplay", { session: "u", hierarchy: "albums", item_key: (await at("albums", [])).items[0].item_key, restore_level: 0, action: "Start Radio" }),
    "Play From Here": async () => { await at("albums", ["Rumours"]); return post("/api/play-from-here", { session: "u", hierarchy: "albums", restore_level: 1, index: 1, title: "1. Second Hand News" }); },
    "a favourite": playAlbum,
    "a mix": () => post("/api/mixes/play", { key: "m1", mode: "now" }),
    "Clear": () => post("/api/transport/clear_queue"),
  };
  for (const [name, go] of Object.entries(ways)) {
    fakeRoon();
    const r = await go();
    assert.equal(r.status, 200, `${name}: ${r.body.error}`);
    assert.ok(r.body.undo && r.body.undo.id, name);
    assert.equal(roon.queue.length < 5, true, `${name} replaced it`);
    assert.equal((await undo(r.body.undo)).body.restored, name === "Clear" ? 4 : 5, name);
    assert.deepEqual(roon.keys(), all(5), name);
  }
  for (const action of ["Add Next", "Queue"]) {
    fakeRoon();
    const r = await post("/api/quickplay", { session: "u", hierarchy: "albums", item_key: (await at("albums", [])).items[0].item_key, restore_level: 0, action });
    assert.equal(r.body.undo, undefined, action);
    assert.deepEqual(srv.deep.calls, [], action);
  }
  assert.deepEqual(["Play Now", "Shuffle", "Start Radio", undefined, "Add Next", "Play Next", "Queue"].map(replaces), [true, true, true, true, false, false, false]);
});

test("search results, History and Live Radio offer it too", async () => {
  const hit = { title: "Dreams", subtitle: "Fleetwood Mac", hint: "action_list", children: ["Play Now", "Queue"].map((a) => ({ title: a, hint: "action", action: a, target: "Dreams" })) };
  const withTree = () => { fakeRoon(); roon.browse.tree.search = { title: "Search", children: [{ title: "Tracks", subtitle: "1 Result", hint: "list", children: [hit] }] };
    roon.browse.tree.internet_radio = { title: "Live Radio", children: [{ title: "Radio Nowhere", hint: "action", action: "Play Now", target: "Radio Nowhere" }] }; };
  const ways = {
    search: () => post("/api/search-action", { session: "u", query: "dreams", section: "Tracks", index: 0, title: "Dreams", action: "Play Now" }),
    history: () => post("/api/history/play", { session: "u", title: "Dreams", artist: "Fleetwood Mac", action: "Play Now" }),
    radio: async () => post("/api/action", { session: "u", hierarchy: "internet_radio", restore_level: 0, title: "Radio Nowhere",
      item_key: (await post("/api/browse", { session: "u", hierarchy: "internet_radio", pop_all: true })).body.items[0].item_key }),
  };
  for (const [name, go] of Object.entries(ways)) {
    withTree();
    const r = await go();
    assert.ok(r.body.undo, `${name}: ${JSON.stringify(r.body)}`);
    await undo(r.body.undo);
    assert.deepEqual(roon.keys(), all(5), name);
  }
});

test("a long queue comes back in parts, the first track first; past 200 the answer says how much", async () => {
  fakeRoon({ tracks: 250 });
  const u = await undo((await playAlbum()).body.undo);
  assert.deepEqual(u.body, { ok: true, restored: 200, total: 250 });
  assert.deepEqual(played(), [["now", 1], ["queue", 60], ["queue", 60], ["queue", 60], ["queue", 19]]);
  assert.deepEqual(roon.keys(), all(200));
});

test("tracks Roon no longer knows are left out, the others still come back", async () => {
  fakeRoon({ unknown: ["103", "104"] });
  assert.deepEqual((await undo((await playAlbum()).body.undo)).body, { ok: true, restored: 3, total: 5 });
  assert.deepEqual(roon.keys(), ["101", "102", "105"]);
  // The one that was playing: the next starts instead, from its beginning
  fakeRoon({ unknown: ["101"] });
  assert.equal((await undo((await playAlbum()).body.undo)).body.restored, 4);
  assert.deepEqual(roon.keys(), ["102", "103", "104", "105"]);
  assert.deepEqual(moves(), []);
  fakeRoon({ unknown: all(5) });
  const none = await undo((await playAlbum()).body.undo);
  assert.equal(none.status, 404);
  assert.match(none.body.error, /doesn’t have those tracks/);
});

test("live radio in the queue has no key: the tracks around it come back", async () => {
  fakeRoon();
  roon.queue[0] = { title: "Radio Nowhere" };
  roon.queue[2] = { title: "Another station", key: "0" };
  assert.deepEqual((await undo((await playAlbum()).body.undo)).body, { ok: true, restored: 3, total: 5 });
  assert.deepEqual(roon.keys(), ["102", "104", "105"]);
});

test("Clear, then Undo: the rest goes back behind the playing track, which plays on", async () => {
  fakeRoon();
  const r = await post("/api/transport/clear_queue");
  assert.deepEqual(roon.keys(), ["101"]);
  assert.deepEqual((await undo(r.body.undo)).body, { ok: true, restored: 4, total: 4 });
  assert.deepEqual(roon.keys(), all(5));
  assert.deepEqual(played(), [["queue", 4]]);
  assert.deepEqual(moves(), []);
});

test("something else played while the queue is being put back: the rest isn't added to it", async () => {
  fakeRoon({ tracks: 150 });
  const { body: { undo: first } } = await playAlbum();
  let second;
  roon.onPlay = async (keys, mode) => { if (mode === "queue" && !second) { second = true; second = await playAlbum(); } };
  const u = await undo(first);
  assert.deepEqual(u.body, { ok: true, stopped: true });
  assert.deepEqual(played(), [["now", 1], ["queue", 60]]);
});

test("nothing waiting: no Undo, and the one from before is gone with the queue it was for", async () => {
  fakeRoon();
  const first = (await playAlbum()).body.undo;
  roon.queue = roon.queue.slice(0, 1);
  const r = await playAlbum();
  assert.equal(r.body.undo, null);
  assert.equal((await undo(first)).status, 409);
  // Roon's own count says the queue is empty: Deep Roon isn't asked
  fakeRoon({ zone: { queue_items_remaining: 0 } });
  assert.equal((await playAlbum()).body.undo, null);
  assert.deepEqual(srv.deep.calls.map((c) => c.tool), ["roon_play"]);
});

test("Deep Roon slow, failing or away: the music plays all the same, without an Undo", async () => {
  const was = UNDO.readMs;
  UNDO.readMs = 30;
  fakeRoon();
  let go;
  roon.reading = new Promise((r) => { go = r; });
  const slow = await playAlbum();
  go();
  UNDO.readMs = was;
  assert.equal(slow.body.undo, null);
  assert.deepEqual(roon.keys(), ["1", "2"]);
  fakeRoon();
  roon.reading = Promise.reject(new Error("busy"));
  roon.reading.catch(() => {});
  assert.equal((await playAlbum()).body.undo, null);
  fakeRoon();
  srv.deep.ready = false;
  const key = (await post("/api/browse", { session: "u", hierarchy: "albums", pop_all: true })).body.items[0].item_key;
  const r = await post("/api/quickplay", { session: "u", hierarchy: "albums", item_key: key, restore_level: 0 });
  assert.equal(r.body.undo, null);
  assert.equal(roon.browse.actionsRun.length, 1);
});

test("an Undo works once, for a while, and only with its own id", async () => {
  fakeRoon();
  const u = (await playAlbum()).body.undo;
  assert.equal((await undo(u, { id: "other" })).status, 409);
  assert.equal((await undo(u, { zone_id: "nope" })).status, 404);
  srv.deep.ready = false;
  const off = await undo(u);
  assert.equal(off.status, 503);
  assert.match(off.body.error, /needs Deep Roon/);
  srv.deep.ready = true;
  assert.equal((await undo(u)).status, 200, "still there once Deep Roon is back");
  const again = await undo(u);
  assert.equal(again.status, 409);
  assert.match(again.body.error, /can’t be undone any more/);
  const was = UNDO.keepMs;
  UNDO.keepMs = -1;
  fakeRoon();
  const late = (await playAlbum()).body.undo;
  UNDO.keepMs = was;
  assert.equal((await undo(late)).status, 409);
});

test("an Undo that fails before anything came back can be tried again; a part that came back is reported", async () => {
  fakeRoon();
  const u = (await playAlbum()).body.undo;
  roon.fail = "Roon is busy";
  assert.equal((await undo(u)).status, 500);
  roon.fail = null;
  assert.equal((await undo(u)).body.restored, 5);
  fakeRoon({ tracks: 150 });
  const long = (await playAlbum()).body.undo;
  roon.onPlay = (keys, mode) => { if (mode === "queue") roon.fail = "Roon is busy"; };
  assert.deepEqual((await undo(long)).body, { ok: true, restored: 61, total: 150 });
});

test("a Play Now that fails changes nothing: the Undo from before still stands", async () => {
  fakeRoon();
  const u = (await playAlbum()).body.undo;
  const r = await post("/api/search-action", { session: "u", query: "x", section: "Tracks", index: 0, title: "Nope", action: "Play Now" });
  assert.equal(r.body.is_error, true);
  assert.equal(r.body.undo, undefined);
  assert.equal((await undo(u)).body.restored, 5);
});

test("the track never shows as playing: the queue still comes back, without a jump into the wrong track", async () => {
  fakeRoon();
  const u = (await playAlbum()).body.undo;
  await new Promise((r) => setTimeout(r, 30));
  roon.start = (q) => { roon.queue = q; };
  assert.equal((await undo(u)).body.restored, 5);
  assert.deepEqual(moves(), []);
});

test("Deep Roon still names the tracks Roon doesn't know the way Roon Web reads it, and gives the queue's keys", () => {
  const fs = require("fs"), path = require("path");
  const script = fs.readFileSync(path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js"), "utf8");
  assert.ok(script.includes("Roon doesn't know ${gone.length} of the ${keys.length} tracks (keys ${gone.join(\", \")})"));
  assert.match(script, /function queueRow\([\s\S]{0,900}r\.key = String\(k\)/);
});
