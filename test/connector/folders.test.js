"use strict";
// The Folders page: the library's local tracks by the folders their files are
// in, built from Deep Roon's track list and file paths.
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { index, scan } = require("../../features/folders");

const FILES = {
  1: "/music/Rock/Fleetwood Mac/Rumours/02 Dreams.flac",
  2: "/music/Rock/Fleetwood Mac/Rumours/01 Second Hand News.flac",
  3: "/music/Rock/Peter Gabriel/So/01 Sledgehammer.flac",
  4: "/music/Jazz/Miles Davis/So What.flac",
  5: null, // a streaming track: no file
};
const TRACKS = [1, 2, 3, 4, 5].map((n) => ({ key: String(n), title: `Track ${n}`, artist: "Someone", album: "Album", length: "3:00", format: "FLAC", image: n === 1 ? "img1" : undefined }));
const tools = {
  roon_tracks: (a) => ({ total: TRACKS.length, offset: a.offset || 0, rows: TRACKS.slice(a.offset || 0, (a.offset || 0) + a.limit) }),
  roon_track_files: (a) => ({ tracks: a.tracks.filter((k) => FILES[k]).map((k) => ({ key: k, path: FILES[k] })) }),
  roon_play_tracks: () => ({ started: true }),
};

let env;
const call = (p, body) => api(env.base, p, body);
const folders = (path) => call(`/api/folders?path=${encodeURIComponent(JSON.stringify(path))}`);
async function ready(path) {
  for (let i = 0; i < 100; i++) {
    const r = await folders(path);
    if (r.body.status === "ready" || r.status !== 200) return r;
    await new Promise((s) => setTimeout(s, 20));
  }
  throw new Error("the folder tree never finished");
}

test.before(async () => { env = await startServer({ zones: [{ zone_id: "z1", display_name: "Office", state: "stopped", settings: {}, outputs: [] }], deep: tools }); });
test.after(stopServer);

test("the first ask starts building the tree and says so", async () => {
  const r = await folders([]);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "building");
});

test("the top level skips the folders every track shares; folders count their tracks; streaming tracks are left out", async () => {
  const r = await ready([]);
  assert.deepEqual(r.body.folders, [{ name: "Jazz", tracks: 1 }, { name: "Rock", tracks: 3 }]);
  assert.equal(r.body.count, 4);
  assert.deepEqual(r.body.tracks, []);
});

test("a folder lists its subfolders, then its files in name order (numbers as numbers)", async () => {
  const sub = await ready(["Rock", "Fleetwood Mac"]);
  assert.deepEqual(sub.body.folders, [{ name: "Rumours", tracks: 2 }]);
  const album = await ready(["Rock", "Fleetwood Mac", "Rumours"]);
  assert.deepEqual(album.body.tracks.map((t) => t.file), ["01 Second Hand News.flac", "02 Dreams.flac"]);
  assert.equal(album.body.tracks[1].image_src, "/api/dimage/img1");
});

test("a folder that isn't there is a 404; a bad path is a 400", async () => {
  assert.equal((await folders(["Nope"])).status, 404);
  assert.equal((await call("/api/folders?path=nonsense")).status, 400);
});

test("the tree is only read again when asked: a plain ask never rebuilds, ?refresh=1 does, and the old tree is served meanwhile", async () => {
  await ready([]);
  stubDeep(srv.deep, tools);
  const reads = () => srv.deep.calls.filter((c) => c.tool === "roon_tracks").length;
  srv.deep.calls = [];
  const plain = await folders([]);
  assert.equal(plain.body.refreshing, false);
  assert.equal(reads(), 0);
  const r = await call(`/api/folders?path=${encodeURIComponent("[]")}&refresh=1`);
  assert.equal(r.body.status, "ready");
  assert.equal(r.body.refreshing, true);
  assert.ok("done" in r.body && "total" in r.body, "progress is reported while it runs");
  assert.equal(r.body.count, 4);
  for (let i = 0; i < 100 && (await folders([])).body.refreshing; i++) await new Promise((s) => setTimeout(s, 20));
  assert.ok(reads() > 0, "the library was read again");
  assert.equal((await folders([])).body.refreshing, false);
});

test("the tree is saved, so after a restart it is served from the file without reading the library", async () => {
  const file = path.join(process.env.ROONWEB_DATA_DIR, "folders-tree.json");
  await ready([]);
  for (let i = 0; i < 100 && !fs.existsSync(file); i++) await new Promise((s) => setTimeout(s, 20));
  assert.ok(fs.existsSync(file), "the tree was written to disk");
  assert.deepEqual(fs.readdirSync(process.env.ROONWEB_DATA_DIR).filter((f) => f.endsWith(".tmp")), [], "no temp file left behind");
  // A restart: nothing in memory, and the library can't be read.
  Object.assign(index, { status: "idle", root: null, builtAt: 0, error: null });
  stubDeep(srv.deep, { ...tools, roon_tracks: () => { throw new Error("must not be read"); } });
  const r = await ready([]);
  assert.equal(r.body.status, "ready");
  assert.deepEqual(r.body.folders, [{ name: "Jazz", tracks: 1 }, { name: "Rock", tracks: 3 }]);
  assert.equal(r.body.count, 4);
  assert.ok(r.body.built_at > 0);
  assert.equal(srv.deep.calls.filter((c) => c.tool === "roon_tracks").length, 0);
  // A bad file is ignored: the library is read.
  fs.writeFileSync(file, "not json");
  Object.assign(index, { status: "idle", root: null, builtAt: 0, error: null });
  stubDeep(srv.deep, tools);
  assert.equal((await ready([])).body.count, 4);
});

test("playing a folder plays everything under it, in folder order, on the chosen zone", async () => {
  await ready([]);
  stubDeep(srv.deep, tools);
  srv.deep.calls = [];
  const r = await call("/api/folders/play", { zone_id: "z1", path: ["Rock"], mode: "now" });
  assert.deepEqual(r.body, { ok: true, played: 3, total: 3, undo: null });
  const play = srv.deep.calls.filter((c) => c.tool === "roon_play_tracks");
  assert.equal(play.length, 1);
  assert.deepEqual(play[0].args, { keys: ["2", "1", "3"], zone: "Office", mode: "now" });
});

test("a library that can't be read: the page hears why, once; asking again tries again; a refresh that fails keeps the old tree", async () => {
  const bad = { ...tools, roon_tracks: () => { throw new Error("the Core is busy"); } };
  fs.rmSync(path.join(process.env.ROONWEB_DATA_DIR, "folders-tree.json"), { force: true });
  Object.assign(index, { status: "idle", root: null, builtAt: 0, error: null });
  stubDeep(srv.deep, bad);
  const r = await ready([]);
  assert.equal(r.status, 502);
  assert.match(r.body.error, /the Core is busy/);
  stubDeep(srv.deep, tools);
  assert.equal((await ready([])).body.count, 4, "the next ask reads it again");
  stubDeep(srv.deep, bad);
  await call(`/api/folders?path=${encodeURIComponent("[]")}&refresh=1`);
  for (let i = 0; i < 100 && index.promise; i++) await new Promise((s) => setTimeout(s, 10));
  const old = await folders([]);
  assert.deepEqual([old.body.status, old.body.count, old.body.refresh_failed], ["ready", 4, "the Core is busy"]);
  stubDeep(srv.deep, tools);
});

test("without Deep Roon the page says so", async () => {
  srv.deep.ready = false;
  const r = await folders([]);
  assert.equal(r.status, 503);
  srv.deep.ready = true;
});

test("a rescan follows each music folder until it's done, never starting one over, then reads the library again", async () => {
  scan.settleMs = 0;
  let reads = 0, nas = 0;
  stubDeep(srv.deep, { ...tools, roon_tracks: (a) => { reads++; return tools.roon_tracks(a); }, roon_rescan: ({ folder }) => {
    if (!folder) return { folders: [{ folder: "Music", path: "/music", status: "done", music_files: 13, music_files_before: 10 }, { folder: "NAS", status: "scanning", scanned_so_far: 50, music_files: 100, music_files_before: 100 },
      { folder: "USB", status: "offline" }] };
    return { folders: [++nas < 3 ? { folder: "NAS", status: "scanning", scanned_so_far: 80, music_files: 101, music_files_before: 101 } : { folder: "NAS", status: "done", music_files: 104, music_files_before: 101 }] };
  } });
  assert.equal((await call("/api/folders/rescan", {})).status, 200);
  for (let i = 0; i < 100 && (scan.running || index.promise); i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(srv.deep.calls.filter((c) => c.tool === "roon_rescan").map((c) => c.args.folder), [undefined, "NAS", "NAS", "NAS"]);
  assert.ok(reads > 0, "the tree is made again");
  const { body } = await folders([]);
  assert.equal(body.can_rescan, true);
  assert.deepEqual(body.rescan, { running: false, files: 0, added: 7, offline: ["USB"], scanned: 2 });

  stubDeep(srv.deep, { ...tools, roon_rescan: () => { throw new Error("Roon refused the rescan"); } });
  await call("/api/folders/rescan", {});
  for (let i = 0; i < 100 && scan.running; i++) await new Promise((r) => setTimeout(r, 20));
  assert.match((await folders([])).body.rescan.error, /refused/);
  stubDeep(srv.deep, tools);
  assert.equal((await call("/api/folders/rescan", {})).status, 503, "a Deep Roon without it");
  assert.equal((await folders([])).body.can_rescan, false);
});
