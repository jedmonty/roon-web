"use strict";
// Who made music with whom, from the library's tracks with their credits (Deep Roon's roon_tracks with
// `credits`, lib/deep-roon-patch.js). Two artists worked together when
//   album: an album is by both of them;
//   track: a track names both as its main artists;
//   guest: one of them is the main artist of a track on the other's album;
//   feature: one is credited as a guest or featured artist on a track of the other's (the weakest).
// These don't count:
//   - anything on a compilation: an album by nobody in particular, or filed under one artist who is on
//     less than half of it, with nobody else on half of it either;
//   - writing or producing: a composer meets the performers at the album (it's connected to both), not directly;
//   - a DJ's medley of several songs.
// Several people under one name ("Bryn Terfel - Malcolm Martineau") are taken as those people, where Roon knows them.

const { bareName } = require("./text");

// Roon's numbers for what a credit is for, as bits: a person can have several on one track
const WRITES = 1 << 1, MAIN = 1 << 3, PLAYS = (1 << 2) | (1 << 4) | (1 << 5); // conductor, performance, ensemble
const FEATURED = 1; // (0 isn't one of Roon's numbers)
const NOBODY = /^(various artists?|va|unknown artists?|unknown|original (?:[\w.]+ )*(?:cast|soundtrack)(?: recording)?)$/i; // ("Original Broadway Cast")
const isSomebody = (p) => !!(p && p.key && p.name && !NOBODY.test(p.name.trim()));

// Keeps of each track only what's needed here, with each person once however many credits name them.
function trackReader() {
  const people = new Map(); // key -> { key, name }
  const person = (p) => {
    let q = people.get(p.key);
    if (!q) people.set(p.key, q = { key: p.key, name: p.name });
    return q;
  };
  return { people, keep(t) {
    const on = new Map();
    for (const c of (t.credits || []).filter(isSomebody)) {
      const p = person(c); // (producers too: a name in a list of several may be known from there)
      const bits = (c.type >= 1 && c.type <= 5 ? 1 << c.type : 0) | (/feat|guest/i.test(c.role || "") ? FEATURED : 0);
      if (bits) on.set(p, (on.get(p) || 0) | bits);
    }
    return { title: t.title, album: t.album, album_key: String(t.album_key), by: (t.album_artists || []).filter(isSomebody).map(person), on };
  } };
}

// "A - B - C", "A|B" -> their names; null for one name
function severalNames(name) {
  const parts = name.split(/\s+[-–—/]\s+|\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
  return parts.length > 1 ? parts : null;
}
// A name of several -> those of them Roon knows: by the whole name, or by a surname among those on the album
function splitter(people) {
  const byName = new Map(), parts = new Map();
  for (const p of people.values()) {
    const names = severalNames(p.name);
    if (names) parts.set(p, names.map(bareName));
    else if (!byName.has(bareName(p.name))) byName.set(bareName(p.name), p);
  }
  return (p, cast) => {
    const names = parts.get(p);
    if (!names) return [p];
    const found = names.map((n) => n && (cast.find((q) => !parts.has(q) && (bareName(q.name) === n || bareName(q.name).endsWith(` ${n}`))) || byName.get(n))).filter(Boolean);
    return found.length ? [...new Set(found)] : [p];
  };
}

const isMedley = (t, mains, owners) => (t.title || "").split("/").length > 2 && mains.filter((p) => !owners.has(p)).length > 1;

// tracks: as trackReader keeps them. classical: the keys of the classical composers.
// { pairs: [{ a, b, album, track, guest, feature, example }], albums: Map of key -> { by: [person], various } }:
// `by` is everyone the album should be connected to, `various` a compilation.
function collaborations(tracks, { people, classical = new Set() }) {
  const pairs = new Map(), albums = new Map(), split = splitter(people), byAlbum = new Map();
  for (const t of tracks) (byAlbum.get(t.album_key) || byAlbum.set(t.album_key, []).get(t.album_key)).push(t);
  const meet = (x, y, kind, t) => {
    if (x === y) return;
    const [a, b] = x.key < y.key ? [x, y] : [y, x], id = `${a.key}|${b.key}`;
    let p = pairs.get(id);
    if (!p) pairs.set(id, p = { a, b, album: 0, track: 0, guest: 0, feature: 0, example: null });
    p[kind]++;
    if (!p.example) p.example = { kind, title: t.title || null, album: t.album || null };
  };
  const allPairs = (list, f) => list.forEach((x, i) => list.slice(i + 1).forEach((y) => f(x, y)));

  for (const [key, rows] of byAlbum) {
    const cast = [...new Set(rows.flatMap((t) => [...t.on.keys()]))];
    const owners = new Set(rows.flatMap((t) => t.by).flatMap((p) => split(p, cast)));
    // Each track's people, with names of several split; and how much of the album each is on
    const share = new Map(), all = new Map();
    const credited = [];
    for (const t of rows) {
      const on = new Map();
      for (const [p, bits] of t.on) for (const q of split(p, cast)) on.set(q, (on.get(q) || 0) | bits);
      if (!on.size) continue;
      credited.push({ t, on });
      for (const [p, bits] of on) {
        all.set(p, (all.get(p) || 0) | bits);
        if (bits & MAIN || owners.has(p)) share.set(p, (share.get(p) || 0) + 1);
      }
    }
    const half = credited.length / 2;
    const held = credited.filter(({ on }) => [...owners].some((p) => on.has(p))).length; // tracks with its own artists
    const various = !owners.size || (credited.length > 3 && held < half && ![...share.values()].some((n) => n >= half));
    // A composer as such: credited here for writing and not for playing; as a main artist too only if a classical
    // composer (Roon names Bach so; and it calls some pop singers classical composers, who may lack a playing credit)
    const onlyWrites = (p, bits) => (classical.has(p.key) ? !(bits & PLAYS) && (!bits || !!(bits & WRITES)) : !!(bits & WRITES) && !(bits & (PLAYS | MAIN)));
    const active = [...owners].filter((p) => !onlyWrites(p, all.get(p) || 0));
    // The album is its artists'; one filed under its composer alone, also its performers'
    const by = [...owners];
    if (!various && !active.length) by.push(...[...share].filter(([p, n]) => !owners.has(p) && n >= half).map(([p]) => p));
    albums.set(key, { by, various });
    if (various) continue;

    allPairs(active, (x, y) => meet(x, y, "album", rows[0]));
    for (const { t, on } of credited) {
      const mains = [...on].filter(([p, bits]) => bits & MAIN && !onlyWrites(p, bits)).map(([p]) => p);
      if (isMedley(t, mains, owners)) continue;
      const isMain = new Set(mains);
      allPairs(mains, (x, y) => { if (!owners.has(x) || !owners.has(y)) meet(x, y, "track", t); });
      for (const x of mains) if (!owners.has(x)) for (const y of active) if (!isMain.has(y)) meet(x, y, "guest", t);
      for (const [x, bits] of on) {
        if (!(bits & FEATURED) || bits & MAIN || owners.has(x)) continue;
        for (const y of mains.length ? mains : active) meet(x, y, "feature", t);
      }
    }
  }
  return { pairs: [...pairs.values()], albums };
}

// How strong a link is, for its place in a list and (later) its line on the map
const strength = (p) => p.album * 3 + p.track + p.guest + p.feature / 2;

module.exports = { trackReader, collaborations, strength, severalNames };
