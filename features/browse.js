"use strict";
// Roon's browse lists for the pages (open, load more, run an action), quick
// play, Play From Here, and the library counts on Home.

const express = require("express");
const { requireCore, wrap } = require("../lib/http");
const { Memo } = require("../lib/memo");
const {
  inSession, browseP, loadP, browseBase, listOf, loadAll, browseAndLoad, browsePath,
  restoreTo, restoreAndReload, playItemKey,
} = require("../lib/browse");

const router = express.Router();

router.post("/api/browse", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const base = browseBase(b);
  const count = Math.min(Number(b.count) || 200, 2000);
  const result = await inSession(base.multi_session_key, () => {
    if (Array.isArray(b.path)) return browsePath(base, b.path, count);
    const opts = { ...base };
    for (const k of ["item_key", "input", "pop_all", "pop_levels", "refresh_list"]) {
      if (b[k] !== undefined && b[k] !== null) opts[k] = b[k];
    }
    return browseAndLoad(opts, count);
  });
  res.json(result);
}));

router.post("/api/load", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const opts = {
    ...listOf(browseBase(b)),
    offset: Number(b.offset) || 0,
    count: Math.min(Number(b.count) || 100, 100),
  };
  res.json(await inSession(opts.multi_session_key, () => loadP(opts)));
}));

// Run an action item (e.g. "Play Now") and put the browse stack back where the
// page that triggered it expects it to be.
router.post("/api/action", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const base = browseBase(b);
  const result = await inSession(base.multi_session_key, async () => {
    let r = { action: "none" };
    if (b.item_key) r = await browseP({ ...base, item_key: b.item_key });
    return { action: r.action, message: r.message, is_error: r.is_error, ...(await restoreAndReload(base, b)) };
  });
  res.json(result);
}));

// Play an album/artist/playlist/track straight away: open it, find its
// "Play …" action list, pick the requested action (default "Play Now").
router.post("/api/quickplay", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const base = browseBase(b);
  const result = await inSession(base.multi_session_key, async () => {
    let r;
    try { r = await playItemKey(base, b.item_key, b.action); }
    catch (e) { r = { action: "message", message: e.message, is_error: true }; }
    return { ...r, ...(await restoreAndReload(base, b)) };
  });
  res.json(result);
}));

// "Play From Here" (Roon's API has no such action): Play Now on the chosen
// track, then Add Next on each later track in the same list, last one first,
// so they end up straight after it in album/playlist order. Whatever was
// already queued stays, after them. Each step goes back to the list level and
// reads that one row afresh, because running an action can re-key the list.
const { PLAY_GROUP } = require("../public/js/shared"); // rows that play a whole album, artist …
router.post("/api/play-from-here", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const base = browseBase(b);
  const level = Number(b.restore_level);
  if (!Number.isInteger(level) || level < 1) return res.status(400).json({ error: "restore_level required" });
  const result = await inSession(base.multi_session_key, async () => {
    const atList = async () => {
      if (!(await restoreTo(base, level))) throw new Error("The track list changed; open it again");
    };
    const rowAt = async (i) => {
      const r = await loadP({ ...listOf(base), offset: i, count: 1 });
      return (r.items || [])[0];
    };
    const run = async (i, title, action) => {
      await atList();
      const row = await rowAt(i);
      if (!row || row.title !== title) throw new Error(`“${title}” isn’t in the list any more`);
      const done = await playItemKey(base, row.item_key, action);
      if (done.is_error) throw new Error(done.message || `${action} failed`);
    };

    // Which rows follow the chosen one (tracks only; disc headers etc. skipped).
    await atList();
    const all = await loadAll(listOf(base), 2000);
    const items = all.items || [];
    let start = Number(b.index);
    if (!items[start] || items[start].title !== b.title) start = items.findIndex((i) => i.title === b.title);
    if (start < 0) return { action: "message", message: "That track isn’t in the list any more", is_error: true };
    const later = [];
    for (let i = start + 1; i < items.length && later.length < 300; i++) {
      const it = items[i];
      if (it.hint === "action_list" && !PLAY_GROUP.test(it.title)) later.push({ i, title: it.title });
    }

    let added = 0, failed = 0;
    try {
      await run(start, items[start].title, "Play Now");
      for (const t of later.slice().reverse()) {
        try { await run(t.i, t.title, "Add Next"); added++; } catch { failed++; }
      }
    } catch (e) {
      return { action: "message", message: e.message, is_error: true, ...(await restoreAndReload(base, b).catch(() => ({}))) };
    }
    const msg = later.length
      ? `Playing from here, ${added} more track${added === 1 ? "" : "s"} queued${failed ? ` (${failed} couldn’t be added)` : ""}`
      : "Playing (no later tracks to queue)";
    return { action: "message", message: msg, is_error: false, ...(await restoreAndReload(base, b)) };
  });
  res.json(result);
}));

// How many artists, albums, composers and tracks the library has (Home).
// Every tab's Home asks; one count every 5 minutes answers them all.
const stats = new Memo({ max: 1 });
const resetStats = () => stats.clear();
router.get("/api/stats", requireCore, wrap(async (req, res) => {
  res.json(await stats.get("counts", 5 * 60 * 1000, countLibrary));
}));
function countLibrary() {
  const session = "stats";
  return inSession(session, async () => {
    const out = {};
    for (const h of ["artists", "albums", "composers"]) {
      try {
        const r = await browseP({ hierarchy: h, multi_session_key: session, pop_all: true });
        out[h] = r.list ? r.list.count : null;
      } catch { out[h] = null; }
    }
    try {
      const r = await browsePath({ hierarchy: "browse", multi_session_key: session }, ["Library", "Tracks"], 1);
      out.tracks = r.list ? r.list.count : null;
    } catch { out.tracks = null; }
    return out;
  });
}

module.exports = { router, resetStats };
