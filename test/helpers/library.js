"use strict";
// A small library for Deep Roon stubs: albums, artists, tracks and plays, with
// sorting, the favourites filter and paging done the way deep-roon does them.

const albums = [
  { key: "101", title: "Rumours", artist: "Fleetwood Mac", year: 1977, format: "FLAC 96/24", image: "imgr", fav: true },
  { key: "102", title: "Abbey Road", artist: "The Beatles", year: 1969, format: "FLAC 44/16", image: "imga", fav: false },
  { key: "103", title: "Hounds of Love", artist: "Kate Bush", year: 1985, format: "FLAC 44/16", image: "imgh", fav: true },
];
const artists = [
  { key: "201", name: "Kate Bush", albums_in_library: 3, image: "ak" },
  { key: "202", name: "Fleetwood Mac", albums_in_library: 7, image: "af", fav: true },
  { key: "203", name: "The Beatles", albums_in_library: 12, image: "ab" },
];
const tracks = [
  { key: "301", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", album_key: "101", length: "4:14", format: "FLAC 96kHz 24bit", image: "imgr", fav: true },
  { key: "302", title: "Come Together", artist: "The Beatles", album: "Abbey Road", album_key: "102", length: "4:19", format: "FLAC 44.1kHz 16bit", image: "imga", fav: false },
  { key: "303", title: "Running Up That Hill", artist: "Kate Bush", album: "Hounds of Love", album_key: "103", length: "5:00", format: "FLAC 44.1kHz 16bit", image: "imgh", fav: true },
  { key: "304", title: "Hey Jude", artist: "Various Artists", track_artist: "The Beatles", album: "1", album_key: "104", length: "7:11", format: "FLAC 44.1kHz 16bit", image: "img1", fav: false },
];
// Roon's play history, newest first ("YYYY-MM-DD HH:MM" local time, as deep-roon gives it)
const plays = [
  { at: "2026-11-13 10:00", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", played_pct: 100, track_key: "301", album_key: "101", image: "imgr" },
  { at: "2026-11-12 09:00", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", played_pct: 20, track_key: "301", album_key: "101", image: "imgr" },
  { at: "2026-11-11 08:00", title: "Come Together", artist: "The Beatles", album: "Abbey Road", played_pct: 100, track_key: "302", album_key: "102", image: "imga" },
];

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function page(rows, args, sortKey) {
  const out = rows.slice();
  if (sortKey) out.sort((a, b) => cmp(sortKey(a), sortKey(b)) * (args.ascending === false ? -1 : 1));
  const offset = args.offset || 0, limit = args.limit || 50;
  return { total: out.length, offset, rows: out.slice(offset, offset + limit) };
}
// Albums, artists and tracks come in fixed blocks of `limit` (at most 100), whatever the offset:
// Deep Roon gives the block that the offset falls in, from that block's first row.
function block(rows, args, sortKey) {
  const limit = Math.min(args.limit || 50, 100);
  return page(rows, { ...args, limit, offset: Math.floor((args.offset || 0) / limit) * limit }, sortKey);
}
const hasText = (a, ...fields) => !a.text || fields.some((f) => String(f || "").toLowerCase().includes(a.text.toLowerCase()));
const playCount = (k) => plays.filter((p) => p.track_key === k).length;

/** Deep Roon tools for the library pages. Pass `big` to have N tracks (for paging). */
function libraryTools({ big } = {}) {
  const allTracks = big ? Array.from({ length: big }, (_, i) => ({ key: String(1000 + i), title: `Track ${String(i + 1).padStart(3, "0")}`, artist: "A", album: "B", album_key: "9", length: "3:00", format: "FLAC 44.1kHz 16bit" })) : tracks;
  return {
    roon_library: (a) => block(albums.filter((x) => (!a.favorites || x.fav) && hasText(a, x.title, x.artist)), a,
      { title: (x) => x.title, artist: (x) => x.artist, released: (x) => x.year, added: (x) => x.key, most_played: (x) => plays.filter((p) => p.album_key === x.key).length, random: null }[a.sort || "artist"]),
    roon_artists: (a) => block(artists.filter((x) => (!a.favorites || x.fav) && hasText(a, x.name)), a, { name: (x) => x.name, albums: (x) => x.albums_in_library }[a.sort || "name"]),
    roon_tracks: (a) => block(allTracks.filter((x) => (!a.favorites || x.fav) && hasText(a, x.title, x.artist)), a,
      { title: (x) => x.title, artist: (x) => x.track_artist || x.artist, album: (x) => x.album, most_played: (x) => playCount(x.key) }[a.sort || "title"]),
    // like deep-roon: `since` (YYYY-MM-DD) keeps only plays from that day on
    roon_history: (a) => { const p = page(plays.filter((x) => !a.since || x.at.slice(0, 10) >= a.since), a); return { total: p.total, plays: p.rows }; },
    roon_album: (a) => {
      const al = albums.find((x) => x.key === a.key) || { key: a.key, title: "1", year: 2000, format: "FLAC 44/16" };
      return { album: { key: al.key, title: al.title, year: al.year, format: al.format },
        tracks: tracks.filter((t) => t.album_key === a.key).map((t) => ({ key: t.key, title: t.title, length: t.length, ...(t.track_artist ? { track_artist: t.track_artist } : {}) })) };
    },
    roon_play: () => ({ started: true }),
    roon_play_tracks: () => ({ started: true }),
  };
}

module.exports = { block, albums, artists, tracks, plays, libraryTools };
