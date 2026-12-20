"use strict";
// What Now Playing shows beyond Roon's official API, kept up by the connector: formats and quality,
// the signal path, the kind of device, and the waveform, as Deep Roon gives them.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const nowPlaying = require("../../features/now-playing");
const History = require("../../history");

const zone = (id, name, title, state = "playing") => ({ zone_id: id, display_name: name, state, settings: {}, outputs: [],
  now_playing: title && { length: 200, three_line: { line1: title, line2: "Band", line3: "Album" } } });
const zones = [zone("z1", "Office", "One"), zone("z2", "Kitchen", "Two", "paused"), zone("z3", "Bedroom", "Three"), zone("z4", "Attic", null, "stopped")];
let env;
test.before(async () => { env = await startServer({ zones }); });
test.after(stopServer);

const latest = (type, id) => nowPlaying.welcomeMessages().filter((m) => m.type === type && (!id || m.zone_id === id)).at(-1);
const until = async (fn) => {
  for (let i = 0; i < 250; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); }
  throw new Error(`Timed out waiting for: ${fn}`);
};
// Puts a zone in its new state, as an update from Roon does
const update = (z) => { srv.state.zones.set(z.zone_id, z); nowPlaying.watchZone(z); };
const key = (z) => History.trackKey(z.now_playing);

const SOURCE = { step: "Source", Format: "flac", ChannelCount: 6 };
const OUTPUT = { step: "Output", OutputType: "ASIO", Model: "DAC 1" };
const office = { zone: "Office", quality: "enhanced", processing_speed: "9.1x", clipping: true, steps: [SOURCE, OUTPUT] };

test("a new track's format, quality, channels, signal path, device and waveform reach the tabs", async () => {
  stubDeep(srv.deep, {
    roon_now_playing: () => ({ zones: [
      { zone: "Office", state: "playing", format: "FLAC 96kHz 24bit" },
      { zone: "Kitchen", state: "paused", format: "MP3" },
      { zone: "Bedroom", state: "playing" },
      { zone: "Not one of ours", state: "playing", format: "FLAC" },
    ] }),
    roon_signal_path: () => ({ zones: [office, { zone: "Kitchen", quality: "inactive", steps: [] }, { zone: "Bedroom", quality: "lossless", steps: [OUTPUT] }] }),
    roon_waveform: ({ zone: name }) => {
      if (name === "Bedroom") srv.state.zones.set("z3", zone("z3", "Bedroom", "Moved on"));
      if (name === "Kitchen") throw new Error("not analysed yet");
      return { waveform: [0, 0.5, 1] };
    },
  });
  update(zones[0]);
  await until(() => latest("waveform", "z1") && latest("waveform", "z2"));
  assert.deepEqual(latest("formats").formats, { z1: { format: "FLAC 96kHz 24bit", quality: "enhanced", channels: 6 }, z2: { format: "MP3" } });
  const { at, ...path } = latest("signalpath", "z1").path;
  assert.deepEqual(path, { key: key(zones[0]), quality: "enhanced", processing_speed: "9.1x", clipping: true, steps: office.steps });
  assert.equal(latest("signalpath", "z2"), undefined, "Roon gives none for a paused zone");
  const { output_type, model } = latest("devices").devices.z1;
  assert.deepEqual([output_type, model], ["ASIO", "DAC 1"]);
  assert.deepEqual(latest("waveform", "z1"), { type: "waveform", zone_id: "z1", key: key(zones[0]), data: [0, 0.5, 1] });
  assert.equal(latest("waveform", "z2").data, null);
  assert.equal(latest("waveform", "z3"), undefined, "not the track before's, when the zone has moved on");
  assert.deepEqual(nowPlaying.known(), { formats_known: 2, waveforms_known: 1, signal_paths_known: 1 });
});

test("paused, the same track keeps the quality and channels last seen; a waveform already in isn't asked for again", async () => {
  stubDeep(srv.deep, {
    roon_now_playing: () => ({ zones: [{ zone: "Office", state: "paused", format: "FLAC 96kHz 24bit" }] }),
    roon_waveform: () => ({ waveform: [1] }),
  });
  update(zone("z1", "Office", "One", "paused"));
  await until(() => latest("formats").formats.z2 === undefined);
  assert.deepEqual(latest("formats").formats.z1, { format: "FLAC 96kHz 24bit", quality: "enhanced", channels: 6 });
  await until(() => latest("waveform", "z3"));
  assert.deepEqual(srv.deep.calls.filter((x) => x.tool === "roon_waveform").map((x) => x.args.zone), ["Bedroom"]);
  assert.equal(srv.deep.calls.some((x) => x.tool === "roon_signal_path"), false, "nothing plays, so there's none to ask for");
});

test("a zone that stops loses its waveform; Deep Roon failing leaves what's known", async (t) => {
  const before = latest("formats").formats;
  t.mock.method(console, "warn", () => {});
  stubDeep(srv.deep, { roon_now_playing: () => { throw new Error("busy"); }, roon_waveform: () => ({}) });
  update(zone("z1", "Office", null, "stopped"));
  await until(() => !latest("waveform", "z1"));
  assert.deepEqual(latest("formats").formats, before);
  assert.deepEqual(console.warn.mock.calls.map((x) => x.arguments), [["[formats]", "busy"]]);
});

test("opening the signal path asks for that zone's; paused, the last one seen, for as long as it's on that track", async () => {
  const path = async () => (await api(env.base, "/api/signal-path/z1")).body;
  stubDeep(srv.deep, { roon_signal_path: () => ({ zones: [{ ...office, quality: "lossless" }] }) });
  srv.state.zones.set("z1", zone("z1", "Office", "Four"));
  assert.equal((await path()).quality, "lossless");
  assert.deepEqual(srv.deep.calls, [{ tool: "roon_signal_path", args: { zone: "Office" } }]);
  srv.state.zones.set("z1", zone("z1", "Office", "Four", "paused"));
  assert.equal((await path()).quality, "lossless");
  assert.equal(srv.deep.calls.length, 1, "not asked while paused");
  srv.state.zones.set("z1", zone("z1", "Office", "Five", "paused"));
  assert.equal(await path(), null, "that was another track's");
  stubDeep(srv.deep, {});
  srv.state.zones.set("z1", zone("z1", "Office", "Four"));
  assert.equal((await path()).quality, "lossless", "Deep Roon can't say: the last one seen");
  assert.equal((await api(env.base, "/api/signal-path/nowhere")).status, 404);
});
