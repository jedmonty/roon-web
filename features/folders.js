"use strict";
// The Folders page: the library's local tracks laid out by the folders their
// files are in, as on Roon's own Folders page. Roon's official API has no such
// list, so it is built from Deep Roon: every library track (roon_tracks) and
// where its file is (roon_track_files). Streaming tracks have no file and are
// left out. The tree is built in the background on first use and held in
// memory and saved to DATA_DIR/folders-tree.json, so a restart serves it at once
// instead of reading the whole library again. It is rebuilt only when the page's
// Refresh button asks (?refresh=1); the old tree keeps being served meanwhile.
// Rescan first has Roon itself look through the music folders for what's new.

const fs = require("fs");
const path = require("path");
const express = require("express");
const deep = require("../deeproon");
const { wrap, requireCore, zoneOf, needDeep } = require("../lib/http");
const { dimg } = require("../lib/text");
const { DATA_DIR } = require("../lib/context");
const { writeWhole } = require("../lib/json-store");
const { playKeys, PLAY_MAX } = require("../lib/play-keys");
const { undoable } = require("./undo");

const router = express.Router();

const PAGE = 100;        // tracks per roon_tracks call (its most)
const FILES_AT_ONCE = 500; // track keys per roon_track_files call (its most)
const SAVED = path.join(DATA_DIR, "folders-tree.json");
const SAVED_VERSION = 1;
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const index = { status: "idle", done: 0, total: 0, builtAt: 0, root: null, error: null, promise: null };

const newNode = (name) => ({ name, dirs: new Map(), tracks: [], count: 0 });

function insert(root, segments, track) {
  let node = root;
  node.count++;
  for (const seg of segments) {
    let child = node.dirs.get(seg);
    if (!child) { child = newNode(seg); node.dirs.set(seg, child); }
    node = child;
    node.count++;
  }
  node.tracks.push(track);
}

// A file's folders and its name, from a path as the Core sees it (Windows or
// Unix; a share's leading slashes make empty pieces).
function splitPath(p) {
  const parts = String(p || "").split(/[\\/]+/).filter(Boolean);
  return { dirs: parts.slice(0, -1), file: parts[parts.length - 1] || "" };
}

// What is saved: one row per track, [folders, file name, key, title, artist,
// album, album artist, length, format, image], so the tree can be made again.
const toRow = (dirs, t) => [dirs, t.file, t.key, t.title, t.artist, t.album, t.album_artist, t.length, t.format, t.image_src];
const fromRow = (r) => ({ dirs: r[0], track: { file: r[1], key: r[2], title: r[3], artist: r[4], album: r[5], album_artist: r[6], length: r[7], format: r[8], image_src: r[9] } });

// Folders every track shares (D:\Music, /Volumes/Library …) aren't worth a click each.
function collapse(root) {
  let top = root;
  while (!top.tracks.length && top.dirs.size === 1) top = [...top.dirs.values()][0];
  return top;
}

async function build() {
  const root = newNode("Folders");
  const rows = [];
  index.done = 0;
  index.total = 0;
  let pending = [];
  const flush = async () => {
    if (!pending.length) return;
    const batch = pending;
    pending = [];
    const r = await deep.call("roon_track_files", { tracks: batch.map((t) => t.key) }, { background: true });
    const paths = new Map((r.tracks || []).map((x) => [String(x.key), x.path]));
    for (const t of batch) {
      const p = paths.get(t.key);
      if (!p) continue;
      const { dirs, file } = splitPath(p);
      const track = { ...t, file };
      insert(root, dirs, track);
      rows.push(toRow(dirs, track));
    }
  };
  for (let offset = 0; ; offset += PAGE) {
    const r = await deep.call("roon_tracks", { sort: "title", limit: PAGE, offset }, { background: true });
    const found = r.rows || [];
    index.total = Number(r.total) || index.total;
    for (const x of found) {
      pending.push({
        key: String(x.key), title: x.title, artist: x.track_artist || x.artist || "", album: x.album || null,
        album_artist: x.artist || null, length: x.length || null, format: x.format || null, image_src: dimg(x.image),
      });
    }
    index.done = Math.min(index.total, offset + found.length);
    if (pending.length >= FILES_AT_ONCE) await flush();
    if (!found.length || offset + found.length >= index.total) break;
  }
  await flush();
  return { root: collapse(root), rows };
}

// The tree saved by an earlier run, or null (no file, or not one of ours).
async function loadSaved() {
  try {
    const saved = JSON.parse(await fs.promises.readFile(SAVED, "utf8"));
    if (!saved || saved.v !== SAVED_VERSION || !Array.isArray(saved.rows) || !saved.rows.length) return null;
    const root = newNode("Folders");
    for (const r of saved.rows) { const { dirs, track } = fromRow(r); insert(root, dirs, track); }
    return { root: collapse(root), builtAt: Number(saved.builtAt) || Date.now() };
  } catch { return null; }
}

// Written after a build.
async function save(rows, builtAt) {
  try { await writeWhole(SAVED, JSON.stringify({ v: SAVED_VERSION, builtAt, rows })); }
  catch (e) { console.warn(`[folders] couldn't save the folder tree: ${e.message}`); }
}

// Starts a build when there is no tree yet, or when `rebuild` asks for a fresh
// one (the Refresh button). Otherwise the tree is kept as it is.
function ensure(rebuild = false) {
  if (!deep.ready) return;
  if (index.promise || (index.status === "ready" && !rebuild)) return;
  const first = index.status !== "ready";
  if (first) index.status = "building";
  index.error = null;
  const run = async () => {
    // The first time after a start: the saved tree if there is one. A refresh always reads the library.
    const saved = first && !rebuild ? await loadSaved() : null;
    const tree = saved || { ...(await build()), builtAt: Date.now() };
    Object.assign(index, { root: tree.root, status: "ready", builtAt: tree.builtAt });
    if (!saved) await save(tree.rows, tree.builtAt);
  };
  index.promise = run().catch((e) => {
    console.warn(`[folders] couldn't read the library: ${e.message}`);
    index.error = e.message;
    if (first) index.status = "error"; // else keep serving the old tree
  }).finally(() => { index.promise = null; });
}

/* ---------- having Roon scan the music folders ---------- */

// `files`: seen so far. `result`: how the last one went: { added, offline: [names], error }
const scan = { running: false, files: 0, result: null, settleMs: 5000, mostMs: 2 * 3600000 };
async function rescan() {
  const rows = new Map(), end = Date.now() + scan.mostMs; // each music folder, by the name to ask for it with
  const take = (r) => {
    for (const f of r.folders || []) {
      const id = f.path || f.folder, was = rows.get(id);
      rows.set(id, { ...f, first: was ? was.first : f.music_files_before });
    }
    scan.files = [...rows.values()].reduce((n, f) => n + (f.scanned_so_far || 0), 0);
  };
  take(await deep.call("roon_rescan", {}));
  // Deep Roon waits 20 seconds and says which aren't done. Only those are asked about again, all at once:
  // asking about one that's done would start it over.
  for (;;) {
    const busy = [...rows].filter(([, f]) => f.status === "scanning").map(([id]) => id);
    if (!busy.length) break;
    if (Date.now() > end) throw new Error("Roon is still scanning. Refresh this page when it’s done.");
    for (const r of await Promise.all(busy.map((folder) => deep.call("roon_rescan", { folder })))) take(r);
  }
  const all = [...rows.values()], on = all.filter((f) => f.status !== "offline");
  if (on.length) await new Promise((r) => setTimeout(r, scan.settleMs)); // Roon adds what it found a moment later
  return { added: on.reduce((n, f) => n + (f.music_files || 0) - (f.first || 0), 0), offline: all.filter((f) => f.status === "offline").map((f) => f.folder), scanned: on.length };
}
router.post("/api/folders/rescan", wrap(async (req, res) => {
  needDeep("Scanning your music folders needs", deep.ready && deep.has("roon_rescan"));
  if (!scan.running) {
    Object.assign(scan, { running: true, files: 0, result: null });
    rescan().then((r) => { scan.result = r; if (r.scanned) ensure(true); }, (e) => {
      console.warn(`[folders] the rescan failed: ${e.message}`);
      scan.result = { error: e.message };
    }).finally(() => { scan.running = false; });
  }
  res.json({ ok: true });
}));

function pathFrom(q) {
  if (q === undefined || q === "") return [];
  let p;
  try { p = JSON.parse(q); } catch { return null; }
  return Array.isArray(p) && p.every((s) => typeof s === "string") ? p : null;
}
function nodeAt(path) {
  let node = index.root;
  for (const seg of path) {
    node = node && node.dirs.get(seg);
    if (!node) return null;
  }
  return node;
}
const byFile = (a, b) => collator.compare(a.file, b.file) || collator.compare(a.title, b.title);
const publicTrack = (t) => ({ key: t.key, title: t.title, artist: t.artist, album: t.album, album_artist: t.album_artist, length: t.length, format: t.format, image_src: t.image_src, file: t.file });

const subfolders = (node) => [...node.dirs.values()].sort((a, b) => collator.compare(a.name, b.name));

// Every track in a folder and the folders under it: this folder's own files
// first, then each subfolder in name order.
function tracksUnder(node, out = []) {
  out.push(...node.tracks.slice().sort(byFile));
  for (const d of subfolders(node)) tracksUnder(d, out);
  return out;
}

router.get("/api/folders", wrap(async (req, res) => {
  needDeep("Folders need");
  const path = pathFrom(req.query.path);
  if (!path) return res.status(400).json({ error: "“path” must be a JSON list of folder names" });
  const refresh = req.query.refresh === "1";
  if (index.status === "error" && !refresh) { // said once; asking after that tries again
    index.status = "idle";
    return res.status(502).json({ error: `Couldn’t read the folders: ${index.error}` });
  }
  ensure(refresh);
  if (index.status !== "ready") return res.json({ status: "building", done: index.done, total: index.total });
  const node = nodeAt(path);
  if (!node) return res.status(404).json({ error: "That folder isn’t there any more" });
  res.json({
    can_rescan: deep.has("roon_rescan"), rescan: { running: scan.running, files: scan.files, ...scan.result },
    status: "ready", built_at: index.builtAt, refreshing: !!index.promise, refresh_failed: index.error, ...(index.promise ? { done: index.done, total: index.total } : {}), path, count: node.count,
    folders: subfolders(node).map((d) => ({ name: d.name, tracks: d.count })),
    tracks: node.tracks.slice().sort(byFile).map(publicTrack),
  });
}));

// Play (or queue) everything in a folder and below it: the first batch plays
// or queues at once, the rest follow in order.
router.post("/api/folders/play", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const zone = zoneOf(b.zone_id);
  needDeep("Playing folders needs");
  const path = pathFrom(typeof b.path === "string" ? b.path : JSON.stringify(b.path || []));
  const node = path && index.status === "ready" ? nodeAt(path) : null;
  if (!node) return res.status(404).json({ error: "That folder isn’t there any more" });
  const mode = b.mode === "queue" ? "queue" : "now";
  const all = tracksUnder(node);
  const keys = all.slice(0, PLAY_MAX).map((t) => t.key);
  if (!keys.length) return res.status(404).json({ error: "No tracks in that folder" });
  const run = async () => {
    await playKeys(keys, zone.display_name, mode);
    return { ok: true, played: keys.length, total: all.length };
  };
  res.json(await undoable(zone.zone_id, run, { replacing: mode === "now" }));
}));

module.exports = { router, index, scan };
