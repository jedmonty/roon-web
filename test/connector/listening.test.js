"use strict";
// Home's Recent listening: the time listened on each day of this week and the three before, from Roon's history.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { weeksOf, forget } = require("../../features/listening");
const { historyChanged } = require("../../lib/freshness");

let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);

const FRIDAY = new Date(2026, 11, 25, 15, 0);
const play = (y, m, d, h, heard, more = {}) => ({ at: new Date(y, m - 1, d, h).getTime(), heard, ...more });

test("four weeks from Monday to Sunday, this one last; a day still to come is told from one without music", () => {
  const r = weeksOf([play(2026, 11, 30, 0, 60), play(2026, 12, 24, 23, 3000), play(2026, 12, 24, 9, 600.4), play(2026, 12, 20, 12, 120)], FRIDAY);
  assert.deepEqual(r.weeks.map((w) => [w.from, w.seconds]), [["2026-11-30", 60], ["2026-12-07", 0], ["2026-12-14", 120], ["2026-12-21", 3600]]);
  assert.deepEqual(r.weeks[2].days, [0, 0, 0, 0, 0, 0, 120], "Sunday ends a week");
  assert.deepEqual(r.weeks[3].days, [0, 0, 0, 3600, 0, null, null]);
  assert.deepEqual([r.seconds, r.about], [3780, false]);
  assert.equal(weeksOf([], new Date(2026, 11, 27, 9)).weeks[3].from, "2026-12-21", "on a Sunday the week is still the same");
});

test("without the seconds, they're worked out from the percentage and the track's length", () => {
  srv.albumCache.la = { v: 2, at: Date.now(), tracks: { lt: { length: "4:00" } } };
  const r = weeksOf([play(2026, 12, 24, 9, undefined, { pct: 50, track_key: "lt", album_key: "la" }), play(2026, 12, 24, 9, 30)], FRIDAY);
  assert.deepEqual([r.seconds, r.about], [150, true]);
});

test("/api/listening: reads four weeks once, then only what's new; nothing is counted twice", async (t) => {
  forget();
  const pad = (n) => String(n).padStart(2, "0"), stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const now = new Date(), old = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 8, 12), long = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 40, 12);
  const plays = [{ at: stamp(now), played_s: 100 }, { at: stamp(old), played_s: 1000 }, { at: stamp(long), played_s: 9999 }];
  stubDeep(srv.deep, { roon_history: (a) => ({ plays: plays.filter((p) => p.at.slice(0, 10) >= a.since).slice(a.offset, a.offset + a.limit) }) });
  t.after(forget);
  const get = async () => (await api(env.base, "/api/listening")).body;
  assert.equal((await get()).seconds, 1100, "not what's from before");
  srv.deep.calls.length = 0;
  await get();
  assert.equal(srv.deep.calls.length, 0, "kept for a minute");
  plays.unshift({ at: stamp(now), played_s: 50 });
  historyChanged();
  assert.equal((await get()).seconds, 1150, "until something is played");
  assert.ok(srv.deep.calls[0].args.since > stamp(old).slice(0, 10), "only the last days are read again");
});

test("Deep Roon, with Roon Web's addition, passes on the seconds of a play", () => {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-seconds-")), "deep-roon-mcp.js");
  fs.copyFileSync(path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js"), copy);
  patchDeepRoon(copy);
  const code = fs.readFileSync(copy, "utf8");
  assert.match(code, /played_s: e\.secondsPlayed \?\? void 0/);
  const from = code.indexOf("function assembleEvent("), to = code.indexOf("\n}\n", from) + 3;
  const make = new Function("field", "refOf", "dotnetTicksToIso", `${code.slice(from, to)}\nreturn assembleEvent;`)((o, name) => o && o[name.slice(2)], (r) => r, () => "2026-12-24T09:00:00Z");
  const things = { t: { Title: "Tide", Album: "a", LengthSeconds: 200 }, a: { Title: "Harbour", PerformedBy: "Olin" } };
  const event = (seconds) => make({ graph: { getObject: (id) => things[id] } }, { Time: 1n, Track: "t", SecondsPlayed: seconds });
  assert.deepEqual([event(50).secondsPlayed, event(50).completionPct], [50, 25]);
  assert.equal(event(undefined).secondsPlayed, undefined);
});
