"use strict";
/* Track extras: year, play count, last played, length, format.
   Roon's track rows carry title, artist, album, length and format, but not the
   year, how often a track was played or when it was last played. The
   connector works those out:
   - play counts and last-played times from Roon's whole play history (read
     500 at a time, rebuilt every 6 hours, topped up every 10 minutes). Every
     play counts, however short: that's what Roon's own "most played" order
     uses, so the numbers agree with sorting by Plays;
   - years from the library's album list (refreshed with the play counts);
   - for History rows, length and format from each album's details, fetched
     once per album and kept for 30 days in album-cache.json. */

const path = require("path");
const express = require("express");
const deep = require("../deeproon");
const { DATA_DIR } = require("../lib/context");
const { wrap } = require("../lib/http");
const { parseRoonTime, dimg } = require("../lib/text");
const { jsonStore } = require("../lib/json-store");

const router = express.Router();

const ALBUM_CACHE_TTL = 30 * 86400000;
const albumStore = jsonStore(path.join(DATA_DIR, "album-cache.json"), { delay: 30000 }); // (large, and while a library is gone through it changes all the time)
const albumCache = albumStore.data; // album_key -> { at, year, format, tracks: { track_key: { length, format } } }
const albumYears = new Map(); // album_key -> year
// tail = the plays from the newest day read so far; a top-up takes those back
// out and adds that day (and later) again, so no play is counted twice.
// byKey: by Roon's key for the track. byName: by title, artist and album (plays whose album Roon's history
// gives). byTitle: by title and artist, for plays whose album it doesn't: any copy of the song may be the one.
// error: why the plays couldn't be counted, until they are (see countState).
const playStats = { byKey: new Map(), byName: new Map(), byTitle: new Map(), tail: [], tailDay: null, built: 0, busy: null, error: null };
const STARTED = Date.now();
const DEEP_GRACE = 3 * 60000; // how long Deep Roon may take to get going before it's said to be the trouble
// A play by what was played rather than Roon's key for the track: title, artist and album. For plays
// Roon's key no longer finds (one from before the library was imported again, or without a key), but
// never another album's copy of the song: that's a track of its own, with plays of its own.
const nameKey = (title, artist, album) => [title, artist, album].map((s) => String(s || "").toLowerCase()).join("|");
const localDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

async function readPlays(since) {
  const out = [];
  for (let offset = 0; offset < 200000; offset += 500) {
    const r = await deep.callLow("roon_history", { limit: 500, offset, ...(since ? { since } : {}) });
    const plays = r.plays || [];
    out.push(...plays);
    if (plays.length < 500) break;
  }
  return out;
}
function addPlays(plays, sign = 1) {
  for (const p of plays) {
    const at = parseRoonTime(p.at) || 0;
    for (const [map, k] of [[playStats.byKey, p.track_key], p.album ? [playStats.byName, nameKey(p.title, p.artist, p.album)] : [playStats.byTitle, nameKey(p.title, p.artist)]]) {
      if (!k) continue;
      const s = map.get(k) || { plays: 0, last: 0 };
      s.plays = Math.max(0, s.plays + sign);
      if (sign > 0 && at > s.last) s.last = at;
      map.set(k, s);
    }
  }
}
// Remember the newest day's plays (history is newest first).
function setTail(plays) {
  const newest = plays.length ? parseRoonTime(plays[0].at) : null;
  playStats.tailDay = newest ? localDay(newest) : playStats.tailDay || localDay(Date.now());
  playStats.tail = plays.filter((p) => localDay(parseRoonTime(p.at) || 0) >= playStats.tailDay);
}
async function readAlbumYears() {
  const years = new Map();
  for (let offset = 0; offset < 100000; offset += 100) {
    const r = await deep.callLow("roon_library", { sort: "title", limit: 100, offset });
    for (const a of r.rows || []) if (a.key && a.year) years.set(a.key, a.year);
    if ((r.rows || []).length < 100) break;
  }
  albumYears.clear();
  for (const [k, v] of years) albumYears.set(k, v);
}
// Full rebuild every 6 hours; in between, only the plays since the newest one seen.
function refreshTrackExtras() {
  if (!deep.ready) {
    if (!playStats.built && Date.now() - STARTED > DEEP_GRACE) playStats.error = "Deep Roon isn't working";
    return playStats.busy;
  }
  if (playStats.busy) return playStats.busy;
  const full = !playStats.built || Date.now() - playStats.built > 6 * 3600000;
  playStats.busy = (async () => {
    const t0 = Date.now();
    if (full) {
      const plays = await readPlays();
      playStats.byKey = new Map(); playStats.byName = new Map(); playStats.byTitle = new Map();
      addPlays(plays);
      setTail(plays);
      playStats.built = Date.now();
      playStats.error = null;
      await readAlbumYears().catch((e) => console.warn(`[extras] album years: ${e.message}`));
      console.log(`[extras] ${plays.length} plays, ${playStats.byKey.size} tracks, ${albumYears.size} album years in ${Math.round((Date.now() - t0) / 1000)} s`);
    } else {
      const fresh = await readPlays(playStats.tailDay || localDay(Date.now()));
      if (fresh.length) { addPlays(playStats.tail, -1); addPlays(fresh); setTail(fresh); }
    }
  })().catch((e) => {
    console.warn(`[extras] ${e.message}`);
    if (!playStats.built) playStats.error = e.message;
  }).finally(() => { playStats.busy = null; });
  return playStats.busy;
}

// Album details (track lengths and formats) for History rows, one album at a time.
const albumQueue = new Set();
let albumWorker = null;
// v2: tracks also name their performer (a compilation's "Various Artists"
// rows link to the real artist); older entries are looked up again.
const ALBUM_CACHE_VERSION = 2;
const albumFresh = (k) => albumCache[k] && albumCache[k].v === ALBUM_CACHE_VERSION && Date.now() - albumCache[k].at < ALBUM_CACHE_TTL;
function wantAlbums(keys) {
  for (const k of keys) if (k && !albumFresh(k) && albumQueue.size < 500) albumQueue.add(k);
  if (!albumWorker && albumQueue.size && deep.ready) {
    albumWorker = (async () => {
      while (albumQueue.size && deep.ready) {
        const k = albumQueue.values().next().value;
        albumQueue.delete(k);
        try {
          const r = await deep.callLow("roon_album", { key: k });
          const al = r.album || {};
          albumCache[k] = {
            v: ALBUM_CACHE_VERSION, at: Date.now(), year: al.year || Number(String(r.released || "").slice(0, 4)) || null, format: al.format || null,
            tracks: Object.fromEntries((r.tracks || []).filter((t) => t.key).map((t) => [t.key, {
              length: t.length || null, format: t.format || null,
              artist: t.track_artist || null, // only when it isn't the album's artist (compilations, guests)
            }])),
          };
          if (albumCache[k].year) albumYears.set(k, albumCache[k].year);
        } catch {
          albumCache[k] = { v: ALBUM_CACHE_VERSION, at: Date.now() - ALBUM_CACHE_TTL + 86400000, tracks: {} }; // try again tomorrow
        }
        albumStore.save();
      }
      albumWorker = null;
    })();
  }
}
// Album formats come short ("FLAC 44/16"); spell them out like track formats ("FLAC 44.1kHz 16bit").
const RATE = { 44: "44.1", 88: "88.2", 176: "176.4", 352: "352.8" };
const longFormat = (f) => (typeof f === "string"
  ? f.replace(/^(\S+) (\d+)\/(\d+)$/, (m, codec, khz, bits) => `${codec} ${RATE[khz] || khz}kHz ${bits}bit`)
  : f);
// Extra columns for one track (from History or My Tracks).
// For the track list: whether the plays are counted; if not, whether they're being counted (the
// connector reads Roon's whole history after it starts) or why they can't be (it keeps trying).
function countState() {
  if (playStats.built) return { counted: true };
  return { counted: false, counting: !playStats.error, ...(playStats.error ? { count_error: playStats.error } : {}) };
}
// x: { track_key, album_key, title, artist, album }. Its plays by Roon's key for it, or failing that by
// its title, artist and album (see nameKey), or its title and artist among plays of no known album.
function trackExtras(x) {
  const s = (x.track_key && playStats.byKey.get(x.track_key))
    || (x.album && playStats.byName.get(nameKey(x.title, x.artist, x.album)))
    || playStats.byTitle.get(nameKey(x.title, x.artist));
  const al = x.album_key ? albumCache[x.album_key] : null;
  const tr = al && x.track_key ? al.tracks[x.track_key] : null;
  return {
    year: albumYears.get(x.album_key) || (al && al.year) || null,
    plays: s ? s.plays : playStats.built ? 0 : null,
    last_played: s && s.last ? s.last : null,
    length: (tr && tr.length) || null,
    format: longFormat((tr && tr.format) || (al && al.format) || null),
    track_artist: (tr && tr.artist) || null, // the performer, when not the album's artist
  };
}
// A track row from roon_tracks, as the site's track tables show it.
function trackRow(x) {
  const ex = trackExtras({ track_key: x.key, album_key: x.album_key, title: x.title, artist: x.artist, album: x.album });
  return {
    key: x.key, title: x.title, artist: x.track_artist || x.artist, album: x.album || null,
    album_artist: x.artist || null, // whose album it is ("Various Artists" on a compilation): finds the right one
    length: x.length || null, size: x.file_size || null,
    format: x.format || ex.format, year: ex.year, plays: ex.plays, last_played: ex.last_played, image_src: dimg(x.image),
  };
}
// Fill in the extras for History rows once their albums have been looked up.
router.post("/api/track-extras", wrap(async (req, res) => {
  const items = Array.isArray((req.body || {}).items) ? req.body.items.slice(0, 500) : [];
  const want = items.filter((x) => x && x.album_key && !albumFresh(x.album_key)).map((x) => String(x.album_key));
  wantAlbums(want);
  res.json({
    pending: albumQueue.size > 0 || !!albumWorker,
    extras: items.map((x) => (x ? trackExtras({ track_key: x.track_key && String(x.track_key), album_key: x.album_key && String(x.album_key), title: x.title, artist: x.artist, album: x.album && String(x.album) }) : null)),
  });
}));

module.exports = { router, trackExtras, trackRow, countState, longFormat, addPlays, setTail, playStats, albumYears, albumCache, refreshTrackExtras };
