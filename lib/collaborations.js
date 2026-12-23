"use strict";
// Who made music with whom, from the library's tracks with their credits (Deep Roon's roon_tracks with
// `credits`, lib/deep-roon-patch.js). Two artists worked together when
//   album: an album is by both of them;
//   track: a track names both as its main artists;
//   guest: one of them is the main artist of a track on the other's album.
// Being on the same compilation isn't working together, and neither is writing or producing.

const MAIN = 3; // Roon's number for a "main artist" credit
const NOBODY = /^(various artists?|va|unknown artists?|unknown)$/i;
const isSomebody = (p) => !!(p && p.key && p.name && !NOBODY.test(p.name.trim()));
const once = (people) => [...new Map(people.map((p) => [p.key, p])).values()];

const artistsOfAlbum = (t) => once((t.album_artists || []).filter(isSomebody));
const artistsOfTrack = (t) => once((t.credits || []).filter((c) => c.type === MAIN && isSomebody(c)));

// Map of "key|key" -> { a, b, album, track, guest, albums, example }: a and b are { key, name }; album, track
// and guest count each kind (albums for the first, tracks for the others); albums: the keys of the albums it was on.
function collaborations(tracks) {
  const pairs = new Map();
  const meet = (x, y, kind, t) => {
    if (x.key === y.key) return;
    const [a, b] = x.key < y.key ? [x, y] : [y, x], id = `${a.key}|${b.key}`;
    let p = pairs.get(id);
    if (!p) pairs.set(id, p = { a: { key: a.key, name: a.name }, b: { key: b.key, name: b.name }, album: 0, track: 0, guest: 0, albums: new Set(), example: null });
    p[kind]++;
    p.albums.add(t.album_key);
    if (!p.example) p.example = { kind, title: t.title, album: t.album || null };
  };
  const met = new Set(); // albums whose own artists have been paired
  for (const t of tracks) {
    const on = artistsOfAlbum(t), by = artistsOfTrack(t), onIt = new Set(on.map((p) => p.key)), byIt = new Set(by.map((p) => p.key));
    if (!met.has(t.album_key)) {
      met.add(t.album_key);
      on.forEach((x, i) => on.slice(i + 1).forEach((y) => meet(x, y, "album", t)));
    }
    by.forEach((x, i) => by.slice(i + 1).forEach((y) => { if (!onIt.has(x.key) || !onIt.has(y.key)) meet(x, y, "track", t); }));
    for (const x of by) if (!onIt.has(x.key)) for (const y of on) if (!byIt.has(y.key)) meet(x, y, "guest", t);
  }
  return pairs;
}

module.exports = { collaborations, artistsOfAlbum, artistsOfTrack, isSomebody, MAIN };
