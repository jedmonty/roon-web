"use strict";
// The search page: everything it shows in one go, and running an action on
// one of its results.

const express = require("express");
const deep = require("../deeproon");
const { requireCore, wrap } = require("../lib/http");
const { norm } = require("../lib/text");
const { Memo } = require("../lib/memo");
const { inSession, browseP, browseBase, browseAndLoad, inChild, playItemKey } = require("../lib/browse");
const { undoable, replaces } = require("./undo");

const router = express.Router();

// The top result and the first few items of each section (Artists, Albums,
// Tracks …). Uses its own browse session so the page's session stays on the
// search root.
const searchBase = (b) => browseBase(b, { hierarchy: "search", session: `${b.session || "default"}:sov` });
const { isCategory } = require("../public/js/shared"); // a section of the results ("12 Results")

// What kind of thing the top result is: the section it also appears in says
// (Bach is in Composers, "Kind of Blue" in Albums). Roon's top result carries
// no kind of its own, and guessing from its subtitle called composers albums.
// null when it isn't in a section that was read; the page then guesses.
const KINDS = { artists: "Artist", albums: "Album", tracks: "Track", composers: "Composer", playlists: "Playlist", works: "Work", genres: "Genre", tags: "Tag" };
function withKind(top, sections) {
  if (!top) return null;
  const s = sections.find((x) => x.items.some((i) => i.title === top.title && (i.subtitle || "") === (top.subtitle || "")));
  return { ...top, kind: s ? KINDS[s.title.toLowerCase()] || s.title.replace(/s$/i, "") : null };
}

router.post("/api/search-overview", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const query = String(b.query || "").trim();
  if (!query) return res.status(400).json({ error: "query required" });
  const base = searchBase(b);
  const pick = (i) => ({ title: i.title, subtitle: i.subtitle, image_key: i.image_key, hint: i.hint });
  const data = await inSession(base.multi_session_key, async () => {
    const root = await browseAndLoad({ ...base, pop_all: true, input: query }, 50);
    const cats = (root.items || []).filter(isCategory);
    const top = (root.items || []).find((i) => !isCategory(i) && i.hint !== "header") || null;
    const sections = [];
    for (const c of cats) {
      await inChild(base, c, /^tracks$/i.test(c.title) ? 9 : 6, (r) => {
        sections.push({ title: c.title, total: r.list ? r.list.count : 0, items: (r.items || []).filter((i) => i.hint !== "header").map(pick) });
      });
    }
    return { query, top: withKind(top && pick(top), sections), sections };
  });
  // Roon's track results carry no album or length; Deep Roon's do. The page
  // asks for those separately (details: false, then /api/search-track-details),
  // so Roon's results show at once even while Deep Roon is busy. Older copies
  // of the site don't say, and get them here as before.
  const tracks = data.sections.find((s) => /^tracks$/i.test(s.title));
  if (tracks && b.details !== false) {
    const found = await trackDetails(query, tracks.items).catch(() => []);
    tracks.items.forEach((t, i) => { if (found[i]) Object.assign(t, found[i]); });
  }
  // Roon's own order: Artists, Albums, Tracks, then anything else.
  const order = ["artists", "albums", "tracks"];
  const rank = (s) => { const i = order.indexOf(s.title.toLowerCase()); return i < 0 ? order.length : i; };
  data.sections.sort((a, b) => rank(a) - rank(b));
  res.json(data);
}));

/* ---------- album and length for track results ----------
   Roon's track results give a title and every credited name ("Jeff Buckley,
   Leonard Cohen"); Deep Roon's give title, artist, track artist, album and
   length. A result and a Deep Roon row are the same track when the titles
   match and they share a name. Each row is used once, so a track Roon lists
   twice (two albums) gets each album rather than the same one twice. With no
   shared name nothing is filled in: a blank is better than another artist's
   album. */
const names = (...lists) => new Set(lists.flatMap((s) => String(s || "").split(/\s*,\s*|\s+\/\s+|\s*;\s*/)).map(norm).filter(Boolean));
function matchTrackRows(tracks, rows) {
  const pool = [];
  const seen = new Set(); // the same row can come from several look-ups
  for (const r of rows) {
    if (!r || (r.kind !== undefined && r.kind !== "track")) continue;
    const id = r.key || `${r.title}\u0001${r.artist}\u0001${r.album}`;
    if (seen.has(id)) continue;
    seen.add(id);
    pool.push({ r, title: norm(r.title), who: names(r.artist, r.track_artist), used: false });
  }
  const fits = (t) => {
    const title = norm(t.title), who = names(t.subtitle);
    return (p) => p.title === title && (!who.size || [...who].some((n) => p.who.has(n)));
  };
  const out = tracks.map((t) => {
    const p = pool.find((x) => !x.used && fits(t)(x));
    if (p) p.used = true;
    return p || null;
  });
  // Roon sometimes lists the same recording twice. A result left over may
  // share a row already used, but only when that's its one possible match.
  tracks.forEach((t, i) => {
    if (out[i]) return;
    const all = pool.filter(fits(t));
    if (new Set(all.map((p) => `${norm(p.r.album)}\u0001${p.r.length}`)).size === 1) out[i] = all[0];
  });
  // album_artist: whose album it is ("Various Artists" for a compilation), so
  // the page's album link opens that album, not one by the track's singer.
  return out.map((p) => (p ? { album: p.r.album || "", album_artist: p.r.artist || "", length: p.r.length || "" } : null));
}

// Deep Roon's rows for a search, best first: its search, then the library's
// tracks for the same words (search gives only a few), then, for results
// still unmatched, a look-up by each one's own title. Answers are kept 10
// minutes, so going back to a search is instant.
const MAX_TITLE_LOOKUPS = 6;
async function trackDetails(query, tracks) {
  if (!deep.ready || !tracks.length) return [];
  const q = query.toLowerCase();
  const rows = [];
  const tryMatch = () => matchTrackRows(tracks, rows);
  const add = async (key, tool, args) => {
    try { rows.push(...((await deep.cached(key, 600000, () => deep.call(tool, args))).rows || [])); } catch { /* fewer details */ }
  };
  await add(`search:${q}`, "roon_search", { query });
  let found = tryMatch();
  if (found.some((f) => !f)) {
    await add(`searchtracks:${q}`, "roon_tracks", { text: query, sort: "popular", limit: 100 });
    found = tryMatch();
  }
  const missing = [...new Set(tracks.filter((t, i) => !found[i]).map((t) => norm(t.title)))].slice(0, MAX_TITLE_LOOKUPS);
  for (const title of missing) await add(`tracktitle:${title}`, "roon_tracks", { text: title, limit: 25 });
  return missing.length ? tryMatch() : found;
}

// The page's second step: album and length for the track results it shows.
router.post("/api/search-track-details", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const query = String(b.query || "").trim();
  const tracks = (Array.isArray(b.tracks) ? b.tracks : []).slice(0, 20)
    .map((t) => ({ title: String((t && t.title) || ""), subtitle: String((t && t.subtitle) || "") }));
  if (!query || !tracks.length) return res.status(400).json({ error: "query and tracks required" });
  if (!deep.ready) return res.json({ tracks: tracks.map(() => null), deep: false });
  res.json({ tracks: await trackDetails(query, tracks) });
}));

// Results as you type, under the search box: the top result and the first
// three artists, albums and tracks (fewer sections and items than the
// overview, so it's quick). Its own browse session, so typing never disturbs
// the page's. The page sends one at a time; the same words within a minute
// (typing, deleting, retyping) are answered from memory.
const SUGGEST_SECTIONS = ["artists", "albums", "tracks"];
const suggestMemo = new Memo({ max: 200 });
router.post("/api/search-suggest", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const query = String(b.query || "").trim().slice(0, 100);
  if (query.length < 2) return res.status(400).json({ error: "Type at least 2 letters" });
  const base = browseBase(b, { hierarchy: "search", session: `${b.session || "default"}:sug` });
  const pick = (i) => ({ title: i.title, subtitle: i.subtitle, image_key: i.image_key, hint: i.hint });
  const data = await suggestMemo.get(query.toLowerCase(), 60000, () => inSession(base.multi_session_key, async () => {
    const root = await browseAndLoad({ ...base, pop_all: true, input: query }, 50);
    const top = (root.items || []).find((i) => !isCategory(i) && i.hint !== "header") || null;
    const sections = [];
    for (const name of SUGGEST_SECTIONS) {
      const c = (root.items || []).find((i) => isCategory(i) && i.title.toLowerCase() === name);
      if (!c) continue;
      await inChild(base, c, 4, (r) => {
        sections.push({ title: c.title, total: r.list ? r.list.count : 0, items: (r.items || []).filter((i) => i.hint !== "header").slice(0, 3).map(pick) });
      });
    }
    return { query, top: withKind(top && pick(top), sections), sections };
  }));
  res.json(data);
}));

// Run an action (Play Now, Add Next …) on one item from the overview, or on
// the top result (top: true): re-run the search in the overview session and
// act on the same item by position.
router.post("/api/search-action", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const query = String(b.query || "").trim();
  const base = searchBase(b);
  const run = () => inSession(base.multi_session_key, async () => {
    const root = await browseAndLoad({ ...base, pop_all: true, input: query }, 50);
    const gone = { action: "message", message: "That result isn’t there any more", is_error: true };
    let it;
    if (b.top) {
      // The top result sits on the search's first list, above the sections
      it = (root.items || []).find((i) => !isCategory(i) && i.hint !== "header" && i.title === b.title);
    } else {
      const cat = (root.items || []).find((i) => isCategory(i) && i.title === b.section);
      if (!cat) return gone;
      const list = await browseAndLoad({ ...base, item_key: cat.item_key }, Math.max(10, (Number(b.index) || 0) + 1));
      const items = (list.items || []).filter((i) => i.hint !== "header");
      it = items[Number(b.index)] && items[Number(b.index)].title === b.title ? items[Number(b.index)] : items.find((i) => i.title === b.title);
    }
    if (!it) return gone;
    // No action given (a play button): Play Now, or the first way to play there is (Shuffle for an artist)
    try { return await playItemKey(base, it.item_key, b.action); }
    finally { await browseP({ ...base, pop_all: true, input: query }).catch(() => {}); }
  });
  res.json(await (replaces(b.action) ? undoable(b.zone_id, run) : run()));
}));

module.exports = { router, matchTrackRows };
