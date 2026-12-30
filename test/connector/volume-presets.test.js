"use strict";
// DSP presets by volume: setting up the steps, and loading the preset of the step the volume is on.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api } = require("../helpers/server");

let srv, call, ladder;
const zone = (value, over = {}) => ({ zone_id: "z1", display_name: "Office", state: "playing", outputs: [{ output_id: "o1", display_name: "Office", volume: { type: "db", min: -80, max: 0, step: 0.5, value } }], ...over });
let dsp, asked;
const loaded = () => asked.filter((c) => c[0] === "set").map((c) => c[1]);
const quiet = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => { const end = Date.now() + 3000; while (!fn()) { if (Date.now() > end) throw new Error("it didn't happen"); await quiet(5); } };
const moveTo = (value, over) => { const z = zone(value, over); srv.state.zones.set("z1", z); ladder.observeZone(z); };
const STEPS = [{ from: -20, preset: "Loudness 0" }, { from: -30, preset: "Loudness 1" }, { from: -40, preset: "Loudness 2" }];
const post = (over = {}) => call("/api/volume-presets", { zone_id: "z1", on: true, steps: STEPS, ...over });

test.before(async () => {
  srv = await startServer({ zones: [zone(-15)] });
  call = (p, body) => api(srv.base, p, body);
  ladder = require("../../features/volume-presets");
  Object.assign(ladder.WAIT, { still: 20, again: 20 });
});
test.after(() => stopServer && stopServer());
test.beforeEach(() => {
  dsp = { zone: "Office", dsp_on: true, preset: "Loudness 0", presets: ["Loudness 0", "Loudness 1", "Loudness 2", "Headphones"], parts: [] };
  asked = [];
  stubDeep(srv.deep, {
    roon_dsp: () => { asked.push(["read"]); return { zones: [dsp] }; },
    roon_dsp_set: (a) => { asked.push(["set", a.preset]); dsp = { ...dsp, preset: a.preset, dsp_on: true, preset_modified: false }; return { ok: true }; },
  });
  ladder.forgetZone("z1");
  srv.state.zones.set("z1", zone(-15));
});

test("nothing is set up to start with, and then the volume changes nothing", async () => {
  const r = (await call("/api/volume-presets?zone_id=z1")).body;
  assert.equal(r.available, true); assert.equal(r.on, false); assert.deepEqual(r.steps, []); assert.equal(r.most, 8);
  assert.deepEqual(r.volume, { type: "db", min: -80, max: 0, step: 0.5, value: -15 });
  moveTo(-35);
  await quiet();
  assert.deepEqual(loaded(), []);
});

test("a preset is loaded when the volume has come to another step and is still, and only then", async () => {
  srv.state.zones.set("z1", zone(-25));
  const r = (await post({ steps: [...STEPS].reverse() })).body;
  assert.deepEqual(r.steps, STEPS, "the loudest first");
  assert.deepEqual(loaded(), ["Loudness 1"], "at once, as it's saved");
  moveTo(-27); moveTo(-22);
  await quiet();
  assert.deepEqual(loaded(), ["Loudness 1"], "the same step");
  for (const v of [-28, -31, -36, -41, -60]) { moveTo(v); await quiet(3); }
  await until(() => loaded().length === 2);
  await quiet();
  assert.deepEqual(loaded(), ["Loudness 1", "Loudness 2"], "once, though it passed others; the last step goes on below its volume");
  moveTo(-35); moveTo(-60);
  await quiet();
  assert.equal(loaded().length, 2, "back before it was still");
  moveTo(-20);
  await until(() => loaded().length === 3);
  assert.equal(loaded()[2], "Loudness 0", "from its volume on");
  assert.equal((await call("/api/dsp?zone_id=z1")).body.by_volume, true);
});

test("DSP off, another preset or unsaved changes are left alone, until a preset of the steps is back", async () => {
  await post();
  for (const over of [{ dsp_on: false }, { preset: "Headphones" }, { preset_modified: true }]) {
    const was = dsp;
    dsp = { ...dsp, ...over };
    const reads = asked.length;
    moveTo(-45);
    await until(() => asked.length > reads);
    await quiet(20);
    assert.deepEqual(loaded(), []);
    assert.ok((await call("/api/volume-presets?zone_id=z1")).body.note);
    dsp = was;
  }
  moveTo(-45);
  await until(() => loaded().length);
  assert.deepEqual(loaded(), ["Loudness 2"]);
  assert.equal((await call("/api/volume-presets?zone_id=z1")).body.note, null);
});

test("Roon refuses, or Deep Roon isn't there yet: it's tried again, but not for ever", async () => {
  await post();
  let tries = 0;
  srv.deep.ready = false;
  moveTo(-45);
  await quiet();
  srv.deep.ready = true;
  await until(() => loaded().length === 1);
  const warn = console.warn;
  console.warn = () => {};
  try {
    stubDeep(srv.deep, { roon_dsp: () => ({ zones: [dsp] }), roon_dsp_set: () => { tries++; throw new Error("Roon refused"); } });
    moveTo(-25);
    await until(() => tries === 3);
    moveTo(-25, { state: "paused" });
    await quiet(120);
    assert.equal(tries, 3);
  } finally { console.warn = warn; }
  assert.match((await call("/api/volume-presets?zone_id=z1")).body.note, /refused/);
});

test("turned off, it stops and keeps the steps; without steps nothing is kept", async () => {
  await post();
  const r = (await post({ on: false })).body;
  assert.equal(r.on, false); assert.deepEqual(r.steps, STEPS);
  moveTo(-45);
  await quiet();
  assert.deepEqual(loaded(), []);
  assert.equal((await call("/api/dsp?zone_id=z1")).body.by_volume, undefined);
  assert.deepEqual((await post({ on: false, steps: [] })).body.steps, []);
  assert.deepEqual(require("../../lib/shared-settings").data.volume_presets, {});
});

test("a group, a fixed volume and one without a level can't have it, and a group is left alone", async () => {
  await post();
  const [o] = zone(-45).outputs;
  moveTo(-45, { outputs: [o, { ...o, output_id: "o2" }] });
  await quiet();
  assert.deepEqual(loaded(), []);
  for (const outputs of [[o, { ...o, output_id: "o2" }], [{ output_id: "o1" }], [{ output_id: "o1", volume: { type: "incremental" } }]]) {
    srv.state.zones.set("z1", zone(0, { outputs }));
    const r = (await call("/api/volume-presets?zone_id=z1")).body;
    assert.equal(r.available, false); assert.ok(r.reason);
    assert.equal((await post()).status, 409);
  }
});

test("steps that make no sense are refused", async () => {
  const nine = Array.from({ length: 9 }, (_, i) => ({ from: -i, preset: "Loudness 0" }));
  for (const steps of [undefined, "x", nine, [null], [{ from: "5", preset: "a" }], [{ from: 1 }], [STEPS[0], { from: -20, preset: "b" }], [STEPS[0]], [STEPS[0], { from: -30, preset: "" }]]) {
    assert.equal((await post({ steps })).status, 400, JSON.stringify(steps));
  }
  assert.equal((await post({ on: "yes" })).status, 400);
  assert.equal((await post({ steps: nine.slice(1) })).status, 200, "eight");
  assert.equal((await post({ zone_id: "nope" })).status, 404);
});
