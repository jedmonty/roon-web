"use strict";
// The heart on an album, artist or composer page: whether it is hearted in Roon,
// hearting it, and the cached favourites lists being forgotten when it changes.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, srv } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");

let env;
const hearted = new Set(); // keys with a heart, as Roon would hold them
const call = async (p, body) => {
  const r = await fetch(`${env.base}${p}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  return { status: r.status, body: await r.json() };
};
const tools = () => ({
  ...libraryTools(),
  roon_library: (a) => {
    const all = [{ key: "101", title: "Rumours", artist: "Fleetwood Mac" }, { key: "102", title: "Abbey Road", artist: "The Beatles" }];
    const rows = all.filter((x) => (!a.text || x.title.toLowerCase().includes(a.text.toLowerCase())) && (!a.favorites || hearted.has(x.key)));
    return { total: rows.length, rows };
  },
  roon_artists: (a) => {
    if (a.composers && a.text !== "Ludwig van Beethoven") return { total: 0, rows: [] };
    const all = a.composers ? [{ key: "900", name: "Ludwig van Beethoven" }] : [{ key: "202", name: "Fleetwood Mac" }, { key: "203", name: "The Beatles" }];
    const rows = all.filter((x) => (!a.text || x.name.toLowerCase().includes(a.text.toLowerCase())) && (!a.favorites || hearted.has(x.key)));
    return { total: rows.length, rows };
  },
  roon_favorite: (a) => { if (a.on) hearted.add(a.key); else hearted.delete(a.key); return { ok: true, favorite: !!a.on }; },
});

test.before(async () => { env = await startServer({ deep: tools() }); });
test.after(stopServer);
test.beforeEach(() => { hearted.clear(); stubDeep(env.deep, tools()); env.deep.invalidate(""); });

test("an album, artist or composer says whether it's hearted, and hearts or un-hearts", async () => {
  assert.deepEqual((await call("/api/favourite?kind=album&title=Rumours&artist=Fleetwood%20Mac")).body, { found: true, favorite: false });
  let r = await call("/api/favourite", { kind: "album", title: "Rumours", artist: "Fleetwood Mac", on: true });
  assert.equal(r.body.favorite, true);
  assert.deepEqual(env.deep.calls.filter((x) => x.tool === "roon_favorite").at(-1).args, { kind: "album", key: "101", on: true });
  assert.equal((await call("/api/favourite?kind=album&title=Rumours&artist=Fleetwood%20Mac")).body.favorite, true);

  await call("/api/favourite", { kind: "artist", name: "Fleetwood Mac", on: true });
  assert.equal((await call("/api/favourite?kind=artist&name=Fleetwood%20Mac")).body.favorite, true);
  assert.equal((await call("/api/favourite?kind=artist&name=The%20Beatles")).body.favorite, false);
  await call("/api/favourite", { kind: "artist", name: "Fleetwood Mac", on: false });
  assert.equal((await call("/api/favourite?kind=artist&name=Fleetwood%20Mac")).body.favorite, false);

  // a composer; an artist page for a composer finds them too
  r = await call("/api/favourite", { kind: "composer", name: "Ludwig van Beethoven", on: true });
  assert.equal(r.body.favorite, true);
  assert.equal((await call("/api/favourite?kind=artist&name=Ludwig%20van%20Beethoven")).body.favorite, true);
});

test("an album is found among more than 100 with the same title", async () => {
  const all = Array.from({ length: 150 }, (_, i) => ({ key: String(1000 + i), title: "Greatest Hits", artist: `Artist ${i}` }));
  // Like Deep Roon: at most 100 rows, or 500 with compact.
  const roon_library = (a) => {
    const rows = all.filter((x) => !a.favorites || hearted.has(x.key));
    return { total: rows.length, rows: rows.slice(0, Math.min(a.limit, a.compact ? 500 : 100)) };
  };
  stubDeep(env.deep, { ...tools(), roon_library });
  const url = "/api/favourite?kind=album&title=Greatest%20Hits&artist=Artist%20140";
  assert.deepEqual((await call(url)).body, { found: true, favorite: false });
  for (const x of all) hearted.add(x.key); // and its heart, among as many hearted ones
  assert.deepEqual((await call(url)).body, { found: true, favorite: true });
});

test("something Roon doesn't know has no heart (found: false); bad requests are refused", async () => {
  assert.deepEqual((await call("/api/favourite?kind=artist&name=Nobody")).body, { found: false });
  assert.equal((await call("/api/favourite", { kind: "artist", name: "Nobody", on: true })).status, 404);
  assert.equal((await call("/api/favourite?kind=playlist&name=X")).status, 400);
  assert.equal(env.deep.calls.filter((x) => x.tool === "roon_favorite").length, 0);
});

test("a change forgets the cached favourites lists, so the next look is up to date", async () => {
  const faves = async () => (await call("/api/favourites?kind=artists")).body.rows.map((x) => x.name);
  assert.deepEqual(await faves(), []);
  await call("/api/favourite", { kind: "artist", name: "The Beatles", on: true });
  assert.deepEqual(await faves(), ["The Beatles"], "not the cached, empty list");
});

/* ---------- the track in Now Playing ---------- */

const songs = [
  { key: "301", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours" },
  { key: "305", title: "Dreams", artist: "Fleetwood Mac", album: "The Dance" },
  { key: "306", title: "Dreams", artist: "Someone Else", album: "Rumours" },
];
const trackTools = () => ({ ...tools(), roon_tracks: (a) => {
  const rows = songs.filter((x) => (!a.text || x.title.toLowerCase().includes(a.text.toLowerCase())) && (!a.favorites || hearted.has(x.key)));
  return { total: rows.length, rows };
} });
const trackUrl = (o) => `/api/favourite?${new URLSearchParams({ kind: "track", ...o })}`;

test("a track is hearted by its title, artist and album: that recording, not another one", async () => {
  stubDeep(env.deep, trackTools());
  const dance = { title: "Dreams", artist: "Fleetwood Mac", album: "The Dance" };
  assert.deepEqual((await call(trackUrl(dance))).body, { found: true, favorite: false });
  const r = await call("/api/favourite", { kind: "track", ...dance, on: true });
  assert.equal(r.body.favorite, true);
  assert.deepEqual(env.deep.calls.filter((x) => x.tool === "roon_favorite").map((x) => x.args), [{ kind: "track", key: "305", on: true }]);
  assert.equal((await call(trackUrl(dance))).body.favorite, true);
  assert.equal((await call(trackUrl({ ...dance, album: "Rumours" }))).body.favorite, false);
});

test("a track that isn't in the library, or that several could be, gets no heart", async () => {
  stubDeep(env.deep, trackTools());
  assert.deepEqual((await call(trackUrl({ title: "Dreams", artist: "Fleetwood Mac", album: "Live" }))).body, { found: false });
  assert.deepEqual((await call(trackUrl({ title: "Dreams", artist: "Fleetwood Mac" }))).body, { found: false }, "two recordings fit");
  assert.equal((await call("/api/favourite", { kind: "track", title: "Dreams", artist: "Fleetwood Mac", on: true })).status, 404);
  assert.equal(env.deep.calls.filter((x) => x.tool === "roon_favorite").length, 0);
});
