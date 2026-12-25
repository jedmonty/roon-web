"use strict";
// Live Radio: /api/radio…, and the addition to Deep Roon that filters Roon's stations.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");

const key = (n) => String(n).padStart(32, "a");
const row = (n, over = {}) => ({ key: key(n), name: `Station ${n}`, location: "Derby, UK", frequency: "104.5", band: "FM", description: "Talk", ...over });
let env, radio;
const tools = (over = {}) => ({
  roon_radio: (a) => (a.stations === undefined ? { my_stations: [row(1, { image: "0a1b" })], categories: [{ key: key(90), name: "Music" }] }
    : { filtered: true, ...(a.category ? { categories: [{ key: key(91), name: "Jazz" }] } : {}), stations: [row(2, { languages: ["en"], image_url: "http://logos.example/2.png", ad_free: true }), row(3, { languages: ["fr"], in_library: true })] }),
  roon_play_radio: () => ({ ok: true }), roon_radio_favorite: (a) => ({ ok: true, in_library: a.on }), roon_queue: () => ({ total: 0, items: [] }), ...over });
const get = async (p) => (await api(env.base, p)).body;
const asked = (tool) => srv.deep.calls.filter((c) => c.tool === tool).map((c) => c.args);

test.before(async () => { env = await startServer({ zones: [{ zone_id: "z1", display_name: "Office", state: "stopped", outputs: [] }], deep: tools() }); radio = require("../../features/radio"); });
test.after(stopServer);
test.beforeEach(() => { stubDeep(srv.deep, tools()); radio.forgetLanguages(); });

test("your stations and the categories; a station's place, frequency and logo", async () => {
  const r = await get("/api/radio");
  assert.equal(r.available, true);
  assert.deepEqual(r.mine, [{ key: key(1), name: "Station 1", place: "Derby, UK, 104.5 FM", about: "Talk", image_src: r.mine[0].image_src, mine: true }]);
  assert.match(r.mine[0].image_src, /^\/api\/dimage\//);
  assert.deepEqual(r.categories, [{ key: key(90), name: "Music" }]);
  assert.ok(r.languages.includes("French"));
});

test("without Deep Roon it says so", async () => {
  srv.deep.ready = false;
  assert.deepEqual(await get("/api/radio"), { available: false });
  assert.equal((await api(env.base, "/api/radio/stations")).status, 503);
});

test("popular, local and a category's stations, narrowed; a language spelled as Roon's stations have it", async () => {
  const popular = await get("/api/radio/stations");
  assert.deepEqual(asked("roon_radio")[0], { limit: 100, stations: true });
  assert.equal(popular.stations[0].ad_free, true);
  assert.equal(popular.stations[1].mine, true);
  assert.ok(!JSON.stringify(popular).includes("logos.example"), "browsers never get the logo's own address");
  await get("/api/radio/stations?distance=50&language=French&ad_free=1");
  assert.deepEqual(asked("roon_radio")[1], { limit: 100, stations: true, distance: 50, languages: ["fr"], ad_free: true });
  const cat = await get(`/api/radio/stations?category=${key(90)}`);
  assert.deepEqual(cat.categories, [{ key: key(91), name: "Jazz" }]);
  assert.deepEqual(asked("roon_radio")[2], { limit: 100, stations: false, category: key(90) });
  await get("/api/radio/stations");
  assert.equal(asked("roon_radio").length, 3, "kept a while");
  for (const id of ["07", "0a".repeat(100)]) assert.equal((await api(env.base, `/api/radio/stations?category=${id}`)).status, 200, "an id is of any length");
  for (const bad of ["category=x", "category=abc", "distance=-1", "distance=1.5"]) assert.equal((await api(env.base, `/api/radio/stations?${bad}`)).status, 400, bad);
});

test("languages by name are asked by name", async () => {
  stubDeep(srv.deep, tools({ roon_radio: () => ({ filtered: true, stations: [row(4, { languages: ["English"] })] }) }));
  assert.deepEqual(radio.asRoonHas("French"), ["French"], "nothing seen yet");
  await get("/api/radio/stations");
  assert.deepEqual([radio.asRoonHas("English"), radio.asRoonHas("French")], [["English"], ["French"]]);
});

test("Deep Roon without the addition: a category's stations still, nothing passed off as popular", async () => {
  stubDeep(srv.deep, tools({ roon_radio: (a) => (a.category ? { categories: [], stations: [row(2)] } : { my_stations: [row(1)], categories: [] }) }));
  const r = await get("/api/radio/stations");
  assert.deepEqual([r.filtered, r.stations], [false, []]);
  assert.equal((await get(`/api/radio/stations?category=${key(90)}`)).stations.length, 1);
});

test("playing one, and taking it into your stations", async () => {
  const played = await api(env.base, "/api/radio/play", { zone_id: "z1", key: key(2) });
  assert.equal(played.status, 200, JSON.stringify(played.body));
  assert.deepEqual(asked("roon_play_radio"), [{ key: key(2), zone: "Office" }]);
  assert.equal((await api(env.base, "/api/radio/play", { zone_id: "z1", key: "nope" })).status, 400);
  await get("/api/radio");
  assert.deepEqual((await api(env.base, "/api/radio/mine", { key: key(2), on: true })).body, { ok: true, mine: true });
  await get("/api/radio");
  assert.equal(asked("roon_radio").length, 2, "read again after a change");
  assert.equal((await api(env.base, "/api/radio/mine", { key: key(2) })).status, 400);
});

test("Deep Roon, with Roon Web's addition, sends Roon the filters", () => {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-radio-")), "deep-roon-mcp.js");
  fs.copyFileSync(path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js"), copy);
  assert.match(patchDeepRoon(copy), /radio filters patched|^already$/); // (already: installed with npm, which puts it in)
  const code = fs.readFileSync(copy, "utf8");
  assert.match(code, /limit: n, \.\.\.more \}\) => run\(\(\) => radio\(category, genre, n \?\? 40, more\)\)/);
  class BinaryWriter { constructor() { this.b = []; } add(x) { this.b.push(x); return this; } toBuffer() { return this.b.flat(); } }
  for (const k of ["boolean", "integer", "flexInt", "string", "bytes"]) BinaryWriter.prototype[k] = function (x) { return this.add(k === "bytes" ? x : `${k} ${x}`); };
  const from = code.indexOf("function radioFilters("), to = code.indexOf("\n}\n", from) + 3;
  const filters = new Function("BinaryWriter", `${code.slice(from, to)}\nreturn radioFilters;`)(BinaryWriter);
  assert.deepEqual(filters({}), []);
  const got = filters({ distance: 50, ad_free: true, languages: ["en", "fr"] });
  // The members' names and types, as Deep Roon's own list of Roon's types has them
  for (const m of got) assert.ok(code.includes(`"name": "${m.name}", "propType": ${m.propType} `) || code.includes(`"name": "${m.name}", "propType": ${m.propType}}`) || code.includes(`"name": "${m.name}", "propType": ${m.propType},`), m.name);
  assert.deepEqual(got.map((m) => m.value), [["boolean true", "integer 50"], ["boolean true"], ["integer 3", "flexInt 2", "string en", "string fr"]]);
});
