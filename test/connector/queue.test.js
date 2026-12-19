"use strict";
// Taking a track out of the queue and moving it: the right row is found in
// Deep Roon's own list of the queue, or nothing is changed.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { EDIT } = require("../../features/queue");

const zones = [{ zone_id: "z1", display_name: "Office", state: "playing", settings: {}, outputs: [] }];
const ours = (titles) => titles.map((t, i) => ({ queue_item_id: 11 + i, two_line: { line1: t, line2: "X" } }));
const theirs = (titles) => titles.map((title, i) => ({ n: i + 1, item: `oid-${title}-${i}`, title }));
let env;
const setup = (mine, deepRows) => {
  srv.state.queues.set("z1", { items: ours(mine), ready: true, sub: null });
  const rows = typeof deepRows === "function" ? deepRows : () => deepRows;
  stubDeep(srv.deep, { roon_queue: () => ({ rows: theirs(rows()) }), roon_queue_remove: () => ({ ok: true }), roon_queue_move: () => ({ ok: true }) });
};
const post = (p, body) => api(env.base, `/api/queue/${p}`, { zone_id: "z1", ...body });
const edits = () => srv.deep.calls.filter((c) => c.tool !== "roon_queue");

test.before(async () => { env = await startServer({ zones }); EDIT.waitMs = 5; });
test.after(stopServer);

test("remove: takes out the row by Deep Roon's own id", async () => {
  setup(["A", "B", "C", "D"], ["A", "B", "C", "D"]);
  assert.equal((await post("remove", { queue_item_id: 13 })).status, 200);
  assert.deepEqual(edits(), [{ tool: "roon_queue_remove", args: { zone: "Office", ns: [3], items: ["oid-C-2"] } }]);
});

test("move: before or after another track", async () => {
  setup(["A", "B", "C", "D"], ["A", "B", "C", "D"]);
  assert.equal((await post("move", { queue_item_id: 14, before_id: 12 })).status, 200);
  assert.equal((await post("move", { queue_item_id: 12, after_id: 14 })).status, 200);
  assert.deepEqual(edits().map((c) => c.args), [
    { zone: "Office", n: 4, to: 2, where: "before", item: "oid-D-3", to_item: "oid-B-1" },
    { zone: "Office", n: 2, to: 4, where: "after", item: "oid-B-1", to_item: "oid-D-3" },
  ]);
});

test("the same track queued twice: its neighbours say which one is meant, also when a track has just ended", async () => {
  // Ours is still at A; Deep Roon has moved on to B
  setup(["A", "B", "X", "C", "X", "D"], ["B", "X", "C", "X", "D"]);
  assert.equal((await post("remove", { queue_item_id: 15 })).status, 200);
  assert.deepEqual(edits()[0].args.items, ["oid-X-3"]);
});

test("titles that differ only in quotes, or where Roon adds the work, still match", async () => {
  setup(["A", "Don’t Stop", "Symphony No. 5: I. Allegro"], ["A", "Don't Stop", "I. Allegro"]);
  assert.equal((await post("remove", { queue_item_id: 12 })).status, 200);
  assert.equal((await post("remove", { queue_item_id: 13 })).status, 200);
  assert.deepEqual(edits().map((c) => c.args.items[0]), ["oid-Don't Stop-1", "oid-I. Allegro-2"]);
});

test("a queue that doesn't agree is asked again, then left alone", async () => {
  let asked = 0;
  setup(["A", "B", "C"], () => (++asked < 2 ? ["P", "Q", "R"] : ["A", "B", "C"]));
  assert.equal((await post("remove", { queue_item_id: 12 })).status, 200, "right the second time");
  setup(["A", "B", "C"], ["P", "Q", "R"]);
  const r = await post("remove", { queue_item_id: 12 });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /changed in Roon/);
  assert.equal((await post("remove", { queue_item_id: 99 })).status, 409, "a track that has gone");
  assert.deepEqual(edits(), []);
});

test("the playing track, odd requests, rows past 200 and a missing Deep Roon are refused", async () => {
  setup(["A", "B"], ["A", "B"]);
  assert.equal((await post("remove", { queue_item_id: 11 })).status, 400, "playing");
  assert.equal((await post("move", { queue_item_id: 12, before_id: 11 })).status, 400, "before the playing track");
  assert.equal((await post("move", { queue_item_id: 12, before_id: 12 })).status, 400);
  assert.equal((await post("move", { queue_item_id: 12 })).status, 400, "no place given");
  assert.equal((await post("remove", { queue_item_id: "12" })).status, 400);
  assert.equal((await post("remove", { zone_id: "nope", queue_item_id: 12 })).status, 404);
  const many = Array.from({ length: 250 }, (_, i) => `T${i}`);
  setup(many, many.slice(0, 200));
  assert.equal((await post("remove", { queue_item_id: 11 + 220 })).status, 400);
  assert.equal((await post("remove", { queue_item_id: 11 + 199 })).status, 200);
  assert.equal(edits().length, 1);
  srv.deep.ready = false;
  assert.equal((await post("remove", { queue_item_id: 12 })).status, 503);
});

test("Deep Roon still has the queue tools Roon Web calls, and they're on its list", () => {
  const fs = require("fs"), path = require("path");
  const script = fs.readFileSync(path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js"), "utf8");
  const ours = fs.readFileSync(path.join(__dirname, "../../deeproon.js"), "utf8");
  for (const t of ["roon_queue", "roon_queue_remove", "roon_queue_move"]) {
    assert.ok(script.includes(`reg("${t}"`), t);
    assert.ok(ours.includes(`"${t}"`), t);
  }
  assert.match(script, /to_item: external_exports/);
});
