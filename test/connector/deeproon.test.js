"use strict";
// The Deep Roon wrapper: only the tools Roon Web uses may be called, calls go
// one at a time, results are cached, and failures read clearly.
const test = require("node:test");
const assert = require("node:assert/strict");

delete process.env.DEEP_ROON; // enabled
const deep = require("../../deeproon");

// Deep Roon's answers, faked: replies with the tool's JSON as text content.
// (The real exchange with the child process is in deeproon-stdio.test.js.)
function fakeEndpoint(handler) {
  const calls = [];
  deep.rpc = async (method, params) => {
    assert.equal(method, "tools/call");
    calls.push(params);
    const out = await handler(params.name, params.arguments);
    return out instanceof Error
      ? { isError: true, content: [{ type: "text", text: out.message }] }
      : { content: [{ type: "text", text: JSON.stringify(out) }] };
  };
  return { calls, restore: () => { delete deep.rpc; } };
}

test.beforeEach(() => { deep.ready = true; deep.tools = null; deep.cache.clear(); deep.lane.length = 0; deep.lowLane.length = 0; deep.lastForeground = 0; });

test("a tool Roon Web doesn't use is refused before reaching Deep Roon", async () => {
  const ep = fakeEndpoint(() => ({}));
  try {
    for (const tool of ["roon_playlist_create", "roon_playlist_remove_tracks", "roon_playlist_reorder_tracks", "roon_playlist_rename", "roon_library_add", "roon_listen_later_set"]) {
      await assert.rejects(deep.call(tool, {}), /doesn't use deep-roon's/);
    }
    assert.equal(ep.calls.length, 0);
  } finally { ep.restore(); }
});

test("an allowed tool is called with its arguments and its JSON answer comes back", async () => {
  const ep = fakeEndpoint((name, args) => ({ name, args }));
  try {
    assert.deepEqual(await deep.call("roon_dsp", { zone: "Office" }), { name: "roon_dsp", args: { zone: "Office" } });
    assert.deepEqual(ep.calls[0], { name: "roon_dsp", arguments: { zone: "Office" } });
  } finally { ep.restore(); }
});

test("a tool error becomes an error with Deep Roon's message", async () => {
  const ep = fakeEndpoint(() => new Error("No preset \"X\" on Office"));
  try { await assert.rejects(deep.call("roon_dsp_set", { zone: "Office", preset: "X" }), /No preset "X" on Office/); }
  finally { ep.restore(); }
});

test("a read-only Deep Roon (without the tool) says to restart", async () => {
  deep.tools = new Set(["roon_dsp"]);
  await assert.rejects(deep.call("roon_dsp_set", {}), /restart Roon Web/);
  assert.equal(deep.has("roon_dsp"), true);
  assert.equal(deep.has("roon_dsp_set"), false);
  deep.tools = null;
  assert.equal(deep.has("anything"), true, "unknown tool list: don't block");
});

test("not running yet: calls fail with the reason", async () => {
  deep.ready = false;
  deep.lastError = "deep-roon exited (code 1)";
  await assert.rejects(deep.call("roon_dsp", {}), /exited/);
});

test("calls run one at a time, in order", async () => {
  const order = [];
  const ep = fakeEndpoint(async (name, a) => { order.push(`start ${a.n}`); await new Promise((r) => setTimeout(r, a.n === 1 ? 30 : 1)); order.push(`end ${a.n}`); return {}; });
  try {
    await Promise.all([deep.call("roon_dsp", { n: 1 }), deep.call("roon_dsp", { n: 2 })]);
    assert.deepEqual(order, ["start 1", "end 1", "start 2", "end 2"]);
  } finally { ep.restore(); }
});

test("a rescan of the music folders, which takes a while, holds up nothing else", async () => {
  let done;
  const ep = fakeEndpoint((name) => (name === "roon_rescan" ? new Promise((r) => { done = () => r({ folders: [] }); }) : { ok: true }));
  try {
    const scan = deep.call("roon_rescan");
    assert.deepEqual(await deep.call("roon_dsp", {}), { ok: true });
    done();
    assert.deepEqual(await scan, { folders: [] });
  } finally { ep.restore(); }
});

test("a page's calls go ahead of background work, still one at a time", async () => {
  const order = [];
  const ep = fakeEndpoint(async (name, a) => { order.push(a.id); await new Promise((r) => setTimeout(r, 15)); return {}; });
  try {
    // Background work queued first (as when the connector counts plays after starting)…
    const bg = [1, 2, 3].map((i) => deep.callLow("roon_history", { id: `bg${i}` }));
    await new Promise((r) => setTimeout(r, 5)); // bg1 is now running
    // …then a page asks for artist info: three calls in a row
    const page = (async () => {
      for (const s of ["search", "bio", "appearances"]) await deep.call("roon_dsp", { id: s });
    })();
    await Promise.all([...bg, page]);
    // The page waited only for the call already running, then ran straight through.
    assert.deepEqual(order, ["bg1", "search", "bio", "appearances", "bg2", "bg3"]);
  } finally { ep.restore(); }
});

test("a page asking for what a waiting background call will answer moves that call ahead", async () => {
  const order = [];
  const ep = fakeEndpoint(async (name, a) => { order.push(a.id); await new Promise((r) => setTimeout(r, 15)); return { id: a.id }; });
  try {
    const bg = [1, 2, 3].map((i) => deep.cached(`page${i}`, 60000, () => deep.callLow("roon_library", { id: `next${i}` }), { background: true }));
    await new Promise((r) => setTimeout(r, 5)); // next1 is running; next2 and next3 wait
    // Someone scrolls: the page now needs page3 (fetched ahead, not started yet)
    assert.deepEqual(await deep.cached("page3", 60000, () => deep.call("roon_library", { id: "again" })), { id: "next3" });
    await Promise.all(bg);
    assert.deepEqual(order, ["next1", "next3", "next2"], "next3 ran before next2; no second call");
  } finally { ep.restore(); }
});

test("small tools give up sooner than queries over the whole library", () => {
  assert.equal(deep.timeoutFor("roon_dsp"), 30000);
  assert.equal(deep.timeoutFor("roon_waveform"), 30000);
  assert.equal(deep.timeoutFor("roon_history"), 120000);
  assert.equal(deep.timeoutFor("roon_library"), 120000);
});

test("background work still runs when nothing else is waiting", async () => {
  const ep = fakeEndpoint((name, a) => ({ got: a.id }));
  try {
    assert.deepEqual(await deep.callLow("roon_album", { id: "x" }), { got: "x" });
  } finally { ep.restore(); }
});

test("cached() shares one call between askers, expires, and forgets failures", async () => {
  let n = 0;
  const fn = async () => ++n;
  const [a, b] = await Promise.all([deep.cached("k", 1000, fn), deep.cached("k", 1000, fn)]);
  assert.equal(a, 1); assert.equal(b, 1);
  assert.equal(await deep.cached("k", 0, fn), 2, "expired");
  await assert.rejects(deep.cached("bad", 1000, async () => { throw new Error("x"); }));
  await new Promise((r) => setImmediate(r));
  assert.equal(deep.cache.has("bad"), false);
  deep.invalidate("k");
  assert.equal(deep.cache.has("k"), false);
});
