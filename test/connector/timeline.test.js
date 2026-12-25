"use strict";
// The Timeline page's data: what a day or a week of listening was made of, from Roon's history.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { breakdown } = require("../../features/timeline");
const { forget } = require("../../features/listening");
const { historyChanged } = require("../../lib/freshness");

let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);

const pad = (n) => String(n).padStart(2, "0");
const name = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n, h = 12) => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate() - n, h); };
const stamp = (d) => `${name(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const play = (title, s, more = {}) => ({ at: "2026-12-17 09:00", title, artist: "Ida Marsh", album: "Harbour", album_key: "1", played_s: s, ...more });
const brief = (list) => list.map((x) => [x.name || x.title, x.seconds]);

test("time adds up by genre, artist, album and composer, longest first; each genre and person of a track gets all of it", () => {
  const people = (...names) => names.map((n) => ({ name: n, image: n === "Olin" ? "abc" : undefined }));
  const r = breakdown([
    play("Tide", 100, { artists: people("Ida Marsh"), composers: people("Olin", "Mara"), genres: ["Folk", "Ambient"] }),
    play("Light", 60, { artists: people("Ida Marsh", "Olin"), composers: people("Mara"), genres: ["Folk"] }),
    play("Duet", 200, { artist: "Various Artists", album: "Hits", album_key: "2", image: "c0ver", artists: people("Olin"), composers: [], genres: ["Pop", "Pop"] }),
    play("Skipped", 0, { artists: people("Nobody"), genres: ["Noise"] }),
  ]);
  assert.deepEqual([r.seconds, r.tracks, r.about, r.details], [360, 3, false, true]);
  assert.deepEqual(brief(r.genres), [["Pop", 200], ["Folk", 160], ["Ambient", 100]]);
  assert.deepEqual(brief(r.artists), [["Olin", 260], ["Ida Marsh", 160]], "who performs it, not Various Artists");
  assert.deepEqual(brief(r.albums), [["Hits", 200], ["Harbour", 160]]);
  assert.deepEqual(brief(r.composers), [["Mara", 160], ["Olin", 100]]);
  assert.deepEqual(r.albums[0], { key: "2", title: "Hits", artist: "Various Artists", image_src: "/api/dimage/c0ver", seconds: 200 });
  assert.equal(r.artists[0].image_src, "/api/dimage/abc");
});

test("without Roon Web's addition to Deep Roon there are still artists and albums, and it says so", () => {
  srv.albumCache.tl = { v: 2, at: Date.now(), tracks: { t1: { length: "4:00", artist: "Toto" } } };
  const r = breakdown([play("Africa", undefined, { played_pct: 50, artist: "Various Artists", track_key: "t1", album_key: "tl" }), play("Tide", 30)]);
  assert.deepEqual([r.details, r.about, r.seconds], [false, true, 150]);
  assert.deepEqual([r.genres, r.composers], [[], []]);
  assert.equal(brief(r.albums).length, 2);
  assert.ok(r.artists.some((a) => a.name === "Ida Marsh"));
  assert.equal(breakdown([]).details, true, "a day without music isn't a fault");
});

test("/api/timeline: a day, its week, and without a date the last day with music", async (t) => {
  forget();
  t.after(forget);
  const plays = [[2, 23], [3, 0], [3, 12], [40, 12]].map(([n, h], i) => play(`T${i}`, 100 + i, { at: stamp(daysAgo(n, h)), genres: ["Folk"] }));
  stubDeep(srv.deep, { roon_history: (a) => ({ plays: plays.filter((p) => p.at.slice(0, 10) >= a.since && (!a.before || p.at.slice(0, 10) < a.before)).slice(a.offset, a.offset + a.limit) }) });
  const get = async (q = "") => (await api(env.base, `/api/timeline${q}`)).body;
  const last = await get();
  assert.deepEqual([last.date, last.today, last.seconds, last.week], [name(daysAgo(2)), name(daysAgo(0)), 100, false]);
  assert.equal(srv.deep.calls.at(-1).args.details, true);
  assert.equal((await get(`?date=${name(daysAgo(3))}`)).seconds, 203, "from midnight to midnight");
  const old = daysAgo(40), monday = new Date(old.getFullYear(), old.getMonth(), old.getDate() - ((old.getDay() + 6) % 7));
  const week = await get(`?date=${name(old)}&week=1`);
  assert.deepEqual([week.date, week.week, week.tracks], [name(monday), true, 1], "from its Monday");
  assert.equal((await get("?date=2999-01-01")).date, name(daysAgo(0)), "never past today");
  assert.equal((await get("?date=nonsense")).date, last.date);
  // What's over isn't read again when something is played; today is
  srv.deep.calls.length = 0;
  plays.unshift(play("Now", 50, { at: stamp(daysAgo(0, 0)) }));
  historyChanged();
  await get(`?date=${name(old)}&week=1`);
  assert.equal(srv.deep.calls.length, 0);
  assert.equal((await get(`?date=${name(daysAgo(0))}`)).seconds, 50);
});

test("/api/listening?of=: the four weeks a day further back is in, next to these", async (t) => {
  forget();
  t.after(forget);
  const old = daysAgo(60);
  stubDeep(srv.deep, { roon_history: (a) => ({ plays: [play("Old", 70, { at: stamp(old) })].filter((p) => p.at.slice(0, 10) >= a.since && (!a.before || p.at.slice(0, 10) < a.before)).slice(a.offset) }) });
  const now = (await api(env.base, "/api/listening")).body, then = (await api(env.base, `/api/listening?of=${name(old)}`)).body;
  assert.equal(now.seconds, 0);
  assert.equal(then.seconds, 70);
  assert.ok(then.weeks[0].from <= name(old) && then.weeks[3].from < now.weeks[0].from);
  assert.equal(Math.round((new Date(now.weeks[0].from) - new Date(then.weeks[0].from)) / 86400000) % 28, 0, "blocks of four weeks, whichever day is asked for");
  assert.ok(then.weeks.every((w) => w.days.every((s) => s !== null)));
});

test("Deep Roon, with Roon Web's addition, says whose music a play was", () => {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-details-")), "deep-roon-mcp.js");
  fs.copyFileSync(path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js"), copy);
  patchDeepRoon(copy);
  const code = fs.readFileSync(copy, "utf8");
  assert.match(code, /history\(n \?\? 30, offset2 \?\? 0, before, since, details === true\)/);
  assert.match(code, /slice\(0, details \? 500 : 100\)/);
  const from = code.indexOf("function madeBy("), to = code.indexOf("\n}\n", from) + 3;
  const madeBy = new Function("field2", "obj", "items", "strings", "imageKey", `${code.slice(from, to)}\nreturn madeBy;`)(
    (o, k) => o && o[k], (c, v) => v, (c, v) => v || [], (c, v) => v || [], (c, o, k) => o[k]);
  const who = (Name, more) => ({ Name, ...more }), credit = (Type, Role, p) => ({ Type, Role, Performer: p });
  const track = { Album: { Genres: ["Folk"], MainPerformers: { fields: { $items: [who("The Band")] } } }, Credits: [
    credit(3, "Main Artist", who("Ida", { Photo: "p1" })), credit(1, "Composer", who("Olin", { Avatar: "a1" })), credit(1, "Composer Lyricist", who("Mara")),
    credit(1, "Lyricist", who("Words")), credit(1, "Composer", who("Olin")), credit(6, "Producer", who("Desk"))] };
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(madeBy({}, track)), { artists: [{ name: "Ida", image: "p1" }], composers: [{ name: "Olin", image: "a1" }, { name: "Mara" }], genres: ["Folk"] });
  assert.deepEqual(plain(madeBy({}, { Album: track.Album })).artists, [{ name: "The Band" }], "a track without artists of its own has its album's");
});
