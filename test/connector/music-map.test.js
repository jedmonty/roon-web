"use strict";
// The music map's data check: which artists worked together, reading the whole library, and the page about it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, srv } = require("../helpers/server");
const { collaborations } = require("../../lib/collaborations");
const map = require("../../features/music-map");

const [ann, bob, cy, various] = [["1", "Ann"], ["2", "Bob"], ["3", "Cy, Jr"], ["9", "Various Artists"]].map(([key, name]) => ({ key, name }));
const main = (p) => ({ ...p, type: 3, role: "Main Artist" });
const track = (key, album_key, album_artists, credits) => ({ key, title: `T${key}`, album: `Al${album_key}`, album_key, album_artists, credits });
const found = (tracks) => [...collaborations(tracks).values()].map((p) => [p.a.name, p.b.name, p.album, p.track, p.guest]);

test("working together: an album by both, a track by both, a track on the other's album", () => {
  assert.deepEqual(found([track("1", "a", [ann, bob], [main(ann), main(bob)]), track("2", "a", [ann, bob], [main(ann)])]), [["Ann", "Bob", 1, 0, 0]], "once for the album");
  assert.deepEqual(found([track("1", "a", [ann], [main(ann), main(bob)])]), [["Ann", "Bob", 0, 1, 0]]);
  assert.deepEqual(found([track("1", "a", [ann], [main(cy)])]), [["Ann", "Cy, Jr", 0, 0, 1]]);
});

test("not working together: the same compilation, writing or producing, and nobody in particular", () => {
  assert.deepEqual(found([track("1", "a", [various], [main(ann)]), track("2", "a", [various], [main(bob)])]), []);
  assert.deepEqual(found([track("1", "a", [ann], [main(ann), { ...bob, type: 1, role: "Composer" }, { ...cy, type: 6, role: "Producer" }])]), []);
  assert.deepEqual(found([track("1", "a", [ann], [main(ann), { type: 3 }]), track("2", "b", undefined, undefined)]), [], "a person Roon sent no name for");
  assert.deepEqual(found([track("1", "a", [various], [main(ann), main(bob)])]), [["Ann", "Bob", 0, 1, 0]], "but a duet on one is");
});

let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);
const page = async (q = "") => (await fetch(`${env.base}/api/map/check${q}`)).text();

test("the whole library is read 100 at a time, only looking, and the page says what a map would have", async () => {
  const block = (rows, a) => { assert.equal(a.limit, 100); return { total: rows.length, offset: a.offset, rows: rows.slice(a.offset, a.offset + 100) }; };
  const albums = Array.from({ length: 150 }, (_, i) => ({ key: String(i), title: `Al${i}`, year: 1970 + (i % 50), genres: ["Folk"], image: "x" }));
  const tracks = Array.from({ length: 250 }, (_, i) => track(String(i), String(i % 150), [ann], [main(i % 2 ? ann : { ...bob, name: "Bob <b>" })]));
  const tools = {
    roon_library: (a) => block(albums, a), roon_artists: (a) => block([{ ...ann, image: "p" }], a),
    roon_tracks: (a) => { assert.equal(a.credits, true); return block(tracks, a); },
  };
  stubDeep(srv.deep, tools);
  assert.match(await page(), /Start reading/);
  assert.equal(srv.deep.calls.length, 0, "looking at the page starts nothing");
  await page("?again=1");
  await map.check.busy;
  assert.equal(srv.deep.calls.length, 2 + 1 + 3);
  const html = await page();
  assert.match(html, /Links between artists: 1</);
  assert.match(html, /Bob &lt;b&gt;/);
  assert.match(html, /1970 to 2019/);
  assert.deepEqual(map.check.report.links, { total: 1, both_with_albums: 0, artists: 2, by_kind: { album: 0, track: 0, guest: 1 } });
  assert.deepEqual([map.check.report.albums.read, map.check.report.tracks.read], [150, 250]);

  stubDeep(srv.deep, { ...tools, roon_tracks: (a) => block([{ key: "1", title: "T" }], a) });
  await map.start();
  assert.match(await page(), /couldn’t be finished.*gave no credits/);
});

test("without Deep Roon it says so, and starts nothing", async () => {
  Object.assign(map.check, { report: null, error: null });
  srv.deep.ready = false;
  require("fs").rmSync(require("path").join(process.env.ROONWEB_DATA_DIR, "map-check.json"), { force: true });
  assert.match(await page("?again=1"), /needs Deep Roon/);
  assert.equal(map.check.busy, null);
});
