"use strict";
// The zones panel's connector side: moving music, grouping (Roon's own API) and
// the sleep timer (Deep Roon), against a fake Core.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");

const out = (id, name, can = []) => ({ output_id: id, display_name: name, can_group_with_output_ids: can });
const zones = () => [
  { zone_id: "z1", display_name: "Office + Den", state: "playing", outputs: [out("o1", "Office", ["o1", "o2", "o3"]), out("o2", "Den", ["o1", "o2", "o3"])] },
  { zone_id: "z2", display_name: "Kitchen", state: "paused", outputs: [out("o3", "Kitchen", ["o1", "o2", "o3"])] },
  { zone_id: "z3", display_name: "Desk DAC", state: "stopped", outputs: [out("o4", "Desk DAC", ["o4"])] },
];
let env;
test.before(async () => { env = await startServer({ zones: zones() }); });
test.after(stopServer);
test.beforeEach(() => { env.transport.calls.length = 0; stubDeep(srv.deep, {}); });
const call = (p, body) => api(env.base, p, body);
const asked = () => env.transport.calls.map((c) => [c.name, ...c.args]);

test("moving music hands the zone's queue to another zone", async () => {
  assert.equal((await call("/api/transport/transfer", { from: "z1", to: "z2" })).status, 200);
  assert.deepEqual(asked(), [["transfer_zone", "z1", "z2"]]);
  assert.equal((await call("/api/transport/transfer", { from: "z1", to: "z1" })).status, 400);
  assert.equal((await call("/api/transport/transfer", { from: "z1", to: "gone" })).status, 404);
  assert.equal(asked().length, 1, "neither of those reached Roon");
});

test("grouping: the zone's first device always leads, so its music carries on", async () => {
  await call("/api/transport/group", { zone_id: "z1", output_ids: ["o3", "o2", "o1"] });
  assert.deepEqual(asked(), [["group_outputs", ["o1", "o3", "o2"]]]);
});

test("grouping: one left out leaves; leaving only the first ungroups the zone; no change asks nothing", async () => {
  await call("/api/transport/group", { zone_id: "z1", output_ids: ["o1", "o3"] });
  assert.deepEqual(asked(), [["ungroup_outputs", ["o2"]], ["group_outputs", ["o1", "o3"]]]);
  env.transport.calls.length = 0;
  await call("/api/transport/group", { zone_id: "z1", output_ids: ["o1"] });
  assert.deepEqual(asked(), [["ungroup_outputs", ["o2"]]]);
  env.transport.calls.length = 0;
  await call("/api/transport/group", { zone_id: "z1", output_ids: ["o1", "o2"] });
  assert.deepEqual(asked(), []);
});

test("grouping refuses a device Roon says can't join, an unknown one, and a missing list, before touching the group", async () => {
  const odd = await call("/api/transport/group", { zone_id: "z1", output_ids: ["o1", "o4"] });
  assert.equal(odd.status, 400);
  assert.match(odd.body.error, /Desk DAC can’t be grouped with Office/);
  assert.equal((await call("/api/transport/group", { zone_id: "z1", output_ids: ["o1", "nope"] })).status, 404);
  assert.equal((await call("/api/transport/group", { zone_id: "z1" })).status, 400);
  assert.deepEqual(asked(), []);
});

test("sleep timer: set, turned off, and read back for the zone it runs in", async () => {
  const pad = (n) => String(n).padStart(2, "0");
  const at = new Date(Date.now() + 30 * 60000);
  const until = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
  stubDeep(srv.deep, {
    roon_sleep: () => ({ ok: true }),
    roon_now_playing: () => ({ zones: [{ zone: "Office + Den", state: "playing", sleep_timer: { minutes: 30, until } }, { zone: "Kitchen", state: "paused" }, { zone: "Elsewhere", sleep_timer: { until } }] }),
  });
  const set = await call("/api/transport/sleep", { zone_id: "z1", minutes: 30 });
  assert.equal(set.status, 200);
  assert.ok(Math.abs(set.body.until - at.getTime()) < 5000);
  assert.equal((await call("/api/transport/sleep", { zone_id: "z2", minutes: 0 })).body.until, null);
  assert.deepEqual(srv.deep.calls.map((c) => [c.tool, c.args]), [["roon_sleep", { zone: "Office + Den", minutes: 30 }], ["roon_sleep", { zone: "Kitchen", off: true }]]);
  const r = (await call("/api/sleep")).body;
  assert.equal(r.available, true);
  assert.deepEqual(Object.keys(r.zones), ["z1"]);
  assert.ok(Math.abs(r.zones.z1.until - at.getTime()) < 60000);
});

test("sleep timer: odd numbers are refused, and without Deep Roon it says what's missing", async () => {
  stubDeep(srv.deep, { roon_sleep: () => ({ ok: true }) });
  for (const minutes of [-1, 601, 1.5, "30", null, undefined]) assert.equal((await call("/api/transport/sleep", { zone_id: "z1", minutes })).status, 400, String(minutes));
  assert.equal(srv.deep.calls.length, 0);
  srv.deep.ready = false;
  assert.equal((await call("/api/transport/sleep", { zone_id: "z1", minutes: 15 })).status, 503);
  const r = (await call("/api/sleep")).body;
  assert.equal(r.available, false);
  assert.match(r.reason, /needs Deep Roon/);
});

test("Deep Roon may be asked for the sleep timer and the mixes, and still not for editing the library", () => {
  const src = require("fs").readFileSync(require.resolve("../../deeproon"), "utf8");
  const allowed = src.slice(src.indexOf("const ALLOWED"), src.indexOf("]);"));
  for (const tool of ["roon_sleep", "roon_mixes", "roon_play_mix"]) assert.ok(allowed.includes(`"${tool}"`), tool);
  for (const tool of ["roon_delete", "roon_edit", "roon_playlist_reorder_tracks", "roon_listen_later_add"]) assert.ok(!allowed.includes(tool), tool);
});
