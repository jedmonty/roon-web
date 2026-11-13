"use strict";
// The connector's one cache (lib/memo.js): shared lookups, freshness per ask,
// failures not kept, least recently used answers make way, expired ones are
// swept out.
const test = require("node:test");
const assert = require("node:assert/strict");
const { Memo } = require("../../lib/memo");

test("askers share one lookup, and an answer is kept while fresh enough", async () => {
  const m = new Memo();
  let calls = 0;
  const fn = async () => ++calls;
  const [a, b] = await Promise.all([m.get("k", 1000, fn), m.get("k", 1000, fn)]);
  assert.deepEqual([a, b, calls], [1, 1, 1]);
  assert.equal(await m.get("k", 1000, fn), 1, "still fresh");
  assert.equal(await m.get("k", 0, fn), 2, "this ask wants a newer one");
});

test("a failed lookup isn't kept; one that throws straight away fails the same way", async () => {
  const m = new Memo();
  await assert.rejects(m.get("bad", 1000, async () => { throw new Error("x"); }));
  assert.equal(m.has("bad"), false);
  await assert.rejects(m.get("worse", 1000, () => { throw new Error("y"); }), /y/);
  assert.equal(await m.get("bad", 1000, async () => "ok"), "ok", "asked again");
});

test("at most `max` answers: the least recently used go first", async () => {
  const m = new Memo({ max: 2 });
  await m.get("a", 1e6, async () => 1);
  await m.get("b", 1e6, async () => 2);
  await m.get("a", 1e6, async () => 0); // used again: now the most recent
  await m.get("c", 1e6, async () => 3);
  assert.deepEqual([m.has("a"), m.has("b"), m.has("c")], [true, false, true]);
});

test("expired answers are swept out, not kept until the cache is full", async () => {
  const m = new Memo({ max: 100, sweepMs: 0 });
  await m.get("old", 1, async () => 1);
  await new Promise((r) => setTimeout(r, 5));
  await m.get("new", 1e6, async () => 2);
  assert.equal(m.has("old"), false);
  assert.equal(m.size, 1);
});

test("invalidate forgets keys by prefix; clear forgets all", async () => {
  const m = new Memo();
  for (const k of ["hist:0", "hist:100", "shelves"]) await m.get(k, 1e6, async () => k);
  m.invalidate("hist:");
  assert.deepEqual([m.has("hist:0"), m.has("hist:100"), m.has("shelves")], [false, false, true]);
  m.clear();
  assert.equal(m.size, 0);
});
