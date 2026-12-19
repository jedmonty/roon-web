"use strict";
// Lyrics from LRCLIB: what it's asked, which answer fits, and being a considerate
// guest. Canned answers stand in for it, with lines made up for these tests.
const test = require("node:test");
const assert = require("node:assert/strict");
const { findLyrics, timedLines, plainTitle, Busy } = require("../../lib/lyrics");
const { startServer, stopServer, api } = require("../helpers/server");

const SYNCED = "[ar: The Testers]\n[00:05.50] First made-up line\n[00:10] Second made-up line\n[00:12.345]\n[00:20.00][00:40.00] Made-up chorus";
const PLAIN = "First made-up line\nSecond made-up line\n\nMade-up chorus";
const song = (over = {}) => ({ id: 1, trackName: "Small Hours", artistName: "The Testers", albumName: "Night", duration: 200, instrumental: false, plainLyrics: PLAIN, syncedLyrics: SYNCED, ...over });
const reply = (body, status = 200, headers = {}) => new Response(body === undefined ? "" : JSON.stringify(body), { status, headers });
// A stand-in LRCLIB: `routes.get` and `routes.search` answer
function lrclib(routes) {
  const asked = [];
  const f = async (url, opts) => {
    const u = new URL(url);
    assert.equal(u.origin, "https://lrclib.net");
    asked.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), agent: opts.headers["User-Agent"] });
    const r = routes[u.pathname.split("/").pop()];
    return typeof r === "function" ? r(u) : r ? r.clone() : reply({ name: "TrackNotFound" }, 404);
  };
  f.asked = asked;
  return f;
}
const track = { title: "Small Hours", artist: "The Testers", album: "Night", seconds: 200 };

test("timed lines: in order, a line with several times at each of them, notes left out", () => {
  assert.deepEqual(timedLines(SYNCED), [
    { t: 5.5, text: "First made-up line" }, { t: 10, text: "Second made-up line" }, { t: 12.345, text: "" },
    { t: 20, text: "Made-up chorus" }, { t: 40, text: "Made-up chorus" },
  ]);
  assert.deepEqual(timedLines("no times here\n[chorus]"), []);
  assert.deepEqual(timedLines(null), []);
});

test("the recording itself is asked for first: title, artist, album and length, and nothing about you", async () => {
  const f = lrclib({ get: reply(song()) });
  const r = await findLyrics(track, f);
  assert.deepEqual(f.asked, [{ path: "/api/get", query: { track_name: "Small Hours", artist_name: "The Testers", album_name: "Night", duration: "200" }, agent: "RoonWeb/1.1 (self-hosted Roon remote)" }]);
  assert.equal(r.synced, true);
  assert.equal(r.lines.length, 5);
});

test("an edition in the title, and everyone but the main artist, are left out of the question", async () => {
  const f = lrclib({ get: reply(song()) });
  await findLyrics({ ...track, title: "Small Hours (2011 Remaster)", artist: "The Testers / A. Writer" }, f);
  assert.equal(f.asked[0].query.track_name, "Small Hours");
  assert.equal(f.asked[0].query.artist_name, "The Testers");
  for (const [from, to] of [["Small Hours - Remastered 2011", "Small Hours"], ["Small Hours [Mono]", "Small Hours"], ["Small Hours (Live)", "Small Hours (Live)"], ["(Remastered)", "(Remastered)"], ["Stereo Hearts", "Stereo Hearts"]]) assert.equal(plainTitle(from), to);
});

test("not that recording: the same song on another album, timed only if it's as long", async () => {
  const rows = [song({ artistName: "A Cover Band", duration: 200 }), song({ trackName: "Small Hours Too" }), song({ duration: 320, plainLyrics: "The longer one" }), song({ duration: 202, syncedLyrics: null }), song({ duration: 198 })];
  const near = await findLyrics(track, lrclib({ search: reply(rows) }));
  assert.equal(near.synced, true, "198 seconds: its times fit");
  const far = await findLyrics({ ...track, seconds: 260 }, lrclib({ search: reply([song()]) }));
  assert.deepEqual([far.found, far.synced], [true, false], "a different length: words without times");
  assert.equal(far.lines[0].t, undefined);
  assert.deepEqual(await findLyrics(track, lrclib({ search: reply(rows.slice(0, 2)) })), { found: false }, "never another song's");
  const noLength = await findLyrics({ title: track.title, artist: track.artist }, lrclib({ search: reply([song()]) }));
  assert.equal(noLength.synced, false, "not knowing the length, not timed");
});

test("instrumental; timed lines only; nothing at all", async () => {
  assert.deepEqual(await findLyrics(track, lrclib({ get: reply(song({ instrumental: true, plainLyrics: null, syncedLyrics: null })) })), { found: true, instrumental: true, synced: false, lines: [] });
  assert.equal((await findLyrics({ ...track, seconds: 300 }, lrclib({ search: reply([song({ plainLyrics: null })]) }))).lines[0].text, "First made-up line");
  assert.deepEqual(await findLyrics(track, lrclib({ get: reply(song({ plainLyrics: " ", syncedLyrics: "" })), search: reply([]) })), { found: false });
});

test("busy: it says how long to wait", async () => {
  await assert.rejects(findLyrics(track, lrclib({ get: reply({}, 429, { "Retry-After": "120" }) })), (e) => e instanceof Busy && e.retryMs === 120000);
  await assert.rejects(findLyrics(track, lrclib({ get: reply({}, 503) })), (e) => e instanceof Busy && e.retryMs === 60000);
  await assert.rejects(findLyrics(track, lrclib({ get: reply({}, 500) })), (e) => !(e instanceof Busy) && /500/.test(e.message));
});

/* ---------- the connector's route ---------- */

let env, service;
const realFetch = globalThis.fetch;
test.before(async () => {
  env = await startServer({ zones: [] });
  globalThis.fetch = (url, o) => (String(url).startsWith(env.base) ? realFetch(url, o) : service(url, o));
});
test.after(async () => { globalThis.fetch = realFetch; delete process.env.LYRICS; await stopServer(); });
const get = (o) => api(env.base, `/api/lyrics?${new URLSearchParams(o)}`);

test("a track is looked up once and remembered, whether or not it was found; two tabs share one lookup", async () => {
  service = lrclib({ get: reply(song()) });
  const both = await Promise.all([get(track), get(track)]);
  assert.ok(both.every((r) => r.body.synced && r.body.lines.length === 5 && r.body.at === undefined));
  await get(track);
  assert.equal(service.asked.length, 1);
  service = lrclib({ search: reply([]) });
  const none = { ...track, title: "Unknown Song" };
  assert.deepEqual((await get(none)).body, { found: false });
  await get(none);
  assert.equal(service.asked.length, 2, "the recording, then a search; not again");
});

test("a title and an artist are needed; a length that makes no sense is left out", async () => {
  service = lrclib({ search: reply([]) });
  assert.equal((await get({ title: "X" })).status, 400);
  assert.equal((await get({ artist: "X" })).status, 400);
  await get({ ...track, title: "No Length", seconds: "Infinity" });
  assert.equal(service.asked.length, 1);
  assert.equal(service.asked[0].path, "/api/search");
});

test("a failure is told apart from no lyrics, and isn't remembered", async () => {
  const t = { ...track, title: "Shaky Line" };
  service = async () => { throw new Error("offline"); };
  const bad = await get(t);
  assert.equal(bad.status, 502);
  assert.match(bad.body.error, /Couldn’t reach the lyrics service/);
  service = lrclib({ get: reply(song()) });
  assert.equal((await get(t)).body.found, true);
});

test("LYRICS=off asks nobody", async () => {
  service = lrclib({ get: reply(song()) });
  process.env.LYRICS = "off";
  assert.deepEqual((await get({ ...track, title: "While Off" })).body, { found: false, off: true });
  delete process.env.LYRICS;
  assert.equal(service.asked.length, 0);
});

test("asked to wait, it isn't asked again until the wait is over", async () => { // (last: the wait outlives this test)
  service = lrclib({ get: reply({}, 429, { "Retry-After": "300" }) });
  const r = await get({ ...track, title: "Busy One" });
  assert.equal(r.status, 503);
  assert.match(r.body.error, /busy/);
  assert.equal((await get({ ...track, title: "Busy Two" })).status, 503);
  assert.equal(service.asked.length, 1);
  assert.equal((await get(track)).body.found, true, "what's remembered still shows");
});
