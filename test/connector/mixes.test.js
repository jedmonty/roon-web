"use strict";
// Home's Daily Mixes and the random album, from Deep Roon; and the keys that let
// Recent activity's covers play.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");

const mixes = [
  { key: "m-1", kind: "artist", name: "The Lanterns Mix", touchstones: ["Mara Quill", "Ida Marsh", 7, "Olin", "Reyes", "One Too Many"], image: "abc1" },
  { key: "m-2", kind: "genre", name: "Folk Mix", images: ["def2", "def3"] },
  { key: "m-3", kind: "artist", name: "" },
];
const tools = (over = {}) => ({ ...libraryTools(), roon_mixes: () => ({ mixes }), roon_play_mix: () => ({ ok: true }), ...over });
let env;
test.before(async () => { env = await startServer({ zones: [{ zone_id: "z1", display_name: "Office", state: "stopped", outputs: [] }], deep: tools() }); });
test.after(stopServer);
test.beforeEach(() => stubDeep(srv.deep, tools()));
const call = (p, body) => api(env.base, p, body);
const played = () => srv.deep.calls.filter((c) => c.tool === "roon_play_mix").map((c) => c.args);

test("today's mixes: name, a few artists and a picture; read once for several visits", async () => {
  const r = (await call("/api/mixes")).body;
  assert.deepEqual(r, { available: true, mixes: [
    { key: "m-1", name: "The Lanterns Mix", kind: "artist", with: ["Mara Quill", "Ida Marsh", "Olin", "Reyes"], image_src: "/api/dimage/abc1" },
    { key: "m-2", name: "Folk Mix", kind: "genre", with: [], image_src: "/api/dimage/def2" },
  ] });
  await call("/api/mixes");
  assert.equal(srv.deep.calls.length, 1);
});

test("a mix plays on the zone now, next or last; only one of today's", async () => {
  for (const mode of ["now", "next", "queue", "sideways"]) assert.equal((await call("/api/mixes/play", { zone_id: "z1", key: "m-2", mode })).status, 200);
  assert.deepEqual(played(), ["now", "next", "queue", "now"].map((mode) => ({ key: "m-2", zone: "Office", mode })));
  const old = await call("/api/mixes/play", { zone_id: "z1", key: "yesterday" });
  assert.equal(old.status, 404);
  assert.match(old.body.error, /new ones every day/);
  assert.equal((await call("/api/mixes/play", { zone_id: "nope", key: "m-1" })).status, 404);
  assert.equal(played().length, 4);
  srv.deep.calls.length = 0;
  await call("/api/mixes");
  assert.equal(srv.deep.calls.length, 1, "after an old key, today's are read again");
});

test("without Deep Roon, or with one too old to know mixes, there are none", async () => {
  stubDeep(srv.deep, libraryTools());
  assert.deepEqual((await call("/api/mixes")).body, { available: false, mixes: [] });
  stubDeep(srv.deep, tools());
  srv.deep.ready = false;
  assert.deepEqual((await call("/api/mixes")).body, { available: false, mixes: [] });
  assert.equal((await call("/api/mixes/play", { zone_id: "z1", key: "m-1" })).status, 503);
  assert.equal((await call("/api/random-album")).status, 503);
});

test("the random album can be any of them", async () => {
  const seen = new Set();
  for (let i = 0; i < 60; i++) seen.add((await call("/api/random-album")).body.title);
  assert.deepEqual([...seen].sort(), ["Abbey Road", "Hounds of Love", "Rumours"]);
  stubDeep(srv.deep, tools({ roon_library: () => ({ total: 0, rows: [] }) }));
  assert.equal((await call("/api/random-album")).status, 404);
});

test("Recent activity's albums come with the key that plays them", async () => {
  const s = (await call("/api/shelves")).body;
  assert.deepEqual(s.played.map((a) => [a.key, a.title]), [["101", "Rumours"], ["102", "Abbey Road"]]);
  assert.ok(s.added.every((a) => /^\d+$/.test(a.key)));
});
