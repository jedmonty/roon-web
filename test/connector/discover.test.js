"use strict";
// Discover: Roon's lists dealt out as one mixed run of tiles, and the albums of one genre, label or decade.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");
const { tilesOf, weave } = require("../../features/discover");

let env;
test.before(async () => { env = await startServer({ deep: libraryTools() }); });
test.after(stopServer);

const al = (title, over = {}) => ({ key: "1", title, artist: "Ida Marsh", year: 1977, image: `i${title}`, released: "1977-12-05", ...over });
const answer = () => ({
  available: true,
  artists: [{ key: "5", name: "Mara Quill", image: "a1" }, { name: "Various Artists", image: "a2" }, { name: "No Picture" }],
  collaborations: [{ key: "7", title: "Tide", artist: "X", album: "Harbour", album_artist: "Olin", image: "c1", performers: ["Mara Quill", "Olin", "Olin"] }],
  past: [al("December"), al("July", { released: "1980-07-01" }), al("Undated", { released: "1980" })],
  label_decades: [{ label: "North, Ltd", decade: 1970, album: al("L1") }, { label: "North", decade: 1970, album: al("L2") }],
  genre_decades: [{ genre: "Folk", decade: 1970, genre_image: "g1", album: al("G1") }, { genre: "Folk", decade: 3, album: al("G2") }],
});

test("each kind becomes tiles; ones without a picture, or that couldn't be opened, are left out", () => {
  const t = tilesOf(answer(), new Date(2026, 11, 20));
  assert.deepEqual(t.artist, [{ id: "artist:Mara Quill", kind: "artist", title: "Mara Quill", image_src: "/api/dimage/a1" }]);
  assert.deepEqual(t.collab[0].artists, ["Mara Quill", "Olin"]);
  assert.deepEqual([t.month.map((x) => x.title), t.past.map((x) => x.title)], [["December"], ["July", "Undated"]]);
  assert.deepEqual(t.labelDecade.map((x) => x.title), ["North"], "Deep Roon would take a comma for two labels");
  assert.deepEqual(t.genreDecade.map((x) => [x.title, x.decade, x.image_src]), [["Folk", 1970, "/api/dimage/g1"]]);
});

test("the kinds are spread through the run by their shares, with no picture twice", () => {
  const pile = (kind, n) => Array.from({ length: n }, (_, i) => ({ id: `${kind}${i}`, image_src: `${kind}${i}` }));
  const out = weave({ a: pile("a", 50), b: [...pile("b", 20), { id: "other", image_src: "b0" }] }, 30, { a: 2, b: 1 });
  assert.equal(out.length, 30);
  for (let i = 0; i < 30; i += 3) assert.equal(out.slice(i, i + 3).filter((t) => t.id[0] === "b").length, 1);
  assert.equal(weave({ a: pile("a", 3), b: [...pile("b", 1), { id: "x", image_src: "b0" }] }).length, 4);
});

test("/api/discover, and when there is none", async () => {
  stubDeep(srv.deep, { roon_discover: answer });
  const r = (await api(env.base, "/api/discover")).body;
  assert.equal(r.available, true);
  assert.equal(r.tiles.length, 7);
  stubDeep(srv.deep, { roon_discover: () => ({ available: false }) });
  assert.deepEqual((await api(env.base, "/api/discover")).body, { available: false, deep: true, tiles: [] });
  stubDeep(srv.deep, libraryTools());
  assert.equal((await api(env.base, "/api/discover")).body.available, false);
  srv.deep.ready = false;
  assert.deepEqual((await api(env.base, "/api/discover")).body, { available: false, deep: false, tiles: [] });
});

test("the albums of a genre, label or decade are asked for as Deep Roon's filters, and kept apart from the whole list", async () => {
  stubDeep(srv.deep, libraryTools());
  for (const q of ["", "&genre=Folk&decade=1970", "&label=North", "&decade=77"]) assert.equal((await api(env.base, `/api/favourites?kind=albums&all=1${q}`)).status, 200);
  const asked = srv.deep.calls.map(({ args: { genre, label, year_from, year_to } }) => JSON.stringify({ genre, label, year_from, year_to }));
  assert.deepEqual(asked, ["{}", '{"genre":"Folk","year_from":1970,"year_to":1979}', '{"label":"North"}'], "(an impossible decade is the whole list, already read)");
});

test("the artists of a genre too; they have no label or decade, and tracks aren't narrowed", async () => {
  stubDeep(srv.deep, libraryTools());
  for (const q of ["artists&genre=Folk&label=North&decade=1970", "artists&genre=Folk&q=mar&favourites=1", "tracks&genre=Folk"]) assert.equal((await api(env.base, `/api/favourites?kind=${q}&all=1`)).status, 200);
  assert.deepEqual(srv.deep.calls.map(({ tool, args: { genre, label, year_from, text } }) => JSON.stringify({ tool, genre, label, year_from, text })),
    ['{"tool":"roon_artists","genre":"Folk"}', '{"tool":"roon_artists","genre":"Folk","text":"mar"}', '{"tool":"roon_tracks"}']);
});

/* ---------- Roon Web's addition to Deep Roon ---------- */

// The function it adds, cut from a patched copy and run on a made-up answer from Roon.
function addition() {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-discover-")), "deep-roon-mcp.js");
  fs.copyFileSync(path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js"), copy);
  patchDeepRoon(copy);
  patchDeepRoon(copy);
  const code = fs.readFileSync(copy, "utf8");
  assert.equal(code.split('registerTool("roon_discover"').length, 2, "added once, however often it's patched");
  const from = code.indexOf("async function discover("), to = code.indexOf('__name(discover, "discover");');
  assert.ok(from > 0 && to > from, "the addition is there");
  class BinaryWriter {
    sooid(v) { this.v = v; return this; }
    integer(v) { this.v = v; return this; }
    toBuffer() { return this.v; }
  }
  const calls = [];
  const run = (answer, most) => {
    const core = {
      profile: () => "me", serviceOid: () => 7, structArg: (type, fields) => fields.map((f) => f.value),
      call: async (service, method, types, params) => { calls.push({ service, method, types: types.map((t) => t.type), params }); return answer; },
    };
    const row = (o) => (!o ? {} : o.Title ? { key: o.k, title: o.Title, artist: o.By, album: o.Album && o.Album.Title, year: o.Year, image: o.img }
      : { key: o.k, name: o.Name, albums_in_library: 2, image: o.img });
    const given = {
      withCore: (work) => work(core), BinaryWriter, RoonError: class extends Error {}, decoded2: (c, payload) => payload,
      obj: (c, x) => x || null, field2: (o, name) => (o ? o[name] : undefined), items: (c, list) => list || [],
      isRef2: () => false, untilLoaded: async () => {},
      albumRow: (c, a) => row(a), resultRow: (c, o) => row(o), dateText: (d) => d, imageKey: (c, o, name = "Image") => (o && o[name]) || undefined,
    };
    return new Function(...Object.keys(given), `${code.slice(from, to)}\nreturn discover;`)(...Object.values(given))(most);
  };
  return { run, calls };
}

test("Deep Roon, with the addition, asks for Discover the one way Roon accepts, and gives plain rows for each kind", async () => {
  const { run, calls } = addition();
  const album = { k: "1", Title: "Harbour", By: "Ida", Year: 1977, img: "c1", OriginalReleaseDate: "1977-12-05", ReleaseDate: "2010-01-01" };
  const wrapped = { FeaturedAlbum: { Album: album } };
  const r = await run({ success: true, payload: {
    MainPerformers: [{ Performer: { k: "5", Name: "Ida", img: "p1" } }, { Performer: null }],
    TrackCollaborations: [{ FeaturedTrack: { Track: { k: "8", Title: "Tide", By: "Ida", Album: album, img: "c1" } }, Performers: [{ Name: "Ida" }, { Name: "Olin" }, {}] }],
    Works: [{ Work: { WorkId: 9, Title: "Nocturnes", Composers: [{ Name: "Mara", Avatar: "a1" }] } }],
    AlbumsReleasedInThePast: [wrapped, { FeaturedAlbum: { Album: { k: "2", Title: "Reissue", ReleaseDate: "1999" } } }, { FeaturedAlbum: {} }],
    LabelDecades: [{ ...wrapped, Label: "North", Decade: 1970 }],
    StyleDecades: [{ ...wrapped, Decade: 1960, FeaturedGenre: { Genre: { Name: "Folk" }, Image: "g1" } }],
    Decades: [{ ...wrapped, Decade: 1980 }],
  } }, 40);
  assert.deepEqual(calls, [{ service: "Library", method: "GetDiscoverData", types: ["GetDiscoverDataParameters", "ResultCallback<DiscoverResult>"], params: ["me", 0, 40] }]);
  assert.deepEqual(r.artists, [{ key: "5", name: "Ida", albums: 2, image: "p1" }]);
  assert.deepEqual([r.collaborations[0].title, r.collaborations[0].album, r.collaborations[0].performers], ["Tide", "Harbour", ["Ida", "Olin"]]);
  assert.deepEqual(r.works, [{ key: "9", title: "Nocturnes", composers: ["Mara"], image: "a1" }]);
  assert.deepEqual(r.past.map((a) => [a.title, a.released]), [["Harbour", "1977-12-05"], ["Reissue", "1999"]], "the first release counts");
  assert.deepEqual([r.label_decades[0].label, r.label_decades[0].decade, r.label_decades[0].album.title], ["North", 1970, "Harbour"]);
  assert.deepEqual([r.genre_decades[0].genre, r.genre_decades[0].genre_image, r.genre_decades[0].decade, r.decades[0].decade], ["Folk", "g1", 1960, 1980]);
  assert.deepEqual([r.hot_tracks, r.blast, r.labels], [[], [], []], "lists Roon leaves out are empty");
});

test("a Roon without Discover says so, and any other refusal is an error", async () => {
  const { run } = addition();
  assert.deepEqual(await run({ success: false, status: "MissingMethod" }, 5), { available: false });
  await assert.rejects(run({ success: false, status: "NotNow" }, 5), /Roon refused Discover \(NotNow\)/);
});
