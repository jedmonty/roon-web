"use strict";
// What album and playlist pages get from Deep Roon: an album's track lengths
// (with plays and last played), and a playlist's tracks with their albums.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");

let env;
const tools = {
  roon_search: (a) => ({ rows: a.query === "Nina Vale" ? [{ kind: "artist", name: "Nina Vale Trio", image: "p0" }, { kind: "artist", name: "Nina Vale", image: "p1" }] : [{ kind: "album", key: "a1", title: "Rumours", artist: "Fleetwood Mac", year: 1977 }] }),
  roon_review: () => { throw new Error("no review"); },
  roon_album: (a) => ({ tracks: a.key === "a1" ? [
    { key: "t1", n: 1, title: "Second Hand News", length: "2:43" },
    { key: "t2", n: 2, title: "Dreams", length: "4:14" },
  ] : [] }),
  roon_playlist: (a) => {
    if (a.key !== "Road Trip") throw new Error("Unknown playlist");
    return { name: "Road Trip", total: 2, rows: [
      { n: 1, key: "t2", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", album_key: "a1", length: "4:14", image: "imgr" },
      { n: 2, key: "t9", title: "Hey Jude", artist: "Various Artists", track_artist: "The Beatles", album: "1", album_key: "a9", length: "7:11" },
    ] };
  },
};

test.before(async () => {
  env = await startServer({ deep: tools });
  srv.playStats.byKey = new Map(); srv.playStats.byName = new Map();
  srv.addPlays([{ track_key: "t2", title: "Dreams", artist: "Fleetwood Mac", at: "2026-11-01 10:00" }, { track_key: "t2", title: "Dreams", artist: "Fleetwood Mac", at: "2026-11-02 21:30" }]);
  srv.playStats.built = Date.now();
});
test.after(stopServer);

test("an album's details include each track's length, plays and last played", async () => {
  const r = (await api(env.base, "/api/deep/album?title=Rumours&artist=Fleetwood%20Mac")).body;
  assert.equal(r.found, true);
  assert.deepEqual(r.tracks.map((t) => [t.n, t.title, t.length, t.plays]), [[1, "Second Hand News", "2:43", 0], [2, "Dreams", "4:14", 2]]);
  assert.equal(new Date(r.tracks[1].last_played).getDate(), 2, "the latest play");
  assert.deepEqual(srv.deep.calls.find((c) => c.tool === "roon_album").args, { key: "a1" });
});

test("an artist whose albums spell the name with the other apostrophe (' or ’) is still found, and their own albums aren't appearances", async (t) => {
  const { roon_search } = tools;
  t.after(() => { tools.roon_search = roon_search; delete tools.roon_bio; delete tools.roon_library; });
  tools.roon_search = () => ({ rows: [{ kind: "artist", key: "d1", name: "Destiny’s Child" }] });
  tools.roon_bio = () => ({ artist: { name: "Destiny’s Child" }, texts: [], similar: [] });
  tools.roon_library = () => ({ matched: { artist: "Destiny’s Child" }, rows: [{ title: "#1's", artist: "Destiny's Child" }, { title: "Wonder Woman", artist: "Various Artists" }] });
  const r = (await api(env.base, `/api/deep/artist?name=${encodeURIComponent("Destiny's Child")}`)).body;
  assert.equal(r.found, true);
  assert.deepEqual(r.appearances.map((a) => a.title), ["Wonder Woman"]);
});

// Each test uses its own names: answers are cached for an hour.
test("an artist or album the mixed search misses is found by asking for that kind only", async (t) => {
  stubDeep(srv.deep, {
    ...tools,
    roon_search: (a) => ({ rows: a.kind === "artist" ? [{ kind: "artist", key: "r1", name: "So What" }]
      : a.kind === "album" ? [{ kind: "album", key: "a1", title: "Live", artist: "The Right One" }]
        : [{ kind: "artist", key: "x1", name: "So What Else" }, { kind: "album", key: "x2", title: "Live", artist: "Someone Else" }] }),
    roon_bio: () => ({ artist: { name: "So What" } }),
    roon_library: () => ({ rows: [] }),
  });
  t.after(() => stubDeep(srv.deep, tools));
  assert.equal((await api(env.base, "/api/deep/artist?name=So%20What")).body.name, "So What");
  const al = (await api(env.base, "/api/deep/album?title=Live&artist=The%20Right%20One")).body;
  assert.equal(al.artist, "The Right One", "not the album of the same name by someone else");
});

test("an exact match needs no second search; without one, or if it fails, the same title still does", async (t) => {
  t.after(() => stubDeep(srv.deep, tools));
  const row = { kind: "album", key: "a1", title: "Tapestry", artist: "Carole King" };
  stubDeep(srv.deep, { ...tools, roon_search: (a) => { if (a.kind) throw new Error("too slow"); return { rows: [row] }; } });
  const searches = () => srv.deep.calls.filter((c) => c.tool === "roon_search").length;
  assert.equal((await api(env.base, "/api/deep/album?title=Tapestry&artist=Carole%20King")).body.found, true);
  assert.equal(searches(), 1);
  assert.equal((await api(env.base, "/api/deep/album?title=Tapestry&artist=C.%20King")).body.artist, "Carole King");
  assert.equal(searches(), 3);
});

test("plays are counted when asked, not kept with the album", async () => {
  srv.addPlays([{ track_key: "t1", title: "Second Hand News", artist: "Fleetwood Mac", at: "2026-11-03 08:00" }]);
  const r = (await api(env.base, "/api/deep/album?title=Rumours&artist=Fleetwood%20Mac")).body;
  assert.equal(r.tracks[0].plays, 1);
  assert.equal(srv.deep.calls.filter((c) => c.tool === "roon_album").length, 1, "the album itself came from the cache");
});

test("a playlist's tracks: track artist, the album and whose it is, length, plays", async () => {
  const r = (await api(env.base, "/api/deep/playlist?name=Road%20Trip")).body;
  assert.equal(r.found, true);
  assert.equal(r.total, 2);
  assert.deepEqual(r.rows[0], { key: "t2", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", album_artist: "Fleetwood Mac", length: "4:14", year: null, plays: 2, last_played: r.rows[0].last_played, format: null, image_src: "/api/dimage/imgr" });
  assert.deepEqual([r.rows[1].artist, r.rows[1].album_artist, r.rows[1].plays], ["The Beatles", "Various Artists", 0]);
  assert.deepEqual(srv.deep.calls.find((c) => c.tool === "roon_playlist").args, { key: "Road Trip", limit: 5000 });
});

test("a playlist from a Deep Roon without our addition: its first 300 tracks", async () => {
  const asked = [];
  stubDeep(srv.deep, { ...tools, roon_playlist: (a) => { asked.push(a.limit); if (a.limit > 300) throw new Error("Input validation error: Number must be less than or equal to 300 (limit)"); return { total: 601, rows: [{ key: "t2", title: "Dreams" }] }; } });
  assert.equal((await api(env.base, "/api/deep/playlist?name=Long")).body.rows.length, 1);
  assert.deepEqual(asked, [5000, 300]);
  stubDeep(srv.deep, tools);
});

test("a playlist Deep Roon doesn't know (or no Deep Roon) is simply not found", async () => {
  assert.deepEqual((await api(env.base, "/api/deep/playlist?name=Nope")).body, { found: false });
  srv.deep.ready = false;
  assert.deepEqual((await api(env.base, "/api/deep/playlist?name=Road%20Trip")).body, { found: false });
  stubDeep(srv.deep, tools);
});

test("an album's tracks that credit an artist: asked in album order until the album has gone by, with their photo", async (t) => {
  const keep = { ...tools };
  t.after(() => { srv.deep.ready = true; for (const k of Object.keys(tools)) delete tools[k]; Object.assign(tools, keep); });
  srv.deep.ready = true;
  const all = [
    ...Array.from({ length: 120 }, (_, i) => ({ key: `x${i}`, title: `Early ${i}`, artist: "ABBA", album: "Arrival" })),
    { key: "w1", title: "One", artist: "Various Artists", album: "Wonder Woman" },
    { key: "w2", title: "Two", artist: "Various Artists", album: "Wonder Woman" },
    { key: "w3", title: "One", artist: "Someone Else", album: "Wonder Woman" },
    ...Array.from({ length: 200 }, (_, i) => ({ key: `z${i}`, title: `Late ${i}`, artist: "ABBA", album: "Zzz" })),
  ];
  tools.roon_tracks = (a) => ({ matched: { artist: "Benny Andersson" }, total: all.length, rows: all.slice(a.offset, a.offset + a.limit) });
  tools.roon_search = () => ({ rows: [{ kind: "artist", key: "b1", name: "Benny Andersson", image: "imgb" }] });
  const get = async (q) => (await api(env.base, `/api/deep/featuring?${new URLSearchParams(q)}`)).body;
  const before = srv.deep.calls.length;
  const r = await get({ artist: "Benny Andersson", title: "Wonder Woman", by: "Various Artists" });
  assert.deepEqual(r, { found: true, artist: "Benny Andersson", image_src: "/api/dimage/imgb", tracks: [{ key: "w1", title: "One" }, { key: "w2", title: "Two" }] });
  const asked = srv.deep.calls.slice(before).filter((c) => c.tool === "roon_tracks");
  assert.deepEqual(asked.map((c) => c.args.offset), [0, 100], "not the 200 tracks after it");
  assert.deepEqual(asked[0].args, { artist: "Benny Andersson", sort: "album", ascending: true, limit: 100, offset: 0 });
  assert.deepEqual((await get({ artist: "Benny", title: "Wonder Woman" })).found, false, "only part of a name");
  tools.roon_tracks = () => { throw new Error("no"); };
  assert.deepEqual(await get({ artist: "Nobody", title: "Wonder Woman" }), { found: false });
});

test("every track that credits an artist, by title, for an artist with no albums of their own", async (t) => {
  const keep = { ...tools };
  t.after(() => { srv.deep.ready = true; for (const k of Object.keys(tools)) delete tools[k]; Object.assign(tools, keep); });
  srv.deep.ready = true;
  const all = [
    ...Array.from({ length: 120 }, (_, i) => ({ key: String(1000 + i), title: `Song ${120 - i}`, artist: "ABBA", album: "Box" })),
    { key: "5", title: "a duet", artist: "Various Artists", track_artist: "Agnetha", album: "Hits", length: "3:10", image: "im" },
    { title: "No key", artist: "ABBA", album: "Box" },
  ];
  tools.roon_tracks = (a) => ({ matched: { artist: "Björn Example" }, total: all.length, rows: all.slice(a.offset, a.offset + a.limit) });
  const get = async (name) => (await api(env.base, `/api/deep/artist-tracks?${new URLSearchParams({ name })}`)).body;
  const before = srv.deep.calls.length;
  const r = await get("Björn Example");
  assert.deepEqual(srv.deep.calls.slice(before).map((c) => c.args), [0, 100].map((offset) => ({ artist: "Björn Example", sort: "title", ascending: true, limit: 100, offset })));
  assert.equal(r.rows.length, 121, "without the one that can't be played");
  assert.deepEqual(r.rows.slice(0, 3).map((x) => x.title), ["a duet", "Song 1", "Song 2"]);
  assert.deepEqual(["key", "artist", "album", "album_artist", "length", "image_src"].map((k) => r.rows[0][k]), ["5", "Agnetha", "Hits", "Various Artists", "3:10", "/api/dimage/im"]);
  await get("Björn Example");
  assert.equal(srv.deep.calls.length, before + 2, "kept");
  assert.deepEqual(await get("Björn"), { found: false }, "only part of a name");
  tools.roon_tracks = () => { throw new Error("no"); };
  assert.deepEqual(await get("Nobody Else"), { found: false });
  srv.deep.ready = false;
  assert.deepEqual(await get("Björn Example"), { found: false });
});

test("an artist's top 10: Roon's most popular, then the most played here, then A–Z, each song once", async (t) => {
  const keep = { ...tools }, stats = [srv.playStats.byKey, srv.playStats.byName];
  t.after(() => { srv.deep.ready = true; for (const k of Object.keys(tools)) delete tools[k]; Object.assign(tools, keep); [srv.playStats.byKey, srv.playStats.byName] = stats; });
  srv.deep.ready = true;
  srv.playStats.byKey = new Map(); srv.playStats.byName = new Map();
  const song = (key, title, popularity, album = "One") => ({ key, title, artist: "X", album, ...(popularity ? { popularity } : {}) });
  let all = [];
  tools.roon_tracks = (a) => {
    const rows = [...all].sort(a.sort === "popular" ? (p, q) => (q.popularity || 0) - (p.popularity || 0) : (p, q) => p.title.localeCompare(q.title));
    return { matched: { artist: a.artist }, total: rows.length, rows: rows.slice(a.offset, a.offset + a.limit) };
  };
  const get = async (name) => (await api(env.base, `/api/deep/artist-top?${new URLSearchParams({ name })}`)).body;

  // Plenty that are popular: ten of those, and nothing else is asked
  all = [...Array.from({ length: 14 }, (_, i) => song(`p${i}`, `Song ${i}`, 0.9 - i / 100)), song("live", "Song 0 (Live at Home)", 0.895, "Live"), song("the", "The Song 1 - 2011 Remaster", 0.885, "Best Of")];
  const before = srv.deep.calls.length;
  const a = await get("Plenty");
  assert.deepEqual([a.by, a.rows.map((x) => x.key)], [["popular"], Array.from({ length: 10 }, (_, i) => `p${i}`)]);
  assert.deepEqual(srv.deep.calls.slice(before).map((x) => x.args), [{ artist: "Plenty", sort: "popular", ascending: false, limit: 100, offset: 0 }]);
  await get("Plenty");
  assert.equal(srv.deep.calls.length, before + 1, "kept");

  // One popular; two played (as often: the latest first), the rest by title
  all = [song("z", "Zebra", 0.5), song("m1", "Middle"), song("n1", "Night"), song("z2", "Zebra (Live)"), ...["Apple", "Berry", "Cherry", "Damson", "Elder", "Fig", "Grape", "Hazel"].map((x) => song(x, x))];
  srv.addPlays([{ track_key: "m1", title: "Middle", artist: "X", at: "2026-11-01 10:00" }, { track_key: "n1", title: "Night", artist: "X", at: "2026-11-03 10:00" }, { track_key: "z2", title: "Zebra (Live)", artist: "X", at: "2026-11-04 10:00" }]);
  const b = await get("Mixed");
  assert.deepEqual([b.by, b.rows.map((x) => x.key)], [["popular", "played", "title"], ["z", "n1", "m1", "Apple", "Berry", "Cherry", "Damson", "Elder", "Fig", "Grape"]]);
  srv.addPlays([{ track_key: "m1", title: "Middle", artist: "X", at: "2026-11-01 11:00" }]);
  assert.equal((await get("Mixed")).rows[1].key, "m1", "plays are counted as music plays");

  // Roon knows no popularity (or the patch isn't in), and nothing has been played
  srv.playStats.byKey = new Map(); srv.playStats.byName = new Map();
  all = [song("2", "Two"), song("1", "One")];
  const n = await get("Unknown");
  assert.deepEqual([n.by, n.rows.map((x) => x.key)], [["title"], ["1", "2"]]);

  tools.roon_tracks = () => ({ matched: { artist: "Someone Else" }, rows: [song("1", "One", 0.9)] });
  assert.deepEqual(await get("Someone"), { found: false }, "only part of a name");
  tools.roon_tracks = () => { throw new Error("no"); };
  assert.deepEqual(await get("Broken"), { found: false });
  srv.deep.ready = false;
  assert.deepEqual(await get("Plenty"), { found: false });
});

test("the same song on different albums has one key; parts of a work keep their own", () => {
  const { songKey } = require("../../lib/text");
  for (const x of ["Logical Song", "The Logical Song (2010 Remastered)", "Logical Song [Live]", "Logical Song - Live In Paris"]) assert.equal(songKey(x), "logical song", x);
  assert.notEqual(songKey("The Wall (Part 1)"), songKey("The Wall (Part 2)"));
  assert.equal(songKey("Live and Let Live"), "live and let live");
  assert.ok(songKey("(Remix)"));
});

test("the Tracks page narrowed to an artist: only theirs, sorted and filtered as usual, and never a similar name's", async (t) => {
  const kept = tools.roon_tracks;
  t.after(() => { tools.roon_tracks = kept; });
  srv.deep.ready = true;
  let who = "Kate Example";
  tools.roon_tracks = (a) => ({ matched: a.artist ? { artist: who } : undefined, total: 1, rows: [{ key: "k1", title: "One", artist: "Kate Example", album: "A", file_size: 75282854 }] });
  const get = async (q) => (await api(env.base, `/api/favourites?${new URLSearchParams({ kind: "tracks", all: "1", ...q })}`)).body;
  const before = srv.deep.calls.length;
  assert.deepEqual((await get({ artist: "Kate Example", sort: "album", asc: "0", q: "one" })).rows.map((x) => x.key), ["k1"]);
  assert.deepEqual(srv.deep.calls[before].args, { text: "one", artist: "Kate Example", sort: "album", ascending: false, limit: 100, offset: 0 });
  assert.equal((await api(env.base, `/api/favourites/jump?${new URLSearchParams({ kind: "tracks", all: "1", artist: "Kate Example", letter: "O" })}`)).body.total, 1);
  who = "Kate Example & Friends";
  const other = await get({ artist: "Kate" });
  assert.deepEqual([other.total, other.rows], [0, []]);
  const whole = await get({});
  assert.equal(whole.total, 1, "the whole list isn't narrowed");
  assert.equal(whole.rows[0].size, 75282854, "the size of its file, in bytes");
});

test("a biography and a review are asked for and given whole, however long", async (t) => {
  const kept = { ...tools };
  t.after(() => Object.assign(tools, kept));
  srv.deep.ready = true;
  const long = Array.from({ length: 300 }, (_, i) => `Paragraph ${i} of an invented text that goes on and on.`).join("\n\n"); // over 15,000 characters
  const asked = [], text = (a) => { asked.push(a); return { texts: [{ text: a.max_chars ? long.slice(0, a.max_chars) : long, author: "A Writer", source: "Roon" }] }; };
  tools.roon_search = () => ({ rows: [{ kind: "artist", key: "77", name: "Long Story" }, { kind: "album", key: "78", title: "Long Album", artist: "Long Story" }] });
  tools.roon_bio = (a) => ({ artist: { key: "77", name: "Long Story" }, ...text(a) });
  tools.roon_review = text;
  const artist = (await api(env.base, "/api/deep/artist?name=Long%20Story")).body;
  assert.equal(artist.bio.text, long);
  const album = (await api(env.base, "/api/deep/album?title=Long%20Album&artist=Long%20Story")).body;
  assert.equal(album.review.text, long);
  assert.deepEqual(asked, [{ key: "77" }, { key: "78" }]);
});

test("photos of an album's artists: Roon's own, and which names Roon doesn't know", async () => {
  const r = (await api(env.base, "/api/deep/artist-photos?name=Nina%20Vale&name=Nobody")).body;
  assert.deepEqual(r.artists, [{ name: "Nina Vale", found: true, image_src: "/api/dimage/p1" }, { name: "Nobody", found: false, image_src: null }]);
  assert.deepEqual((await api(env.base, "/api/deep/artist-photos?name=Nina%20Vale")).body.artists.length, 1, "a single name");
  assert.deepEqual((await api(env.base, "/api/deep/artist-photos")).body.artists, []);
});
