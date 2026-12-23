"use strict";
// The music map: which artists worked together, its genres and places, reading the whole library, and the page to judge it by.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { trackReader, collaborations } = require("../../lib/collaborations");
const { makeGraph } = require("../../lib/map-graph");
const { layout } = require("../../lib/map-layout");
const { addGenres, pack } = require("../../lib/map-genres");
const { addYears } = require("../../lib/map-years");
const music = require("../../features/music-map");

const person = (key, name) => ({ key, name });
const [ann, bob, cy, dee, various, bach] = [["1", "Ann"], ["2", "Bob"], ["3", "Cy, Jr"], ["4", "Dee"], ["9", "Various Artists"], ["20", "Johann Bach"]].map((x) => person(...x));
const as = (type, role) => (p) => ({ ...p, type, role });
const main = as(3, "Primary Artist"), wrote = as(1, "Composer"), made = as(6, "Producer"), piano = as(4, "Piano"), guest = as(4, "Featured Artist");
let n = 0;
const track = (album_key, album_artists, credits, title = "T") => ({ key: String(++n), title, album: `Al${album_key}`, album_key, album_artists, credits });
const work = (tracks, classical = []) => {
  const reader = trackReader(), rows = tracks.map(reader.keep);
  return collaborations(rows, { people: reader.people, classical: new Set(classical) });
};
const found = (...a) => work(...a).pairs.map((p) => [p.a.name, p.b.name, p.album, p.track, p.guest, p.feature]);
const by = (album, ...a) => work(...a).albums.get(album).by.map((p) => p.name);

test("working together: an album by both, a track by both, a track on the other's album, a guest", () => {
  assert.deepEqual(found([track("a", [ann, bob], [main(ann), main(bob)]), track("a", [ann, bob], [main(ann)])]), [["Ann", "Bob", 1, 0, 0, 0]], "once for the album");
  assert.deepEqual(found([track("a", [ann], [main(ann), main(bob)])]), [["Ann", "Bob", 0, 1, 0, 0]]);
  assert.deepEqual(found([track("a", [ann], [main(cy)]), track("a", [ann], [main(ann)])]), [["Ann", "Cy, Jr", 0, 0, 1, 0]]);
  assert.deepEqual(found([track("a", [ann], [main(ann), guest(bob)])]), [["Ann", "Bob", 0, 0, 0, 1]]);
  assert.deepEqual(found([track("a", [ann], [main(ann), piano(bob), wrote(cy), made(dee)])]), [], "playing, writing or producing alone isn't it");
});

test("nothing on a compilation is a link, not even a duet; also one filed under an artist who's hardly on it", () => {
  assert.deepEqual(found([track("a", [various], [main(ann), main(bob)])]), []);
  const filed = [track("a", [ann], [main(ann)]), ...["11", "12", "13", "14"].map((k) => track("a", [ann], [main(person(k, `N${k}`)), main(bob)].slice(0, k === "14" ? 2 : 1)))];
  assert.deepEqual(found(filed), []);
  assert.deepEqual([work(filed).albums.get("a").various, by("a", filed)], [true, ["Ann"]], "it stays Ann's album, as in Roon");
  const project = Array.from({ length: 6 }, () => track("a", [ann], [main(bob)]));
  assert.deepEqual(found(project), [["Ann", "Bob", 0, 0, 6, 0]], "an album filed under one name and played by another isn't one");
  const duets = Array.from({ length: 6 }, (_, i) => track("a", [ann], [main(ann), main(person(`3${i}`, `D${i}`))]));
  assert.deepEqual(found([track("a", [person("60", "Original Broadway Cast")], [main(ann), main(person("61", "Original Cast Recording"))])]), [], "nobody in particular either");
  assert.equal(found(duets).length, 6, "an artist's own album of duets isn't either");
});

test("a composer meets the performers at the album, not directly", () => {
  const goldberg = [track("a", [bach], [wrote(bach), main(ann), piano(ann)]), track("a", [bach], [wrote(bach), main(ann), main(bob)])];
  assert.deepEqual(found(goldberg), [["Ann", "Bob", 0, 1, 0, 0]]);
  assert.deepEqual(by("a", goldberg), ["Johann Bach", "Ann", "Bob"]);
  const named = [track("a", [bach, ann], [wrote(bach), main(bach), main(ann)])];
  assert.deepEqual(found(named, ["20"]), [], "also when Roon names the composer as a main artist");
  assert.deepEqual(found([track("a", [bach, ann], [wrote(bach), main(bach), as(2, "Conductor")(bach), main(ann)])], ["20"]), [["Ann", "Johann Bach", 1, 0, 0, 0]], "but one who conducts it worked on it");
  assert.deepEqual(found([track("a", [ann], [wrote(ann), main(ann), main(bob)])]), [["Ann", "Bob", 0, 1, 0, 0]], "singers write too");
  assert.deepEqual(found([track("a", [ann], [main(ann), main(bob)])], ["1"]), [["Ann", "Bob", 0, 1, 0, 0]], "a singer Roon also calls a classical composer");
});

test("several people under one name are taken as those people, where Roon knows them", () => {
  const both = person("50", "Tess Arden - Marsh - Somebody Else"), arden = person("51", "Tess Arden"), marsh = person("52", "Ida Marsh");
  const t = [track("a", [both], [main(both), main(arden), piano(marsh)])];
  assert.deepEqual(by("a", t), ["Tess Arden", "Ida Marsh"], "by the whole name, or a surname on the same album");
  assert.deepEqual(found(t), [["Tess Arden", "Ida Marsh", 1, 0, 0, 0]]);
  assert.deepEqual(by("a", [track("a", [person("53", "Nobody - Known")], [])]), ["Nobody - Known"]);
  assert.deepEqual(by("a", [track("a", [person("54", "AC/DC")], []), track("b", [person("55", "DC")], [])]), ["AC/DC"]);
});

test("a DJ's medley makes no links", () => {
  assert.deepEqual(found([track("a", [ann], [main(ann), main(bob), main(cy)], "One/Two/Three")]), []);
  assert.equal(found([track("a", [ann], [main(ann), main(bob), main(cy)], "One/Two")]).length, 3);
});

test("genres: the main ones, with the closest under it; without one, from the artist's other albums; links lead there too", async () => {
  const reader = trackReader(), paths = { Rock: ["Rock"], "Art Rock": ["Rock", "Art Rock"], "College Rock": ["Rock", "Indie", "College Rock"] };
  const tracks = [track("a", [ann], [main(ann), main(bob)]), track("b", [ann], [main(ann)]), track("c", [dee], [main(dee)])].map(reader.keep);
  const { graph } = await makeGraph({
    albums: [{ key: "a", title: "A", genres: ["Odd", "Art Rock", "Rock", "College Rock"], year: 1980 }, { key: "b", title: "B" }, { key: "c", title: "C" }, { key: "d", title: "No tracks" }],
    artists: [{ key: "1", name: "Ann", image: "x" }], tracks, people: reader.people, classical: new Set(), genrePath: (g) => paths[g] || null,
  });
  assert.deepEqual(graph.genres, [{ name: "Rock", albums: 2 }]);
  assert.deepEqual(graph.albums.map((a) => [a.title, a.genre, a.sub, a.by]), [["A", 0, "Indie", [0]], ["B", 0, null, [0]], ["C", -1, null, [1]], ["No tracks", -1, null, []]]);
  assert.deepEqual(graph.artists.map((a) => [a.name, a.albums, a.genre, a.image]), [["Ann", 2, 0, "x"], ["Dee", 1, -1, null], ["Bob", 0, 0, null]]);
  assert.ok([...graph.artists, ...graph.albums].every((x) => Number.isInteger(x.x) && Number.isInteger(x.y)));
});

test("places: none on top of another, connected ones closer than others, and the same each time", async () => {
  const edges = [], radii = Array.from({ length: 400 }, (_, i) => (i % 10 ? 8 : 16));
  for (let i = 0; i < 300; i++) if (i % 10) edges.push([i, i - (i % 10), 2]); else if (i) edges.push([i, i - 10, 1]);
  const p = await layout(radii, edges), dist = (a, b) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]);
  let over = 0;
  for (let i = 0; i < 400; i++) for (let j = 0; j < i; j++) if (dist(i, j) < radii[i] + radii[j]) over++;
  assert.equal(over, 0);
  const mean = (list) => list.reduce((s, [a, b]) => s + dist(a, b), 0) / list.length;
  assert.ok(mean(edges) * 3 < mean(edges.map(([a]) => [a, (a + 150) % 300])));
  assert.deepEqual(await layout(radii, edges), p);
  assert.deepEqual(await layout([], []), []);
});

test("by genre: everything is once in the circle of its genre, closer genres in circles inside, none overlapping", async () => {
  let k = 0;
  const artists = Array.from({ length: 120 }, (_, i) => ({ key: `r${i}`, name: `R${i}`, albums: 2, genre: i % 10 === 9 ? -1 : i % 3, size: 14 }));
  const albums = artists.flatMap((a, i) => [0, 1].map(() => ({ key: `a${k++}`, by: [i], genre: a.genre, sub: a.genre === 0 ? ["Art Rock", "Glam", null][i % 9 / 3] : null, size: 8 })));
  albums.push({ key: "loose", by: [], genre: 1, sub: null, size: 8 }, { key: "rare", by: [], genre: 0, sub: "Rare", size: 8 });
  artists.push({ key: "guest", name: "Guest", albums: 0, genre: 0, size: 10 });
  const graph = await addGenres({ genres: [{ name: "Rock" }, { name: "Jazz" }, { name: "Folk" }], artists, albums, links: [{ a: 120, b: 3, track: 1 }, { a: 0, b: 1, track: 1 }] });
  const c = graph.circles, mains = c.filter((x) => !x.sub), subs = c.filter((x) => x.sub);
  assert.deepEqual(mains.map((x) => x.name).sort(), ["Folk", "Jazz", "No genre", "Rock"]);
  assert.deepEqual(subs.map((x) => x.name).sort(), ["Art Rock", "Glam", "Other Rock"], "one of a kind goes with the rest");
  assert.equal(c.reduce((n, x) => n + (x.sub ? 0 : x.artists + x.albums), 0), artists.length + albums.length);
  for (const d of [...artists, ...albums]) {
    const x = c[d.in];
    assert.equal(x.genre, d.genre);
    assert.ok(Math.hypot(d.gx - x.x, d.gy - x.y) + d.size <= x.r + 1);
  }
  assert.equal(c[artists[120].in].name, "Glam", "a guest is with whom they worked with");
  const apart = (list) => list.forEach((x, i) => list.slice(0, i).forEach((y) => assert.ok(Math.hypot(x.x - y.x, x.y - y.y) >= x.r + y.r)));
  apart(mains); apart(subs);
  for (const x of subs) { const m = mains.find((y) => y.genre === x.genre); assert.ok(Math.hypot(x.x - m.x, x.y - m.y) + x.r <= m.r + 1); }
  assert.deepEqual([await pack([]), await pack([5])], [[], [[0, 0]]]);
});

test("by year: every album once in the circle of its year, an artist in each year they have one of, years in rows of ten", async () => {
  const artists = Array.from({ length: 30 }, (_, i) => ({ name: `R${i}`, albums: 5, size: 14 }));
  artists.push({ name: "Guest", albums: 0, size: 10 });
  const albums = artists.slice(0, 30).flatMap((_, i) => [1967, 1971, 1971, 1977, 2003 + (i % 2)].map((year) => ({ by: [i], year, size: 8 })));
  albums.push({ by: [0, 1], year: 1977, size: 8 }, { by: [], year: 1971, size: 8 }, { by: [2], year: null, size: 8 });
  const { years } = await addYears({ artists, albums, links: [] }), c = years.circles, of = (y) => c.find((x) => x.year === y);
  assert.deepEqual(c.map((x) => [x.name, x.artists, x.albums]), [["1967", 30, 30], ["1971", 30, 61], ["1977", 30, 31], ["2003", 15, 15], ["2004", 15, 15], ["No year", 1, 1]]);
  const dots = [...years.albums.map(([x, y, n], i) => ({ x, y, n, r: 8, year: albums[i].year })), ...years.artists.map(([, x, y, n, r]) => ({ x, y, n, r }))];
  assert.equal(years.albums.length, albums.length);
  for (const d of dots) {
    if (d.year !== undefined) assert.equal(c[d.n].year, d.year);
    assert.ok(Math.hypot(d.x - c[d.n].x, d.y - c[d.n].y) + d.r <= c[d.n].r + 1);
  }
  dots.forEach((a, i) => dots.slice(0, i).forEach((b) => { if (a.n === b.n) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 12, "none on another"); }));
  c.forEach((a, i) => c.slice(0, i).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r)));
  assert.equal(of(1967).x, of(1977).x);
  assert.equal(of(1971).y, of(1977).y);
  assert.ok(of(1967).y < of(1971).y && of(1977).y < of(2003).y && of(1971).x < of(1977).x);
  assert.equal(of(null).y, of(2003).y, "at the end of the last row, where there's room");
  assert.deepEqual((await addYears({ artists: [], albums: [] })).years, { circles: [], albums: [], artists: [] });
  assert.equal((await addYears({ artists, albums: [{ by: [2], year: null, size: 8 }] })).years.circles.length, 1);
});

let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);
const page = async (q = "") => (await fetch(`${env.base}/api/map/check${q}`)).text();
const saved = () => path.join(process.env.ROONWEB_DATA_DIR, "music-map.json");
const block = (rows, a) => { assert.equal(a.limit, 100); return { total: rows.length, offset: a.offset, rows: rows.slice(a.offset, a.offset + 100) }; };
const albums = Array.from({ length: 150 }, (_, i) => ({ key: String(i), title: `Al${i}`, year: 1970 + (i % 50), genres: ["Folk"], image: "x" }));
const tracks = Array.from({ length: 250 }, (_, i) => track(String(i % 150), [ann], [main(i % 2 ? ann : { ...bob, name: "Bob <b>" })]));
const tools = {
  roon_library: (a) => block(albums, a), roon_artists: (a) => block(a.classical ? [bach] : [{ ...ann, image: "p" }], a),
  roon_tracks: (a) => { assert.equal(a.credits, true); return block(tracks, a); },
};
const forget = () => Object.assign(music.map, { report: null, graph: null, error: null, at: 0, failedAt: 0, loading: null });

test("the check page starts nothing until asked; then the whole library is read, 100 at a time", async () => {
  stubDeep(srv.deep, tools);
  assert.match(await page(), /Start reading/);
  assert.equal(srv.deep.calls.length, 0, "looking at the page starts nothing");
  await page("?again=1");
  await music.map.busy;
  assert.equal(srv.deep.calls.length, 2 + 1 + 1 + 3);
  const html = await page();
  assert.match(html, /Links between artists: 1</);
  assert.match(html, /Bob &lt;b&gt;/);
  assert.match(html, /1970 to 2019/);
  assert.deepEqual(music.map.report.links, { total: 1, both_with_albums: 0, by_kind: { album: 0, track: 0, guest: 1, feature: 0 } });
});

test("/api/map gives the map, also after a restart, and makes it again after a day", async () => {
  stubDeep(srv.deep, tools);
  forget(); // (as after a restart: it's read from the file)
  let r = (await api(env.base, "/api/map")).body;
  assert.deepEqual([r.status, r.making, r.artists.length, r.albums.length, r.links.length, r.genres], ["ready", null, 2, 150, 1, [{ name: "Folk", albums: 150 }]]);
  assert.equal(srv.deep.calls.length, 0);
  // One made before there were genres gets them, without the library being read again; two asking at once wait for the same
  const old = JSON.parse(fs.readFileSync(saved(), "utf8"));
  delete old.graph.circles;
  delete old.graph.years;
  fs.writeFileSync(saved(), JSON.stringify(old));
  forget();
  const both = await Promise.all([api(env.base, "/api/map"), api(env.base, "/api/map")]);
  assert.deepEqual(both.map((x) => [x.body.status, x.body.making, x.body.circles[0].name]), [["ready", null, "Folk"], ["ready", null, "Folk"]]);
  assert.equal(both[0].body.years.albums.length, both[0].body.albums.length);
  assert.equal(srv.deep.calls.length, 0);
  music.map.at -= 25 * 3600000;
  r = (await api(env.base, "/api/map")).body;
  assert.equal(r.status, "ready", "the old one meanwhile");
  assert.ok(r.making);
  await music.map.busy;
  assert.ok(Date.now() - music.map.at < 60000);
});

test("without a map yet: how far it is, what went wrong, or that it needs Deep Roon", async () => {
  fs.rmSync(saved(), { force: true });
  forget();
  stubDeep(srv.deep, { ...tools, roon_tracks: (a) => block([{ key: "1", title: "T" }], a) });
  assert.equal((await api(env.base, "/api/map")).body.status, "building");
  await music.map.busy;
  const r = (await api(env.base, "/api/map")).body;
  assert.equal(r.status, "error");
  assert.match(r.error, /gave no credits/);
  assert.match(await page(), /couldn’t be finished.*gave no credits/);
  forget();
  srv.deep.ready = false;
  assert.equal((await api(env.base, "/api/map")).status, 503);
  assert.match(await page("?again=1"), /needs Deep Roon/);
  assert.equal(music.map.busy, null);
});
