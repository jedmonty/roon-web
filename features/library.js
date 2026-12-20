"use strict";
// Library lists for the sortable My Albums / My Artists / My Tracks pages,
// from deep-roon's library queries (Roon's official browse lists can't be
// sorted or filtered), 100 at a time, and playing favourites by their keys.

const express = require("express");
const deep = require("../deeproon");
const { libraryChanged } = require("../lib/freshness");
const { requireCore, wrap, NO_DEEP, zoneOf } = require("../lib/http");
const { dimg } = require("../lib/text");
const { trackExtras } = require("./track-extras");
const { LETTERS, findLetter } = require("../lib/jump");
const { undoable } = require("./undo");
const { isDecade } = require("./discover");

const router = express.Router();

// all=1 lists everything; otherwise only favourites (hearted albums, artists
// and tracks; artists need the favorites filter lib/deep-roon-patch.js gives
// roon_artists). sort is one of the page's columns; asc=1|0. q keeps only rows
// with those words in them (a title or an artist).
const LIB_SORTS = {
  albums: ["title", "artist", "released", "added", "most_played"], artists: ["name", "albums"],
  tracks: ["title", "artist", "album", "released", "most_played", "last_played"],
};
// Albums narrowed to a genre, a label and/or a decade, or artists to a genre, as opened from Discover
// or a genre's page: Deep Roon's names for what was asked (none for a list that isn't narrowed).
function narrowing(query, kind) {
  const name = (v) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
  const genre = name(query.genre), label = name(query.label), decade = Number(query.decade);
  if (kind === "artists") return genre ? { genre } : {};
  if (kind !== "albums") return {};
  return { ...(genre ? { genre } : {}), ...(label ? { label } : {}), ...(isDecade(decade) ? { year_from: decade, year_to: decade + 9 } : {}) };
}
// The list a request is about: what's in it and in which order, and how to read 100 rows of it.
function listOf(query) {
  const kind = LIB_SORTS[query.kind] ? query.kind : "albums";
  const all = query.all === "1";
  const sort = LIB_SORTS[kind].includes(query.sort) ? query.sort : LIB_SORTS[kind][0];
  const asc = query.asc !== "0";
  const text = typeof query.q === "string" ? query.q.replace(/\s+/g, " ").trim().slice(0, 100) : "";
  const tool = { albums: "roon_library", artists: "roon_artists", tracks: "roon_tracks" }[kind];
  const narrow = narrowing(query, kind);
  const args = { ...(all ? {} : { favorites: true }), ...(text ? { text } : {}), ...narrow, sort, ascending: asc, limit: 100 };
  const fetchPage = (offset, background) => deep.cached(`lib:${kind}:${all}:${sort}:${asc}:${offset}:${text.toLowerCase()}:${JSON.stringify(narrow)}`, 60000,
    () => deep.call(tool, { ...args, offset }, { background }),
    { background });
  return { kind, all, sort, asc, fetchPage };
}
// The list's rows from exactly `offset` on. Deep Roon gives fixed blocks of 100 and takes an
// offset inside one for that block's start, so after a jump to a letter this is the rest of
// its block and the next one; asking on from there goes block by block again.
async function rowsFrom(fetchPage, offset) {
  const into = offset % 100;
  let next = offset - into + 100;
  const r = await fetchPage(next - 100), total = Number(r.total) || 0;
  let rows = (r.rows || []).slice(into);
  if (into && total > next) {
    rows = rows.concat((await fetchPage(next)).rows || []);
    next += 100;
  }
  // Someone scrolling will want the next block: start on it now so it's ready.
  if (total > next) fetchPage(next, true).catch(() => {});
  return { total, rows };
}
router.get("/api/favourites", wrap(async (req, res) => {
  const { kind, all, fetchPage } = listOf(req.query);
  const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
  if (req.query.refresh === "1" && offset === 0) libraryChanged(); // the heart was clicked: read the lists afresh
  if (!deep.ready) return res.status(503).json({ error: `${all ? "Sorting this list needs" : "Favourites need"} Deep Roon, which isn’t running`, ...NO_DEEP });
  const r = await rowsFrom(fetchPage, offset);
  const rows = r.rows.map((x) => kind === "albums"
    ? { key: x.key, title: x.title, artist: x.artist, year: x.year || null, format: x.format || null, image_src: dimg(x.image) }
    : kind === "artists"
      ? { key: x.key, name: x.name, albums: x.albums_in_library || 0, image_src: dimg(x.image) }
      : (() => {
        const ex = trackExtras({ track_key: x.key, album_key: x.album_key, title: x.title, artist: x.artist });
        return {
          key: x.key, title: x.title, artist: x.track_artist || x.artist, album: x.album || null,
          album_artist: x.artist || null, // whose album it is ("Various Artists" on a compilation): finds the right one
          length: x.length || null,
          format: x.format || ex.format, year: ex.year, plays: ex.plays, last_played: ex.last_played, image_src: dimg(x.image),
        };
      })());
  res.json({ kind, total: r.total, offset, rows });
}));

// Where a letter starts in the same list, sorted by a name (the A–Z button).
const JUMP_NAME = {
  albums: { title: (x) => x.title, artist: (x) => x.artist }, artists: { name: (x) => x.name },
  tracks: { title: (x) => x.title, artist: (x) => x.track_artist || x.artist, album: (x) => x.album },
};
router.get("/api/favourites/jump", wrap(async (req, res) => {
  const { kind, sort, asc, fetchPage } = listOf(req.query);
  const name = JUMP_NAME[kind][sort], letter = String(req.query.letter || "").toUpperCase();
  if (!name || letter.length !== 1 || !LETTERS.includes(letter)) return res.status(400).json({ error: "Give a letter, and a list sorted by name" });
  if (!deep.ready) return res.status(503).json({ error: "Jumping to a letter needs Deep Roon, which isn’t running", ...NO_DEEP });
  const total = Number((await fetchPage(0)).total) || 0;
  const load = async (offset) => ((await fetchPage(offset)).rows || []).map(name);
  res.json({ offset: await findLetter({ letter, total, load, asc }), total });
}));

// Play favourites by their deep-roon keys: an album, or a running order of tracks.
router.post("/api/favourites/play", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const z = zoneOf(b.zone_id);
  if (!deep.ready) return res.status(503).json({ error: "Playing favourites needs Deep Roon, which isn’t running", ...NO_DEEP });
  const mode = ["now", "next", "queue"].includes(b.mode) ? b.mode : "now";
  const isKey = (k) => typeof k === "string" && /^[0-9a-f-]{1,64}$/i.test(k);
  let ask;
  if (b.kind === "album" && isKey(b.key)) ask = ["roon_play", { key: b.key, zone: z.display_name, mode }];
  else if (b.kind === "tracks" && Array.isArray(b.keys) && b.keys.length && b.keys.every(isKey)) {
    ask = ["roon_play_tracks", { keys: b.keys.slice(0, 60), zone: z.display_name, mode }];
  } else return res.status(400).json({ error: "Give an album key or a list of track keys" });
  const run = async () => ({ ok: true, result: await deep.call(...ask) });
  res.json(await (mode === "now" ? undoable(z.zone_id, run) : run()));
}));

module.exports = { router };
