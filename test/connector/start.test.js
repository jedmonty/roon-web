"use strict";
// Starting up, and Roon's side of it: pairing with a Core, its word about the zones, and
// losing it again. Roon itself, Deep Roon and the search for a Core are stand-ins.
const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("net");
const WebSocket = require("ws");
const { listen } = require("../helpers/listen");

const blocker = net.createServer();
let srv, core, port;
const started = { deep: 0, old: 0, discovery: 0 };
const exits = [];
const realExit = process.exit;
const until = async (fn) => { for (let i = 0; i < 600; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 5)); } assert.fail(`never: ${fn}`); };

test.before(async () => {
  port = await listen(blocker); // the port Roon Web wants is taken at first
  process.env.PORT = String(port);
  process.env.PUBLIC_URL = `http://127.0.0.1:${port}`;
  ({ srv } = require("../helpers/server"));
  // Nothing here may reach the real Roon:
  srv.roon.start_discovery = () => { started.discovery++; };
  srv.deep.start = () => { started.deep++; };
  srv.deep.checkForOldInstance = async () => { started.old++; };
  process.exit = (code) => { srv.server.removeAllListeners("listening"); exits.push(code); };
});
test.after(async () => {
  process.exit = realExit;
  srv.wss.close();
  for (const c of srv.wss.clients) c.terminate();
  await new Promise((r) => srv.server.close(r));
});

test("a second copy stops before it looks for Roon, so it can't take over the first one's place there", async () => {
  const { error } = console, said = [];
  console.error = (m) => said.push(m);
  try { srv.startServer(); await until(() => exits.length); } finally { console.error = error; }
  assert.deepEqual(exits, [1]);
  assert.match(said[0], new RegExp(`Port ${port} is already in use`));
  assert.deepEqual(started, { deep: 0, old: 0, discovery: 0 });
});

test("with the port free it serves the page, and then starts Deep Roon and looks for the Core", async () => {
  await new Promise((r) => blocker.close(r));
  srv.startServer();
  await until(() => started.discovery);
  assert.deepEqual(started, { deep: 1, old: 1, discovery: 1 });
  assert.match(await (await fetch(`http://127.0.0.1:${port}/`)).text(), /<title>/);
});

const np = (title) => ({ seek_position: 0, length: 200, three_line: { line1: title, line2: "Someone", line3: "An Album" } });
const zone = (id, over) => ({ zone_id: id, display_name: `Zone ${id}`, state: "playing", outputs: [], ...over });
let zones, page;
const heard = [];
const last = (type) => heard.findLast((m) => m.type === type);

test("pairing with a Core: the pages hear it, and get its zones", async () => {
  page = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  page.on("message", (m) => heard.push(JSON.parse(m)));
  await until(() => last("zones"));
  assert.equal(last("status").paired, false);
  core = { display_name: "Test Core", services: { RoonApiTransport: { subscribe_zones: (cb) => { zones = cb; } }, RoonApiBrowse: {}, RoonApiImage: {} } };
  srv.pairing.core_paired(core);
  await until(() => last("status").paired);
  zones("Subscribed", { zones: [zone("z1", { now_playing: np("First") }), zone("z2")] });
  await until(() => last("zones").zones.length === 2);
  assert.equal(srv.history.entries[0].title, "First", "what plays goes into the history");
  assert.ok(last("devices"));
});

test("what changes: the position in a track, a zone's track, zones that come and go", async () => {
  zones("Changed", { zones_seek_changed: [{ zone_id: "z1", seek_position: 42 }, { zone_id: "gone", seek_position: 1 }] });
  await until(() => last("seek"));
  assert.equal(last("seek").seeks[0].seek_position, 42);
  assert.equal(srv.state.zones.get("z1").now_playing.seek_position, 42);

  let released = 0;
  srv.state.queues.set("z2", { items: [], sub: { unsubscribe: () => released++ } });
  zones("Changed", { zones_added: [zone("z3")], zones_changed: [zone("z1", { now_playing: np("Second") })], zones_removed: ["z2"] });
  await until(() => last("zones").zones.map((z) => z.zone_id).join() === "z1,z3");
  assert.equal(srv.history.entries[0].title, "Second");
  assert.equal(released, 1, "its queue isn't followed any more");

  zones("Subscribed", { zones: [zone("z1")] }); // told afresh: only these
  await until(() => last("zones").zones.length === 1);
});

test("the Core goes away: no zones, and requests say it isn't connected", async () => {
  srv.pairing.core_unpaired(core);
  await until(() => last("status").paired === false && last("zones").zones.length === 0);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/deep-state`)).status, 503);
  page.terminate();
});
