"use strict";
// The connector's HTTP API, against a fake Roon Core and a stubbed Deep Roon.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");

const SITE = "https://other-site.example.net";
const zone = (over = {}) => ({
  zone_id: "z1", display_name: "Office", state: "playing", settings: {},
  outputs: [{ output_id: "o1", display_name: "Office", volume: { type: "number", value: 40 } }], ...over,
});
let env;
test.before(async () => { env = await startServer({ zones: [zone()], deep: libraryTools() }); });
test.after(stopServer);
test.beforeEach(() => { env.browse.actionsRun.length = 0; env.transport.calls.length = 0; stubDeep(srv.deep, libraryTools()); });
const call = (p, body, headers) => api(env.base, p, body, headers);
const level = async (session) => (await call("/api/load", { hierarchy: "browse", session, offset: 0, count: 1 })).body.list.level;

/* ---------- who may use it ---------- */

test("ping: says it's Roon Web, and why when a request is refused", async () => {
  const own = await call("/api/ping");
  assert.equal(own.body.app, "roon-web");
  assert.equal(own.body.refused, undefined);
  assert.equal((await call("/api/ping", undefined, { Origin: SITE })).body.refused, true);
});

test("another website can't use the API: nothing is answered, nothing reaches Roon, and it gets no CORS permission", async () => {
  // In any case: Express matches /API/… to the same routes
  for (const p of ["/api/status", "/API/status", "/api/history", "/api/image/abc", "/api/nope"]) {
    const r = await call(p, undefined, { Origin: SITE });
    assert.equal(r.status, 403, p);
    assert.equal(r.headers.get("access-control-allow-origin"), null, p);
  }
  for (const p of ["/api/transport/control", "/API/Transport/Control"]) {
    assert.equal((await call(p, { zone_id: "z1", control: "pause" }, { Origin: SITE })).status, 403, p);
  }
  assert.equal(env.transport.calls.length, 0);
  const preflight = await fetch(env.base + "/api/browse", { method: "OPTIONS", headers: { Origin: SITE, "Access-Control-Request-Method": "POST", "Access-Control-Request-Private-Network": "true" } });
  assert.equal(preflight.status, 403);
  assert.deepEqual([...preflight.headers.keys()].filter((h) => h.startsWith("access-control")), []);
  // The connector's own page is unaffected
  assert.equal((await call("/api/status", undefined, { Origin: env.base })).status, 200);
  assert.equal((await call("/api/image/abc")).status, 200);
});

test("through a tunnel: a request from the internet never counts as the connector's own page, whatever name it arrives by", async () => {
  // What Cloudflare Tunnel adds, with the request handed over as localhost
  // (or by a name the connector knows, e.g. the tunnel's name set as PUBLIC_URL).
  const tunnel = { "CF-Ray": "8f1c-AMS", "CF-Connecting-IP": "203.0.113.7", "X-Forwarded-For": "203.0.113.7" };
  for (const headers of [tunnel, { "X-Forwarded-For": "203.0.113.7" }, { Forwarded: "for=203.0.113.7;proto=https" }]) {
    const r = await call("/api/status", undefined, headers);
    assert.equal(r.status, 403, JSON.stringify(headers));
    assert.equal(r.body.outside, true);
    assert.match(r.body.error, /only works on your home network/);
    assert.equal((await call("/api/transport/control", { zone_id: "z1", control: "pause" }, headers)).status, 403);
    assert.equal((await call("/api/history", undefined, headers)).status, 403);
  }
  assert.equal(env.transport.calls.length, 0, "nothing reached Roon");
  const ping = await call("/api/ping", undefined, tunnel);
  assert.equal(ping.body.refused, true, "the page, opened through the tunnel, says why it won't start");
  // A reverse proxy on the home network changes nothing
  assert.equal((await call("/api/status", undefined, { "X-Forwarded-For": "192.168.1.20" })).status, 200);
});

test("DNS rebinding: a page reaching the connector by a name it doesn't know is refused", async () => {
  // fetch won't send a made-up Host header, so ask with http directly.
  const http = require("http");
  const port = new URL(env.base).port;
  const raw = (method, p, headers, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: p, headers: { Host: `evil.example:${port}`, "Content-Type": "application/json", ...headers } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(text || "{}") }));
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  const same = { Origin: `http://evil.example:${port}` };
  for (const headers of [{}, same]) {
    const r = await raw("GET", "/api/status", headers);
    assert.equal(r.status, 403);
    assert.equal(r.body.unknown_host, true);
    assert.match(r.body.error, /ALLOWED_HOSTS/);
    assert.equal((await raw("POST", "/api/transport/control", headers, { zone_id: "z1", control: "pause" })).status, 403);
  }
  assert.equal(env.transport.calls.length, 0, "nothing reached Roon");
  const ping = await raw("GET", "/api/ping", {});
  assert.equal(ping.body.refused, true, "the page can say why");
  // A name in ALLOWED_HOSTS works as the connector's own page
  process.env.ALLOWED_HOSTS = "evil.example";
  try { assert.equal((await raw("GET", "/api/status", same)).status, 200); }
  finally { delete process.env.ALLOWED_HOSTS; }
});

test("the website's files are compressed; stamped ones are kept by browsers only while the stamp matches", async () => {
  const fs = require("fs"), path = require("path");
  const { stampOf } = require("../../lib/static-files");
  const css = path.join(__dirname, "..", "..", "public", "app.css");
  const stamp = stampOf(css, fs.statSync(css));
  const get = (p) => fetch(env.base + p, { headers: { "Accept-Encoding": "gzip" } });

  const kept = await get(`/app.css?v=${stamp}`);
  assert.equal(kept.status, 200);
  assert.equal(kept.headers.get("content-encoding"), "gzip");
  assert.equal(kept.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(await kept.text(), fs.readFileSync(css, "utf8"), "the same file, just compressed on the way");
  // A stamp that doesn't match (the file was edited without re-stamping), no
  // stamp, and the page itself: checked with the connector every time
  for (const p of ["/app.css?v=0000000000", "/app.css", "/", "/index.html"]) {
    assert.equal((await get(p)).headers.get("cache-control"), "no-cache", p);
  }
});

/* ---------- browsing and actions ---------- */

test("browse by path walks Roon's lists", async () => {
  const r = await call("/api/browse", { hierarchy: "browse", session: "p1", path: ["Library", "Albums"] });
  assert.equal(r.body.list.title, "Albums");
  assert.equal(r.body.list.level, 2);
  assert.equal((await call("/api/browse", { hierarchy: "browse", session: "p1", path: ["Library", "Nope"] })).status, 500);
});

test("an action goes back to the page's level and hands back the re-keyed items", async () => {
  const s = "a1";
  const albums = await call("/api/browse", { hierarchy: "browse", session: s, path: ["Library", "Albums"] });
  const album = await call("/api/browse", { hierarchy: "browse", session: s, item_key: albums.body.items[0].item_key });
  const track = album.body.items[2]; // 2. Dreams
  const acts = await call("/api/browse", { hierarchy: "browse", session: s, item_key: track.item_key });
  const playNow = acts.body.items.find((i) => i.title === "Play Now");
  const r = await call("/api/action", { hierarchy: "browse", session: s, zone_id: "z1", item_key: playNow.item_key, restore_level: 3, reload: 5 });
  assert.deepEqual(env.browse.actionsRun, [{ action: "Play Now", target: "2. Dreams", zone: "z1" }]);
  assert.equal(r.body.items.length, 5);
  assert.notEqual(r.body.items[2].item_key, track.item_key, "Roon re-keyed the list");
  assert.equal(await level(s), 3);
  // The old key fails like Roon's does; the fresh one works
  const stale = await call("/api/browse", { hierarchy: "browse", session: s, item_key: track.item_key });
  assert.equal(stale.status, 409, "a stale key is reported as such");
  assert.deepEqual(stale.body, { error: "That list has changed in Roon", stale: true });
  assert.equal((await call("/api/browse", { hierarchy: "browse", session: s, item_key: r.body.items[2].item_key })).body.action, "list");
});

test("quick play picks Play Now from an album's play menu, then restores the list", async () => {
  const s = "q1";
  const albums = await call("/api/browse", { hierarchy: "browse", session: s, path: ["Library", "Albums"] });
  const r = await call("/api/quickplay", { hierarchy: "browse", session: s, zone_id: "z1", item_key: albums.body.items[1].item_key, restore_level: 2, reload: 3 });
  assert.equal(r.status, 200);
  assert.deepEqual(env.browse.actionsRun.map((a) => `${a.action}: ${a.target}`), ["Play Now: Greatest Hits"]);
  assert.equal(await level(s), 2);
  assert.equal(r.body.items.length, 3);
});

test("Play From Here: Play Now on the track, then Add Next on later tracks last-first (skipping Play Album)", async () => {
  const s = "f1";
  const albums = await call("/api/browse", { hierarchy: "browse", session: s, path: ["Library", "Albums"] });
  await call("/api/browse", { hierarchy: "browse", session: s, item_key: albums.body.items[0].item_key });
  const r = await call("/api/play-from-here", { hierarchy: "browse", session: s, zone_id: "z1", index: 1, title: "1. Second Hand News", restore_level: 3, reload: 5 });
  assert.equal(r.status, 200);
  assert.deepEqual(env.browse.actionsRun.map((a) => `${a.action}: ${a.target}`), [
    "Play Now: 1. Second Hand News", "Add Next: 4. Don't Stop", "Add Next: 3. Never Going Back Again", "Add Next: 2. Dreams",
  ]);
  assert.match(r.body.message, /3 more tracks queued/);
  assert.equal(r.body.items.length, 5, "the page gets its fresh list back");
  assert.equal(await level(s), 3);
});

test("Play From Here finds the track by title if the list moved, and says when it's gone", async () => {
  const s = "f2";
  const albums = await call("/api/browse", { hierarchy: "browse", session: s, path: ["Library", "Albums"] });
  await call("/api/browse", { hierarchy: "browse", session: s, item_key: albums.body.items[0].item_key });
  const r = await call("/api/play-from-here", { hierarchy: "browse", session: s, zone_id: "z1", index: 0, title: "3. Never Going Back Again", restore_level: 3 });
  assert.deepEqual(env.browse.actionsRun.map((a) => a.target), ["3. Never Going Back Again", "4. Don't Stop"]);
  const gone = await call("/api/play-from-here", { hierarchy: "browse", session: s, zone_id: "z1", index: 0, title: "No Such Track", restore_level: 3 });
  assert.equal(gone.body.is_error, true);
  assert.equal((await call("/api/play-from-here", { hierarchy: "browse", session: s, index: 0, title: "x" })).status, 400, "needs restore_level");
});

test("Play From Here can be given the order to play on in (a playlist sorted by a column)", async () => {
  const s = "f4";
  const albums = await call("/api/browse", { hierarchy: "browse", session: s, path: ["Library", "Albums"] });
  await call("/api/browse", { hierarchy: "browse", session: s, item_key: albums.body.items[0].item_key });
  const after = [{ index: 4, title: "4. Don't Stop" }, { index: 2, title: "2. Dreams" }, { index: "x", title: "bad" }, { index: 3 }];
  const r = await call("/api/play-from-here", { hierarchy: "browse", session: s, zone_id: "z1", index: 1, title: "1. Second Hand News", after, restore_level: 3 });
  assert.equal(r.status, 200);
  // Added last-first, each right after the one playing: Don't Stop, then Dreams. The unusable entries are skipped.
  assert.deepEqual(env.browse.actionsRun.map((a) => `${a.action}: ${a.target}`), [
    "Play Now: 1. Second Hand News", "Add Next: 2. Dreams", "Add Next: 4. Don't Stop",
  ]);
  assert.match(r.body.message, /2 more tracks queued/);
});

test("the last track plays with nothing to queue", async () => {
  const s = "f3";
  const albums = await call("/api/browse", { hierarchy: "browse", session: s, path: ["Library", "Albums"] });
  await call("/api/browse", { hierarchy: "browse", session: s, item_key: albums.body.items[0].item_key });
  const r = await call("/api/play-from-here", { hierarchy: "browse", session: s, zone_id: "z1", index: 4, title: "4. Don't Stop", restore_level: 3 });
  assert.equal(r.body.message, "Playing (no later tracks to queue)");
  assert.equal(env.browse.actionsRun.length, 1);
});

/* ---------- transport ---------- */

test("transport commands reach the zone or output", async () => {
  await call("/api/transport/control", { zone_id: "z1", control: "next" });
  await call("/api/transport/seek", { zone_id: "z1", seconds: 61.6 });
  await call("/api/transport/volume", { output_id: "o1", how: "absolute", value: 55 });
  await call("/api/transport/mute", { output_id: "o1", how: "mute" });
  await call("/api/transport/settings", { zone_id: "z1", settings: { shuffle: true } });
  await call("/api/transport/play_from_here", { zone_id: "z1", queue_item_id: 7 });
  assert.deepEqual(env.transport.calls, [
    { name: "control", args: ["z1", "next"] },
    { name: "seek", args: ["z1", "absolute", 62] },
    { name: "change_volume", args: ["o1", "absolute", 55] },
    { name: "mute", args: ["o1", "mute"] },
    { name: "change_settings", args: ["z1", { shuffle: true }] },
    { name: "play_from_here", args: ["z1", 7] },
  ]);
});

test("a seek or volume change without a proper number is refused before it reaches Roon", async () => {
  for (const body of [{ zone_id: "z1" }, { zone_id: "z1", seconds: "soon" }, { zone_id: "z1", seconds: null }, { zone_id: "z1", seconds: "" }, { zone_id: "z1", seconds: true }]) {
    const r = await call("/api/transport/seek", body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.body.error, /seconds/);
  }
  for (const body of [{ output_id: "o1", how: "absolute" }, { output_id: "o1", how: "absolute", value: "loud" }, { output_id: "o1", how: "sideways", value: 5 }]) {
    assert.equal((await call("/api/transport/volume", body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(env.transport.calls, [], "nothing was sent to Roon");
  // A number sent as text still works; an unknown zone is still a 404
  await call("/api/transport/seek", { zone_id: "z1", seconds: "30" });
  await call("/api/transport/volume", { output_id: "o1", how: "relative_step", value: -1 });
  assert.deepEqual(env.transport.calls, [{ name: "seek", args: ["z1", "absolute", 30] }, { name: "change_volume", args: ["o1", "relative_step", -1] }]);
  assert.equal((await call("/api/transport/seek", { zone_id: "nope" })).status, 404);
});

test("an unknown zone or output is an error", async () => {
  const r = await call("/api/transport/control", { zone_id: "nope", control: "play" });
  assert.equal(r.status, 404);
  assert.equal(r.body.error, "Unknown zone");
  assert.equal((await call("/api/transport/mute", { output_id: "nope", how: "mute" })).body.error, "Unknown output");
});

test("Clear queue goes through Deep Roon by zone name; without it, says so", async () => {
  stubDeep(srv.deep, { roon_queue_clear: () => ({ removed: 3 }) });
  const r = await call("/api/transport/clear_queue", { zone_id: "z1" });
  assert.equal(r.status, 200);
  assert.deepEqual(srv.deep.calls, [{ tool: "roon_queue_clear", args: { zone: "Office" } }]);
  srv.deep.ready = false;
  const off = await call("/api/transport/clear_queue", { zone_id: "z1" });
  assert.equal(off.status, 503);
  assert.match(off.body.error, /needs Deep Roon/);
});

/* ---------- DSP ---------- */

const dspRow = (over = {}) => ({ zone: "Office", dsp_on: true, preset: "Lounge", preset_modified: true, presets: ["Lounge", "Night"], parts: [{ part: "eq", on: true, gain: 3 }], ...over });

test("DSP: the zone's state, active preset (edited) and presets", async () => {
  stubDeep(srv.deep, { roon_dsp: () => ({ zones: [dspRow(), dspRow({ zone: "Kitchen" })] }), roon_dsp_set: () => ({}) });
  const r = await call("/api/dsp?zone_id=z1");
  assert.deepEqual(r.body, { zone_id: "z1", available: true, output: null, grouped: false, on: true, preset: "Lounge", modified: true, presets: ["Lounge", "Night"], parts: [{ part: "eq", on: true, can_switch: true, values: { gain: 3 } }] });
  assert.deepEqual(srv.deep.calls[0], { tool: "roon_dsp", args: { zone: "Office" } });
});

test("DSP: a device without DSP, a grouped zone, and when it can't be used", async () => {
  stubDeep(srv.deep, { roon_dsp: () => ({ zones: [{ zone: "Office", dsp: "not available" }] }), roon_dsp_set: () => ({}) });
  assert.match((await call("/api/dsp?zone_id=z1")).body.reason, /no DSP settings/);
  stubDeep(srv.deep, { roon_dsp: () => ({ zones: [dspRow({ output: "Left" }), dspRow({ output: "Right" })] }), roon_dsp_set: () => ({}) });
  const g = (await call("/api/dsp?zone_id=z1")).body;
  assert.equal(g.grouped, true); assert.equal(g.output, "Left");
  stubDeep(srv.deep, { roon_dsp: () => ({ zones: [] }) }); // read-only Deep Roon: no roon_dsp_set
  assert.match((await call("/api/dsp?zone_id=z1")).body.reason, /read-only/);
  srv.deep.ready = false;
  assert.match((await call("/api/dsp?zone_id=z1")).body.reason, /need Deep Roon/);
  assert.equal((await call("/api/dsp?zone_id=nope")).status, 404);
});

test("DSP: loading a preset or switching DSP, then reading it back", async () => {
  let state = dspRow();
  stubDeep(srv.deep, {
    roon_dsp: () => ({ zones: [state] }),
    roon_dsp_set: (a) => { if (a.preset) state = { ...state, preset: a.preset, preset_modified: false }; else state = { ...state, dsp_on: a.enabled }; return { ok: true }; },
  });
  const p = await call("/api/dsp", { zone_id: "z1", preset: "Night" });
  assert.equal(p.body.preset, "Night"); assert.equal(p.body.modified, false); assert.equal(p.body.changed, true);
  assert.deepEqual(srv.deep.calls.find((c) => c.tool === "roon_dsp_set").args, { zone: "Office", preset: "Night" });
  const off = await call("/api/dsp", { zone_id: "z1", enabled: false });
  assert.equal(off.body.on, false);
  assert.equal((await call("/api/dsp", { zone_id: "z1" })).status, 400, "say what to change");
  assert.equal((await call("/api/dsp", { zone_id: "z1", enabled: "yes" })).status, 400);
});

test("DSP: each part with its values; one part can be switched, by name", async () => {
  let parts = [
    { part: "headroom", on: true, Gain: -3, filter_choices: ["a"], Note: "" },
    { part: "parametric_eq", on: true }, { part: "parametric_eq", on: false }, { part: "?", on: true },
  ];
  stubDeep(srv.deep, {
    roon_dsp: () => ({ zones: [dspRow({ parts })] }),
    roon_dsp_set: (a) => { parts = parts.map((p) => (p.part === a.part ? { ...p, on: a.enabled } : p)); return { ok: true }; },
  });
  const r = await call("/api/dsp?zone_id=z1");
  assert.deepEqual(r.body.parts[0], { part: "headroom", on: true, can_switch: true, values: { Gain: -3 } });
  assert.deepEqual(r.body.parts.map((p) => p.can_switch), [true, true, false, false], "Deep Roon would switch the first of two alike");
  const off = await call("/api/dsp", { zone_id: "z1", part: "headroom", enabled: false });
  assert.deepEqual(srv.deep.calls.find((c) => c.tool === "roon_dsp_set").args, { zone: "Office", part: "headroom", enabled: false });
  assert.equal(off.body.parts[0].on, false);
  assert.equal(off.body.on, true, "the engine stays on");
  const n = srv.deep.calls.length;
  for (const part of ["", "  ", 3, null]) assert.equal((await call("/api/dsp", { zone_id: "z1", part, enabled: false })).status, 400, "never the whole engine by mistake");
  assert.equal(srv.deep.calls.length, n);
});

test("DSP: tabs asking within 30 s share one answer; a change reaches every tab", async () => {
  const ctx = require("../../lib/context");
  let state = dspRow();
  stubDeep(srv.deep, {
    roon_dsp: () => ({ zones: [state] }),
    roon_dsp_set: (a) => { state = { ...state, preset: a.preset, preset_modified: false }; return { ok: true }; },
  });
  await Promise.all([call("/api/dsp?zone_id=z1"), call("/api/dsp?zone_id=z1"), call("/api/dsp?zone_id=z1")]);
  assert.equal(srv.deep.calls.filter((c) => c.tool === "roon_dsp").length, 1, "three tabs, one Deep Roon call");
  // Changing the preset (from one tab) tells every open tab
  const sent = [];
  const realWss = ctx.hub.wss;
  ctx.hub.wss = { clients: [{ readyState: 1, authed: true, send: (s) => sent.push(JSON.parse(s)) }] };
  try { await call("/api/dsp", { zone_id: "z1", preset: "Night" }); } finally { ctx.hub.wss = realWss; }
  assert.deepEqual(sent.map((m) => [m.type, m.zone_id, m.dsp.preset]), [["dsp", "z1", "Night"]]);
  // …and the next tab to ask gets the new state without another call
  const before = srv.deep.calls.length;
  assert.equal((await call("/api/dsp?zone_id=z1")).body.preset, "Night");
  assert.equal(srv.deep.calls.length, before);
});

/* ---------- library lists (My Albums / Artists / Tracks) ---------- */

test("library lists pass the sort through, and fall back to a safe one", async () => {
  await call("/api/favourites?kind=albums&all=1&sort=released&asc=0");
  assert.deepEqual(srv.deep.calls.at(-1), { tool: "roon_library", args: { sort: "released", ascending: false, limit: 100, offset: 0 } });
  await call("/api/favourites?kind=albums&all=1&sort=DROP%20TABLE");
  assert.equal(srv.deep.calls.at(-1).args.sort, "title");
  await call("/api/favourites?kind=tracks&sort=most_played&offset=100");
  assert.deepEqual(srv.deep.calls.at(-1), { tool: "roon_tracks", args: { favorites: true, sort: "most_played", ascending: true, limit: 100, offset: 100 } });
  await call("/api/favourites?kind=artists&sort=albums");
  assert.deepEqual(srv.deep.calls.at(-1), { tool: "roon_artists", args: { favorites: true, sort: "albums", ascending: true, limit: 100, offset: 0 } }, "artists: favourites unless all=1");
  await call("/api/favourites?kind=artists&all=1&sort=albums");
  assert.deepEqual(srv.deep.calls.at(-1), { tool: "roon_artists", args: { sort: "albums", ascending: true, limit: 100, offset: 0 } });
  await call("/api/favourites?kind=weird");
  assert.equal(srv.deep.calls.at(-1).tool, "roon_library");
});

test("library rows: albums, artists and tracks (the track's own artist), with image links", async () => {
  const a = (await call("/api/favourites?kind=albums&all=1")).body;
  assert.deepEqual(a.rows[0], { key: "102", title: "Abbey Road", artist: "The Beatles", year: 1969, format: "FLAC 44/16", image_src: "/api/dimage/imga", plays: null, last_played: null, plays_by_name: 0 }, "with its tracks' plays added up (blank until counted)");
  const ar = (await call("/api/favourites?kind=artists&all=1")).body;
  assert.deepEqual(ar.rows.map((x) => [x.name, x.albums]), [["Fleetwood Mac", 7], ["Kate Bush", 3], ["The Beatles", 12]]);
  const t = (await call("/api/favourites?kind=tracks&all=1")).body;
  assert.equal(t.total, 4);
  assert.equal(t.rows.find((x) => x.title === "Hey Jude").artist, "The Beatles");
  srv.deep.ready = false;
  assert.equal((await call("/api/favourites?kind=tracks&all=1")).status, 503);
});

test("playing favourites checks its keys and passes them 60 at a time", async () => {
  await call("/api/favourites/play", { zone_id: "z1", kind: "album", key: "101" });
  assert.deepEqual(srv.deep.calls.at(-1), { tool: "roon_play", args: { key: "101", zone: "Office", mode: "now" } });
  const keys = Array.from({ length: 80 }, (_, i) => String(i + 1));
  await call("/api/favourites/play", { zone_id: "z1", kind: "tracks", keys, mode: "queue" });
  const sent = () => srv.deep.calls.filter((c) => c.tool === "roon_play_tracks").slice(-2).map((c) => [c.args.mode, c.args.keys.length, c.args.keys[0]]);
  assert.deepEqual(sent(), [["queue", 60, "1"], ["queue", 20, "61"]]);
  await call("/api/favourites/play", { zone_id: "z1", kind: "tracks", keys, mode: "now" });
  assert.deepEqual(sent(), [["now", 60, "1"], ["queue", 20, "61"]], "the rest follow the first");
  await call("/api/favourites/play", { zone_id: "z1", kind: "tracks", keys, mode: "next" });
  assert.deepEqual(sent(), [["next", 20, "61"], ["next", 60, "1"]], "last part first: each goes straight after the playing track");
  assert.equal((await call("/api/favourites/play", { zone_id: "z1", kind: "tracks", keys: ["1; rm -rf"] })).status, 400);
  assert.equal((await call("/api/favourites/play", { zone_id: "z1", kind: "album" })).status, 400);
  await call("/api/favourites/play", { zone_id: "z1", kind: "album", key: "101", mode: "sideways" });
  assert.equal(srv.deep.calls.at(-1).args.mode, "now", "unknown modes play now");
});

/* ---------- artist info: appearances ---------- */

function artistTools(libraryRows, matched) {
  return {
    roon_search: () => ({ rows: [{ kind: "artist", key: "a1", name: "Benny Andersson", image: "img" }] }),
    roon_bio: () => ({ artist: { name: "Benny Andersson" }, texts: [], similar: [{ name: "Björn Ulvaeus" }] }),
    roon_library: (a) => ({ matched: { artist: matched === undefined ? a.artist : matched }, total: libraryRows.length, rows: libraryRows }),
  };
}

test("an artist's Appearances: albums crediting them, newest first, without their own albums", async () => {
  stubDeep(srv.deep, artistTools([
    { title: "Voyage", artist: "ABBA", year: 2021, image: "v" },
    { title: "Benny's Own Album", artist: "Benny Andersson", year: 2017 },
    { title: "Duet", artist: "Benny Andersson / Björn Ulvaeus", year: 2010 },
    { title: "Chess", artist: "Various Artists", year: 1984, image: "c" },
  ]));
  srv.deep.invalidate("artist:");
  const d = (await call("/api/deep/artist?name=Benny%20Andersson")).body;
  assert.equal(d.found, true);
  assert.deepEqual(d.appearances, [
    { title: "Voyage", artist: "ABBA", year: 2021, image_src: "/api/dimage/v" },
    { title: "Chess", artist: "Various Artists", year: 1984, image_src: "/api/dimage/c" },
  ]);
  assert.deepEqual(srv.deep.calls.find((c) => c.tool === "roon_library").args, { artist: "Benny Andersson", sort: "released", ascending: false, limit: 100 });
});

test("an artist with no biography still gets the rest of the info", async () => {
  const tools = artistTools([{ title: "Voyage", artist: "ABBA", year: 2021 }]);
  tools.roon_bio = () => { throw new Error("no text for this artist"); };
  stubDeep(srv.deep, tools);
  srv.deep.invalidate("artist:");
  const d = (await call("/api/deep/artist?name=Benny%20Andersson")).body;
  assert.equal(d.found, true);
  assert.equal(d.bio, null);
  assert.equal(d.appearances.length, 1);
});

test("no Appearances when Roon matched a different artist, or the lookup fails", async () => {
  stubDeep(srv.deep, artistTools([{ title: "Wrong", artist: "X" }], "Benny Andersson Band"));
  srv.deep.invalidate("artist:");
  assert.deepEqual((await call("/api/deep/artist?name=Benny%20Andersson")).body.appearances, []);
  const tools = artistTools([]);
  tools.roon_library = () => { throw new Error("No artist in the library"); };
  stubDeep(srv.deep, tools);
  srv.deep.invalidate("artist:");
  const d = (await call("/api/deep/artist?name=Benny%20Andersson")).body;
  assert.equal(d.found, true, "the rest of the artist info still comes");
  assert.deepEqual(d.appearances, []);
});

/* ---------- history ---------- */

test("History comes from Roon's own play history, or Roon Web's when Deep Roon fails", async () => {
  const r = (await call("/api/history?offset=0&limit=10")).body;
  assert.equal(r.source, "roon");
  assert.equal(r.total, 3);
  assert.deepEqual(Object.keys(r.items[0]).sort(), ["album", "album_key", "artist", "at", "format", "id", "image_src", "last_played", "length", "percent", "plays", "title", "track_artist", "track_key", "year"]);
  assert.equal(r.items[1].percent, 20);
  stubDeep(srv.deep, { roon_history: () => { throw new Error("internal protocol down"); } });
  srv.deep.invalidate("hist:");
  const local = (await call("/api/history?offset=0&limit=10")).body;
  assert.equal(local.source, "local");
});

test("Home's counts: a count that fails once is read again; one that keeps failing is null and isn't kept for 5 minutes", async () => {
  const { resetStats } = require("../../features/browse");
  const real = env.browse.browse.bind(env.browse);
  let failArtists = 0;
  env.browse.browse = (o, cb) => (o.hierarchy === "artists" && failArtists > 0 ? (failArtists--, setImmediate(() => cb("Error"))) : real(o, cb));
  try {
    resetStats();
    failArtists = 1; // the first read fails, the second works
    const once = (await call("/api/stats")).body;
    assert.equal(once.artists, 0, "read again, and counted");
    resetStats();
    failArtists = 2; // both reads fail
    const down = (await call("/api/stats")).body;
    assert.equal(down.artists, null);
    assert.equal(typeof down.albums, "number", "the other counts are still there");
    const later = (await call("/api/stats")).body; // asked again at once: not the kept null
    assert.equal(later.artists, 0);
  } finally { env.browse.browse = real; env.browse.sessions.delete("composers|stats"); resetStats(); }
});

test("Composers lists only classical composers, by last name then first, from the whole list; Home counts the same", async () => {
  const filler = Array.from({ length: 2500 }, (_, n) => `Songwriter ${String(n).padStart(4, "0")}`);
  env.browse.tree.composers = { title: "Composers", children: [...filler, "Wolfgang Amadeus Mozart", "Lennon–McCartney", "Ludwig van Beethoven", "Johann Sebastian Bach", "Carl Philipp Emanuel Bach"].map((title) => ({ title, hint: "list", children: [] })) };
  stubDeep(srv.deep, { roon_artists: (a) => ({ total: 4, rows: a.classical ? ["Wolfgang Amadeus Mozart", "Ludwig van Beethoven", "Johann Sebastian Bach", "Carl Philipp Emanuel Bach"].map((name) => ({ name, image: name.includes("Mozart") ? "imgmozart" : undefined })) : [] }) });
  srv.deep.invalidate("");
  const r = await call("/api/browse", { hierarchy: "composers", session: "c1", pop_all: true });
  assert.deepEqual(r.body.items.map((i) => i.title), ["Carl Philipp Emanuel Bach", "Johann Sebastian Bach", "Ludwig van Beethoven", "Wolfgang Amadeus Mozart"]);
  assert.equal(r.body.list.count, 4);
  assert.equal(r.body.items[3].image_src, "/api/dimage/imgmozart", "a portrait from Deep Roon");
  assert.equal(r.body.items[0].image_src, undefined);
  assert.equal((await call("/api/stats")).body.composers, 4);
  // Going Back to the page hands its list over again (a short one: only what was showing)
  const back = await call("/api/action", { hierarchy: "composers", session: "c1", restore_level: 0, reload: 4 });
  assert.deepEqual(back.body.items.map((i) => i.title), ["Carl Philipp Emanuel Bach", "Johann Sebastian Bach", "Ludwig van Beethoven", "Wolfgang Amadeus Mozart"]);
  assert.equal(back.body.list.count, 4);
});

test("Composers with the heart on lists only favourite classical composers, also after an action", async () => {
  stubDeep(srv.deep, { roon_artists: (a) => {
    const rows = (a.favorites ? ["Ludwig van Beethoven"] : ["Wolfgang Amadeus Mozart", "Ludwig van Beethoven"]).map((name) => ({ name }));
    return { total: rows.length, rows };
  } });
  srv.deep.invalidate("");
  const r = await call("/api/browse", { hierarchy: "composers", session: "c1", pop_all: true, favorites: true });
  assert.deepEqual(r.body.items.map((i) => i.title), ["Ludwig van Beethoven"]);
  assert.equal(r.body.list.count, 1);
  assert.deepEqual(srv.deep.calls.at(-1).args.favorites, true);
  const back = await call("/api/action", { hierarchy: "composers", session: "c1", restore_level: 0, reload: 1, favorites: true });
  assert.deepEqual(back.body.items.map((i) => i.title), ["Ludwig van Beethoven"]);
});

test("without Deep Roon, Composers lists everyone; with the heart on, nobody, and says why", async () => {
  const all = (await call("/api/browse", { hierarchy: "composers", session: "c2", pop_all: true })).body.list.count;
  const heartOn = () => call("/api/browse", { hierarchy: "composers", session: "c2", pop_all: true, favorites: true });
  const says = (r) => { assert.deepEqual(r.body.items, []); assert.equal(r.body.list.count, 0); assert.match(r.body.list.note, /need Deep Roon/); };
  stubDeep(srv.deep, { roon_artists: () => { throw new Error("internal protocol down"); } });
  srv.deep.invalidate("");
  says(await heartOn());
  srv.deep.ready = false;
  says(await heartOn());
  const r = await call("/api/browse", { hierarchy: "composers", session: "c2", pop_all: true });
  assert.ok(r.body.items.length >= all && r.body.items.length > 0);
  assert.equal(r.body.list.note, undefined);
});

test("refresh=1 (the heart was clicked) reads the favourites lists afresh instead of from the cache", async () => {
  const n = () => srv.deep.calls.filter((x) => x.tool === "roon_artists").length;
  await call("/api/favourites?kind=artists&sort=name");
  const before = n();
  await call("/api/favourites?kind=artists&sort=name");
  assert.equal(n(), before, "second ask answered from the cache");
  await call("/api/favourites?kind=artists&sort=name&refresh=1");
  assert.ok(n() > before, "refresh asks Deep Roon again");
});

test("the app can be installed: a manifest whose icons exist, and a service worker that is always checked afresh", async () => {
  const fs = require("fs"), path = require("path");
  const m = await fetch(env.base + "/manifest.webmanifest");
  assert.match(m.headers.get("content-type"), /manifest\+json/);
  const manifest = await m.json();
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some((i) => i.sizes === "192x192") && manifest.icons.some((i) => i.sizes === "512x512"), "the sizes browsers ask for");
  for (const i of manifest.icons) assert.ok(fs.existsSync(path.join(__dirname, "..", "..", "public", i.src)), i.src);
  const sw = await fetch(env.base + "/sw.js");
  assert.equal(sw.status, 200);
  assert.equal(sw.headers.get("cache-control"), "no-cache", "a new worker is noticed at once");
  assert.match(sw.headers.get("content-type"), /javascript/);
});

test("diagnostics: Deep Roon waiting to test itself after a Roon update isn't a problem; a broken protocol is", async (t) => {
  // The tests run with Deep Roon off (a getter on its class): an own property stands in for "on".
  Object.defineProperty(srv.deep, "enabled", { value: true, configurable: true });
  t.after(() => { delete srv.deep.enabled; });
  const problem = async (internal_protocol) => {
    stubDeep(srv.deep, { roon_status: () => ({ enabled_in_roon: true, internal_protocol }) });
    return (await api(env.base, "/api/diagnostics")).body.deep_roon.problem;
  };
  assert.equal(await problem("the Core just updated — the self-test runs again in about 3 min, once Roon has settled"), undefined);
  assert.equal(await problem("works"), undefined);
  assert.match(await problem("partly broken — see self_test"), /isn't working/);
});
