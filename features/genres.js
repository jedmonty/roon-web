"use strict";
// Genres: where each genre sits in Roon's Genres browser, a photo for every
// genre tile, a genre page's shelves, and "Genres for you" on Home.

const path = require("path");
const express = require("express");
const deep = require("../deeproon");
const { DATA_DIR } = require("../lib/context");
const { requireCore, wrap } = require("../lib/http");
const { dimg } = require("../lib/text");
const { jsonStore } = require("../lib/json-store");
const { inSession, browseAndLoad, inChild, browsePath } = require("../lib/browse");
const { coreImageExists } = require("./images");
const { Memo } = require("../lib/memo");

const router = express.Router();
// Genre pages' shelves (10 minutes)
const cache = new Memo({ max: 200 });

// Which top-level genre each sub-genre sits under in Roon's Genres browser,
// so a tile or a genre pill can open the right page. Every genre is opened once to read it, which takes a
// while in a library with hundreds, so nobody waits for that: it's kept on disk, read soon after the start
// (server.js) and again in the background once it's a day old. Only the very first time is it waited for.
const TREE_TTL = 86400000, TREE_RETRY = 10 * 60000;
const treeStore = jsonStore(path.join(DATA_DIR, "genre-tree.json"));
let tree = treeStore.data.tree ? Object.assign(Object.create(null), treeStore.data.tree) : null;
let readingTree = null, treeTried = 0;
function getGenreTree() {
  if (!tree) return readGenreTree();
  if (Date.now() - treeStore.data.at > TREE_TTL && Date.now() - treeTried > TREE_RETRY) readGenreTree().catch((e) => console.warn(`[genres] ${e.message}`));
  return Promise.resolve(tree);
}
function readGenreTree() {
  treeTried = Date.now();
  if (!readingTree) {
    readingTree = walkGenres().then((m) => {
      if (!Object.keys(m).length) return tree || m; // nothing there: not kept
      tree = m;
      Object.assign(treeStore.data, { at: Date.now(), tree: m });
      treeStore.save();
      return m;
    }).finally(() => { readingTree = null; });
  }
  return readingTree;
}
function walkGenres() {
  const base = { hierarchy: "genres", multi_session_key: "genre-map" };
  return inSession(base.multi_session_key, async () => {
    const m = Object.create(null);
    // Genres nest up to three deep (Pop/Rock → Alternative/Indie Rock → College Rock).
    // A genre's page lists its sub-genres with "N Artists, N Albums" subtitles.
    const isGenre = (i) => i.hint === "list" && !/^(artists|albums)$/i.test(i.title);
    const hasAlbums = (i) => /\d+ Albums?/i.test(i.subtitle || "");
    const walk = async (items, trail) => {
      for (const g of items) {
        if (!isGenre(g)) continue;
        const p = [...trail, g.title];
        const k = g.title.toLowerCase();
        if (!m[k]) m[k] = { name: g.title, path: p };
        if (p.length >= 3 || (trail.length && !hasAlbums(g))) continue;
        await inChild(base, g, 300, (sub) => walk((sub.items || []).filter(hasAlbums), p));
      }
    };
    const root = await browseAndLoad({ ...base, pop_all: true }, 200);
    await walk(root.items || [], []);
    return m;
  });
}

// Where a genre sits in Roon's Genres browser ("Art Rock" → ["Pop/Rock",
// "Art Rock"]), for opening a genre page straight from an artist's genre pills.
router.get("/api/genre-path", requireCore, wrap(async (req, res) => {
  const name = String(req.query.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });
  const hit = (await getGenreTree())[name.toLowerCase()];
  res.json(hit ? { name: hit.name, path: hit.path } : { name, path: null });
}));

// A photo for any genre tile: the artist you play most in that genre. Roon's
// own genre photos aren't available to extensions. One deep-roon call per
// genre (~1.5 s), so results are kept on disk for a week.
const GENRE_IMG_TTL = 7 * 86400000;
const genreStore = jsonStore(path.join(DATA_DIR, "genre-images.json"));
const genreImages = genreStore.data;

// A genre's best artists for a photo, best first: artists behind the genre's
// most played albums (album genre tags are better than artist ones: Billy Joel
// is tagged Classical), then the genre's most played artists. `days` limits
// it to recent plays ("Genres for you"). Kept in genre-images.json for a week,
// shared by the genre tiles and Genres for you. Throws if deep-roon can't answer.
async function genreArtists(name, days) {
  const ck = `~artists|${name.toLowerCase()}|${days || "all"}`;
  const hit = genreImages[ck];
  if (hit && Date.now() - hit.at < GENRE_IMG_TTL) return hit.list;
  const albumArtists = [];
  try {
    const al = await deep.call("roon_library", { genre: name, sort: "most_played", limit: 15, ...(days ? { played_within_days: days } : {}) });
    for (const a of al.rows || []) if (a.artist && !/various artists|^va$|unknown artist/i.test(a.artist)) albumArtists.push(a.artist.toLowerCase());
  } catch { /* fall back to the artist list alone */ }
  const r = await deep.call("roon_artists", { genre: name, sort: "most_played", limit: 30 });
  const rows = (r.rows || []).filter((a) => a.image && !/various artists/i.test(a.name));
  const rank = (a) => {
    const n = a.name.toLowerCase();
    const i = albumArtists.findIndex((x) => x === n || x.includes(n));
    return i < 0 ? 999 : i;
  };
  const list = rows.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i)
    .slice(0, 12).map(({ a }) => ({ name: a.name, image: a.image }));
  genreImages[ck] = { at: Date.now(), list };
  genreStore.save();
  return list;
}
// The first of a genre's artists, not in `exclude`, whose photo the Core serves.
async function pickGenreArtist(name, { days, exclude = new Set() } = {}) {
  const list = await genreArtists(name, days);
  const ordered = [...new Set([...list.filter((a) => !exclude.has(a.name)), ...list])];
  for (const a of ordered.slice(0, 8)) if (await coreImageExists(a.image)) return a;
  return null;
}

// A genre that genuinely has no usable photo is asked about again after a few
// hours (the library changes); a lookup that failed is never saved at all.
const GENRE_IMG_NONE_TTL = 6 * 3600000;
async function genreImage(name) {
  const k = name.toLowerCase();
  const hit = genreImages[k];
  if (hit && Date.now() - hit.at < (hit.image ? GENRE_IMG_TTL : GENRE_IMG_NONE_TTL)) return hit;
  // Avoid showing the same artist on two tiles.
  const used = new Set(Object.entries(genreImages).filter(([g]) => g !== k && !g.startsWith("~")).map(([, v]) => v.artist).filter(Boolean));
  let pick = null;
  try {
    pick = await pickGenreArtist(name, { exclude: used });
  } catch (e) {
    // deep-roon couldn't answer (not running, not enabled in Roon …): don't
    // remember this as "no photo", or the tile stays blank long after it's fixed.
    console.warn(`[genre images] ${name}: ${e.message}`);
    return hit || { artist: null, image: null };
  }
  genreImages[k] = { at: Date.now(), artist: pick ? pick.name : null, image: pick ? pick.image : null };
  genreStore.save();
  return genreImages[k];
}

router.post("/api/genre-images", wrap(async (req, res) => {
  const names = ((req.body || {}).names || []).filter((n) => typeof n === "string" && n.trim()).slice(0, 12);
  if (!deep.ready) return res.json({ available: false, images: {} });
  const images = {};
  for (const n of names) {
    const g = await genreImage(n.trim());
    images[n] = g.image ? { image_src: dimg(g.image), artist: g.artist } : null;
  }
  res.json({ available: true, images });
}));

// Shelves for a genre's page: its albums and artists, best first. Browsed in a
// separate session so the page's own browse stack isn't disturbed. Two tabs
// opening the same genre share one walk.
router.post("/api/genre-shelves", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const gpath = (Array.isArray(b.path) ? b.path : []).filter((s) => typeof s === "string").slice(0, 4);
  if (!gpath.length) return res.status(400).json({ error: "path required" });
  const key = `shelves|${gpath.join("\u0001").toLowerCase()}`;
  const all = await cache.get(key, 10 * 60000, () => genreShelves(gpath, `${b.session || "default"}:gshelf`));
  // The shelves have 20 of each; the page's mosaic, without Deep Roon, all that were read (all: true)
  res.json(b.all === true ? all : { ...all, albums: all.albums.slice(0, 20), artists: all.artists.slice(0, 20) });
}));
async function genreShelves(gpath, session) {
  const base = { hierarchy: "genres", multi_session_key: session };
  const data = await inSession(base.multi_session_key, async () => {
    const g = await browsePath(base, gpath, 300);
    const out = { subtitle: g.list ? g.list.subtitle : null, albums: [], artists: [], albums_total: 0, artists_total: 0 };
    const child = (t) => (g.items || []).find((i) => i.hint === "list" && i.title.toLowerCase() === t);
    for (const kind of ["albums", "artists"]) {
      const it = child(kind);
      if (!it) continue;
      await inChild(base, it, 200, (r) => {
        out[kind] = (r.items || []).filter((i) => i.hint === "list")
          .map((i) => ({ title: i.title, subtitle: i.subtitle, image_key: i.image_key }));
        out[`${kind}_total`] = r.list ? r.list.count : out[kind].length;
      });
    }
    return out;
  });
  // Artists: most albums first (subtitles read "58 Albums").
  const n = (s) => Number((/(\d+)/.exec(s || "") || [])[1] || 0);
  data.artists.sort((x, y) => n(y.subtitle) - n(x.subtitle) || (y.image_key ? 1 : 0) - (x.image_key ? 1 : 0));
  // Albums: the ones you play most first, when deep-roon is available.
  if (deep.ready && data.albums.length > 1) {
    try {
      const leaf = gpath[gpath.length - 1];
      const r = await deep.cached(`gplayed:${leaf.toLowerCase()}`, 3600000,
        () => deep.call("roon_library", { genre: leaf, sort: "most_played", limit: 100 }));
      const order = new Map((r.rows || []).map((a, i) => [a.title.toLowerCase(), i]));
      const rank = (a) => (order.has(a.title.toLowerCase()) ? order.get(a.title.toLowerCase()) : 1000);
      data.albums.sort((x, y) => rank(x) - rank(y));
    } catch { /* keep Roon's order */ }
  }
  return data;
}

// Sub-genres you play more than your library alone would suggest, each with a
// photo of the artist you play most in it. Takes ~10 s through deep-roon, so
// the result is kept for 6 hours and refreshed in the background.
let gfy = { at: 0, data: null, pending: null };
async function computeGenresForYou() {
  const [played, lib, tree] = await Promise.all([
    deep.call("roon_focus", { played_within_days: 90, limit: 200 }),
    deep.call("roon_focus", { limit: 200 }),
    getGenreTree().catch(() => ({})),
  ]);
  const libCount = new Map();
  for (const g of [...(lib.genres || []), ...(lib.sub_genres || [])]) libCount.set(g.name.toLowerCase(), g.albums);
  const playedTotal = played.total_albums || 1, libTotal = lib.total_albums || 1;
  const rank = (list) => (list || [])
    .filter((g) => g.albums >= 3)
    .map((g) => {
      const inLib = libCount.get(g.name.toLowerCase()) || g.albums;
      const lift = (g.albums / playedTotal) / (inLib / libTotal); // >1: you play it more than its share of the library
      return { name: g.name, plays: g.albums, score: lift * Math.sqrt(g.albums), node: tree[g.name.toLowerCase()] };
    })
    .sort((a, b) => b.score - a.score);
  // Specific sub-genres first (like Roon's own picks); broad genres only to fill gaps.
  const candidates = [...rank(played.sub_genres), ...rank(played.genres)];

  const picked = [], perParent = new Map(), usedArtists = new Set();
  for (const c of candidates) {
    if (picked.length >= 10) break; // the home page shows 9 or 10 depending on width
    const parent = c.node ? c.node.path[0] : c.name;
    if ((perParent.get(parent) || 0) >= 5) continue; // keep the mix varied: at most half from one parent genre
    let artist = null;
    try {
      // Prefer an artist whose albums you actually played in this genre lately
      // (genre tags on artists are loose: ABBA turns up under R&B).
      artist = await pickGenreArtist(c.name, { days: 90, exclude: usedArtists });
      if (artist && usedArtists.has(artist.name)) artist = null; // only a repeat was left
    } catch { /* no artists for this genre */ }
    if (!artist) continue; // a tile without a photo wouldn't look right
    usedArtists.add(artist.name);
    perParent.set(parent, (perParent.get(parent) || 0) + 1);
    picked.push({
      name: c.name, plays: c.plays, artist: artist.name, image_src: dimg(artist.image),
      path: c.node ? c.node.path : null,
    });
  }
  return { available: true, days: 90, genres: picked };
}

router.get("/api/genres-for-you", wrap(async (req, res) => {
  if (!deep.ready) return res.json({ available: false });
  // The last result survives a restart (kept with the genre photos).
  if (!gfy.data && genreImages["~gfy"]) gfy = { ...genreImages["~gfy"], pending: null };
  const fresh = Date.now() - gfy.at < 6 * 3600000;
  if (!gfy.pending && (!fresh || !gfy.data)) {
    gfy.pending = computeGenresForYou()
      .then((data) => {
        gfy = { at: Date.now(), data, pending: null };
        genreImages["~gfy"] = { at: gfy.at, data };
        genreStore.save();
        return data;
      })
      .catch((e) => { gfy.pending = null; throw e; });
    gfy.pending.catch((e) => console.warn("[genres for you]", e.message));
  }
  // Serve the last result straight away if there is one; otherwise wait.
  res.json(gfy.data || await gfy.pending);
}));

module.exports = { router, genreImages, getGenreTree };
