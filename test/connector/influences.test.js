"use strict";
// Influences for the music map: read one artist at a time and kept, and Roon Web's addition to Deep Roon for them.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const music = require("../../features/music-map");
const sway = require("../../lib/influences");

const artists = [{ key: "1", name: "Ann", albums: 1 }, { key: "2", name: "Bob", albums: 5 }, { key: "3", name: "Cy", albums: 0 }, { key: "4", name: "Dee", albums: 2 }];
const BIO = {
  1: { influenced_by: [{ key: "2", name: "Bob" }, { key: "77", name: "Elsewhere" }], influenced: [{ key: "999", name: "CY" }] },
  2: { influenced: [{ key: "1", name: "Ann" }, { key: "2", name: "Bob" }] },
};
let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);
test.beforeEach(() => {
  Object.assign(music.map, { graph: { artists, albums: [], links: [] }, at: 7, loading: Promise.resolve(), busy: null });
  Object.assign(sway.state, { artists: new Map(), made: null, failedAt: 0, pause: 0, loading: Promise.resolve() });
});
const ask = async (have = "") => (await api(env.base, `/api/map/influences?have=${have}`)).body;
const keys = () => srv.deep.calls.map((c) => c.args.key);

test("read for artists with albums, most first; each link once, by key or else by name; the rest is counted", async () => {
  stubDeep(srv.deep, { roon_bio: (a) => { assert.equal(a.influences, true); return BIO[a.key] || {}; } });
  const first = await ask();
  assert.deepEqual([first.at, first.links, first.reading], [7, [], { done: 0, total: 3 }]);
  await sway.state.reading;
  assert.deepEqual(keys(), ["2", "4", "1"]);
  const r = await ask();
  assert.deepEqual(r.links.map((l) => l.join(">")).sort(), ["0>2", "1>0"], "Ann influenced Cy, Bob influenced Ann, nobody themselves");
  assert.deepEqual([r.outside, r.reading], [{ 0: [1, 0] }, null]);
  assert.equal((await ask(r.version)).links, undefined, "nothing newer");
  assert.equal(keys().length, 3, "and not read again");
  sway.state.artists.get("4").at -= 200 * 86400000;
  await ask();
  await sway.state.reading;
  assert.equal(keys().at(-1), "4", "until months later");
});

test("one Roon doesn't know is left; one that failed is asked again later; a Deep Roon that's gone ends it", async () => {
  stubDeep(srv.deep, { roon_bio: (a) => { if (a.key === "2") throw new Error("Roon knows no artist with key 2"); if (a.key === "4") throw new Error("slow"); return BIO[a.key] || {}; } });
  await ask();
  await sway.state.reading;
  assert.deepEqual([...sway.state.artists.keys()], ["2", "1"]);
  await ask();
  assert.equal(sway.state.reading, null, "not at once");
  sway.state.failedAt = 0;
  await ask();
  await sway.state.reading;
  assert.deepEqual(keys(), ["2", "4", "1", "4"]);
  Object.assign(sway.state, { artists: new Map(), made: null, failedAt: 0 });
  stubDeep(srv.deep, { roon_bio: () => { srv.deep.ready = false; throw new Error("gone"); } });
  await ask();
  await sway.state.reading;
  assert.equal(keys().length, 1);
  assert.deepEqual((await ask()).links, [], "the map still gets its answer");
});

test("Deep Roon, with Roon Web's addition, gives only the influences, all of them, and says when it was slow", async () => {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-influences-")), "deep-roon-mcp.js");
  fs.copyFileSync(path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js"), copy);
  assert.match(patchDeepRoon(copy), /influences patched|^already$/); // (already: installed with npm, which puts it in)
  const code = fs.readFileSync(copy, "utf8"), from = code.indexOf("async function bio(key, max, wiki, influences = false) {"), to = code.indexOf("\n}\n", from) + 3;
  assert.ok(from > 0);
  assert.match(code, /run\(\(\) => bio\(key, max_chars \?\? 1e9, wikipedia === true, influences === true\)\)/);
  const many = Array.from({ length: 30 }, (_, i) => ({ $ref: 100 + i }));
  const objects = { 5: { Name: "Ann", Followed: { fields: { $items: many } }, Influenced: { $ref: 6 } } };
  for (const m of many) objects[m.$ref] = { PerformerId: BigInt(m.$ref), Name: `N${m.$ref}` };
  const isRef = (v) => !!v && typeof v === "object" && "$ref" in v;
  const core = { call: async () => ({ success: true, payload: [1] }), graph: { decodeReturnValue: () => ({ $ref: 5 }), getObject: (id) => objects[id] } };
  let now = 0;
  const bio = new Function("withCore", "performer", "short", "library", "buildArgs", "Arg", "isRef2", "untilField", "untilLoaded", "field2", "obj", "wait", "RoonError", "Date", `const __name = (f) => f;\n${code.slice(from, to)}\nreturn bio;`)(
    (fn) => fn(core), async () => ({ $ref: 5 }), (p) => p, () => 1, (a) => a, { ref: (x) => x }, isRef, async (c, id, k) => objects[id][k] || null, async () => {}, (o, k) => o && o[k], (c, v) => (isRef(v) ? objects[v.$ref] : v), async () => { now += 1000; }, Error, { now: () => now });
  await assert.rejects(bio("5", 200, false, true), /slow/);
  objects[6] = { fields: { $items: [] } };
  const r = await bio("5", 200, false, true);
  assert.deepEqual([r.influenced_by.length, r.influenced_by[0], r.influenced, r.texts], [30, { key: "100", name: "N100" }, [], undefined]);
});
