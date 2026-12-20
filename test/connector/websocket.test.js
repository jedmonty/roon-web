"use strict";
// The live connection: queues go only to the tabs watching that zone and are
// released when nobody is; only the connector's own page may connect.
const test = require("node:test");
const assert = require("node:assert/strict");
const WebSocket = require("ws");
const { startServer, stopServer, api, srv } = require("../helpers/server");
const { dropQueue } = require("../../lib/live");

const SITE = "https://other-site.example.net";
const zone = (id) => ({ zone_id: id, display_name: id, state: "playing", outputs: [] });
const q = (n) => Array.from({ length: n }, (_, i) => ({ queue_item_id: i + 1, one_line: { line1: `Song ${i + 1}` } }));
let env;
const open = new Set(); // every tab, so a failing test still closes them (else the file hangs)
test.before(async () => {
  env = await startServer({ zones: [zone("z1"), zone("z2")] });
  env.transport.queues = { z1: q(3), z2: q(5) };
  srv.QUEUE.releaseMs = 40;
});
test.afterEach(async () => {
  for (const t of open) t.ws.terminate();
  open.clear();
  await until(() => srv.state.queues.size === 0, 2000); // let releases from this test finish
});
test.after(stopServer);

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${fn}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}
// A tab's live connection, collecting "queue" messages.
async function tab(headers = {}) {
  const ws = new WebSocket(env.base.replace("http", "ws") + "/ws", { headers });
  const t = { ws, queues: [], ask: (zone_id) => ws.send(JSON.stringify({ type: "queue", zone_id })) };
  ws.on("message", (m) => { const j = JSON.parse(m); if (j.type === "queue") t.queues.push(`${j.zone_id}:${j.items.length}`); });
  ws.closed = new Promise((r) => ws.on("close", (code) => r(code)));
  open.add(t);
  await new Promise((r) => ws.on("open", r));
  return t;
}
const calls = (name, since = 0) => env.transport.calls.slice(since).filter((c) => c.name === name).map((c) => c.args[0]);

test("a queue goes only to the tab that asked, and to tabs watching that zone", async () => {
  const a = await tab(), b = await tab();
  const since = env.transport.calls.length;
  a.ask("z1");
  await until(() => a.queues.length === 1);
  assert.deepEqual(a.queues, ["z1:3"]);
  b.ask("z1");
  await until(() => b.queues.length === 1);
  assert.deepEqual(b.queues, ["z1:3"], "a second tab gets the queue already known…");
  assert.deepEqual(a.queues, ["z1:3"], "…without the first being sent it again");
  assert.deepEqual(calls("subscribe_queue", since), ["z1"], "one subscription per zone");
  // Roon changes the queue: every tab watching it hears
  env.transport.queueSubs.findLast((s) => s.zone_id === "z1").cb("Changed", { changes: [{ operation: "remove", index: 0, count: 1 }] });
  await until(() => a.queues.length === 2 && b.queues.length === 2);
  assert.deepEqual([a.queues[1], b.queues[1]], ["z1:2", "z1:2"]);
});

test("songs added in the middle of a queue arrive in their places; a zone Roon removes gives its queue up", async () => {
  const a = await tab();
  a.ask("z1");
  await until(() => a.queues.length === 1);
  const sub = env.transport.queueSubs.findLast((s) => s.zone_id === "z1");
  const [first, ...rest] = srv.state.queues.get("z1").items.map((i) => i.queue_item_id);
  sub.cb("Changed", { changes: [{ operation: "insert", index: 1, items: [{ queue_item_id: 99 }] }, { operation: "insert", index: 0 }] });
  await until(() => a.queues.length === 2);
  assert.deepEqual(srv.state.queues.get("z1").items.map((i) => i.queue_item_id), [first, 99, ...rest]);
  sub.cb("Unsubscribed", {});
  dropQueue("z1");
  dropQueue("z1"); // twice is harmless
  assert.equal(srv.state.queues.has("z1"), false);
  assert.equal(sub.live, false);
  assert.equal(a.queues.length, 2, "nothing else was sent");
});

test("a message far larger than a tab ever sends ends that connection, and only that one", async () => {
  const a = await tab(), b = await tab();
  a.ws.send("x".repeat(20000));
  assert.equal(await a.ws.closed, 1009);
  b.ask("z1");
  await until(() => b.queues.length === 1);
});

test("a tab that didn't ask for a queue isn't sent one", async () => {
  const a = await tab(), quiet = await tab();
  a.ask("z2");
  await until(() => a.queues.length === 1);
  env.transport.queueSubs.findLast((s) => s.zone_id === "z2").cb("Changed", { changes: [] });
  await until(() => a.queues.length === 2);
  assert.deepEqual(quiet.queues, []);
});

test("a queue nobody watches any more is released (switching zone, closing the tab)", async () => {
  const since = env.transport.calls.length;
  const a = await tab();
  a.ask("z2");
  await until(() => a.queues.length === 1);
  a.ask("z1"); // switched zone: nobody watches z2 now
  await until(() => calls("unsubscribe_queue", since).length === 1);
  assert.deepEqual(calls("unsubscribe_queue", since), ["z2"]);
  a.ws.close();
  await until(() => calls("unsubscribe_queue", since).length === 2);
  assert.deepEqual(calls("unsubscribe_queue", since), ["z2", "z1"], "closing the last tab watching z1 releases it");
});

test("a queue that's watched again before the release keeps its subscription", async () => {
  const srvQueue = srv.QUEUE.releaseMs;
  srv.QUEUE.releaseMs = 300;
  try {
    const since = env.transport.calls.length;
    const a = await tab();
    a.ask("z2");
    await until(() => a.queues.length === 1);
    a.ws.close();
    await a.ws.closed;
    const b = await tab();
    b.ask("z2");
    await until(() => b.queues.length === 1);
    await new Promise((r) => setTimeout(r, 400)); // past the release time
    assert.deepEqual(calls("subscribe_queue", since), ["z2"], "not subscribed again");
    assert.deepEqual(calls("unsubscribe_queue", since), [], "not released while b watches");
  } finally { srv.QUEUE.releaseMs = srvQueue; }
});

test("only the connector's own page may connect: not another site, a name it doesn't know (DNS rebinding), or the internet", async () => {
  const port = new URL(env.base).port;
  for (const headers of [
    { Origin: SITE },
    { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` },
    { "X-Forwarded-For": "203.0.113.7" },
  ]) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    const status = await new Promise((r) => { ws.on("unexpected-response", (req, res) => { r(res.statusCode); req.destroy(); }); ws.on("open", () => r("opened")); ws.on("error", () => {}); });
    ws.terminate();
    assert.equal(status, 403, JSON.stringify(headers));
  }
  const own = await tab({ Origin: env.base });
  assert.equal(own.ws.readyState, WebSocket.OPEN);
});

test("nothing a connection sends can stop the connector", async () => {
  const errors = [];
  const onError = (e) => errors.push(e);
  process.on("uncaughtException", onError);
  try {
    // The connector's own page: odd messages are ignored and the connection carries on.
    const own = await tab();
    for (const bad of ["null", "7", '"text"', "[]", "not json", '{"type":"queue","zone_id":{"x":1}}', '{"type":"queue","zone_id":["z1"]}']) own.ws.send(bad);
    own.ask("z1");
    await until(() => own.queues.length === 1);
    assert.match(own.queues[0], /^z1:\d+$/, "its real request is still answered");
    // A frame that breaks the WebSocket protocol (a reserved opcode), sent raw.
    const net = require("net");
    const { port } = new URL(env.base);
    const sock = net.connect(Number(port), "127.0.0.1");
    await new Promise((r) => sock.on("connect", r));
    sock.write(`GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    await new Promise((r) => sock.once("data", r));
    sock.write(Buffer.from([0x83, 0x80, 0, 0, 0, 0])); // opcode 3 doesn't exist
    await new Promise((r) => { sock.on("close", r); sock.on("error", r); setTimeout(r, 500); });
    sock.destroy();
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(errors, [], "nothing was thrown");
    assert.equal((await api(env.base, "/api/status")).status, 200, "still answering");
  } finally { process.off("uncaughtException", onError); }
});
