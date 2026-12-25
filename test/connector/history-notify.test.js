"use strict";
// When clients are told History changed: once per new track (not on every 5%
// of progress, which used to re-query Deep Roon every ~12 s while music played).
const test = require("node:test");
const assert = require("node:assert/strict");
const WebSocket = require("ws");
const { startServer, stopServer, srv } = require("../helpers/server");

let env;
test.before(async () => {
  env = await startServer();
  srv.HISTORY_NOTIFY.deep = 30;
  srv.HISTORY_NOTIFY.local = 30;
});
test.after(stopServer);

// A browser's live connection: collect "history" messages.
async function listen() {
  const ws = new WebSocket(env.base.replace("http", "ws") + "/ws");
  const got = [];
  ws.on("message", (m) => { const j = JSON.parse(m); if (j.type === "history") got.push(j); });
  await new Promise((r) => ws.on("open", r));
  return { got, close: () => ws.close() };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
function playTrack(title) {
  const z = { zone_id: `zh${++n}`, display_name: "Office", state: "playing",
    now_playing: { seek_position: 0, length: 100, three_line: { line1: title, line2: "A", line3: "B" } } };
  srv.history.observeZone(z);
  return z;
}

test("with Deep Roon: one message when a track starts, none as it plays on", async () => {
  srv.deep.ready = true;
  const invalidated = [];
  const inv = srv.deep.invalidate.bind(srv.deep);
  srv.deep.invalidate = (p) => { invalidated.push(p); inv(p); };
  const c = await listen();
  try {
    const z = playTrack("Dreams");
    await wait(80);
    assert.deepEqual(c.got, [{ type: "history" }]);
    assert.deepEqual(invalidated, ["hist:", "shelves", "listening"]);
    for (let s = 1; s <= 60; s++) srv.history.observeSeek(z.zone_id, s, z); // 60% of the track
    await wait(80);
    assert.equal(c.got.length, 1, "no messages for progress");
    assert.equal(invalidated.length, 3, "Deep Roon's cache left alone");
  } finally { c.close(); srv.deep.invalidate = inv; }
});

test("without Deep Roon (Roon Web's own history showing): progress is passed on, marked as such", async () => {
  srv.deep.ready = false;
  const c = await listen();
  try {
    const z = playTrack("Go Your Own Way");
    await wait(80);
    for (let s = 1; s <= 10; s++) srv.history.observeSeek(z.zone_id, s, z);
    await wait(80);
    assert.deepEqual(c.got, [{ type: "history" }, { type: "history", progress: true }]);
  } finally { c.close(); srv.deep.ready = true; }
});
