"use strict";
// "Played earlier" in the queue panel: the queue before the playing track comes
// from Deep Roon, and what was skipped from Roon Web's own log of plays.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { heardOf, EARLIER } = require("../../features/queue-earlier");
const { history } = require("../../features/history");

const playing = (title) => ({ length: 200, seek_position: 3, three_line: { line1: title, line2: "X", line3: "Y" } });
const zones = [{ zone_id: "z1", display_name: "Office", state: "playing", settings: {}, outputs: [], now_playing: playing("D") }];
let env;
test.before(async () => { env = await startServer({ zones }); EARLIER.waitMs = 5; });
test.after(stopServer);

/* ---------- what was skipped ---------- */

// Plays as "A:100 B:30", oldest first (easier to read); ! marks one that others may have been missed before.
const log = (text) => text.split(" ").filter(Boolean).map((p) => {
  const [, title, percent, gap] = /^(.+?):(\d+)(!?)$/.exec(p);
  return { title, percent: Number(percent), missed: !!gap };
}).reverse();
const heard = (queue, plays) => heardOf(queue.split(" "), log(plays));

test("tracks passed over count as not heard, and a track left partway says how far it got", () => {
  assert.deepEqual(heard("A B C D E", "A:100 B:35 E:1"), [100, 35, 0, 0]);
});

test("going back: a track played again keeps the most that was heard, and one first skipped then played counts as played", () => {
  assert.deepEqual(heard("A B C D", "A:100 B:20 C:60 B:95 C:99 D:5"), [100, 95, 99]);
  assert.deepEqual(heard("A B C D E", "A:100 D:40 C:98 D:97 E:1"), [100, 0, 98, 97]);
});

test("nothing is called skipped where the log can't know: before the queue's first logged play, and where plays went unseen", () => {
  assert.deepEqual(heard("A B C D", "C:100 D:5"), [null, null, 100], "the queue is older than the log");
  assert.deepEqual(heard("A B C D E", "A:100 D:100! E:5"), [100, null, null, 100], "the connector was off for a while");
  assert.deepEqual(heardOf(["A", "B", "C"], [{ title: "C", percent: 1 }, { title: "A", percent: 100 }]), [100, null], "logged before gaps were noted");
  assert.deepEqual(heard("A B C", ""), [null, null]);
});

test("plays from before this queue don't count, however often the same tracks were played then", () => {
  assert.deepEqual(heard("A B C D", "B:100 C:100 Z:100 A:100 D:5"), [100, 0, 0]);
});

test("the same track twice in the queue: each play goes to the nearest one", () => {
  assert.deepEqual(heard("A X B X C", "A:100 B:100 X:50 C:1"), [100, 0, 100, 50]);
  assert.deepEqual(heard("Home Homecoming C", "Home:100 C:1"), [100, 0], "a title inside another isn't the same track when the exact one is there");
});

test("a play whose length isn't known counts as played; one Roon has no title for is left alone", () => {
  assert.deepEqual(heardOf(["A", null, "C"], [{ title: "C", percent: 2, missed: false }, { title: "A", percent: null, missed: false }]), [100, 0]);
});

/* ---------- the connector's answer ---------- */

const row = (title, over = {}) => ({ title, artist: "X", album: "Y", length: "3:20", key: `k${title}`, image: `i${title}`, ...over });
const ask = (zone = "z1") => api(env.base, `/api/queue/earlier?zone_id=${zone}`);
const plays = (...list) => { history.entries = list.map(([title, played, zone_id = "z1", missed = false]) => ({ zone_id, title, played, length: 200, missed })); };

test("lists the tracks before the playing one, oldest first, with what was heard of each in this zone", async () => {
  stubDeep(srv.deep, { roon_queue: () => ({ zone: "Office", earlier_total: 240, earlier: [row("A"), row("B", { image: "../x" }), row(null, { key: undefined, artist: "" })], now: row("D") }) });
  plays(["D", 3], ["B", 200, "z2"], ["A", 70]);
  const r = await ask();
  assert.equal(r.status, 200);
  assert.deepEqual(srv.deep.calls, [{ tool: "roon_queue", args: { zone: "Office", earlier: 100 } }]);
  assert.equal(r.body.available, true);
  assert.equal(r.body.total, 240);
  assert.deepEqual(r.body.items, [
    { title: "A", artist: "X", album: "Y", length: "3:20", track_key: "kA", image_src: "/api/dimage/iA", heard: 35 },
    { title: "B", artist: "X", album: "Y", length: "3:20", track_key: "kB", image_src: null, heard: 0 },
    { title: "Unknown track", artist: "", album: "Y", length: "3:20", track_key: null, image_src: "/api/dimage/inull", heard: 0 },
  ]);
});

test("asked just as a track starts, it waits for Deep Roon to catch up, but not for ever", async () => {
  let asked = 0;
  const answer = (now, ...earlier) => ({ earlier_total: earlier.length, earlier: earlier.map((t) => row(t)), now: row(now) });
  stubDeep(srv.deep, { roon_queue: () => (++asked < 3 ? answer("C", "B") : answer("D", "B", "C")) });
  plays();
  assert.deepEqual((await ask()).body.items.map((t) => t.title), ["B", "C"]);
  assert.equal(asked, 3);
  stubDeep(srv.deep, { roon_queue: () => answer("Q", "P") });
  assert.deepEqual((await ask()).body.items.map((t) => t.title), ["P"]);
  assert.equal(srv.deep.calls.length, EARLIER.tries);
});

test("a queue that has played out has no playing track, and its tracks are still listed", async () => {
  stubDeep(srv.deep, { roon_queue: () => ({ earlier_total: 1, earlier: [row("A")], now: null }) });
  plays(["A", 200]);
  assert.deepEqual((await ask()).body.items.map((t) => [t.title, t.heard]), [["A", 100]]);
});

test("without Deep Roon, or with one the addition doesn't fit, there is nothing to show; an unknown zone is refused", async () => {
  stubDeep(srv.deep, { roon_queue: () => ({ zone: "Office", left: 2, rows: [row("D"), row("E")] }) });
  assert.deepEqual((await ask()).body, { available: false });
  srv.deep.ready = false;
  assert.deepEqual((await ask()).body, { available: false });
  assert.equal((await ask("nope")).status, 404);
});

/* ---------- Roon Web's addition to Deep Roon ---------- */

// The function it adds, cut from a patched copy and run on a made-up queue.
function addition() {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-earlier-")), "deep-roon-mcp.js");
  fs.copyFileSync(path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js"), copy);
  patchDeepRoon(copy);
  const code = fs.readFileSync(copy, "utf8");
  const from = code.indexOf("async function queueEarlier("), to = code.indexOf('__name(queueEarlier, "queueEarlier");');
  assert.ok(from > 0 && to > from, "the addition is there");
  assert.match(code, /earlier \? queueEarlier\(zn, earlier\) : queue2\(zn, limit3 \?\? 50\)/, "and the tool uses it only when asked");
  return (titles, at) => {
    const body = `${code.slice(from, to)}\nreturn queueEarlier;`;
    const queue = { oid: "q", CurrentItemIndex: at };
    return new Function("withCore", "queueOf", "queueItems", "field2", "queueRow", "wait", body)(
      (work) => work({ graph: { getObject: () => queue } }),
      () => ({ z: { name: "Office" }, q: queue }),
      async () => titles.map((_, i) => i),
      (o, name) => o[name],
      (c, i) => ({ title: titles[i] }),
      async () => {});
  };
}

test("Deep Roon, with the addition, gives the tracks before the playing one", async () => {
  const make = addition();
  const names = (r) => [r.earlier.map((t) => t.title), r.now && r.now.title, r.earlier_total];
  const q = ["A", "B", "C", "D", "E"];
  assert.deepEqual(names(await make(q, 3)("Office", 100)), [["A", "B", "C"], "D", 3]);
  assert.deepEqual(names(await make(q, 3)("Office", 2)), [["B", "C"], "D", 3], "no more than asked for");
  assert.deepEqual(names(await make(q, 0)("Office", 100)), [[], "A", 0]);
  assert.deepEqual(names(await make(q, -1)("Office", 100)), [[], "A", 0], "nothing started yet");
  assert.deepEqual(names(await make(q, 5)("Office", 100)), [q, null, 5], "played out");
  assert.deepEqual(names(await make([], 0)("Office", 100)), [[], null, 0]);
});
