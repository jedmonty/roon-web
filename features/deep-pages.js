"use strict";
// What artist, album and playlist pages add from Roon's internal protocol:
// biography, genres, similar artists and appearances; album reviews, details
// and track lengths; a playlist's albums and lengths.

const express = require("express");
const deep = require("../deeproon");
const { wrap } = require("../lib/http");
const { dimg, same, songKey } = require("../lib/text");
const { trackExtras, trackRow } = require("./track-extras");

const { ownPlaylistKey } = require("./playlists");

const router = express.Router();
const asked = (req, name) => String(req.query[name] || "").trim();
// Whether an answer is about this artist: Deep Roon also takes a part of another name for one.
const isAbout = (r, artist) => !!r.matched && same(r.matched.artist || "", artist);

// The search result a page is about. Deep Roon's search mixes artists, albums
// and tracks and gives 30 in all, so the right one can be missing: when none is
// an exact match, it's asked once more for that kind only. `nearly` is a looser
// match to settle for when neither search has an exact one.
// `low`: in the background lane, for what no one is waiting for.
async function findHit(kind, query, exact, nearly = () => false, { low = false } = {}) {
  const search = async (args) => ((await (low ? deep.callLow : deep.call).call(deep, "roon_search", { query, ...args })).rows || []).filter((r) => r.kind === kind);
  const first = await search({});
  const hit = first.find(exact);
  if (hit) return hit;
  const more = await search({ kind, limit: 100 }).catch(() => []);
  return more.find(exact) || first.find(nearly) || more.find(nearly) || null;
}

// An artist's page: biography, similar artists, influences and appearances (kept an hour).
const people = (list) => (list || []).slice(0, 12).map((x) => ({ name: x.name, image_src: dimg(x.image) }));
const artistInfo = (name) => deep.cached(`artist:${name.toLowerCase()}`, 3600000, async () => {
  const hit = await findHit("artist", name, (r) => same(r.name, name));
  if (!hit) return { found: false };
  // No biography (or Roon couldn't give one) still leaves the rest to show.
  let b = {};
  try { b = await deep.call("roon_bio", { key: hit.key }); } catch { /* keep going */ }
  const a = b.artist || {};
  const t = (b.texts || [])[0] || null;
  // Appearances: albums in the library that credit this artist (Roon's Focus
  // "performers" covers everyone credited, e.g. Benny Andersson on ABBA's
  // albums), except the artist's own albums, which the page already lists.
  let appearances = [];
  try {
    const l = await deep.call("roon_library", { artist: name, sort: "released", ascending: false, limit: 100 });
    if (isAbout(l, name)) {
      const own = (x) => String(x || "").split(/\s*\/\s*|,\s+/).some((p) => same(p, name));
      appearances = (l.rows || []).filter((x) => !own(x.artist))
        .map((x) => ({ title: x.title, artist: x.artist, year: x.year || null, image_src: dimg(x.image) }));
    }
  } catch { /* not credited anywhere, or Roon refused: no section */ }
  return {
    found: true,
    name: a.name || hit.name,
    country: a.country, from: a.from, active_since: a.active_since,
    genres: a.genres || [],
    image_src: dimg(a.image || hit.image),
    bio: t ? { text: t.text, author: t.author, source: t.source } : null, // all of it: a well-known artist's can be 36,000 characters
    similar: people(b.similar), influenced_by: people(b.influenced_by), influenced: people(b.influenced),
    appearances,
  };
});
router.get("/api/deep/artist", wrap(async (req, res) => {
  const name = asked(req, "name");
  if (!name || !deep.ready) return res.json({ found: false });
  res.json(await artistInfo(name));
}));

// Roon's own photos of some artists (?name=…&name=…), for the mosaic of an album by several: `found` is
// false for one Roon doesn't know, and left out when it couldn't be asked.
const artistPhoto = (name) => deep.cached(`artistphoto:${name.toLowerCase()}`, 86400000, async () => {
  const hit = await findHit("artist", name, (r) => same(r.name, name), undefined, { low: true });
  return { found: !!hit, image_src: hit ? dimg(hit.image) : null };
}, { background: true });
router.get("/api/deep/artist-photos", wrap(async (req, res) => {
  const names = [].concat(req.query.name || []).map((n) => String(n).slice(0, 300).trim()).filter(Boolean).slice(0, 10);
  const artists = [];
  for (const name of names) {
    let got = {};
    if (deep.ready) try { got = await artistPhoto(name); } catch { /* not known */ }
    artists.push({ name, ...got });
  }
  res.json({ artists });
}));

router.get("/api/deep/album", wrap(async (req, res) => {
  const title = asked(req, "title");
  const artist = asked(req, "artist");
  if (!title || !deep.ready) return res.json({ found: false });
  const data = await deep.cached(`album:${title.toLowerCase()}|${artist.toLowerCase()}`, 3600000, async () => {
    const hit = await findHit("album", artist ? `${title} ${artist}` : title,
      (r) => same(r.title, title) && (!artist || same(r.artist, artist)),
      (r) => same(r.title, title));
    if (!hit) return { found: false };
    let review = null;
    try {
      const rv = await deep.call("roon_review", { key: hit.key });
      const t = (rv.texts || [])[0];
      if (t) review = { text: t.text, author: t.author, source: t.source };
    } catch { /* no review for this album */ }
    // Each track's length, for the album page's Length column (Roon's browse rows have none).
    let tracks = [];
    try {
      const al = await deep.call("roon_album", { key: hit.key });
      tracks = (al.tracks || []).map((t) => ({ key: t.key || null, disc: t.disc || 1, n: t.n == null ? null : t.n, title: t.title, artist: t.track_artist || null, length: t.length || null }));
    } catch { /* no track details: the columns stay empty */ }
    return {
      found: true,
      title: hit.title, artist: hit.artist, year: hit.year, label: hit.label, format: hit.format,
      stars: hit.stars, genres: hit.genres || [], review, tracks,
    };
  });
  // Plays and last played change as music plays: added now, not kept with the album.
  res.json(data.found ? { ...data, tracks: (data.tracks || []).map((t) => withPlays(t, data.artist, data.title)) } : data);
}));

// The tracks on an album that credit an artist, for an album opened from their
// Appearances. Asked the way Appearances is (Roon's Focus on performers), but
// for tracks: in album order, page by page until the album has gone by.
const FEATURE_PAGES = 20; // of 100 tracks
router.get("/api/deep/featuring", wrap(async (req, res) => {
  const [artist, title, by] = ["artist", "title", "by"].map((k) => asked(req, k));
  if (!artist || !title || !deep.ready) return res.json({ found: false });
  let data;
  try {
    data = await deep.cached(`featuring:${JSON.stringify([artist, title, by]).toLowerCase()}`, 3600000, async () => {
      const onAlbum = (x) => same(x.album, title) && (!by || same(x.artist, by));
      const tracks = [];
      for (let p = 0; p < FEATURE_PAGES; p++) {
        const r = await deep.call("roon_tracks", { artist, sort: "album", ascending: true, limit: 100, offset: p * 100 });
        if (!isAbout(r, artist)) return { found: false };
        const rows = r.rows || [];
        tracks.push(...rows.filter(onAlbum).map((x) => ({ key: x.key || null, title: x.title })));
        if (rows.length < 100 || (tracks.length && !same(rows[rows.length - 1].album, title))) break;
      }
      return { found: true, tracks };
    });
  } catch { return res.json({ found: false }); } // the album page does without
  let image = null;
  try { image = (await artistInfo(artist)).image_src || null; } catch { /* initials instead */ }
  res.json({ ...data, artist, image_src: image });
}));

// Every track that credits an artist, by title, for the page of one with no
// albums of their own (it lists these instead).
const ARTIST_TRACK_PAGES = 10; // of 100 tracks
const byTitle = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const artistTracks = (name) => deep.cached(`artisttracks:${name.toLowerCase()}`, 3600000, async () => {
  const rows = [];
  let total = 0;
  for (let p = 0; p < ARTIST_TRACK_PAGES; p++) {
    const r = await deep.call("roon_tracks", { artist: name, sort: "title", ascending: true, limit: 100, offset: p * 100 });
    if (!isAbout(r, name)) return { found: false };
    const got = r.rows || [];
    rows.push(...got.filter((x) => x.key));
    total = Number(r.total) || rows.length;
    if (got.length < 100) break;
  }
  return { found: true, total, rows: rows.sort((a, b) => byTitle.compare(a.title || "", b.title || "")) };
});
router.get("/api/deep/artist-tracks", wrap(async (req, res) => {
  const name = asked(req, "name");
  if (!name || !deep.ready) return res.json({ found: false });
  let data;
  try { data = await artistTracks(name); } catch { return res.json({ found: false }); } // the page does without
  res.json(data.found ? { ...data, rows: data.rows.map(trackRow) } : data); // plays change as music plays: added now
}));

// An artist's top 10, from all the library's albums they're credited on: Roon's most popular; if that
// isn't enough to fill it (Roon knows no popularity for some), the ones played most here, then A–Z.
const TOP = 10;
const popularTracks = (name) => deep.cached(`artistpopular:${name.toLowerCase()}`, 3600000, async () => {
  const r = await deep.call("roon_tracks", { artist: name, sort: "popular", ascending: false, limit: 100, offset: 0 });
  if (!isAbout(r, name)) return { found: false };
  return { found: true, rows: (r.rows || []).filter((x) => x.key && x.popularity > 0) };
});
router.get("/api/deep/artist-top", wrap(async (req, res) => {
  const name = asked(req, "name");
  if (!name || !deep.ready) return res.json({ found: false });
  const rows = [], by = [], songs = new Set();
  // The same song from another album isn't listed twice: the first (its most popular, or most played) stands for it.
  const fill = (from, list) => {
    for (const x of list) {
      if (rows.length >= TOP) break;
      const song = songKey(x.title);
      if (songs.has(song)) continue;
      songs.add(song);
      rows.push(x);
      if (!by.includes(from)) by.push(from);
    }
  };
  let found = false;
  try {
    const p = await popularTracks(name);
    found = p.found;
    fill("popular", (p.rows || []).map(trackRow));
  } catch { /* from the plays, then */ }
  if (rows.length < TOP) {
    try {
      const all = await artistTracks(name), list = (all.rows || []).map(trackRow);
      found = found || all.found;
      fill("played", list.filter((x) => x.plays > 0).sort((a, b) => b.plays - a.plays || (b.last_played || 0) - (a.last_played || 0)));
      fill("title", list);
    } catch { /* as many as there are */ }
  }
  res.json(found ? { found, by, rows } : { found: false });
}));

// Play count and last played for one track (from the connector's play stats).
function withPlays(t, artist, album) {
  const ex = trackExtras({ track_key: t.key, title: t.title, artist, album });
  return { ...t, plays: ex.plays, last_played: ex.last_played };
}

// A playlist's tracks as the playlist page shows them: album (and whose it
// is), length, year, plays and last played, in playlist order. Roon's browse
// rows have only title and artists. Without our addition Deep Roon gives the first 300 tracks only, and refuses to be asked for more.
const PLAYLIST_MOST = 5000;
const playlistTracks = (key) => deep.call("roon_playlist", { key, limit: PLAYLIST_MOST })
  .catch((e) => { if (!/limit|300|too.?big/i.test(e.message)) throw e; return deep.call("roon_playlist", { key, limit: 300 }); });
router.get("/api/deep/playlist", wrap(async (req, res) => {
  const name = asked(req, "name");
  if (!name || !deep.ready) return res.json({ found: false });
  let data;
  try {
    data = await deep.cached(`playlist:${name.toLowerCase()}`, 5 * 60000, () => playlistTracks(name));
  } catch { return res.json({ found: false }); } // renamed or gone: the page shows Roon's rows alone
  res.json({
    found: true,
    own_key: await ownPlaylistKey(name), // to take tracks out of it; null if it isn't one Roon Web can change
    total: Number(data.total) || 0,
    rows: (data.rows || []).map((x) => {
      const artist = x.track_artist || x.artist || "";
      const ex = trackExtras({ track_key: x.key, album_key: x.album_key, title: x.title, artist, album: x.album });
      return {
        key: x.key || null, title: x.title, artist, album: x.album || null, album_artist: x.artist || null, length: x.length || null,
        year: ex.year, plays: ex.plays, last_played: ex.last_played, format: ex.format, image_src: dimg(x.image),
      };
    }),
  });
}));

module.exports = { findHit, router };
