"use strict";
// Listen Later: /api/later, and the addition to Deep Roon for artists.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");

let env;
const ROWS = [{ kind: "album", key: "81", title: "Harbour", artist: "Ida Marsh", year: 2001, image: "0a", added: "2026-12-01" }, { kind: "artist", key: "91", name: "Ida Marsh", albums_in_library: 2 },
  { kind: "track", key: "71", title: "Slow", artist: "Various", track_artist: "Olin", album: "Mix", length: "3:40" }, { kind: "Work", title: "Sonata" }];
const tools = (over = {}) => ({
  roon_listen_later: () => ({ waiting: 4, rows: ROWS }), roon_listen_later_set: (a) => ({ ok: true, listen_later: a.on }),
  roon_library: (a) => ({ total: 1, rows: [{ key: "101", title: "Rumours", artist: "Fleetwood Mac" }].filter((x) => x.title === a.text) }),
  roon_artists: (a) => ({ total: 1, rows: a.composers ? [{ key: "900", name: "Mara Quill" }].filter((x) => x.name === a.text) : [] }),
  roon_tracks: (a) => ({ total: 2, rows: [{ key: "1", title: "Dreams", artist: "A", album: "One" }, { key: "2", title: "Dreams", artist: "A", album: "Two" }].filter((x) => x.title === a.text) }),
  roon_search: () => ({ rows: [{ kind: "album", key: "555", title: "New One", artist: "Someone" }, { kind: "track", key: "556", title: "New Song", artist: "Someone" }] }), ...over });
const set = (body) => api(env.base, "/api/later", body);
const asked = () => srv.deep.calls.filter((c) => c.tool === "roon_listen_later_set").map((c) => c.args);
test.before(async () => { env = await startServer({ deep: tools() }); });
test.after(stopServer);
test.beforeEach(() => stubDeep(srv.deep, tools()));

test("the list by kind, and how many it has of other kinds; read again after a change", async () => {
  const { body } = await api(env.base, "/api/later");
  assert.deepEqual([body.available, body.others], [true, 1]);
  assert.deepEqual(body.artists, [{ key: "91", name: "Ida Marsh", albums: 2, image_src: null, added: null }]);
  assert.equal(body.albums[0].title, "Harbour");
  assert.match(body.albums[0].image_src, /^\/api\/dimage\//);
  assert.equal(body.tracks[0].artist, "Olin", "who plays it, not whose album it is");
  await set({ kind: "album", key: "81", on: false });
  await api(env.base, "/api/later");
  assert.equal(srv.deep.calls.filter((c) => c.tool === "roon_listen_later").length, 2);
});

test("by key, or by name: in the library, then in Roon's search", async () => {
  for (const [body, want] of [
    [{ kind: "track", key: "71", on: false }, { kind: "track", key: "71", on: false }],
    [{ kind: "album", title: "Rumours", artist: "Fleetwood Mac" }, { kind: "album", key: "101", on: true }],
    [{ kind: "album", title: "New One", artist: "Someone" }, { kind: "album", key: "555", on: true }],
    [{ kind: "track", title: "New Song", artist: "Someone" }, { kind: "track", key: "556", on: true }],
    [{ kind: "artist", title: "Mara Quill" }, { kind: "artist", key: "900", on: true }],
  ]) {
    const r = await set(body);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(asked().at(-1), want);
  }
  const which = await set({ kind: "track", title: "Dreams", artist: "A" });
  assert.deepEqual([which.body.ok, which.body.choices.map((c) => c.album)], [false, ["One", "Two"]]);
  assert.equal(asked().length, 5, "nothing is marked until it's known which");
});

test("what can't be: someone else's album, a wrong ask, Roon refusing, no Deep Roon", async () => {
  assert.equal((await set({ kind: "album", title: "New One", artist: "Another" })).status, 404);
  assert.equal((await set({ kind: "genre", key: "1" })).status, 400);
  assert.equal((await set({ kind: "album", key: "x y" })).status, 400);
  assert.equal((await set({ kind: "album" })).status, 400);
  stubDeep(srv.deep, tools({ roon_listen_later_set: () => ({ ok: false }) }));
  assert.equal((await set({ kind: "album", key: "81" })).status, 502);
  srv.deep.ready = false;
  assert.equal((await set({ kind: "album", key: "81" })).status, 503);
  assert.deepEqual((await api(env.base, "/api/later")).body, { available: false });
});

test("Deep Roon, with Roon Web's addition, marks an artist and reads it back", async () => {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-later-")), "deep-roon-mcp.js");
  fs.copyFileSync(path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js"), copy);
  assert.match(patchDeepRoon(copy), /listen later artists patched|^already$/); // (already: installed with npm, which puts it in)
  const code = fs.readFileSync(copy, "utf8");
  assert.match(code, /async function listenLaterSet\(kind, key, on\) \{\n {2}if \(kind === "artist"\) return listenLaterArtist\(key, on\);/);
  const t = code.indexOf('server.registerTool("roon_listen_later_set"');
  assert.match(code.slice(t, t + 900), /kind: external_exports\.enum\(\["album", "track", "artist"\]\)/);
  const from = code.indexOf("async function listenLaterArtist("), to = code.indexOf("\n}\n", from) + 3, calls = [];
  const core = { call: async (...a) => { calls.push(a); return { success: true }; }, profile: () => "p", serviceOid: () => 7, graph: { getObject: () => ({ Name: "Ida Marsh" }) } };
  const mark = (list) => new Function("withCore", "performer", "untilLoaded", "buildArgs", "Arg", "field2", "listenLater", "RoonError", `${code.slice(from, to)}\nreturn listenLaterArtist;`)(
    (fn) => fn(core), async () => ({ $ref: 5 }), async () => {}, (a) => a, { sooid: (x) => x, ref: (x) => x, enum_: (x) => x }, (o, k) => o[k], async () => ({ rows: list }), Error);
  assert.deepEqual(await mark([{ kind: "artist", key: "91" }])("91", true), { ok: true, kind: "artist", title: "Ida Marsh", listen_later: true });
  assert.equal(calls[0][1], "SetListenLaterState");
  assert.deepEqual(calls[0][3], ["p", 5, 1]);
  assert.equal((await mark([])("91", true)).ok, false, "Roon said yes, but it isn't on the list");
});
