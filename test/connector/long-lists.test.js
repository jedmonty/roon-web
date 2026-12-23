"use strict";
// Reading Roon's long lists a few parts at a time (lib/browse.js loadAll), and the names of the
// classical composers being kept (features/browse.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep } = require("../helpers/server");
const { state } = require("../../lib/context");
const { loadAll } = require("../../lib/browse");

let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);

// Roon's side: a list of `total`, answering in no particular order; odd(offset, count): what it does otherwise
async function read(total, count, odd = () => undefined) {
  const real = state.browse, seen = { asked: [], most: 0, now: 0 };
  state.browse = { load: (o, cb) => {
    seen.asked.push(o.offset);
    seen.most = Math.max(seen.most, ++seen.now);
    setTimeout(() => {
      seen.now--;
      const n = odd(o.offset, o.count);
      if (n === "fails") return cb("NetworkError");
      cb(false, { list: { title: "L", count: total }, items: Array.from({ length: Math.max(0, Math.min(n ?? o.count, total - o.offset)) }, (_, k) => o.offset + k) });
    }, (o.offset * 7) % 11);
  } };
  try { seen.items = (await loadAll({ hierarchy: "composers" }, count)).items; } catch (e) { seen.error = e; } finally { state.browse = real; }
  return seen;
}
const upTo = (n) => Array.from({ length: n }, (_, k) => k);

test("a long list is read five parts at a time, and put together in its order", async () => {
  const r = await read(2345, 100000);
  assert.deepEqual(r.items, upTo(2345));
  assert.equal(r.most, 5);
  assert.deepEqual(r.asked.slice().sort((a, b) => a - b), [...upTo(24).map((n) => n * 100), 2345], "each part once, then whether there's more");
  assert.deepEqual((await read(2345, 750)).items, upTo(750), "only as many as asked for");
  assert.equal((await read(180, 100000)).most, 1, "a short one, one after the other");
});

test("a part that comes up short or fails is read again from there, one after the other; one that keeps failing is an error", async () => {
  const once = (what) => { let done = false; return (offset) => { if (offset === 700 && !done) { done = true; return what; } return undefined; }; };
  assert.deepEqual((await read(1500, 100000, once(40))).items, upTo(1500));
  assert.deepEqual((await read(1500, 100000, once("fails"))).items, upTo(1500));
  assert.ok((await read(1500, 100000, (o) => (o === 700 ? "fails" : undefined))).error);
});

test("the classical composers' names are kept, and read again in the background once they're 10 minutes old", async (t) => {
  let rows = [{ name: "Ludwig van Beethoven" }];
  env.browse.tree.composers = { title: "Composers", children: ["Wolfgang Amadeus Mozart", "Ludwig van Beethoven"].map((title) => ({ title, hint: "list", children: [] })) };
  stubDeep(env.deep, { roon_artists: () => ({ total: rows.length, rows }) });
  env.deep.invalidate("");
  const asked = () => env.deep.calls.filter((c) => c.tool === "roon_artists").length;
  const ask = async () => (await (await fetch(env.base + "/api/browse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hierarchy: "composers", session: "k", pop_all: true }) })).json()).items.map((i) => i.title);
  assert.deepEqual(await ask(), ["Ludwig van Beethoven"]);
  await ask();
  const n = asked();
  rows = [...rows, { name: "Wolfgang Amadeus Mozart" }];
  const now = Date.now;
  t.after(() => { Date.now = now; });
  Date.now = () => now() + 11 * 60000;
  assert.deepEqual(await ask(), ["Ludwig van Beethoven"], "not waited for");
  assert.equal(asked(), n + 1);
  assert.deepEqual(await ask(), ["Ludwig van Beethoven", "Wolfgang Amadeus Mozart"]);
  assert.equal(asked(), n + 1);
});
