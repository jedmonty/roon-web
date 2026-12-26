"use strict";
// Add to playlist: which playlists are offered, finding the right track, and
// adding it at most once unless asked to.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");

const KEY = "0a1b2c";
let env, items, writable, add;
const track = (key, title, artist, album, over = {}) => ({ key, title, artist, album, length: "3:00", ...over });
const library = [
  track("301", "Dreams", "Fleetwood Mac", "Rumours"), track("302", "Dreams", "Fleetwood Mac", "Live"), track("303", "Dreams", "The Cranberries", "Everybody Else"),
  track("304", "Hey Jude", "Various Artists", "1", { track_artist: "The Beatles" }),
];
const tools = () => ({
  roon_playlists: () => ({ playlists: [
    { key: "bb", name: "road trip", kind: "roon", tracks: 12 }, { key: KEY, name: "Evening", kind: "roon", tracks: 2 },
    { key: "cc", name: "Smart", kind: "smart" }, { key: "dd", name: "Tidal mix", kind: "TIDAL" }, { key: "ee", name: "Locked", kind: "roon", read_only: true },
  ] }),
  roon_tracks: (a) => { const rows = library.filter((t) => t.title.toLowerCase().includes(a.text.toLowerCase())); return { total: rows.length, rows }; },
  roon_playlist_snapshot: (a) => ({ key: a.key, name: "Evening", revision: `rev${items.length}`, writable, items: items.map((key, i) => ({ n: i + 1, id: `i${i}`, key })) }),
  roon_playlist_add_tracks: (a) => add(a),
  roon_playlist_remove_tracks: (a) => { assert.equal(a.revision, `rev${items.length}`); assert.equal(a.confirm, true); items = items.filter((_, i) => !a.items.includes(`i${i}`)); return { ok: true, total: items.length }; },
  roon_playlist: (a) => ({ name: a.key, total: 1, rows: [{ n: 1, key: "900", title: "X" }] }),
});
test.before(async () => { env = await startServer({}); });
test.after(stopServer);
test.beforeEach(() => {
  items = ["900"]; writable = true;
  add = (a) => { assert.equal(a.revision, `rev${items.length}`, "made from the playlist as it is now"); items.push(...a.keys); return { ok: true, verified: true, total: items.length }; };
  stubDeep(srv.deep, tools());
});
const send = (t, over = {}) => api(env.base, "/api/playlists/add", { playlist: KEY, track: t, ...over });

test("only your own Roon playlists are offered, A to Z", async () => {
  const r = await api(env.base, "/api/playlists");
  assert.deepEqual(r.body.playlists, [{ key: KEY, name: "Evening", tracks: 2 }, { key: "bb", name: "road trip", tracks: 12 }]);
});

test("a track is added by its key, or found by title, artist and album", async () => {
  assert.deepEqual((await send({ key: "301", title: "Dreams" })).body, { ok: true, name: "Evening", total: 2 });
  assert.equal((await send({ title: "dreams", artist: "Fleetwood Mac, Stevie Nicks", album: "Live" })).body.ok, true);
  assert.equal((await send({ title: "Hey Jude", artist: "The Beatles" })).body.ok, true);
  assert.deepEqual(items, ["900", "301", "302", "304"]);
});

test("when more than one track fits it asks which, and adds nothing", async () => {
  let r = await send({ title: "Dreams", artist: "Fleetwood Mac" });
  assert.equal(r.body.ok, false);
  assert.deepEqual(r.body.choices.map((c) => [c.key, c.album]), [["301", "Rumours"], ["302", "Live"]]);
  r = await send({ title: "Dreams", artist: "The Cranberries", album: "Another Album" });
  assert.deepEqual(r.body.choices.map((c) => c.key), ["303"], "a different album than asked for: not taken for granted");
  assert.deepEqual(items, ["900"]);
  r = await send({ title: "Not Here", artist: "Nobody" });
  assert.equal(r.status, 404);
  assert.match(r.body.error, /isn’t in your library/);
});

test("a common title is looked up again for the artist", async () => {
  const t = tools();
  t.roon_tracks = (a) => (a.artist === "Muse" ? { total: 1, rows: [track("77", "Intro", "Muse", "Absolution")] } : { total: 400, rows: [track("78", "Intro", "The xx", "xx")] });
  stubDeep(srv.deep, t);
  assert.equal((await send({ title: "Intro", artist: "Muse, Matt Bellamy" })).body.ok, true);
  assert.deepEqual(items, ["900", "77"]);
});

test("a track already in the playlist is added again only when asked to", async () => {
  const r = await send({ key: "900", title: "X" });
  assert.deepEqual(r.body, { ok: false, duplicate: true, key: "900", name: "Evening" });
  assert.deepEqual(items, ["900"]);
  assert.equal((await send({ key: "900", title: "X" }, { again: true })).body.ok, true);
  assert.deepEqual(items, ["900", "900"]);
});

test("two at once are added one after the other", async () => {
  const r = await Promise.all([send({ key: "301" }), send({ key: "302" })]);
  assert.ok(r.every((x) => x.body.ok));
  assert.deepEqual(items, ["900", "301", "302"]);
});

test("an unconfirmed change is said to be so, and not tried again", async () => {
  for (const answer of [() => ({ ok: false, verified: false, outcome: "uncertain" }), () => { throw new Error("deep-roon didn't answer within 30 s"); }]) {
    let n = 0;
    add = () => { n++; return answer(); };
    const r = await send({ key: "301" });
    assert.equal(r.status, 502);
    assert.match(r.body.error, /didn’t confirm.*“Evening”/);
    assert.equal(n, 1);
  }
});

test("refused: a playlist Roon won't change, odd keys, and no Deep Roon", async () => {
  writable = false;
  assert.equal((await send({ key: "301" })).status, 400);
  assert.equal((await send({ key: "nope" })).status, 400);
  assert.equal((await send({})).status, 400);
  assert.equal((await send({ key: "301" }, { playlist: "Evening" })).status, 400);
  srv.deep.ready = false;
  assert.match((await send({ key: "301" })).body.error, /need Deep Roon/);
  assert.equal((await api(env.base, "/api/playlists")).status, 503);
  assert.deepEqual(items, ["900"]);
});

test("your own Qobuz and TIDAL playlists, which Deep Roon could change, aren't offered or changed", async () => {
  const t = tools();
  t.roon_playlist_snapshot = (a) => ({ key: a.key, name: "Mine", revision: "r", writable: true, service: "Qobuz", items: [] });
  stubDeep(srv.deep, t);
  const r = await send({ key: "301" });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Qobuz playlist/);
  assert.deepEqual(items, ["900"]);
});

const remove = (at, t, over = {}) => api(env.base, "/api/playlists/remove", { playlist: KEY, at, track: t, ...over });

test("a track is taken out by its place in the playlist; another copy of it stays", async () => {
  items = ["301", "900", "301", "302"];
  assert.deepEqual((await remove(2, { key: "301" })).body, { ok: true, name: "Evening", total: 3 });
  assert.deepEqual(items, ["301", "900", "302"]);
  assert.equal((await remove(0, { key: "302" })).body.ok, true, "moved meanwhile, but there's only one");
  assert.equal((await remove(0, { title: "Dreams", artist: "Fleetwood Mac" })).body.ok, true, "without its key: found by name");
  assert.deepEqual(items, ["900"]);
  assert.equal((await remove(0, { key: "900" })).body.total, 0, "the last one");
});

test("when it isn't clear which track is meant, or the playlist can't be changed, none is taken out", async () => {
  items = ["301", "900", "301"];
  const r = await remove(1, { key: "301" });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /“Evening” has changed/);
  assert.equal((await remove(1, { key: "777" })).status, 409, "gone already");
  assert.equal((await remove(1, { title: "Not Here", artist: "Nobody" })).status, 409);
  assert.equal((await remove(-1, { key: "900" })).status, 400);
  assert.equal((await remove(undefined, { key: "900" })).status, 400);
  writable = false;
  assert.equal((await remove(1, { key: "900" })).status, 400);
  assert.deepEqual(items, ["301", "900", "301"]);
});

test("a playlist's page gets its key when it's one of yours that can be changed", async () => {
  const key = async (name) => (await api(env.base, `/api/deep/playlist?name=${encodeURIComponent(name)}`)).body.own_key;
  assert.deepEqual([await key("Evening"), await key("Smart"), await key("Tidal mix"), await key("Locked")], [KEY, null, null, null]);
  const t = tools();
  t.roon_playlists = () => ({ playlists: [{ key: "aa", name: "Twice", kind: "roon" }, { key: "bb", name: "Twice", kind: "roon" }] });
  stubDeep(srv.deep, t);
  assert.equal(await key("Twice"), null, "two with this name: which one is this?");
});
