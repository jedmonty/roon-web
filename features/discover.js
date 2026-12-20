"use strict";
// The Discover page: the things Roon's own Discover page shows (artists,
// collaborations, albums, genres, labels, decades and works from the library, a
// random selection every time). The official API has none of it: it comes from
// Deep Roon, through Roon Web's own addition (lib/deep-roon-patch.js). Roon
// sends a list per kind; this deals them out into one mixed run of tiles.

const express = require("express");
const deep = require("../deeproon");
const { wrap } = require("../lib/http");
const { dimg } = require("../lib/text");

const router = express.Router();

const PER_KIND = 100; // asked of Roon: few albums came out in any one month, so this many to find some from this one
const DECK = 160;     // tiles in one answer; the page shows them as you scroll, then asks again

// How often each kind comes by, against the others. One that runs out, or that Roon has none of, drops out.
const SHARES = {
  artist: 10, collab: 8, genreDecade: 7, past: 5, month: 4, work: 4, musician: 4, genre: 4, labelDecade: 4,
  label: 2, decade: 2, playedGenre: 3, added: 3, released: 3, blast: 3, hotTrack: 2,
};

const people = (names) => [...new Set((names || []).filter(Boolean))].slice(0, 4);
// Deep Roon's genre and label filters take several names with commas between them, so one with a comma in it can't be asked for.
const canFilter = (name) => !!name && !String(name).includes(",");
const isDecade = (d) => Number.isInteger(d) && d >= 1000 && d <= 2100 && d % 10 === 0;

/** Roon's lists as tiles, by kind. `now` decides which albums came out "this month". */
function tilesOf(r, now = new Date()) {
  const list = (name, make) => (Array.isArray(r[name]) ? r[name] : []).map(make).filter((t) => t && t.image_src);
  const person = (kind) => (p) => p.name && !/^various artists$/i.test(p.name) && { id: `${kind}:${p.name}`, kind, title: p.name, image_src: dimg(p.image) };
  const track = (kind) => (t) => t.title && t.album && {
    id: `${kind}:${t.title}:${t.album}`, kind, title: t.title, artists: people(t.performers && t.performers.length ? t.performers : [t.artist]),
    album: t.album, artist: t.album_artist || t.artist || "", key: t.key || null, image_src: dimg(t.image),
  };
  const album = (why, extra = () => ({})) => (x) => {
    const a = x.album && x.album.title ? x.album : x;
    return a.title && { id: `album:${a.title}:${a.artist || ""}`, kind: "album", why, title: a.title, artist: a.artist || "", year: a.year || null, key: a.key || null, image_src: dimg(a.image), ...extra(x) };
  };
  // A genre, label or decade shows its own picture, or else its album's cover
  const group = (kind, name, dated) => (x) => {
    const title = name ? x[name] : null;
    if ((name && !title) || (dated && !isDecade(x.decade)) || ((dated || kind === "label") && name && !canFilter(title))) return null;
    return { id: [kind, title, dated ? x.decade : ""].join(":"), kind, title, decade: dated ? x.decade : null, image_src: dimg(x.genre_image) || dimg((x.album || {}).image) };
  };
  const thisMonth = (a) => Number(String(a.released || "").slice(5, 7)) === now.getMonth() + 1;
  const past = Array.isArray(r.past) ? r.past : [];
  return {
    artist: list("artists", person("artist")),
    musician: list("musicians", person("musician")),
    collab: list("collaborations", track("collab")),
    hotTrack: list("hot_tracks", track("track")),
    work: list("works", (w) => w.title && people(w.composers).length && { id: `work:${w.title}:${w.composers[0]}`, kind: "work", title: w.title, artists: people(w.composers), image_src: dimg(w.image) }),
    month: past.filter(thisMonth).map(album("month")).filter((t) => t && t.image_src),
    past: past.filter((a) => !thisMonth(a)).map(album("past")).filter((t) => t && t.image_src),
    added: list("added", album("added")),
    released: list("released", album("released")),
    blast: list("blast", album("blast")),
    playedGenre: list("played_genres", album("genre", (x) => ({ genre: x.genre || "" }))),
    label: list("labels", group("label", "label")),
    labelDecade: list("label_decades", group("label", "label", true)),
    genre: list("genres", group("genre", "genre")),
    genreDecade: list("genre_decades", group("genre", "genre", true)),
    decade: list("decades", group("decade", null, true)),
  };
}

/** One run of up to `size` tiles from the piles, every kind coming by as often as its share says,
 *  spread evenly; nothing twice, and no picture twice. */
function weave(piles, size = DECK, shares = SHARES) {
  const left = Object.entries(piles).map(([kind, tiles]) => ({ tiles: [...tiles], share: shares[kind] || 1, due: 0 }));
  const out = [], ids = new Set(), pictures = new Set();
  while (out.length < size) {
    const on = left.filter((p) => p.tiles.length);
    if (!on.length) break;
    const total = on.reduce((n, p) => n + p.share, 0);
    for (const p of on) p.due += p.share;
    const next = on.reduce((a, b) => (b.due > a.due ? b : a));
    next.due -= total;
    let t;
    do t = next.tiles.shift(); while (t && (ids.has(t.id) || pictures.has(t.image_src)));
    if (!t) continue;
    ids.add(t.id);
    pictures.add(t.image_src);
    out.push(t);
  }
  return out;
}

const discoverReady = () => deep.ready && deep.has("roon_discover");
router.get("/api/discover", wrap(async (req, res) => {
  if (!discoverReady()) return res.json({ available: false, deep: !!deep.ready, tiles: [] });
  const r = await deep.call("roon_discover", { limit: PER_KIND });
  if (r.available === false) return res.json({ available: false, deep: true, tiles: [] }); // a Roon that no longer has it
  res.set("Cache-Control", "no-store"); // another selection every time
  res.json({ available: true, tiles: weave(tilesOf(r)) });
}));

module.exports = { router, tilesOf, weave, isDecade };
