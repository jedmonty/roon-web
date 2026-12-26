"use strict";
// "Add to playlist" in a track's menu, and "Remove from this playlist" on a playlist's page. The
// official API can't do either, so both go through Deep Roon.
// It only edits Roon's own playlists (not imported or smart ones, nor your Qobuz and
// TIDAL ones, which Deep Roon could change at the service too), and only when asked to by a click. Adding and removing tracks are the only edits Roon Web makes to a
// playlist: the other editing tools stay out of deeproon.js's ALLOWED.

const express = require("express");
const deep = require("../deeproon");
const { requireCore, wrap, HttpError, needDeep } = require("../lib/http");
const { findTrack } = require("../lib/find-track");
const { oneAtATime } = require("../lib/timing");

const router = express.Router();

// Read afresh each time: a playlist just made in a Roon app should be there.
const ownPlaylists = async () => ((await deep.call("roon_playlists", {})).playlists || []).filter((p) => p.kind === "roon" && !p.read_only && p.key);
// The key of the one playlist of yours with this name that Roon Web can change; null: there's none, or more than one.
async function ownPlaylistKey(name) {
  if (!deep.has("roon_playlist_remove_tracks")) return null;
  const all = await deep.cached("playlist:~own", 30000, ownPlaylists).catch(() => []), found = all.filter((p) => String(p.name || "").trim() === name);
  return found.length === 1 ? String(found[0].key) : null;
}
router.get("/api/playlists", requireCore, wrap(async (req, res) => {
  needDeep("Playlists need");
  res.json({
    playlists: (await ownPlaylists())
      .map((p) => ({ key: p.key, name: p.name || "", tracks: typeof p.tracks === "number" ? p.tracks : null }))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true })),
  });
}));

// One edit at a time: each starts from the playlist as the one before it left it.
const inTurn = oneAtATime();

const str = (v) => (typeof v === "string" ? v.trim().slice(0, 500) : "");
function askedOf(b) {
  const playlist = str(b.playlist), tr = b.track || {};
  const t = { key: str(tr.key), title: str(tr.title), artist: str(tr.artist), album: str(tr.album) };
  if (!/^(?:[0-9a-f]{2})+$/i.test(playlist)) throw new HttpError(400, "Give a playlist’s key");
  if (t.key ? !/^\d{1,20}$/.test(t.key) : !t.title) throw new HttpError(400, "Give a track’s key, or its title");
  return { playlist, t };
}
// Answers { ok: true }, or { ok: false } with what to ask first: `choices` (which
// of these tracks?) or `duplicate` (it's in there already; send `again` to add it anyway).
router.post("/api/playlists/add", requireCore, wrap(async (req, res) => {
  const b = req.body || {}, { playlist, t } = askedOf(b);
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
  res.json(await change(playlist, (s) => {
    if (b.again !== true && (s.items || []).some((i) => String(i.key) === key)) return { ok: false, duplicate: true, key, name: s.name };
    return ["roon_playlist_add_tracks", { keys: [key] }];
  }));
}));

// One change to a playlist. edit(as it is now): the tool to use and what for, or the answer when there's nothing to do.
const change = (playlist, edit) => inTurn(async () => {
  const s = await deep.call("roon_playlist_snapshot", { key: playlist });
  if (s.service && s.service !== "Roon") throw new HttpError(400, `“${s.name}” is a ${s.service} playlist. Roon Web only changes Roon’s own`);
  if (!s.writable) throw new HttpError(400, `Roon doesn’t allow changes to “${s.name}”`);
  const what = edit(s);
  if (!Array.isArray(what)) return what;
  const unsure = () => new HttpError(502, `Roon didn’t confirm the change. Look at “${s.name}” before trying again`);
  let r;
  try { r = await deep.call(what[0], { key: s.key, revision: s.revision, confirm: true, ...what[1] }); }
  catch (e) { throw /didn't answer|exited/.test(e.message) ? unsure() : e; } // it may have been done all the same
  finally { deep.invalidate("playlist:"); } // what the playlist's page shows (deep-pages)
  if (r.ok === false) throw unsure();
  return { ok: true, name: s.name, total: r.total == null ? null : r.total };
});

// Take one track out: { playlist, at, track }. `at`: its place among the playlist's tracks, from 0. Another copy of
// it elsewhere in the playlist stays; if the playlist has changed so that it isn't clear which is meant, none goes.
router.post("/api/playlists/remove", requireCore, wrap(async (req, res) => {
  const { playlist, t } = askedOf(req.body || {}), at = (req.body || {}).at;
  if (!Number.isInteger(at) || at < 0) throw new HttpError(400, "Give the track’s place in the playlist");
  needDeep("Playlists need", deep.has("roon_playlist_remove_tracks"));
  let keys = [t.key];
  if (!t.key) { // a long playlist's later tracks: the page doesn't have their keys
    const found = await findTrack(t);
    keys = found.key ? [found.key] : found.choices.map((r) => String(r.key));
  }
  res.json(await change(playlist, (s) => {
    const items = s.items || [], is = (i) => i && keys.includes(String(i.key)), same = items.filter(is);
    const item = is(items[at]) ? items[at] : same.length === 1 ? same[0] : null;
    if (!item) throw new HttpError(409, `“${s.name}” has changed, or Roon doesn’t know this track. Open the playlist again and try once more`);
    return ["roon_playlist_remove_tracks", { items: [item.id] }];
  }));
}));

module.exports = { router, ownPlaylistKey };
