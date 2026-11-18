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

const router = express.Router();

// all=1 lists everything; otherwise only favourites (hearted albums, artists
// and tracks; artists need the favorites filter lib/deep-roon-patch.js gives
// roon_artists). sort is one of the page's columns; asc=1|0.
const LIB_SORTS = {
  albums: ["title", "artist", "released"], artists: ["name", "albums"],
  tracks: ["title", "artist", "album", "released", "most_played", "last_played"],
};
router.get("/api/favourites", wrap(async (req, res) => {
  const kind = LIB_SORTS[req.query.kind] ? req.query.kind : "albums";
  const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
  const all = req.query.all === "1";
  const sort = LIB_SORTS[kind].includes(req.query.sort) ? req.query.sort : LIB_SORTS[kind][0];
  const asc = req.query.asc !== "0";
  if (req.query.refresh === "1" && offset === 0) libraryChanged(); // the heart was clicked: read the lists afresh
  if (!deep.ready) return res.status(503).json({ error: `${all ? "Sorting this list needs" : "Favourites need"} Deep Roon, which isn’t running`, ...NO_DEEP });
  const fav = all ? {} : { favorites: true };
  const tool = { albums: "roon_library", artists: "roon_artists", tracks: "roon_tracks" }[kind];
  const fetchPage = (o, background) => deep.cached(`lib:${kind}:${all}:${sort}:${asc}:${o}`, 60000,
    () => deep.call(tool, { ...fav, sort, ascending: asc, limit: 100, offset: o }, { background }),
    { background });
  const r = await fetchPage(offset);
  // Someone scrolling will want the next page: start on it now so it's ready.
  if (Number(r.total) > offset + 100) fetchPage(offset + 100, true).catch(() => {});
  const rows = (r.rows || []).map((x) => kind === "albums"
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
  res.json({ kind, total: Number(r.total) || 0, offset: Number(r.offset) || offset, rows });
}));

// Play favourites by their deep-roon keys: an album, or a running order of tracks.
router.post("/api/favourites/play", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const z = zoneOf(b.zone_id);
  if (!deep.ready) return res.status(503).json({ error: "Playing favourites needs Deep Roon, which isn’t running", ...NO_DEEP });
  const mode = ["now", "next", "queue"].includes(b.mode) ? b.mode : "now";
  const isKey = (k) => typeof k === "string" && /^[0-9a-f-]{1,64}$/i.test(k);
  let r;
  if (b.kind === "album" && isKey(b.key)) r = await deep.call("roon_play", { key: b.key, zone: z.display_name, mode });
  else if (b.kind === "tracks" && Array.isArray(b.keys) && b.keys.length && b.keys.every(isKey)) {
    r = await deep.call("roon_play_tracks", { keys: b.keys.slice(0, 60), zone: z.display_name, mode });
  } else return res.status(400).json({ error: "Give an album key or a list of track keys" });
  res.json({ ok: true, result: r });
}));

module.exports = { router };
