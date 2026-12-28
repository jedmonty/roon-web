"use strict";
// ROON_HOST: going to the Core's address instead of searching the network for it (lib/roon-host.js)
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { WebSocketServer } = require("ws");
const RoonApi = require("node-roon-api");
const { readHost, connectTo, findCore } = require("../../lib/roon-host");

const extension = () => new RoonApi({
  extension_id: "test.host", display_name: "Test", display_version: "1", publisher: "test", email: "n/a", log_level: "none",
  get_persisted_state: () => ({}), set_persisted_state() {}, core_paired() {}, core_unpaired() {},
});

test("ROON_HOST: an address or a name, with a port or Roon's own", () => {
  assert.deepEqual(readHost(" 192.168.1.10 "), { host: "192.168.1.10", port: 9330 });
  assert.deepEqual(readHost("core.lan:9331"), { host: "core.lan", port: 9331 });
  assert.deepEqual(readHost("[fd00::1]:9330"), { host: "[fd00::1]", port: 9330 });
  assert.equal(readHost(""), null);
  assert.equal(readHost(undefined), null);
});

test("without it the network is searched; with it, it isn't", () => {
  const calls = [], roon = { start_discovery: () => calls.push("search"), ws_connect: (o) => { calls.push(`${o.host}:${o.port}`); return { transport: {} }; } };
  findCore(roon, "");
  findCore(roon, "192.168.1.10");
  assert.deepEqual(calls, ["search", "192.168.1.10:9330"]);
});

test("it introduces itself to the Core there, waits for one that isn't on yet, and comes back after a lost connection", async (t) => {
  const first = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await once(first, "listening");
  const { port } = first.address(), said = [];
  await new Promise((done) => first.close(done)); // the Core is off
  const roon = extension();
  roon.init_services({});
  connectTo(roon, `127.0.0.1:${port}`, { again: 30, log: (s) => said.push(s) });
  await new Promise((done) => setTimeout(done, 150));
  assert.equal(said.length, 2, "said once, not at each try");
  assert.match(said[1], /No Roon Core answers at 127\.0\.0\.1/);
  const core = new WebSocketServer({ port, host: "127.0.0.1" });
  t.after(() => { for (const c of core.clients) c.terminate(); core.close(); });
  for (const time of ["once it's on", "again after the connection is lost"]) {
    const [ws] = await once(core, "connection");
    const [data] = await once(ws, "message");
    assert.match(String(data), /REQUEST com\.roonlabs\.registry:1\/info/, time);
    ws.close();
  }
});
