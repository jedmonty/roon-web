"use strict";
// Roon's browse lists for the pages (open, load more, run an action), quick
// play, Play From Here, and the library counts on Home.

const express = require("express");
const { requireCore, wrap } = require("../lib/http");
const { Memo } = require("../lib/memo");
const deep = require("../deeproon");
const { libraryChanged } = require("../lib/freshness");
const { norm, dimg } = require("../lib/text");
const {
  inSession, browseP, loadP, browseBase, listOf, loadAll, browseAndLoad, browsePath,
  restoreTo, restoreAndReload, playItemKey,
} = require("../lib/browse");
const { undoable, replaces } = require("./undo");

const router = express.Router();

// Composers means classical composers: Roon's Composers list also has every
// songwriter credited on a track. Deep Roon knows which composers are classical
// (roon_artists with classical: true), so the list is cut down to those, by
// name. Without Deep Roon (or if it fails) the list stays as Roon gives it.
// Kept in Deep Roon's cache under "lib:…" keys, so lib/freshness forgets them with the library lists.
// They hardly ever change, so they're kept for a day, and read again in the background when the list is
// asked for and they're more than 10 minutes old.
const CLASSICAL = { key: "lib:classical:names", keep: 24 * 3600 * 1000, fresh: 10 * 60 * 1000, at: 0 };
async function loadClassicalNames(favorites, background) {
  const names = new Map(); // name -> portrait (a Deep Roon image key, or null)
  for (let offset = 0; offset < 20000; offset += 100) {
    const r = await deep.call("roon_artists", { classical: true, composers: true, ...(favorites ? { favorites: true } : {}), limit: 100, offset }, { background: !!background });
    const rows = r.rows || [];
    for (const x of rows) names.set(norm(x.name), x.image || null);
    if (!rows.length || offset + rows.length >= (Number(r.total) || 0)) break;
  }
  return names;
}
function classicalNames(favorites) {
  if (favorites) return deep.cached("lib:classical:favs", 60 * 1000, () => loadClassicalNames(true));
  const names = deep.cached(CLASSICAL.key, CLASSICAL.keep, () => { CLASSICAL.at = Date.now(); return loadClassicalNames(false); });
  if (Date.now() - CLASSICAL.at > CLASSICAL.fresh) {
    CLASSICAL.at = Date.now();
    loadClassicalNames(false, true).then((now) => {
      if (!now.size) return;
      deep.cache.delete(CLASSICAL.key);
      deep.cached(CLASSICAL.key, CLASSICAL.keep, () => now);
    }).catch(() => {}); // those there are will do
  }
  return names;
}
// read: () => Roon's whole Composers list. Both are asked for at once: neither needs the other.
async function classicalOf(read, favorites) {
  const names = deep.ready ? classicalNames(favorites) : null;
  if (names) names.catch(() => {}); // (onlyClassical says what then)
  return onlyClassical(await read(), favorites, names);
}
async function onlyClassical(r, favorites, asked) {
  if (!r || !r.items) return r;
  // Which are favourites only Deep Roon knows: every composer, shown as a favourite, would be wrong.
  const without = () => (favorites ? { ...r, items: [], list: { ...r.list, count: 0, note: "Favourites need Deep Roon, which isn’t working." } } : r);
  if (!asked) return without();
  let names;
  try { names = await asked; } catch { return without(); }
  if (!names.size && !favorites) return r;
  // Roon's browse list gives composers no picture; Deep Roon has the portraits
  // (paintings and photographs) Roon's own apps show.
  const items = r.items.filter((i) => names.has(norm(i.title)))
    .map((i) => (i.image_key || !names.get(norm(i.title)) ? i : { ...i, image_src: dimg(names.get(norm(i.title))) }))
    .sort(byLastName);
  return { ...r, items, list: r.list ? { ...r.list, count: items.length } : r.list };
}
// "Ludwig van Beethoven" -> sorts as Beethoven, then Ludwig. The surname is the
// last word, except for a few well-known two-word ones.
const TWO_WORD_SURNAMES = /(vaughan williams|lloyd webber)$/i;
const sortKey = (name) => {
  const n = String(name || "").replace(/\s+/g, " ").trim();
  const two = TWO_WORD_SURNAMES.exec(n);
  const i = two ? two.index : n.lastIndexOf(" ") + 1;
  return [n.slice(i), n.slice(0, i)];
};
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const byLastName = (a, b) => {
  const [al, af] = sortKey(a.title), [bl, bf] = sortKey(b.title);
  return collator.compare(al, bl) || collator.compare(af, bf);
};
// Roon's whole Composers list, every credited songwriter included, runs to
// thousands; the classical ones are spread through all of it, so all of it is read.
const ALL_COMPOSERS = 100000;
// Actions on the Composers page, and going Back to it, hand back the page's
// list again (restore_level 0): all of it, filtered the same way.
const isComposersRestore = (base, b) => base.hierarchy === "composers" && b.restore_level === 0;
const isComposersRoot = (b) => b.hierarchy === "composers" && b.pop_all && !b.item_key && !Array.isArray(b.path);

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
    if (isComposersRoot(b) && b.refresh === true) libraryChanged();
    if (isComposersRoot(b)) return classicalOf(() => browseAndLoad(opts, ALL_COMPOSERS), b.favorites === true);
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

// The browse stack as the page expects it after an action, and its list's items as they are now.
const putBack = async (base, b) => (isComposersRestore(base, b)
  ? classicalOf(() => restoreAndReload(base, { ...b, reload: ALL_COMPOSERS }), b.favorites === true)
  : restoreAndReload(base, b));

// Run an action item (e.g. "Play Now") and put the browse stack back where the
// page that triggered it expects it to be. `title`: the item's name, which
// tells whether it replaces the queue (a Live Radio station always does).
router.post("/api/action", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const base = browseBase(b);
  const run = () => inSession(base.multi_session_key, async () => {
    let r = { action: "none" };
    if (b.item_key) r = await browseP({ ...base, item_key: b.item_key });
    return { action: r.action, message: r.message, is_error: r.is_error, ...(await putBack(base, b)) };
  });
  const plays = b.item_key && (base.hierarchy === "internet_radio" || (b.title && replaces(b.title)));
  res.json(await undoable(b.zone_id, run, { replacing: !!plays }));
}));

// Play an album/artist/playlist/track straight away: open it, find its
// "Play …" action list, pick the requested action (default "Play Now").
router.post("/api/quickplay", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const base = browseBase(b);
  const run = () => inSession(base.multi_session_key, async () => {
    let r;
    try { r = await playItemKey(base, b.item_key, b.action); }
    catch (e) { r = { action: "message", message: e.message, is_error: true }; }
    return { ...r, ...(await putBack(base, b)) };
  });
  res.json(await undoable(b.zone_id, run, { replacing: replaces(b.action) }));
}));

// "Play From Here" (Roon's API has no such action): Play Now on the chosen
// track, then Add Next on each later track in the same list, last one first,
// so they end up straight after it in album/playlist order. Each step goes back
// to the list level and reads that one row afresh, because running an action
// can re-key the list.
const { PLAY_GROUP } = require("../public/js/shared"); // rows that play a whole album, artist …
router.post("/api/play-from-here", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const base = browseBase(b);
  const level = Number(b.restore_level);
  if (!Number.isInteger(level) || level < 1) return res.status(400).json({ error: "restore_level required" });
  const result = await undoable(b.zone_id, () => inSession(base.multi_session_key, async () => {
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
    if (Array.isArray(b.after)) {
      // The caller's own order (a playlist sorted by a column): rows by position and title, each checked as it is played.
      for (const t of b.after.slice(0, 300)) {
        const i = Number(t && t.index);
        if (Number.isInteger(i) && i >= 0 && i !== start && typeof t.title === "string") later.push({ i, title: t.title });
      }
    } else {
      for (let i = start + 1; i < items.length && later.length < 300; i++) {
        const it = items[i];
        if (it.hint === "action_list" && !PLAY_GROUP.test(it.title)) later.push({ i, title: it.title });
      }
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
  }));
  res.json(result);
}));

// How many artists, albums, composers and tracks the library has (Home).
// Every tab's Home asks; one count every 5 minutes answers them all, but only
// a complete one: if a count couldn't be read (Roon busy or still starting) the
// answer isn't kept, so the next ask tries again instead of showing blanks for 5 minutes.
const stats = new Memo({ max: 2 });
const resetStats = () => stats.clear();
router.get("/api/stats", requireCore, wrap(async (req, res) => {
  const counts = await stats.get("counts", 5 * 60 * 1000, countLibrary);
  if (Object.values(counts).some((v) => v == null)) stats.delete("counts");
  res.json(counts);
}));
// One count, tried twice: a first read right after a start or a heavy load can fail.
async function counted(read) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await read();
      return r.list ? r.list.count : null;
    } catch { if (attempt >= 2) return null; }
  }
}
function countLibrary() {
  const session = "stats";
  return inSession(session, async () => {
    const out = {};
    for (const h of ["artists", "albums", "composers"]) {
      out[h] = await counted(() => (h === "composers"
        ? classicalOf(() => browseAndLoad({ hierarchy: h, multi_session_key: session, pop_all: true }, ALL_COMPOSERS))
        : browseP({ hierarchy: h, multi_session_key: session, pop_all: true })));
    }
    out.tracks = await counted(() => browsePath({ hierarchy: "browse", multi_session_key: session }, ["Library", "Tracks"], 1));
    return out;
  });
}

module.exports = { router, resetStats };
