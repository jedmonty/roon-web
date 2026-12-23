"use strict";
// "Add to playlist" in a track's menu: your own Roon playlists, and adding a
// track to one. The official API can't do either, so both go through Deep Roon.
// It only edits Roon's own playlists (not imported or smart ones, nor your Qobuz and
// TIDAL ones, which Deep Roon could change at the service too), and only when asked to by a click. Adding is the one edit Roon Web makes to a
// playlist: the other editing tools stay out of deeproon.js's ALLOWED.

const express = require("express");
const deep = require("../deeproon");
const { requireCore, wrap, HttpError, needDeep } = require("../lib/http");
const { findTrack } = require("../lib/find-track");
const { oneAtATime } = require("../lib/timing");

const router = express.Router();

// Read afresh each time: a playlist just made in a Roon app should be there.
router.get("/api/playlists", requireCore, wrap(async (req, res) => {
  needDeep("Playlists need");
  const r = await deep.call("roon_playlists", {});
  res.json({
    playlists: (r.playlists || []).filter((p) => p.kind === "roon" && !p.read_only && p.key)
      .map((p) => ({ key: p.key, name: p.name || "", tracks: typeof p.tracks === "number" ? p.tracks : null }))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true })),
  });
}));

// One edit at a time: each starts from the playlist as the one before it left it.
const inTurn = oneAtATime();

const str = (v) => (typeof v === "string" ? v.trim().slice(0, 500) : "");
// Answers { ok: true }, or { ok: false } with what to ask first: `choices` (which
// of these tracks?) or `duplicate` (it's in there already; send `again` to add it anyway).
router.post("/api/playlists/add", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const playlist = str(b.playlist), tr = b.track || {};
  const t = { key: str(tr.key), title: str(tr.title), artist: str(tr.artist), album: str(tr.album) };
  if (!/^(?:[0-9a-f]{2})+$/i.test(playlist)) throw new HttpError(400, "Give a playlist’s key");
  if (t.key ? !/^\d{1,20}$/.test(t.key) : !t.title) throw new HttpError(400, "Give a track’s key, or its title");
  needDeep("Playlists need");
  let key = t.key;
  if (!key) {
    const found = await findTrack(t);
    if (found.choices && !found.choices.length) throw new HttpError(404, `“${t.title}” isn’t in your library, so it can’t be added to a playlist`);
    if (found.choices) {
      return res.json({ ok: false, choices: found.choices.map((r) => ({
        key: String(r.key), title: r.title, artist: r.track_artist || r.artist || null, album: r.album || null, length: r.length || null, format: r.format || null,
      })) });
    }
    key = found.key;
  }
  const out = await inTurn(async () => {
    const s = await deep.call("roon_playlist_snapshot", { key: playlist });
    if (s.service && s.service !== "Roon") throw new HttpError(400, `“${s.name}” is a ${s.service} playlist. Roon Web only adds to Roon’s own`);
    if (!s.writable) throw new HttpError(400, `Roon doesn’t allow changes to “${s.name}”`);
    if (b.again !== true && (s.items || []).some((i) => String(i.key) === key)) return { ok: false, duplicate: true, key, name: s.name };
    const unsure = () => new HttpError(502, `Roon didn’t confirm the change. Look at “${s.name}” before trying again`);
    let r;
    try { r = await deep.call("roon_playlist_add_tracks", { key: s.key, revision: s.revision, confirm: true, keys: [key] }); }
    catch (e) { throw /didn't answer|exited/.test(e.message) ? unsure() : e; } // it may have been added all the same
    finally { deep.invalidate("playlist:"); } // what the playlist's page shows (deep-pages)
    if (r.ok === false) throw unsure();
    return { ok: true, name: s.name, total: r.total || null };
  });
  res.json(out);
}));

module.exports = { router };
