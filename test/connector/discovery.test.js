"use strict";
// Finding the Core by itself (node-roon-api-master/lib.js), with a stand-in for the network's answers
const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter, once } = require("node:events");
const { WebSocketServer } = require("ws");

const network = new EventEmitter();
network.start = (ready) => ready();
network.query = network.stop = () => {};
const sood = require.resolve("../../node-roon-api-master/sood.js");
require.cache[sood] = { id: sood, filename: sood, loaded: true, exports: () => network };
const RoonApi = require("node-roon-api");

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test("a Core that's found but can't be connected to yet is tried again when it's next heard; one that's connected isn't", async (t) => {
  const off = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await once(off, "listening");
  const { port } = off.address();
  await new Promise((done) => off.close(done)); // the Core answers the search, but isn't ready
  const roon = new RoonApi({
    extension_id: "test.discovery", display_name: "Test", display_version: "1", publisher: "test", email: "n/a", log_level: "none",
    get_persisted_state: () => ({}), set_persisted_state() {}, core_paired() {}, core_unpaired() {},
  });
  roon.init_services({});
  roon.start_discovery();
  const heard = () => network.emit("message", { from: { ip: "127.0.0.1" }, props: { service_id: "00720724-5143-4a9b-abac-0e50cba674bb", unique_id: "core-1", http_port: port } });
  heard();
  await wait(100);

  let connections = 0;
  const core = new WebSocketServer({ port, host: "127.0.0.1" });
  t.after(() => { roon.stop_discovery(); for (const c of core.clients) c.terminate(); core.close(); });
  core.on("connection", () => { connections++; });
  await once(core, "listening");
  heard();
  await wait(100);
  assert.equal(connections, 1, "tried again");
  heard();
  await wait(100);
  assert.equal(connections, 1, "but not connected twice");
  for (const c of core.clients) c.close();
  await wait(100);
  heard();
  await wait(100);
  assert.equal(connections, 2, "and again after a lost connection");
});
