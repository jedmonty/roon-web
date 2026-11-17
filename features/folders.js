"use strict";
// The Folders page: the library's local tracks laid out by the folders their
// files are in, as on Roon's own Folders page. Roon's official API has no such
// list, so it is built from Deep Roon: every library track (roon_tracks) and
// where its file is (roon_track_files). Streaming tracks have no file and are
// left out. The tree is built in the background on first use and held in
// memory; it is rebuilt only when the page's Refresh button asks (?refresh=1),
// and the old tree keeps being served while that runs.

const express = require("express");
const deep = require("../deeproon");
const { wrap, requireCore, zoneOf, NO_DEEP } = require("../lib/http");
const { dimg } = require("../lib/text");

const router = express.Router();

const PAGE = 100;        // tracks per roon_tracks call (its most)
const FILES_AT_ONCE = 500; // track keys per roon_track_files call (its most)
const PLAY_AT_ONCE = 60;   // keys per roon_play_tracks call (its most)
const PLAY_MAX = 1000;     // the most one "play this folder" queues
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

async function build() {
  const root = newNode("Folders");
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
      insert(root, dirs, { ...t, file });
    }
  };
  for (let offset = 0; ; offset += PAGE) {
    const r = await deep.call("roon_tracks", { sort: "title", limit: PAGE, offset }, { background: true });
    const rows = r.rows || [];
    index.total = Number(r.total) || index.total;
    for (const x of rows) {
      pending.push({
        key: String(x.key), title: x.title, artist: x.track_artist || x.artist || "", album: x.album || null,
        album_artist: x.artist || null, length: x.length || null, format: x.format || null, image_src: dimg(x.image),
      });
    }
    index.done = Math.min(index.total, offset + rows.length);
    if (pending.length >= FILES_AT_ONCE) await flush();
    if (!rows.length || offset + rows.length >= index.total) break;
  }
  await flush();
  // Folders every track shares (D:\Music, /Volumes/Library …) aren't worth a click each.
  let top = root;
  while (!top.tracks.length && top.dirs.size === 1) top = [...top.dirs.values()][0];
  return { root: top, prefix: top === root ? "" : null };
}

// Starts a build when there is no tree yet, or when `rebuild` asks for a fresh
// one (the Refresh button). Otherwise the tree is kept as it is.
function ensure(rebuild = false) {
  if (!deep.ready) return;
  if (index.promise || (index.status === "ready" && !rebuild)) return;
  const first = index.status !== "ready";
  if (first) index.status = "building";
  index.error = null;
  index.promise = build().then((r) => {
    index.root = r.root;
    index.status = "ready";
    index.builtAt = Date.now();
  }).catch((e) => {
    index.error = e.message;
    if (first) index.status = "error"; // else keep serving the old tree
  }).finally(() => { index.promise = null; });
}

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

// Every track in a folder and the folders under it: this folder's own files
// first, then each subfolder in name order.
function tracksUnder(node, out = []) {
  out.push(...node.tracks.slice().sort(byFile));
  for (const d of [...node.dirs.values()].sort((a, b) => collator.compare(a.name, b.name))) tracksUnder(d, out);
  return out;
}

router.get("/api/folders", wrap(async (req, res) => {
  if (!deep.ready) return res.status(503).json({ error: "Folders need Deep Roon, which isn’t running", ...NO_DEEP });
  const path = pathFrom(req.query.path);
  if (!path) return res.status(400).json({ error: "“path” must be a JSON list of folder names" });
  ensure(req.query.refresh === "1");
  if (index.status === "error") return res.status(502).json({ error: `Couldn’t read the folders: ${index.error}` });
  if (index.status !== "ready") return res.json({ status: "building", done: index.done, total: index.total });
  const node = nodeAt(path);
  if (!node) return res.status(404).json({ error: "That folder isn’t there any more" });
  res.json({
    status: "ready", refreshing: !!index.promise, ...(index.promise ? { done: index.done, total: index.total } : {}), path, count: node.count,
    folders: [...node.dirs.values()].sort((a, b) => collator.compare(a.name, b.name)).map((d) => ({ name: d.name, tracks: d.count })),
    tracks: node.tracks.slice().sort(byFile).map(publicTrack),
  });
}));

// Play (or queue) everything in a folder and below it: the first batch plays
// or queues at once, the rest follow in order.
router.post("/api/folders/play", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const zone = zoneOf(b.zone_id);
  if (!deep.ready) return res.status(503).json({ error: "Playing folders needs Deep Roon, which isn’t running", ...NO_DEEP });
  const path = pathFrom(typeof b.path === "string" ? b.path : JSON.stringify(b.path || []));
  const node = path && index.status === "ready" ? nodeAt(path) : null;
  if (!node) return res.status(404).json({ error: "That folder isn’t there any more" });
  const mode = b.mode === "queue" ? "queue" : "now";
  const all = tracksUnder(node);
  const keys = all.slice(0, PLAY_MAX).map((t) => t.key);
  if (!keys.length) return res.status(404).json({ error: "No tracks in that folder" });
  for (let i = 0; i < keys.length; i += PLAY_AT_ONCE) {
    await deep.call("roon_play_tracks", { keys: keys.slice(i, i + PLAY_AT_ONCE), zone: zone.display_name, mode: i === 0 ? mode : "queue" });
  }
  res.json({ ok: true, played: keys.length, total: all.length });
}));

module.exports = { router, index };
