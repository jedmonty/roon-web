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
const { addMembers } = require("../../lib/map-members");

const artists = [{ key: "1", name: "Ann", albums: 1 }, { key: "2", name: "Bob", albums: 5 }, { key: "3", name: "Cy", albums: 0 }, { key: "4", name: "Dee", albums: 2 }];
const BIO = {
  1: { influenced_by: [{ key: "2", name: "Bob" }, { key: "77", name: "Elsewhere" }], influenced: [{ key: "", name: "CY" }] },
  2: { influenced: [{ key: "1", name: "Ann" }, { key: "2", name: "Bob" }] },
};
// As Deep Roon answers with Roon Web's addition: always all four lists
const bio = (r) => ({ influenced_by: [], influenced: [], members: [], member_of: [], ...r });
let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);
test.beforeEach(() => {
  Object.assign(music.map, { graph: { artists, albums: [], links: [], read: -1 }, at: 7, loading: Promise.resolve(), busy: null, joining: null, joinedAt: Date.now() });
  Object.assign(sway.state, { artists: new Map(), made: null, failedAt: 0, pause: 0, loading: Promise.resolve() });
});
const ask = async (have = "") => (await api(env.base, `/api/map/influences?have=${have}`)).body;
const keys = () => srv.deep.calls.map((c) => c.args.key);

test("read for artists with albums, most first; each link once, by key or else by name; the rest is counted", async () => {
  stubDeep(srv.deep, { roon_bio: (a) => { assert.equal(a.influences, true); return bio(BIO[a.key]); } });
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

test("an answer without Roon Web's additions isn't kept, and ends the reading", async () => {
  for (const r of [{ influenced_by: [], influenced: [], member_of: [] }, { ...bio(), texts: ["Born in"] }]) {
    Object.assign(sway.state, { artists: new Map(), failedAt: 0 });
    stubDeep(srv.deep, { roon_bio: () => r });
    await ask();
    await sway.state.reading;
    assert.deepEqual([keys().length, sway.state.artists.size, sway.state.failedAt > 0], [1, 0, true]);
  }
});

test("the same name with another key is somebody else, unless Roon's keys here are others than the library's", () => {
  const all = [["1", "Ann"], ["2", "Bob"], ["50", "Cy"]];
  assert.deepEqual([...all, ["", "Cy"]].map(sway.finder(artists, all)), [0, 1, -1, 2]);
  const others = [["71", "Ann"], ["72", "Bob"], ["3", "Cy"]];
  assert.deepEqual(others.map(sway.finder(artists, others)), [0, 1, 2]);
});

test("after a restart the kept map is looked at again for members, whatever number its last reading had", async () => {
  const file = path.join(process.env.ROONWEB_DATA_DIR, "music-map.json");
  fs.writeFileSync(file, JSON.stringify({ form: 1, at: Date.now(), report: null, graph: { ...bands(), circles: [], years: { circles: [], albums: [], artists: [] }, read: 1 } }));
  Object.assign(music.map, { graph: null, at: 0, loading: null });
  Object.assign(sway.state, { version: 1, artists: new Map(["1", "2", "3"].map((k) => [k, { at: Date.now(), by: [], to: [], ...known[k] }])) });
  assert.equal((await ask()).soon, true);
  await music.map.joining;
  assert.ok(music.map.graph.artists.some((a) => a.name === "Fred"));
});

test("one Roon doesn't know is left; one that failed is asked again later; a Deep Roon that's gone ends it", async () => {
  stubDeep(srv.deep, { roon_bio: (a) => { if (a.key === "2") throw new Error("Roon knows no artist with key 2"); if (a.key === "4") throw new Error("slow"); return bio(BIO[a.key]); } });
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
  assert.match(patchDeepRoon(copy), /band members patched|^already$/); // (already: installed with npm, which puts it in)
  const code = fs.readFileSync(copy, "utf8"), from = code.indexOf("async function bio(key, max, wiki, influences = false) {"), to = code.indexOf("\n}\n", from) + 3;
  assert.ok(from > 0);
  assert.match(code, /run\(\(\) => bio\(key, max_chars \?\? 1e9, wikipedia === true, influences === true\)\)/);
  const many = Array.from({ length: 30 }, (_, i) => ({ $ref: 100 + i }));
  const objects = { 5: { Name: "Ann", Followed: { fields: { $items: many } }, Influenced: { $ref: 6 }, Members: { fields: { $items: many.slice(0, 2) } } } };
  for (const m of many) objects[m.$ref] = { PerformerId: BigInt(m.$ref), Name: `N${m.$ref}` };
  const isRef = (v) => !!v && typeof v === "object" && "$ref" in v;
  const core = { call: async () => ({ success: true, payload: [1] }), graph: { decodeReturnValue: () => ({ $ref: 5 }), getObject: (id) => objects[id] } };
  let now = 0;
  const bio = new Function("withCore", "performer", "short", "library", "buildArgs", "Arg", "isRef2", "untilField", "untilLoaded", "field2", "obj", "imageKey", "wait", "RoonError", "Date", `const __name = (f) => f;\n${code.slice(from, to)}\nreturn bio;`)(
    (fn) => fn(core), async () => ({ $ref: 5 }), (p) => p, () => 1, (a) => a, { ref: (x) => x }, isRef, async (c, id, k) => objects[id][k] || null, async () => {}, (o, k) => o && o[k], (c, v) => (isRef(v) ? objects[v.$ref] : v), (c, x, k) => (k === "Photo" ? `p${x.PerformerId}` : undefined), async () => { now += 1000; }, Error, { now: () => now });
  await assert.rejects(bio("5", 200, false, true), /slow/);
  objects[6] = { fields: { $items: [] } };
  const r = await bio("5", 200, false, true);
  assert.deepEqual([r.influenced_by.length, r.influenced_by[0], r.influenced, r.texts], [30, { key: "100", name: "N100", image: "p100" }, [], undefined]);
  assert.deepEqual([r.members.map((x) => x.name), r.member_of], [["N100", "N101"], []]);
});

const dot = (key, name, albums, x, y) => ({ key, name, image: null, albums, genre: 0, size: 14, x, y });
const bands = () => ({ genres: [{ name: "Rock", albums: 2 }], links: [],
  artists: [dot("1", "Band", 5, 0, 0), dot("2", "Other", 2, 300, 0), dot("3", "Solo", 1, 0, 200)],
  albums: [{ title: "A", key: "a", by: [0], year: 1980, genre: 0, size: 8, x: 25, y: 0 }, { title: "B", key: "b", by: [2], year: 1981, genre: 0, size: 8, x: 25, y: 200 }] });
const known = { 1: { m: [["3", "Solo", ""], ["50", "Fred", "p50"], ["51", "Both", ""]], of: [] }, 2: { m: [["51", "Both", "p51"], ["", "Nokey", ""]], of: [] }, 3: { m: [], of: [["", "OTHER"], ["10", "Unknown band"]] } };

test("band members: one dot each beside their band, on nobody, and those on the map are only joined; again gives the same", async () => {
  const g = await addMembers(bands(), (k) => known[k]), was = bands();
  assert.deepEqual(g.artists.slice(0, 3), was.artists, "nobody moves");
  assert.deepEqual(g.artists.slice(3).map((a) => [a.name, a.image, a.member, a.albums]), [["Both", "p51", true, 0], ["Fred", "p50", true, 0], ["Nokey", null, true, 0]]);
  assert.deepEqual(g.links.map((l) => `${g.artists[l.a].name} in ${g.artists[l.b].name}`).sort(), ["Both in Band", "Both in Other", "Fred in Band", "Nokey in Other", "Solo in Band", "Solo in Other"]);
  const all = [...g.artists, ...g.albums];
  all.forEach((a, i) => all.slice(0, i).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= Math.min(25, a.size + b.size), `${a.name} on ${b.name}`)));
  const fred = g.artists.find((a) => a.name === "Fred");
  assert.ok(Math.hypot(fred.x, fred.y) < 60);
  const once = JSON.stringify(g);
  assert.equal(JSON.stringify(await addMembers(g, (k) => known[k])), once);
  const large = await addMembers(bands(), (k) => (k === "1" ? { m: Array.from({ length: 90 }, (_, i) => [`x${i}`, `N${i}`, ""]) } : null));
  assert.equal(large.artists.length, 3 + 24, "of an orchestra only some");
});

test("the map gets them when they've been read, as a newer one, and is kept with them", async () => {
  stubDeep(srv.deep, { roon_bio: (a) => bio(a.key === "1" ? { members: [{ key: "50", name: "Fred", image: "p50" }] } : {}) });
  Object.assign(music.map, { graph: bands() });
  await ask();
  await sway.state.reading;
  assert.equal((await ask()).soon, true);
  await music.map.joining;
  assert.equal((await ask()).at, 8);
  const r = (await api(env.base, "/api/map")).body;
  assert.deepEqual([r.artists.length, r.links.length, r.links[0].member, r.circles[0].artists], [4, 1, true, 3], "a circle's artists are those with albums or partners");
  assert.ok(Number.isFinite(r.artists[3].gx));
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.ROONWEB_DATA_DIR, "music-map.json"), "utf8")).graph.artists.length, 4);
  sway.state.version++;
  await ask();
  await music.map.joining;
  assert.equal(music.map.at, 8, "nothing new: the same map");
});
