"use strict";
// Listen Later: Roon's own list of what's marked to hear another time, and marking something or taking it off.
// The official API has neither, so both go through Deep Roon. It marks albums and tracks; artists need a small
// patch (lib/deep-roon-patch.js). What has been heard since is not listed, as Roon counts it as done.

const express = require("express");
const deep = require("../deeproon");
const { wrap, HttpError, needDeep } = require("../lib/http");
const { dimg, same, namesIn, norm } = require("../lib/text");
const { findTrack } = require("../lib/find-track");
const { findHit } = require("./deep-pages");

const router = express.Router();
const KINDS = ["artist", "album", "track"];
const str = (v) => (typeof v === "string" ? v.trim().slice(0, 500) : "");

const ROWS = {
  artist: (x) => ({ name: x.name, albums: x.albums_in_library || 0 }),
  album: (x) => ({ title: x.title, artist: x.artist || "", year: x.year || null, format: x.format || null }),
  track: (x) => ({ title: x.title, artist: x.track_artist || x.artist || "", album: x.album || null, album_artist: x.artist || null, length: x.length || null, format: x.format || null }),
};
// Newest first, as Deep Roon gives it. `others`: how many it has of what this page doesn't show (compositions, playlists …)
router.get("/api/later", wrap(async (req, res) => {
  if (!deep.ready || !deep.has("roon_listen_later")) return res.json({ available: false });
  const rows = (await deep.cached("later", 30000, () => deep.call("roon_listen_later", {}))).rows || [];
  const of = (kind) => rows.filter((x) => x.kind === kind && x.key).map((x) => ({ key: String(x.key), ...ROWS[kind](x), image_src: dimg(x.image), added: x.added || null }));
  const lists = { artists: of("artist"), albums: of("album"), tracks: of("track") };
  res.json({ available: true, ...lists, others: rows.length - lists.artists.length - lists.albums.length - lists.tracks.length });
}));

// Roon's key for what a menu only knows by name: in the library, or else in Roon's search, which has the streaming
// services too (what to hear later often isn't in the library yet). Only an exact match: { key }, { choices } or {}.
async function find({ kind, title, artist, album }) {
  if (kind === "track") {
    const got = await findTrack({ title, artist, album });
    if (got.key || got.choices.length) return got;
    const who = namesIn(artist), hit = await findHit("track", `${title} ${artist}`.trim(), (r) => norm(r.title) === norm(title)
      && [...namesIn(r.artist, r.track_artist)].some((n) => who.has(n)) && (!album || same(r.album || "", album)));
    return hit || {};
  }
  if (kind === "album") {
    const match = (x) => same(x.title, title) && (!artist || same(x.artist, artist));
    const rows = (await deep.call("roon_library", { text: title, compact: true, limit: 500 })).rows || [];
    return rows.find(match) || await findHit("album", `${title} ${artist}`.trim(), match) || {};
  }
  const match = (x) => same(x.name, title);
  for (const composers of [{}, { composers: true }]) {
    const hit = ((await deep.call("roon_artists", { text: title, ...composers, limit: 100 })).rows || []).find(match);
    if (hit) return hit;
  }
  return await findHit("artist", title, match) || {};
}

// { kind, on, key } or, without a key, its title (or name), artist and album. Answers { ok: true, on, key }, or
// { ok: false, choices }: which of these tracks is meant?
router.post("/api/later", wrap(async (req, res) => {
  const b = req.body || {}, kind = str(b.kind), on = b.on !== false;
  const x = { kind, title: str(b.title), artist: str(b.artist), album: str(b.album) };
  let key = str(b.key);
  if (!KINDS.includes(kind)) throw new HttpError(400, "Give a kind: artist, album or track");
  if (key ? /\s/.test(key) : !x.title) throw new HttpError(400, "Give a key, or a title");
  needDeep("Listen Later needs", deep.ready && deep.has("roon_listen_later_set"));
  if (!key) {
    const found = await find(x);
    if (found.choices) {
      return res.json({ ok: false, choices: found.choices.map((r) => ({
        key: String(r.key), title: r.title, artist: r.track_artist || r.artist || null, album: r.album || null, length: r.length || null, format: r.format || null,
      })) });
    }
    if (!found.key) throw new HttpError(404, `Roon has no ${kind} called “${x.title}”${x.artist ? ` by ${x.artist}` : ""} to listen to later`);
    key = String(found.key);
  }
  let r;
  try { r = await deep.call("roon_listen_later_set", { kind, key, on }); } finally { deep.invalidate("later"); }
  if (r.ok === false) throw new HttpError(502, `Roon didn’t ${on ? "add it to" : "take it off"} Listen Later`);
  res.json({ ok: true, on, key });
}));

module.exports = { router };
