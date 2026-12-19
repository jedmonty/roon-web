"use strict";
// The disc of a box set: Deep Roon's answer, sent to the tabs with the formats.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, srv } = require("../helpers/server");
const nowPlaying = require("../../features/now-playing");

const zone = (id, name, album) => ({ zone_id: id, display_name: name, state: "paused", settings: {}, outputs: [],
  now_playing: { length: 200, three_line: { line1: "Song", line2: "Band", line3: album } } });
const zones = [zone("z1", "Office", "The Box"), zone("z2", "Kitchen", "One Disc"), zone("z3", "Bedroom", "Moving On")];
test.before(() => startServer({ zones }));
test.after(stopServer);

test("a track on a box set comes with its disc; others don't", async () => {
  stubDeep(srv.deep, {
    roon_now_playing: () => {
      // The Bedroom starts another album while Deep Roon is answering
      srv.state.zones.set("z3", zone("z3", "Bedroom", "Another Album"));
      return { zones: [
        { zone: "Office", state: "paused", format: "FLAC", disc: { number: 2, of: 5, title: "Demos", image: "abc123" } },
        { zone: "Kitchen", state: "paused", format: "FLAC" },
        { zone: "Bedroom", state: "paused", format: "FLAC", disc: { number: 3, of: 4, image: "def456" } },
      ] };
    },
    roon_waveform: () => ({}),
  });
  nowPlaying.watchZone(zones[0]);
  const formats = () => nowPlaying.welcomeMessages().find((m) => m.type === "formats").formats;
  for (let i = 0; i < 200 && !formats().z1; i++) await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(formats().z1, { format: "FLAC", disc: { album: "The Box", number: 2, of: 5, title: "Demos", image_src: "/api/dimage/abc123" } });
  assert.deepEqual(formats().z2, { format: "FLAC" });
  assert.deepEqual(formats().z3, { format: "FLAC" }, "not the disc of the album before");
});
