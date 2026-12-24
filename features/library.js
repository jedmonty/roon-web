"use strict";
// Library lists for the sortable My Albums / My Artists / My Tracks pages,
// from deep-roon's library queries (Roon's official browse lists can't be
// sorted or filtered), 100 at a time, and playing favourites by their keys.

const express = require("express");
const deep = require("../deeproon");
const { libraryChanged } = require("../lib/freshness");
const { requireCore, wrap, needDeep, zoneOf } = require("../lib/http");
const { dimg, same } = require("../lib/text");
const { playKeys, modeOf, PLAY_MAX } = require("../lib/play-keys");
const { trackRow, albumPlays, artistPlays, countState } = require("./track-extras");
const { composerPlays, composerCountState } = require("./composer-plays");
const { LETTERS, findLetter } = require("../lib/jump");
const { undoable } = require("./undo");
const { isDecade } = require("./discover");

const router = express.Router();

// all=1 lists everything; otherwise only favourites (hearted albums, artists
// and tracks; artists need the favorites filter lib/deep-roon-patch.js gives
// roon_artists). sort is one of the page's columns; asc=1|0. q keeps only rows
// with those words in them (a title or an artist). Composers: the classical ones, for the Composers
// page's listening mosaic (the page itself is Roon's own list).
const LIB_SORTS = {
  albums: ["title", "artist", "released", "added", "most_played"], artists: ["name", "albums"], composers: ["name"],
  tracks: ["title", "artist", "album", "released", "most_played", "last_played"],
};
// Albums narrowed to a genre, a label and/or a decade, or artists to a genre, as opened from Discover
// or a genre's page, or tracks to an artist they credit, from the artist's page: Deep Roon's names for what was asked (none for a list that isn't narrowed).
function narrowing(query, kind) {
  const name = (v) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
  const genre = name(query.genre), label = name(query.label), decade = Number(query.decade);
  if (kind === "artists") return genre ? { genre } : {};
  if (kind === "tracks") { const artist = name(query.artist); return artist ? { artist } : {}; }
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
  const tool = { albums: "roon_library", artists: "roon_artists", composers: "roon_artists", tracks: "roon_tracks" }[kind];
  const narrow = narrowing(query, kind);
  const args = { ...(kind === "composers" ? { classical: true, composers: true } : {}), ...(all ? {} : { favorites: true }), ...(text ? { text } : {}), ...narrow, sort, ascending: asc, limit: 100 };
  const fetchPage = (offset, background) => deep.cached(`lib:${kind}:${all}:${sort}:${asc}:${offset}:${text.toLowerCase()}:${JSON.stringify(narrow)}`, 60000,
    async () => {
      const r = await deep.call(tool, { ...args, offset }, { background });
      // It settles for an artist with a name like the one asked for: those aren't the tracks wanted
      return narrow.artist && !same((r.matched || {}).artist || "", narrow.artist) ? { total: 0, rows: [] } : r;
    },
    { background });
  return { kind, all, sort, asc, fetchPage };
}
// The list's rows from exactly `offset` on. Deep Roon gives fixed blocks of 100 and takes an
// offset inside one for that block's start, so after a jump to a letter this is the rest of
// its block and the next one; asking on from there goes block by block again.
async function rowsFrom(fetchPage, offset, ahead = true) {
  const into = offset % 100;
  let next = offset - into + 100;
  const r = await fetchPage(next - 100), total = Number(r.total) || 0;
  let rows = (r.rows || []).slice(into);
  if (into && total > next) {
    rows = rows.concat((await fetchPage(next)).rows || []);
    next += 100;
  }
  // Someone scrolling will want the next block: start on it now so it's ready (ahead=0: nobody is).
  if (ahead && total > next) fetchPage(next, true).catch(() => {});
  return { total, rows };
}
router.get("/api/favourites", wrap(async (req, res) => {
  const { kind, all, fetchPage } = listOf(req.query);
  const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
  if (req.query.refresh === "1" && offset === 0) libraryChanged(); // the heart was clicked: read the lists afresh
  needDeep(all ? "Sorting this list needs" : "Favourites need");
  const r = await rowsFrom(fetchPage, offset, req.query.ahead !== "0");
  // (albums and artists with their tracks' plays added up, for their plays mosaics)
  const rows = r.rows.map((x) => kind === "albums"
    ? { key: x.key, title: x.title, artist: x.artist, year: x.year || null, format: x.format || null, image_src: dimg(x.image), ...albumPlays(x) }
    : kind === "artists"
      ? { key: x.key, name: x.name, albums: x.albums_in_library || 0, image_src: dimg(x.image), ...artistPlays(x) }
      : kind === "composers"
        ? { key: x.key, name: x.name, works: x.works || 0, image_src: dimg(x.image), ...composerPlays(x.name) }
        : trackRow(x));
  res.json({ kind, total: r.total, offset, rows, ...(kind === "composers" ? composerCountState() : countState()) });
}));

// Where a letter starts in the same list, sorted by a name (the A–Z button).
const JUMP_NAME = {
  albums: { title: (x) => x.title, artist: (x) => x.artist }, artists: { name: (x) => x.name }, composers: { name: (x) => x.name },
  tracks: { title: (x) => x.title, artist: (x) => x.track_artist || x.artist, album: (x) => x.album },
};
router.get("/api/favourites/jump", wrap(async (req, res) => {
  const { kind, sort, asc, fetchPage } = listOf(req.query);
  const name = JUMP_NAME[kind][sort], letter = String(req.query.letter || "").toUpperCase();
  if (!name || letter.length !== 1 || !LETTERS.includes(letter)) return res.status(400).json({ error: "Give a letter, and a list sorted by name" });
  needDeep("Jumping to a letter needs");
  const total = Number((await fetchPage(0)).total) || 0;
  const load = async (offset) => ((await fetchPage(offset)).rows || []).map(name);
  res.json({ offset: await findLetter({ letter, total, load, asc }), total });
}));

// Play favourites by their deep-roon keys: an album, or a running order of tracks.
router.post("/api/favourites/play", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const z = zoneOf(b.zone_id);
  needDeep("Playing favourites needs");
  const mode = modeOf(b.mode);
  const isKey = (k) => typeof k === "string" && /^[0-9a-f-]{1,64}$/i.test(k);
  let play;
  if (b.kind === "album" && isKey(b.key)) play = () => deep.call("roon_play", { key: b.key, zone: z.display_name, mode });
  else if (b.kind === "tracks" && Array.isArray(b.keys) && b.keys.length && b.keys.every(isKey)) {
    play = () => playKeys(b.keys, z.display_name, mode);
  } else return res.status(400).json({ error: "Give an album key or a list of track keys" });
  const run = async () => ({ ok: true, result: await play() });
  res.json(await undoable(z.zone_id, run, { replacing: mode === "now" }));
}));

// Play and Shuffle on the Tracks page (public/js/tracks-view.js): the whole list as it's sorted and
// filtered, not only what the page has loaded. Play: its first PLAY_MAX tracks, in order. Shuffle:
// SHUFFLE_MAX drawn from all of it in a random order, from up to SHUFFLE_BLOCKS blocks of 100 picked
// at random over the list (all of a short one). Either replaces the queue, with Undo.
const SHUFFLE_MAX = 250, SHUFFLE_BLOCKS = 10;
const shuffled = (a) => {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
router.post("/api/favourites/play-list", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const { kind, fetchPage } = listOf(req.query);
  if (kind !== "tracks") return res.status(400).json({ error: "Only a list of tracks plays from here" });
  const z = zoneOf(b.zone_id);
  needDeep("Playing the list needs");
  const blocks = Math.ceil((Number((await fetchPage(0)).total) || 0) / 100);
  const keysOf = async (block) => ((await fetchPage(block * 100)).rows || []).map((x) => x.key).filter(Boolean);
  const read = async (list) => (await Promise.all(list.map(keysOf))).flat();
  const keys = b.shuffle === true
    ? shuffled(await read(shuffled([...Array(blocks).keys()]).slice(0, SHUFFLE_BLOCKS))).slice(0, SHUFFLE_MAX)
    : (await read([...Array(Math.min(blocks, Math.ceil(PLAY_MAX / 100))).keys()])).slice(0, PLAY_MAX);
  if (!keys.length) return res.status(404).json({ error: "No tracks to play" });
  const run = async () => ({ ok: true, count: keys.length, result: await playKeys(keys, z.display_name, "now") });
  res.json(await undoable(z.zone_id, run, { replacing: true }));
}));

module.exports = { router, SHUFFLE_MAX };
