"use strict";
// The heart on an album, artist or composer page, and on the track in Now
// Playing: whether it's hearted in Roon, and hearting / un-hearting it. Roon Web is otherwise read-only for hearts;
// this is the one place it writes them, only when asked to by a click.
// The favourites lists (Albums / Artists / Composers pages) are cached for a
// minute: a change forgets them at once (lib/freshness), so the next look is up to date.

const express = require("express");
const deep = require("../deeproon");
const { wrap, NO_DEEP } = require("../lib/http");
const { same } = require("../lib/text");
const { libraryChanged } = require("../lib/freshness");
const { findTrack } = require("../lib/find-track");

const router = express.Router();

const KINDS = ["album", "artist", "composer", "track"];

// Roon's own key for the thing, and whether it's hearted. Fresh each time (a heart
// can be changed in a Roon app too): two small queries.
async function lookup(kind, title, artist, album) {
  if (kind === "track") {
    const { key } = await findTrack({ title, artist, album });
    if (!key) return null; // not in the library, or several fit: no heart rather than the wrong one's
    const f = await deep.call("roon_tracks", { text: title, favorites: true, sort: "popular", limit: 100 });
    return { key, favorite: (f.rows || []).some((x) => String(x.key) === key) };
  }
  if (kind === "album") {
    const match = (x) => same(x.title, title) && (!artist || same(x.artist, artist));
    // compact: only key, title and artist, but 500 albums at a time instead of
    // 100. Plenty of albums share a title like "Greatest Hits".
    const q = { text: title, compact: true, limit: 500 };
    const r = await deep.call("roon_library", q);
    const hit = (r.rows || []).find(match);
    if (!hit) return null;
    const f = await deep.call("roon_library", { ...q, favorites: true });
    return { key: hit.key, favorite: (f.rows || []).some((x) => x.key === hit.key) };
  }
  // An artist page may be for someone Roon lists only as a composer: try both.
  for (const composers of kind === "composer" ? [true] : [false, true]) {
    const q = { text: title, ...(composers ? { composers: true } : {}), limit: 100 };
    const hit = ((await deep.call("roon_artists", q)).rows || []).find((x) => same(x.name, title));
    if (!hit) continue;
    const f = await deep.call("roon_artists", { ...q, favorites: true });
    return { key: hit.key, favorite: (f.rows || []).some((x) => x.key === hit.key) };
  }
  return null;
}

function params(src) {
  const kind = String(src.kind || "");
  const title = String(src.title || src.name || "").trim();
  const artist = String(src.artist || "").trim(), album = String(src.album || "").trim();
  return KINDS.includes(kind) && title ? { kind, title, artist, album } : null;
}
const WANTED = "Give a kind (album, artist, composer or track) and a title or name";

router.get("/api/favourite", wrap(async (req, res) => {
  const p = params(req.query);
  if (!p) return res.status(400).json({ error: WANTED });
  if (!deep.ready) return res.json({ found: false });
  let found = null;
  try { found = await lookup(p.kind, p.title, p.artist, p.album); } catch { /* unknown: no heart shown */ }
  res.json(found ? { found: true, favorite: found.favorite } : { found: false });
}));

router.post("/api/favourite", wrap(async (req, res) => {
  const p = params(req.body || {});
  if (!p) return res.status(400).json({ error: WANTED });
  if (!deep.ready) return res.status(503).json({ error: "Hearts need Deep Roon, which isn’t running", ...NO_DEEP });
  const on = (req.body || {}).on !== false;
  const found = await lookup(p.kind, p.title, p.artist, p.album);
  if (!found) return res.status(404).json({ error: `Roon has no ${p.kind} called ${p.title}` });
  const r = await deep.call("roon_favorite", { kind: p.kind, key: found.key, on });
  // The lists that show hearts are stale now.
  libraryChanged();
  res.json({ ok: r.ok !== false, favorite: r.favorite === undefined ? on : !!r.favorite, note: r.note });
}));

module.exports = { router };
