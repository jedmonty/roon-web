"use strict";
// The search page: everything it shows in one go, and running an action on
// one of its results.

const express = require("express");
const deep = require("../deeproon");
const { requireCore, wrap } = require("../lib/http");
const { norm, namesIn, splitNames, dimg } = require("../lib/text");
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

// Roon's own best match sits above the sections.
const topOf = (items) => items.find((i) => !isCategory(i) && i.hint !== "header") || null;
const brief = (i) => ({ title: i.title, subtitle: i.subtitle, image_key: i.image_key, hint: i.hint });
// Search for `query`: the top result, and the sections that `wanted` picks from Roon's, reading
// `read(section)` rows of each and giving at most `give`.
async function searchFor(base, query, { wanted = (cats) => cats, read, give = Infinity }) {
  const items = (await browseAndLoad({ ...base, pop_all: true, input: query }, 50)).items || [];
  const sections = [];
  for (const c of wanted(items.filter(isCategory))) {
    await inChild(base, c, read(c), (r) => {
      sections.push({ title: c.title, total: r.list ? r.list.count : 0, items: (r.items || []).filter((i) => i.hint !== "header").slice(0, give).map(brief) });
    });
  }
  const top = topOf(items);
  return { query, top: withKind(top && brief(top), sections), sections };
}

// Enough of each section for its rows on a very wide page (public/js/search.js shows what fits)
const OVERVIEW_ROWS = 24;
router.post("/api/search-overview", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const query = String(b.query || "").trim();
  if (!query) return res.status(400).json({ error: "query required" });
  const base = searchBase(b);
  const data = await inSession(base.multi_session_key, () => searchFor(base, query, { read: () => OVERVIEW_ROWS }));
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
function matchTrackRows(tracks, rows) {
  const pool = [];
  const seen = new Set(); // the same row can come from several look-ups
  for (const r of rows) {
    if (!r || (r.kind !== undefined && r.kind !== "track")) continue;
    const id = r.key || `${r.title}\u0001${r.artist}\u0001${r.album}`;
    if (seen.has(id)) continue;
    seen.add(id);
    pool.push({ r, title: norm(r.title), who: namesIn(r.artist, r.track_artist), used: false });
  }
  const fits = (t) => {
    const title = norm(t.title), who = namesIn(t.subtitle);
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
  const tracks = (Array.isArray(b.tracks) ? b.tracks : []).slice(0, OVERVIEW_ROWS)
    .map((t) => ({ title: String((t && t.title) || ""), subtitle: String((t && t.subtitle) || "") }));
  if (!query || !tracks.length) return res.status(400).json({ error: "query and tracks required" });
  if (!deep.ready) return res.json({ tracks: tracks.map(() => null), deep: false });
  res.json({ tracks: await trackDetails(query, tracks) });
}));

/* ---------- the best version of the top result ----------
   A track can be in the library several times: the album, a remaster, a compilation. The best is the one
   with the highest bit rate. For files that lose nothing (FLAC, WAV, DSD) that's the sound's own: the size of
   a compressed file also depends on how loud the music is, so it only decides between equals. */
const LOSSY = /^\s*(mp3|aac|mp4|m4a|ogg|vorbis|opus|wma|mpc|musepack)\b/i;
const seconds = (length) => (/^\d+(:\d\d)+$/.test(length || "") ? length.split(":").reduce((n, x) => n * 60 + Number(x), 0) : 0);
/** [the format's bit rate, the file's own], in kbps; 0: not known. x: a row of Deep Roon's */
function bitRates(x) {
  const f = String(x.format || ""), num = (re) => Number((re.exec(f) || [])[1]) || 0;
  const file = seconds(x.length) && x.file_size > 0 ? (x.file_size * 8) / 1000 / seconds(x.length) : 0;
  const said = num(/(\d+(?:\.\d+)?)\s*kbps/i);
  if (LOSSY.test(f)) return [said || file, file];
  if (/^\s*(dsd|dsf|dff)/i.test(f)) return [(num(/(\d+(?:\.\d+)?)\s*MHz/i) || num(/DSD\s*(\d+)/i) * 0.0441) * 2000, file];
  return [num(/(\d+(?:\.\d+)?)\s*kHz/i) * num(/(\d+)\s*bit/i) * 2 || said || file, file];
}
// "Dreams (2004 Remaster)" is a version of "Dreams"; "Dreams (Live)" is another recording
const REMASTER = /\s*(?:\([^()]*re-?master[^()]*\)|\[[^[\]]*re-?master[^[\]]*\]|\s-\s[^-]*re-?master.*$)/gi;
const song = (title) => norm(norm(title).replace(REMASTER, ""));
/** The best of `rows` that is this track: { title, subtitle } as Roon's result has them. Null: none is. */
function bestVersion(track, rows) {
  const title = song(track.title), names = [...namesIn(track.subtitle)]; // the performer first, then others, such as who wrote it
  const same = rows.filter((r) => r && r.album && (r.kind === undefined || r.kind === "track") && song(r.title) === title);
  const by = (who) => same.filter((r) => { const has = namesIn(r.artist, r.track_artist); return who.some((n) => has.has(n)); });
  let fits = names.length ? by(names.slice(0, 1)) : [];
  if (!fits.length) fits = by(names);
  const ranked = fits.map((r) => ({ r, rate: bitRates(r) })).sort((a, b) => b.rate[0] - a.rate[0] || b.rate[1] - a.rate[1]);
  if (!ranked.length) return null;
  const { r } = ranked[0];
  return { album: r.album, album_artist: r.artist || "", format: r.format || "", key: r.key || null, image_src: dimg(r.image), versions: new Set(fits.map((x) => x.album_key || norm(x.album))).size };
}
router.post("/api/search-best-version", requireCore, wrap(async (req, res) => {
  const b = req.body || {}, text = (v) => (typeof v === "string" ? v.trim().slice(0, 500) : "");
  const track = { title: text(b.title), subtitle: text(b.subtitle) };
  if (!track.title) return res.status(400).json({ error: "title required" });
  if (!deep.ready) return res.json({ best: null });
  const look = (tool, args) => deep.cached(`best:${tool}:${JSON.stringify(args).toLowerCase()}`, 600000, () => deep.call(tool, args)).catch(() => ({}));
  const words = track.title.replace(REMASTER, "").trim() || track.title, artist = splitNames(track.subtitle)[0];
  const all = { text: words, sort: "popular", limit: 100 };
  const lib = await look("roon_tracks", all);
  let rows = lib.rows || [];
  // A common title has more tracks than one answer holds: this artist's, too
  if (Number(lib.total) > 100 && artist) rows = rows.concat((await look("roon_tracks", { ...all, artist })).rows || []);
  let best = bestVersion(track, rows);
  // Not in the library: what the streaming services have
  if (!best) {
    best = bestVersion(track, (await look("roon_search", { query: `${words} ${artist || ""}`.trim() })).rows || []);
    if (best) best.key = null; // (only the library's tracks play by their key)
  }
  res.json({ best });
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
  const wanted = (cats) => SUGGEST_SECTIONS.map((name) => cats.find((c) => c.title.toLowerCase() === name)).filter(Boolean);
  const data = await suggestMemo.get(query.toLowerCase(), 60000, () => inSession(base.multi_session_key, () => searchFor(base, query, { wanted, read: () => 4, give: 3 })));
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
  res.json(await undoable(b.zone_id, run, { replacing: replaces(b.action) }));
}));

module.exports = { router, matchTrackRows, bestVersion };
