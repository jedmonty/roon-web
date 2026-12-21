"use strict";
// Play history: Roon's own (through deep-roon) or, without it, the one Roon
// Web records itself; Home's "recently played / added" shelves; and playing a
// track from history again.

const express = require("express");
const deep = require("../deeproon");
const { historyChanged } = require("../lib/freshness");
const History = require("../history");
const { broadcast } = require("../lib/context");
const { requireCore, wrap } = require("../lib/http");
const { dimg, parseRoonTime, norm } = require("../lib/text");
const { inSession, browseBase, browseAndLoad, playItemKey } = require("../lib/browse");
const { trackExtras } = require("./track-extras");
const { undoable, replaces } = require("./undo");

const router = express.Router();

// A new track starting means Roon has just logged the previous one; give the
// Core a moment, then drop cached history and tell clients to refresh.
// A play only getting further ("progress", every 5%) changes nothing in Roon's
// own history, so with Deep Roon it's ignored; without it (Roon Web's own
// history is showing) clients are told so they can update "% heard".
const HISTORY_NOTIFY = { deep: 5000, local: 300 }; // ms; the tests shorten these
let historyNotify = null;
let historyStarted = false;
const history = new History((kind) => {
  if (kind === "progress" && deep.ready) return;
  if (kind !== "progress") historyStarted = true;
  clearTimeout(historyNotify);
  historyNotify = setTimeout(() => {
    const started = historyStarted;
    historyStarted = false;
    if (started) {
      historyChanged();
      broadcast({ type: "history" });
    } else broadcast({ type: "history", progress: true });
  }, deep.ready ? HISTORY_NOTIFY.deep : HISTORY_NOTIFY.local);
});

router.get("/api/history", wrap(async (req, res) => {
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const limit = Math.min(Math.max(1, Number(req.query.limit) || 100), 500);
  if (deep.ready) {
    try {
      const r = await deep.cached(`hist:${offset}:${limit}`, 30000, () => deep.call("roon_history", { limit, offset }));
      return res.json({
        source: "roon",
        total: r.total,
        offset,
        items: (r.plays || []).map((p, i) => {
          const ex = trackExtras({ track_key: p.track_key, album_key: p.album_key, title: p.title, artist: p.artist, album: p.album });
          return {
            id: `${offset + i}-${p.track_key || p.title}`,
            at: parseRoonTime(p.at),
            title: p.title, artist: p.artist, album: p.album,
            percent: p.played_pct != null ? Math.round(p.played_pct) : null,
            track_key: p.track_key || null, album_key: p.album_key || null,
            length: ex.length, format: ex.format, year: ex.year, plays: ex.plays, last_played: ex.last_played,
            track_artist: ex.track_artist, // Roon's history names the album's artist ("Various Artists")
            image_src: dimg(p.image),
          };
        }),
      });
    } catch (e) {
      console.warn("[deep-roon] history failed, using local history:", e.message);
    }
  }
  const page = history.page(offset, limit);
  page.source = "local";
  for (const it of page.items) it.image_src = it.image_key ? `/api/image/${encodeURIComponent(it.image_key)}?w=120` : null;
  res.json(page);
}));

router.get("/api/shelves", wrap(async (req, res) => {
  if (!deep.ready) return res.json({ available: false });
  const data = await deep.cached("shelves", 60000, async () => {
    // Enough plays to find 24 different albums (repeats of one album are common).
    const hist = await deep.call("roon_history", { limit: 250 });
    const seen = new Set();
    const played = [];
    for (const p of hist.plays || []) {
      const k = p.album_key || `${p.album}|${p.artist}`;
      if (seen.has(k) || !p.album) continue;
      seen.add(k);
      played.push({ key: p.album_key || null, title: p.album, artist: p.artist, at: parseRoonTime(p.at), image_src: dimg(p.image) });
      if (played.length >= 24) break;
    }
    const lib = await deep.call("roon_library", { sort: "added", limit: 24 });
    const added = (lib.rows || []).map((a) => ({
      key: a.key || null, title: a.title, artist: a.artist, year: a.year, format: a.format, image_src: dimg(a.image),
    }));
    return { available: true, played, added };
  });
  res.json(data);
}));

// Find a track from history in the library by name and run an action on it.
router.post("/api/history/play", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.title) return res.status(400).json({ error: "title required" });
  const base = browseBase(b, { hierarchy: "search", session: `${b.session || "default"}:history` });
  const firstArtist = String(b.artist || "").split(" / ")[0];
  const run = () => inSession(base.multi_session_key, async () => {
    const root = await browseAndLoad({ ...base, pop_all: true, input: `${b.title} ${firstArtist}`.trim() }, 50);
    const tracksList = (root.items || []).find((i) => i.hint === "list" && /^tracks$/i.test(i.title));
    if (!tracksList) return { action: "message", message: "Couldn’t find that track in your library", is_error: true };
    const tracks = await browseAndLoad({ ...base, item_key: tracksList.item_key }, 100);
    const items = tracks.items || [];
    const t = norm(b.title), a = norm(firstArtist), al = norm(b.album);
    const score = (i) => (norm(i.title) === t ? 4 : norm(i.title).includes(t) ? 2 : 0)
      + (a && norm(i.subtitle).includes(a) ? 2 : 0) + (al && norm(i.subtitle).includes(al) ? 1 : 0);
    const best = items.filter((i) => i.hint === "action_list").sort((x, y) => score(y) - score(x))[0];
    if (!best || score(best) < 2) return { action: "message", message: "Couldn’t find that track in your library", is_error: true };
    return playItemKey(base, best.item_key, b.action);
  });
  res.json(await undoable(b.zone_id, run, { replacing: replaces(b.action) }));
}));

module.exports = { router, history, HISTORY_NOTIFY };
