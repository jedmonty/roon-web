"use strict";
// The search page: everything it shows in one go, and running an action on
// one of its results.

const express = require("express");
const deep = require("../deeproon");
const { requireCore, wrap } = require("../lib/http");
const { norm } = require("../lib/text");
const { inSession, browseP, browseBase, browseAndLoad, inChild, playItemKey } = require("../lib/browse");

const router = express.Router();

// The top result and the first few items of each section (Artists, Albums,
// Tracks …). Uses its own browse session so the page's session stays on the
// search root.
const searchBase = (b) => browseBase(b, { hierarchy: "search", session: `${b.session || "default"}:sov` });
const { isCategory } = require("../public/js/shared"); // a section of the results ("12 Results")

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
    return { query, top: top ? pick(top) : null, sections };
  });
  // Roon's track results carry no album or length; deep-roon's search does.
  const tracks = data.sections.find((s) => /^tracks$/i.test(s.title));
  if (tracks && deep.ready) {
    try {
      const r = await deep.cached(`search:${query.toLowerCase()}`, 600000, () => deep.call("roon_search", { query }));
      const byTitle = new Map();
      for (const row of r.rows || []) if (row.kind === "track" && !byTitle.has(norm(row.title))) byTitle.set(norm(row.title), row);
      // Search returns only its top few tracks; the library's track list fills the rest.
      if (tracks.items.some((t) => !byTitle.has(norm(t.title)))) {
        const lib = await deep.cached(`searchtracks:${query.toLowerCase()}`, 600000,
          () => deep.call("roon_tracks", { text: query, sort: "popular", limit: 100 }));
        for (const row of lib.rows || []) if (!byTitle.has(norm(row.title))) byTitle.set(norm(row.title), row);
      }
      for (const t of tracks.items) {
        const m = byTitle.get(norm(t.title));
        if (m) { t.album = m.album; t.length = m.length; }
      }
    } catch { /* show tracks without album and length */ }
  }
  // Roon's own order: Artists, Albums, Tracks, then anything else.
  const order = ["artists", "albums", "tracks"];
  const rank = (s) => { const i = order.indexOf(s.title.toLowerCase()); return i < 0 ? order.length : i; };
  data.sections.sort((a, b) => rank(a) - rank(b));
  res.json(data);
}));

// Run an action (Play Now, Add Next …) on one item from the overview: re-run
// the search in the overview session and act on the same item by position.
router.post("/api/search-action", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const query = String(b.query || "").trim();
  const base = searchBase(b);
  const result = await inSession(base.multi_session_key, async () => {
    const root = await browseAndLoad({ ...base, pop_all: true, input: query }, 50);
    const cat = (root.items || []).find((i) => isCategory(i) && i.title === b.section);
    if (!cat) return { action: "message", message: "That result isn’t there any more", is_error: true };
    const list = await browseAndLoad({ ...base, item_key: cat.item_key }, Math.max(10, (Number(b.index) || 0) + 1));
    const items = (list.items || []).filter((i) => i.hint !== "header");
    const it = items[Number(b.index)] && items[Number(b.index)].title === b.title ? items[Number(b.index)] : items.find((i) => i.title === b.title);
    if (!it) return { action: "message", message: "That result isn’t there any more", is_error: true };
    try { return await playItemKey(base, it.item_key, b.action); }
    finally { await browseP({ ...base, pop_all: true, input: query }).catch(() => {}); }
  });
  res.json(result);
}));

module.exports = { router };
