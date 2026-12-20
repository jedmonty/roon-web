"use strict";
// How the connector reaches Deep Roon: as its own child process, over the
// child's stdin and stdout, never over a network port (where any program on
// the machine, or a web page in a browser on it, could call every Deep Roon
// tool without a password). A stand-in child (test/helpers/fake-deep-roon.js)
// speaks the protocol the way the real one does.
const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("net");
const path = require("path");

delete process.env.DEEP_ROON; // enabled
process.env.DEEP_ROON_HTTP = "127.0.0.1:3199"; // set for the machine: must not reach the child
const deep = require("../../deeproon");

const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  while (!fn()) { if (Date.now() > end) throw new Error(`Timed out waiting for: ${fn}`); await new Promise((r) => setTimeout(r, 5)); }
};
const quiet = (fn) => async (...a) => {
  const { log, warn } = console;
  console.log = console.warn = () => {};
  try { return await fn(...a); } finally { console.log = log; console.warn = warn; }
};

test.before(quiet(async () => {
  deep.script = path.join(__dirname, "..", "helpers", "fake-deep-roon.js");
  deep.restartMs = 20;
  deep.start();
  await until(() => deep.ready && deep.tools);
}));
test.after(() => deep.stop());

test("Deep Roon starts as a child process, is greeted, and its tools are listed", () => {
  assert.ok(deep.child && deep.child.pid);
  assert.equal(deep.has("roon_dsp_set"), true);
  assert.equal(deep.has("roon_tracks"), false, "this stand-in doesn't offer it");
  assert.equal(deep.coreAddress, "10.1.2.3", "the Core's address is read from its log");
});

test("it is given no network port, whatever this machine's settings say", async () => {
  const r = await deep.call("roon_dsp", { zone: "Office" });
  assert.deepEqual(r, { tool: "roon_dsp", args: { zone: "Office" }, http: null, read_only: "off" });
  // …and nothing is listening where it used to (or where DEEP_ROON_HTTP points)
  for (const port of [3199]) {
    const open = await new Promise((resolve) => {
      const s = net.connect(port, "127.0.0.1");
      s.on("connect", () => { s.destroy(); resolve(true); });
      s.on("error", () => resolve(false));
    });
    assert.equal(open, false, `port ${port}`);
  }
});

test("only the tools Roon Web uses reach it, even though it offers more", async () => {
  assert.equal(deep.has("roon_library_add"), true, "Deep Roon offers it (read-only mode is off)…");
  await assert.rejects(deep.call("roon_library_add", { key: "x" }), /doesn't use deep-roon's roon_library_add/);
});

test("a tool error comes back as an error with Deep Roon's message", async () => {
  await assert.rejects(deep.call("roon_dsp_set", { fail: 'No preset "X" on Office' }), /No preset "X" on Office/);
});

test("a very long answer (megabytes on one line, in many pieces) arrives whole", async () => {
  const r = await deep.call("roon_bio", { big: 3000 });
  assert.equal(r.text.length, 3000 * 512);
  assert.ok([...r.text.slice(0, 1000)].every((ch) => ch === "é"), "characters split between pieces are put back together");
});

test("calls still go one at a time, and answers match their calls", async () => {
  const all = await Promise.all([1, 2, 3, 4, 5].map((n) => deep.call("roon_dsp", { n })));
  assert.deepEqual(all.map((r) => r.args.n), [1, 2, 3, 4, 5]);
});

test("a call that gets no answer is given up on, and the next one works", quiet(async () => {
  const real = deep.rpc;
  deep.rpc = (method, params) => real.call(deep, method, params, 80); // 80 ms instead of 30 s
  try {
    await assert.rejects(deep.call("roon_review", { hang: true }), /didn't answer within/);
    assert.equal(deep.pending.size, 0, "nothing left waiting");
    assert.deepEqual((await deep.call("roon_dsp", { after: true })).args, { after: true });
  } finally { delete deep.rpc; }
}));

test("if Deep Roon stops, calls waiting on it fail with the reason, and it is started again", quiet(async () => {
  const before = deep.child.pid;
  await assert.rejects(deep.call("roon_bio", { crash: true }), /deep-roon-mcp exited \(code 3\)/);
  assert.equal(deep.ready, false);
  await assert.rejects(deep.call("roon_dsp", {}), /exited/, "while it's down, calls say why");
  await until(() => deep.ready && deep.child && deep.child.pid !== before);
  assert.deepEqual((await deep.call("roon_dsp", { back: true })).args, { back: true });
}));

test("when it won't say which tools it has, calls are tried anyway", quiet(async () => {
  const { tools } = deep;
  try {
    deep.rpc = async () => ({ tools: [] });
    await deep.loadTools(3);
    assert.equal(deep.toolsError, "tools/list gave no tools");
    assert.equal(deep.has("roon_tracks"), true, "unknown isn't no");
    deep.rpc = async () => { throw new Error("busy"); };
    await deep.loadTools(3);
    assert.equal(deep.toolsError, "tools/list failed: busy");
  } finally { delete deep.rpc; }
  await deep.loadTools();
  assert.equal(deep.toolsError, null);
  assert.deepEqual([...deep.tools], [...tools]);
}));

test("what it asks of Roon Web is answered: a ping, and nothing else", () => {
  const sent = [], { write, child } = deep;
  deep.write = (m) => sent.push(m);
  try {
    deep.onMessage(child, '{"jsonrpc":"2.0","id":7,"method":"ping"}');
    deep.onMessage(child, '{"jsonrpc":"2.0","id":8,"method":"sampling/createMessage"}');
    deep.onMessage(child, '{"jsonrpc":"2.0","method":"notifications/message"}');
    deep.onMessage(child, "null");
    deep.onMessage(child, '{"id":99999,"result":{}}'); // an answer nobody waits for any more
    deep.onMessage({}, '{"id":9,"method":"ping"}');    // from one that has been replaced
  } finally { delete deep.write; }
  assert.equal(deep.write, write);
  assert.deepEqual(sent, [{ jsonrpc: "2.0", id: 7, result: {} }, { jsonrpc: "2.0", id: 8, error: { code: -32601, message: "Method not found" } }]);
});

test("a Deep Roon left running on the old port by an earlier version is pointed out", async () => {
  const realFetch = globalThis.fetch;
  const warned = [];
  const { warn } = console;
  console.warn = (m) => warned.push(String(m));
  try {
    globalThis.fetch = async () => { throw new Error("connect ECONNREFUSED"); };
    assert.equal(await deep.checkForOldInstance(), false, "nothing there: nothing said");
    assert.deepEqual(warned, []);
    let asked = null;
    globalThis.fetch = async (url) => { asked = url; return { json: async () => ({ result: { content: [{ type: "text", text: JSON.stringify({ deep_roon_mcp: "0.5.8" }) }] } }) }; };
    assert.equal(await deep.checkForOldInstance(), true);
    assert.match(asked, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
    assert.match(warned[0], /older Deep Roon is still running on port \d+/);
    globalThis.fetch = async () => ({ json: async () => ({ hello: "some other program" }) });
    assert.equal(await deep.checkForOldInstance(), false, "another program on that port isn't Deep Roon");
  } finally { globalThis.fetch = realFetch; console.warn = warn; }
});

test("stopping the connector stops Deep Roon and doesn't start it again", quiet(async () => {
  const child = deep.child;
  const exited = new Promise((r) => child.on("exit", r));
  deep.stop();
  await exited;
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(deep.child, null);
  assert.equal(deep.ready, false);
}));
