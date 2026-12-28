"use strict";
// Roon Web: the listening mosaic, another way to show the Tracks, Albums, Artists and Composers pages
// (tracks-view.js draws the Tracks table, library.js and lists.js the covers, wall.js the image wall).
// Plain script sharing one global scope with the others; index.html loads it after tracks-view.js.
//
// Everything in the list (up to LISTEN_MOSAIC.most), as one picture that fills the window below the title,
// with no scrolling: a treemap, each a rectangle whose area is in proportion to how often it's been played
// (an album's, artist's or composer's tracks' plays added up; one never played counts as LISTEN_MOSAIC.never of a
// play), laid out by random splits (mosaicLayout): the larger ones mostly towards the top left, with smaller
// ones between them, another arrangement each time it's opened. A track is a light colour of its own, the same every
// time, with its name where there's room; an album is its cover and an artist their photo (one without
// is a colour with its name). Never played tracks are paler; covers and photos are as they are. Point at a
// cover or photo, or a track (its album's cover), and that comes out of the mosaic whole, larger, with a
// card beside it with its details (one without a picture: outlined, and over the smallest, a magnifier
// shows those around the pointer larger); click it for a larger
// card where you click: a track's album and artists, an album's own page and its artists, an artist's
// page and tracks, with their pictures, to go to, and what to play. From the keyboard: Tab to the
// mosaic, the arrow keys go from one to the next in order of plays, Enter opens the card. It keeps to
// the list's filters (favourites only, a genre's albums, one artist's tracks) and redraws as the window
// changes size. It's drawn on a canvas: thousands of rectangles, most of them a few pixels across.
// It zooms (the wheel, a pinch, the buttons in its corner, or + − 0): zoomed in, the small ones get their
// names and sharper pictures, and a drag moves it about. The layout stays; only where it's seen changes.

const LISTEN_MOSAIC = {
  most: 20000,  // at most (the most played, when there are more)
  never: .5,    // one never played is drawn as if played this often
  at: 4,        // blocks of 100 read at once
  gap: 1,       // between rectangles large enough to have one
  lens: 190,    // across, the magnifier over small rectangles (those under `small` pixels either way)
  small: 18,
  pic: 6,       // a picture on rectangles at least this many pixels either way (smaller ones are a colour)
  split: [.3, .7], // the layout (mosaicLayout): each split's share, at random between these
  group: [5, 14],  // …until a part has this many (at random between) or fewer
  groupPx: 36,     // …or is this small either way
  first: .7,       // how often the part with the largest comes first
  loads: 8,     // pictures loaded at once
  pixels: 40e6, // pictures kept, in pixels (about 160MB): the oldest not on show go first
};
// How each list is shown. sort: the order it's read in (they're put in order of plays here). pics: an
// album's cover or an artist's photo on each (face: a photo's upper part, where faces usually are).
const MOSAIC_KINDS = {
  tracks: { unit: "track", sort: "most_played", asc: false, pop: true, // (its tile a colour: pointed at, its album's cover)
    name: (t) => clean(t.title || ""), by: (t) => clean(t.artist || ""),
    sub: (t) => `${esc(clean(t.artist || ""))}${t.album ? ` · ${esc(clean(t.album))}` : ""}` },
  albums: { unit: "album", sort: "title", asc: true, pics: true,
    name: (a) => clean(a.title || ""), by: (a) => clean(a.artist || ""),
    sub: (a) => `${esc(clean(a.artist || ""))}${a.year ? ` · ${esc(String(a.year))}` : ""}${a.copies > 1 ? ` · ${a.copies} copies` : ""}` },
  artists: { unit: "artist", sort: "name", asc: true, pics: true, face: true,
    name: (a) => a.name || "", by: (a) => (a.albums ? `${fmtNum(a.albums)} album${a.albums === 1 ? "" : "s"}` : ""),
    sub: (a) => esc(a.albums ? `${fmtNum(a.albums)} album${a.albums === 1 ? "" : "s"} here` : "") },
  composers: { unit: "composer", sort: "name", asc: true, pics: true, face: true,
    name: (a) => a.name || "", by: (a) => worksText(a),
    sub: (a) => esc(worksText(a)) },
};
const worksText = (a) => (a.works ? `${fmtNum(a.works)} work${a.works === 1 ? "" : "s"}` : "");
// Tracks' choice is its own; Albums', Artists' and Composers' is one of their three layouts (wall.js: Wall.plays)
const Mosaic = { on: lsGet("roonweb.wall.tracks") === "on", watch: null };
const tracksMosaicOn = (page) => Mosaic.on && page && page.favKind === "tracks";
function setTracksMosaic(on) { Mosaic.on = on; lsSet("roonweb.wall.tracks", onOff(on)); }
// The list a page shows as a mosaic ("tracks", "albums" or "artists"), or null
function mosaicKind(page) {
  if (page && page.kind === "list") return wallId(page) === "composers" && Wall.plays.composers ? "composers" : null; // (Roon's own list)
  if (!page || page.kind !== "favs") return null;
  if (page.favKind === "tracks") return Mosaic.on ? "tracks" : null;
  return PLAYS_MOSAIC.has(page.favKind) && Wall.plays[page.favKind] ? page.favKind : null;
}
const playsMosaicOn = (page) => !!mosaicKind(page);
const kindOf = (lm) => MOSAIC_KINDS[(lm && lm.kind) || "tracks"];
function tracksMosaicToggleHTML() {
  const on = Mosaic.on, label = on ? "Listening mosaic; show the table again" : "Show every track as a mosaic of how often it's played";
  return `<button class="fav-toggle wall-toggle${on ? " on" : ""}" data-action="tracks-mosaic" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("treemap")}</button>`;
}
ACTIONS["tracks-mosaic"] = () => {
  const page = cur();
  if (!page || page.favKind !== "tracks") return;
  setTracksMosaic(!Mosaic.on);
  redrawForMosaic('[data-action="tracks-mosaic"]');
};
// Albums, Artists and Composers: the button beside the image wall's
function playsMosaicToggleHTML(id) {
  if (!PLAYS_MOSAIC.has(id)) return "";
  const on = !!Wall.plays[id], unit = MOSAIC_KINDS[id].unit;
  const label = on ? `Listening mosaic; show the ${id === "albums" ? "covers" : "photos"} again` : `Show every ${unit} as a mosaic of how often ${id === "composers" ? "their music is" : "its tracks are"} played`;
  return `<button class="fav-toggle wall-toggle plays-toggle${on ? " on" : ""}" data-action="plays-mosaic" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("treemap")}</button>`;
}
// Off again: back to the layout it was in before (the covers, or the image wall)
ACTIONS["plays-mosaic"] = () => {
  const page = cur(), id = wallId(page);
  if (!PLAYS_MOSAIC.has(id)) return;
  if (Wall.plays[id]) setLayout(id, Wall.was[id] || "off");
  else { Wall.was[id] = layoutOf(id); setLayout(id, "plays"); }
  redrawForMosaic(".plays-toggle");
};
function redrawForMosaic(button) {
  Library.frame = null; // the title row too, for its button
  render();
  view.scrollTop = 0;
  const btn = view.querySelector(button);
  if (btn) btn.focus({ preventScroll: true });
}

/* ---------- what's in it ---------- */

const mosaicWeight = (t) => (t.plays > 0 ? t.plays : LISTEN_MOSAIC.never);
const playsText = (t) => (t.plays > 0 ? `${fmtNum(t.plays)} play${t.plays === 1 ? "" : "s"}` : "Never played");
// The list a mosaic shows, as the connector needs to hear it: a library page's own, or on the Composers
// page (Roon's own list there), the classical composers, all of them or the favourites
function mosaicQuery(page, extra = {}) {
  if (page.kind !== "list") return listQuery(page, extra);
  return new URLSearchParams({ kind: "composers", ...(Library.favOn.composers ? {} : { all: "1" }), ...extra });
}
const mosaicSig = (page) => { const q = mosaicQuery(page); q.delete("sort"); q.delete("asc"); return String(q); };
const mosaicAll = (page) => (page.kind === "list" ? !Library.favOn.composers : page.all);
// Everything in the list, most played first: { rows, all }. Read 100 at a time (LISTEN_MOSAIC.at at once),
// saying how far it's got; kept on the page for its filters.
function everyRow(page) {
  const sig = mosaicSig(page), kind = mosaicKind(page) || "tracks", K = MOSAIC_KINDS[kind];
  if (page.every && page.every.sig === sig) return page.every.read;
  const say = (got, of) => { const el = cur() === page && view.querySelector(".lm-progress"); if (el) el.textContent = `Reading your ${K.unit}s: ${fmtNum(got)} of ${fmtNum(of)}`; };
  const block = (offset) => api(`/api/favourites?${mosaicQuery(page, { sort: K.sort, asc: K.asc ? "1" : "0", offset })}`);
  const read = (async () => {
    const first = await block(0), all = Number(first.total) || 0, total = Math.min(all, LISTEN_MOSAIC.most);
    if (first.counted === false) return { rows: [], all, counted: false, counting: first.counting, error: first.count_error }; // (and read again: see drawPlaysMosaic)
    const parts = [first.rows || []], offsets = [];
    for (let at = 100; at < total; at += 100) offsets.push(at);
    let got = parts[0].length;
    say(got, total);
    for (let k = 0; k < offsets.length; k += LISTEN_MOSAIC.at) {
      const more = await Promise.all(offsets.slice(k, k + LISTEN_MOSAIC.at).map((at) => block(at).then((r) => r.rows || [], () => [])));
      more.forEach((r) => { parts.push(r); got += r.length; });
      say(Math.min(got, total), total);
    }
    const seen = new Set();
    let rows = parts.flat().filter((t) => t && !seen.has(t.key) && seen.add(t.key)).slice(0, total);
    const read = rows.length;
    if (kind !== "tracks") rows = sameOnce(rows, kind);
    rows.sort((a, b) => mosaicWeight(b) - mosaicWeight(a)); // (in place, keeping Roon's order among equals)
    return { rows, all: all - (read - rows.length) }; // (those made one count once)
  })();
  page.every = { sig, read };
  read.catch(() => { if (page.every && page.every.read === read) page.every = null; });
  return read;
}
const everyTrack = everyRow;
// Roon can have the same album, or artist, twice (another copy of the album; its own data and a file's
// tags disagreeing): one tile for each instead. Albums of the same title and artist: their plays added up,
// those by name (which each copy has) once; the copy played most is the one shown and played, and
// `copies` says how many. Artists of the same name: plays are counted by name, so each has all of them:
// counted once, their albums added up. The picture of whichever has one, and the latest play.
const sameKey = (s) => clean(String(s || "")).trim().toLowerCase();
function sameOnce(rows, kind) {
  const keyOf = kind === "albums" ? (a) => sameKey(a.title) && `${sameKey(a.title)}|${sameKey(a.artist)}` : (a) => sameKey(a.name);
  const groups = new Map(), out = [];
  for (const a of rows) {
    const k = keyOf(a), g = k && groups.get(k);
    if (g) { g.push(a); continue; }
    const list = [a];
    if (k) groups.set(k, list);
    out.push(list);
  }
  return out.map((list) => (list.length === 1 ? list[0] : sameMerged(list, kind)));
}
function sameMerged(list, kind) {
  const own = (a) => (a.plays || 0) - (a.plays_by_name || 0), most = (f) => Math.max(0, ...list.map(f));
  const base = kind === "albums" ? list.reduce((m, a) => (own(a) > own(m) ? a : m)) : list[0];
  return {
    ...base, copies: list.length,
    plays: kind === "albums" ? list.reduce((s, a) => s + own(a), 0) + most((a) => a.plays_by_name || 0) : most((a) => a.plays || 0),
    last_played: most((a) => a.last_played || 0) || null,
    image_src: base.image_src || (list.find((a) => a.image_src) || {}).image_src || null,
    ...(kind === "artists" ? { albums: list.reduce((s, a) => s + (a.albums || 0), 0) } : {}),
  };
}

/* ---------- the layout ---------- */

// The mosaic's layout: not in rows, the largest first, but split in two again and again, at a random
// share (LISTEN_MOSAIC.split) and mostly across the longer side, each part taking some large and some
// small ones (in order of size, each to whichever part is further below its share), until a part has
// few enough (LISTEN_MOSAIC.group) or is small: those are laid out as a treemap (below). So small ones
// sit between larger ones, and nothing lines up for long; the part with the largest comes first (left
// or above) more often than not. Every area is still in exact proportion to its weight, and they fill
// x, y, w, h exactly. The same seed lays it out the same way (redrawn at another size, it changes no
// more than it must). [{ x, y, w, h }]
function mosaicLayout(weights, x, y, w, h, seed) {
  const out = new Array(weights.length).fill(null), random = seededRandom(seed), L = LISTEN_MOSAIC;
  const sum = (items) => items.reduce((s, i) => s + weights[i], 0);
  const lay = (items, x, y, w, h, total) => {
    if (items.length <= L.group[0] + Math.floor(random() * (L.group[1] - L.group[0] + 1)) || Math.min(w, h) < L.groupPx) {
      treemap(items.map((i) => weights[i]), x, y, w, h).forEach((r, k) => { out[items[k]] = r; });
      return;
    }
    const share = L.split[0] + random() * (L.split[1] - L.split[0]), a = [], b = [];
    let sa = 0, sb = 0;
    for (const i of items) {
      const da = share * total - sa, db = (1 - share) * total - sb;
      if (da > db || (da === db && random() < .5)) { a.push(i); sa += weights[i]; } else { b.push(i); sb += weights[i]; }
    }
    if (!a.length || !b.length) { lay(items, x, y, w, h, 0); return; } // (can't be split: one treemap)
    const big = a[0] === items[0] ? [a, sa, b, sb] : [b, sb, a, sa];
    const [p, sp, q, sq] = random() < L.first ? big : [big[2], big[3], big[0], big[1]];
    const across = w > h * 1.3 ? true : h > w * 1.3 ? false : random() < .5, f = sp / total;
    if (across) { lay(p, x, y, w * f, h, sp); lay(q, x + w * f, y, w - w * f, h, sq); }
    else { lay(p, x, y, w, h * f, sp); lay(q, x, y + h * f, w, h - h * f, sq); }
  };
  const order = weights.map((_, i) => i).filter((i) => weights[i] > 0).sort((p, q) => weights[q] - weights[p] || p - q);
  if (order.length && w > 0 && h > 0) lay(order, x, y, w, h, sum(order));
  return out;
}

// A squarified treemap (Bruls, Huizing and van Wijk): for these weights, largest first, rectangles that
// fill x, y, w, h exactly, each with an area in proportion to its weight, and as near square as can be.
// Row by row along the shorter side of what's left, each row taking items while that makes its worst
// one squarer. [{ x, y, w, h }]
function treemap(weights, x, y, w, h) {
  const out = new Array(weights.length).fill(null), total = weights.reduce((s, v) => s + v, 0);
  if (!(total > 0) || !(w > 0) || !(h > 0)) return out;
  const scale = (w * h) / total;
  for (let i = 0; i < weights.length;) {
    const side = Math.min(w, h), side2 = side * side;
    let j = i, sum = 0, least = Infinity, most = 0, worst = Infinity;
    while (j < weights.length) {
      const a = weights[j] * scale, s = sum + a, lo = Math.min(least, a), hi = Math.max(most, a);
      const next = Math.max((side2 * hi) / (s * s), (s * s) / (side2 * lo));
      if (j > i && next > worst) break;
      sum = s; least = lo; most = hi; worst = next; j++;
    }
    const thick = j === weights.length ? (w >= h ? w : h) : sum / side; // the last row takes what's left, exactly
    let along = 0;
    for (let k = i; k < j; k++) {
      const len = k === j - 1 ? side - along : (weights[k] * scale) / (sum / side);
      out[k] = w >= h ? { x, y: y + along, w: thick, h: len } : { x: x + along, y, w: len, h: thick };
      along += len;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    i = j;
  }
  return out;
}
// Which one is at this point of the mosaic (its own pixels), or -1
function mosaicIndexAt(lm, px, py) {
  if (!lm || !lm.rects) return -1;
  const z = lmZoom(lm), x = (px - z.x) / z.s, y = (py - z.y) / z.s;
  return lm.rects.findIndex((r) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
}

/* ---------- zoom ---------- */

// lm.z: zoomed in z.s times (1: all of it) and moved z.x, z.y pixels (never past an edge). The layout's
// rectangles stay as they are; onScreen says where one is seen.
const ZOOM = {
  tile: 150,    // the furthest in: until the smallest is about this many pixels across…
  least: 4, most: 50, // …but at least, and at most, this many times
  step: 2,      // a button or key
  wheel: .003, pinch: .01, // per pixel of the wheel's turn (pinch: a trackpad's, which comes as the wheel with Ctrl)
  drag: 4,      // pixels the pointer moves before it's a drag, not a click
  settle: 150,  // ms after the last move before the pictures for the new view are asked for
  ms: 160,      // a button's or key's zoom, animated
};
const lmZoom = (lm) => lm.z || (lm.z = { s: 1, x: 0, y: 0 });
function onScreen(lm, r) {
  if (!r) return null;
  const z = lmZoom(lm);
  return { x: r.x * z.s + z.x, y: r.y * z.s + z.y, w: r.w * z.s, h: r.h * z.s };
}
const seen = (lm, q) => !!q && q.x < lm.w && q.y < lm.h && q.x + q.w > 0 && q.y + q.h > 0;
// The part of q inside the mosaic (for outlines)
function inBox(lm, q) {
  const x = Math.max(0, q.x), y = Math.max(0, q.y);
  return { x, y, w: Math.min(lm.w, q.x + q.w) - x, h: Math.min(lm.h, q.y + q.h) - y };
}
function mostZoom(lm) {
  let m = Infinity;
  for (const r of lm.rects) if (r) m = Math.min(m, r.w, r.h);
  return Math.max(ZOOM.least, Math.min(ZOOM.most, ZOOM.tile / Math.max(m, .01)));
}
// Kept to what there is: never smaller than all of it, never moved off an edge
function fitZoom(lm, z) {
  const s = Math.max(1, Math.min(lm.most || ZOOM.most, z.s));
  return { s, x: Math.min(0, Math.max(lm.w - lm.w * s, z.x)), y: Math.min(0, Math.max(lm.h - lm.h * s, z.y)) };
}
// Zoomed `by` times around [px, py], which stays where it is
function zoomAround(lm, by, px, py) {
  const z = lmZoom(lm), s = Math.max(1, Math.min(lm.most || ZOOM.most, z.s * by)), k = s / z.s;
  return fitZoom(lm, { s, x: px - (px - z.x) * k, y: py - (py - z.y) * k });
}
// To `to`, at once or animated; then the pictures for it
function setZoom(page, to, animate = false) {
  const lm = page.lm;
  cancelAnimationFrame(Mosaic.anim);
  const from = { ...lmZoom(lm) }, t0 = performance.now(), quick = !animate || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const step = (now) => {
    const t = quick ? 1 : Math.min(1, (now - t0) / ZOOM.ms), e = 1 - (1 - t) ** 3;
    lm.z = t >= 1 ? to : fitZoom(lm, { s: from.s * (to.s / from.s) ** e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
    drawMosaicView(page);
    if (t < 1) Mosaic.anim = requestAnimationFrame(step);
    else settleZoom(page);
  };
  step(t0);
}
// A button or key: around the one chosen from the keys, if it's in sight, else the middle
function zoomBy(page, by) {
  const lm = page.lm, f = lm.focus != null && onScreen(lm, lm.rects[lm.focus]);
  const [cx, cy] = seen(lm, f) ? [f.x + f.w / 2, f.y + f.h / 2] : [lm.w / 2, lm.h / 2];
  setZoom(page, by === "fit" ? { s: 1, x: 0, y: 0 } : zoomAround(lm, by === "in" ? ZOOM.step : 1 / ZOOM.step, cx, cy), true);
}
// Drawn again at the next frame (once however often it's asked), with the card for what's under the
// pointer at `at`; the pictures once it's still
function queueDraw(page, at) {
  Mosaic.at = at;
  if (Mosaic.queued) return;
  Mosaic.queued = true;
  requestAnimationFrame(() => {
    Mosaic.queued = false;
    if (!page.lm || !page.lm.rects) return;
    drawMosaicView(page);
    const p = Mosaic.at;
    if (p) showMosaicTrack(page, mosaicIndexAt(page.lm, p[0], p[1]), p);
    settleZoom(page);
  });
}
function settleZoom(page) {
  clearTimeout(Mosaic.settle);
  Mosaic.settle = setTimeout(() => { if (cur() === page && page.lm) wantPics(page); }, ZOOM.settle);
}
// From the keys: moved to bring i into sight, when it isn't
function keepInView(page, i) {
  const lm = page.lm, q = onScreen(lm, lm.rects[i]);
  if (!q || (q.x >= 0 && q.y >= 0 && q.x + q.w <= lm.w && q.y + q.h <= lm.h)) return;
  const z = lmZoom(lm);
  lm.z = fitZoom(lm, { s: z.s, x: z.x + lm.w / 2 - (q.x + q.w / 2), y: z.y + lm.h / 2 - (q.y + q.h / 2) });
  drawMosaicView(page);
  settleZoom(page);
}
const zoomControlsHTML = () => `<div class="lm-zoom" role="group" aria-label="Zoom">
    <button data-action="lm-zoom" data-by="out" aria-disabled="true" aria-label="Zoom out" title="Zoom out (−)">${icon("minus")}</button><span class="lm-z-at">1×</span><button data-action="lm-zoom" data-by="in" aria-label="Zoom in" title="Zoom in (+)">${icon("plus")}</button><button class="lm-z-fit" data-action="lm-zoom" data-by="fit" aria-disabled="true" aria-label="Show all of it" title="Show all of it (0)">Fit</button></div>`;
// The buttons, and how far in it is
function showZoom(page) {
  const lm = page.lm, box = view.querySelector(".lmosaic"), el = box && box.querySelector(".lm-zoom");
  if (!lm || !el) return;
  const s = lmZoom(lm).s, out = s <= 1.001;
  el.querySelector(".lm-z-at").textContent = `${s < 9.95 ? Math.round(s * 10) / 10 : Math.round(s)}×`;
  el.querySelector('[data-by="out"]').setAttribute("aria-disabled", String(out));
  el.querySelector('[data-by="fit"]').setAttribute("aria-disabled", String(out));
  el.querySelector('[data-by="in"]').setAttribute("aria-disabled", String(s >= (lm.most || ZOOM.most) - .001));
  box.classList.toggle("zoomed", !out);
}
ACTIONS["lm-zoom"] = (btn) => {
  const page = cur();
  if (page && page.lm && page.lm.rects && btn.getAttribute("aria-disabled") !== "true") zoomBy(page, btn.dataset.by);
};

/* ---------- pictures ---------- */

// Covers and photos, loaded at about the size they're drawn (the connector makes these sizes), the largest
// rectangles first, LISTEN_MOSAIC.loads at once; each drawn as it comes. Kept for redrawing at another size.
const PIC_SIZES = [64, 128, 256, 400, 640];
const Pics = { cache: new Map(), queue: [], busy: 0 }; // cache: `${src}@${size}` -> { im, ok } (ok: null while loading)
const picSize = (r) => PIC_SIZES.find((s) => s >= Math.max(r.w, r.h) * (window.devicePixelRatio || 1)) || PIC_SIZES[PIC_SIZES.length - 1];
// The picture loaded nearest this size: this size or larger if there is one, else the largest smaller one
function loadedPic(src, size) {
  let best = null;
  for (const s of PIC_SIZES) {
    const p = Pics.cache.get(`${src}@${s}`);
    if (p && p.ok) { if (s >= size) return p.im; best = p.im; }
  }
  return best;
}
// The pictures in sight wants and hasn't got, in order (replacing what was wanted before); the oldest
// of the rest forgotten past LISTEN_MOSAIC.pixels
function wantPics(page) {
  const lm = page.lm;
  Pics.queue = [];
  if (!lm || !lm.rects || !kindOf(lm).pics) return;
  const keep = new Set();
  lm.rects.forEach((r, i) => {
    const t = lm.rows[i], q = onScreen(lm, r);
    if (!seen(lm, q) || !t.image_src || Math.min(q.w, q.h) < LISTEN_MOSAIC.pic) return;
    const size = picSize(q);
    keep.add(`${t.image_src}@${size}`);
    wantPic(page, t.image_src, size);
  });
  forgetPics(keep);
  pumpPics();
}
function forgetPics(keep) {
  let px = 0;
  for (const p of Pics.cache.values()) px += p.px || 0;
  for (const [k, p] of Pics.cache) {
    if (px <= LISTEN_MOSAIC.pixels) break;
    if (p.ok && !keep.has(k)) { px -= p.px; Pics.cache.delete(k); }
  }
}
function wantPic(page, src, size, first = false) {
  const k = `${src}@${size}`;
  if (!Pics.cache.has(k)) Pics.queue[first ? "unshift" : "push"]({ page, src, size, k });
}
function pumpPics() {
  while (Pics.busy < LISTEN_MOSAIC.loads && Pics.queue.length) {
    const { page, src, size, k } = Pics.queue.shift();
    if (Pics.cache.has(k)) continue;
    const im = new Image(), entry = { im, ok: null, px: size * size };
    Pics.cache.set(k, entry);
    Pics.busy++;
    const done = (ok) => { entry.ok = ok; if (!ok) entry.px = 0; Pics.busy--; if (ok) drawPicTiles(page, src); pumpPics(); };
    im.addEventListener("load", () => done(true));
    im.addEventListener("error", () => done(false));
    im.decoding = "async";
    im.src = thumb(src, size);
  }
}
// A picture has come: the rectangles that show it
function drawPicTiles(page, src) {
  const lm = page.lm, canvas = cur() === page && lm && lm.rects && view.querySelector(".lmosaic > canvas");
  const ctx = canvas && canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  lm.rects.forEach((r, i) => {
    const q = lm.rows[i].image_src === src && onScreen(lm, r);
    if (seen(lm, q)) drawMosaicTile(ctx, q, lm.rows[i], lm, Mosaic.fonts);
  });
}
// The picture, filling x, y, w, h and cut to fit (a photo from nearer its top)
function drawCover(ctx, im, x, y, w, h, face) {
  const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
  if (!iw || !ih) return false;
  const s = Math.max(w / iw, h / ih), sw = w / s, sh = h / s;
  ctx.drawImage(im, (iw - sw) / 2, (ih - sh) * (face ? .3 : .5), sw, sh, x, y, w, h);
  return true;
}

/* ---------- drawing ---------- */

// A colour of a hue picked at random but always the same for the same one (from its key), from deep to
// light and soft to vivid (MOSAIC_COLOURS); paler and greyer when it's never been played. ink: the colour
// its name is written in, dark or white, whichever reads better on it.
const MOSAIC_COLOURS = { sat: [30, 72], light: [30, 82], dull: [40, 170, 46], never: { sat: [10, 34], light: [76, 92] } };
function mosaicTint(key, never = false) {
  let h = 2166136261;
  for (const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); h = (h ^ (h >>> 15)) >>> 0; // (spread: keys alike aren't alike in colour)
  const C = never ? MOSAIC_COLOURS.never : MOSAIC_COLOURS, pick = ([lo, hi], bits) => lo + (bits % (hi - lo + 1));
  const hue = h % 360, s = pick(C.sat, h >>> 9);
  let l = pick(C.light, h >>> 17);
  const [from, to, least] = MOSAIC_COLOURS.dull;
  if (!never && hue >= from && hue <= to) l = Math.max(l, least); // (deep yellows and greens look muddy)
  return { fill: `hsl(${hue} ${s}% ${l}%)`, ink: hslLuminance(hue, s, l) > .2 ? "#17171d" : "#fff" }; // (.2: where both are as far from it)
}
const mosaicColour = (key, never = false) => mosaicTint(key, never).fill;
// How light a colour looks (its relative luminance, 0 to 1)
function hslLuminance(h, s, l) {
  s /= 100; l /= 100;
  const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  const lin = (c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126 * lin(f(0)) + .7152 * lin(f(8)) + .0722 * lin(f(4));
}
const cssFont = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "serif";
// Lines of text that fit `width`, at most `most` of them; the last one ends in … when there's more
function fitLines(ctx, text, width, most) {
  const words = text.split(/\s+/).filter(Boolean), lines = [];
  let k = 0;
  while (k < words.length && lines.length < most) {
    let line = words[k++];
    while (k < words.length && ctx.measureText(`${line} ${words[k]}`).width <= width) line += ` ${words[k++]}`;
    lines.push(line);
  }
  const last = lines.length - 1;
  if (last >= 0 && (k < words.length || ctx.measureText(lines[last]).width > width)) {
    let s = lines[last];
    while (s.length > 1 && ctx.measureText(`${s}…`).width > width) s = s.slice(0, -1);
    lines[last] = `${s.trimEnd()}…`;
  }
  return lines;
}
// Its name (and, with room, who or how many albums, and how often) on a rectangle
function drawMosaicLabel(ctx, r, t, fonts, K = MOSAIC_KINDS.tracks) {
  const pad = Math.max(3, Math.min(12, r.w * .07, r.h * .07)), w = r.w - 2 * pad, h = r.h - 2 * pad;
  if (w < 28 || h < 12) return;
  // The largest type (up to 46px) that fits the whole name, if it can before 11px; then as much as fits
  const name = K.name(t);
  let size = Math.min(46, h / 2.4, w / 4.4), lines = [], small = 0, meta = false, lineH = 0;
  if (size < 9) return;
  for (;;) {
    small = Math.max(10, Math.round(size * .4));
    meta = size >= 13 && h > size * 2.2 + small * 2.6;
    lineH = size * 1.12;
    const room = Math.floor((h - (meta ? small * 2.8 : 0)) / lineH);
    ctx.font = `400 ${size}px ${fonts.serif}`;
    lines = room >= 1 ? fitLines(ctx, name, w, room) : [];
    const whole = lines.length && !lines[lines.length - 1].endsWith("…");
    if (whole || size <= 11) break;
    size = Math.max(11, size * .86);
  }
  if (!lines.length) return;
  lines.forEach((l, k) => ctx.fillText(l, r.x + pad, r.y + pad + k * lineH));
  if (!meta) return;
  ctx.font = `400 ${small}px ${fonts.sans}`;
  ctx.globalAlpha = .7;
  ctx.fillText(fitLines(ctx, K.by(t), w, 1)[0] || "", r.x + pad, r.y + r.h - pad - small * 2.5);
  ctx.globalAlpha = .9;
  ctx.fillText(playsText(t), r.x + pad, r.y + r.h - pad - small * 1.2);
  ctx.globalAlpha = 1;
}
// One rectangle: its picture, or its colour and name (fonts: none, no name)
function drawMosaicTile(ctx, r, t, lm, fonts, gap = r.w > 5 && r.h > 5 ? LISTEN_MOSAIC.gap : 0, pic = null) {
  const K = kindOf(lm), x = r.x + gap / 2, y = r.y + gap / 2, w = Math.max(.5, r.w - gap), h = Math.max(.5, r.h - gap), never = !(t.plays > 0);
  const im = pic || (K.pics && t.image_src && Math.min(r.w, r.h) >= LISTEN_MOSAIC.pic ? loadedPic(t.image_src, picSize(r)) : null);
  const tint = mosaicTint(t.key || K.name(t), never && !K.pics); // (only tracks are paler when never played)
  ctx.fillStyle = tint.fill;
  ctx.fillRect(x, y, w, h);
  if (im && drawCover(ctx, im, x, y, w, h, K.face)) return;
  if (fonts) {
    ctx.fillStyle = tint.ink;
    ctx.textBaseline = "top";
    drawMosaicLabel(ctx, r, t, fonts, K);
  }
}
// Lay it out for the mosaic's size (again only when that changed, zoomed in as far, around the same
// place) and draw it
function paintMosaic(page) {
  const box = cur() === page && view.querySelector(".lmosaic"), lm = page.lm;
  const canvas = box && box.querySelector("canvas");
  if (!canvas || !lm) return;
  const { width: w, height: h } = box.getBoundingClientRect();
  if (w < 40 || h < 40) return;
  if (lm.w !== w || lm.h !== h) {
    const z = lmZoom(lm), mid = lm.w ? [(lm.w / 2 - z.x) / z.s / lm.w, (lm.h / 2 - z.y) / z.s / lm.h] : [.5, .5];
    Object.assign(lm, { w, h, rects: mosaicLayout(lm.rows.map(mosaicWeight), 0, 0, w, h, lm.seed) });
    lm.most = mostZoom(lm);
    lm.z = fitZoom(lm, { s: z.s, x: w / 2 - mid[0] * w * z.s, y: h / 2 - mid[1] * h * z.s });
  }
  const dpr = window.devicePixelRatio || 1, cw = Math.round(w * dpr), ch = Math.round(h * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  Mosaic.fonts = { serif: cssFont("--serif"), sans: cssFont("--sans") };
  drawMosaicView(page);
  wantPics(page);
}
// Draw what's in sight (and the outlines, card and buttons with it)
function drawMosaicView(page) {
  const lm = page.lm, canvas = cur() === page && lm && lm.rects && view.querySelector(".lmosaic > canvas");
  const ctx = canvas && canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, lm.w, lm.h);
  lm.rects.forEach((r, i) => {
    const q = onScreen(lm, r);
    if (seen(lm, q)) drawMosaicTile(ctx, q, lm.rows[i], lm, Mosaic.fonts);
  });
  showZoom(page);
  markMosaicPlaying();
  if (lm.focus != null) showMosaicTrack(page, lm.focus, null);
}

/* ---------- the page ---------- */

const mosaicBoxHTML = (unit = "track") => `<div class="lmosaic-wrap"><div class="lmosaic"><p class="lm-progress" role="status">Reading your ${unit}s…</p></div></div>`;
async function drawPlaysMosaic(page) {
  const box = () => (cur() === page ? view.querySelector(".lmosaic") : null), sig = mosaicSig(page);
  const kind = mosaicKind(page) || "tracks", K = MOSAIC_KINDS[kind], units = `${K.unit}s`;
  let got;
  try { got = await everyRow(page); } catch (e) { const el = box(); if (el) el.innerHTML = `<div class="empty"><p>Couldn’t read the ${units}: ${esc(e.message)}</p></div>`; return; }
  const el = box();
  if (!el || mosaicSig(page) !== sig || mosaicKind(page) !== kind) return;
  if (got.counted === false) { // the connector has only just started and is reading Roon's play history, or can't
    page.every = null;
    const meanwhile = kind === "tracks" ? "the table shows your tracks" : `the ${{ albums: "covers", artists: "photos", composers: "portraits" }[kind]} and names show your ${units}`;
    el.innerHTML = got.counting === false
      ? `<div class="empty"><p>The mosaic needs your play counts, and Roon Web couldn’t read your play history from Roon${got.error ? ` (${esc(got.error)})` : ""}. It keeps trying; ${meanwhile} meanwhile.</p></div>`
      : `<p class="lm-progress" role="status">Counting your plays. Roon Web reads your whole play history from Roon after it starts; the mosaic appears when that’s done.</p>`;
    setTimeout(() => { if (box() && mosaicKind(page) === kind) drawPlaysMosaic(page); }, SHELF.recount);
    return;
  }
  const { rows, all } = got, played = rows.filter((t) => t.plays > 0).length;
  if (!rows.length) { page.lm = null; el.innerHTML = `<div class="empty"><p>No ${units} here to show.</p></div>`; return; }
  page.lm = { kind, rows, focus: null, seed: Math.floor(Math.random() * 2 ** 31) }; // (another layout each time it's opened)
  const how = kind === "tracks" ? "how often you've played it" : kind === "composers" ? "how often you've played their music" : "how often you've played its tracks";
  el.innerHTML = `<canvas data-action="lm-open" tabindex="0" role="img" aria-label="Your ${fmtNum(rows.length)} ${units}, each as large as ${how}. Arrow keys go from one to the next, Enter opens its card; plus and minus zoom, 0 shows all of it."></canvas>
    <div class="lm-now" hidden></div><div class="lm-hi" hidden></div><canvas class="lm-lens" hidden aria-hidden="true"></canvas>${K.pics || K.pop ? `<div class="lm-pop" hidden aria-hidden="true"><img alt=""></div>` : ""}<div class="lm-card" hidden></div><div class="lm-at"></div>${zoomControlsHTML()}<p class="lm-live sr-only" aria-live="polite"></p>`;
  const sub = view.querySelector(".page-sub");
  if (sub) sub.textContent = `${rows.length < all ? `The ${fmtNum(rows.length)} played most of ${fmtNum(all)} ${units}` : `All ${fmtNum(rows.length)} ${mosaicAll(page) ? "" : "favourite "}${units}`}, each as large as ${how.replaceAll("'", "’")}: ${fmtNum(played)} played, ${fmtNum(rows.length - played)} never${K.pics ? "" : " (paler)"}`;
  watchMosaic(page, el);
  paintMosaic(page);
  if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(() => { if (page.lm) { page.lm.w = 0; paintMosaic(page); } });
}
const drawTracksMosaic = drawPlaysMosaic;
// Redraw when the window (or the room beside the sidebar) changes size; the pointer and the keys
function watchMosaic(page, el) {
  if (Mosaic.watch) Mosaic.watch.disconnect();
  let queued = false;
  Mosaic.watch = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (el.isConnected) paintMosaic(page); else Mosaic.watch.disconnect(); });
  }) : null;
  if (Mosaic.watch) Mosaic.watch.observe(el);
  const canvas = el.querySelector("canvas"), spot = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  // The wheel (or a trackpad's pinch) zooms around the pointer; all the way out, turning it on lets the
  // page scroll, if it can. A trackpad's sideways scroll moves it.
  canvas.addEventListener("wheel", (e) => {
    const lm = page.lm;
    if (!lm || !lm.rects) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? lm.h : 1, dx = e.deltaX * unit, dy = e.deltaY * unit, z = lmZoom(lm), at = spot(e);
    if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy)) {
      if (z.s <= 1) return;
      e.preventDefault();
      lm.z = fitZoom(lm, { s: z.s, x: z.x - dx, y: z.y });
    } else {
      if (!dy || (dy > 0 && z.s <= 1)) return;
      e.preventDefault();
      lm.z = zoomAround(lm, Math.max(.5, Math.min(2, Math.exp(-dy * (e.ctrlKey ? ZOOM.pinch : ZOOM.wheel)))), at[0], at[1]);
    }
    cancelAnimationFrame(Mosaic.anim);
    queueDraw(page, at);
  }, { passive: false });
  // Pointers down: one drags it about (once zoomed in), two pinch it
  const pts = new Map();
  let drag = null; // { at, z, moved } or, two: { mid, apart, z, moved }
  const grip = () => {
    const p = [...pts.values()], z = { ...lmZoom(page.lm) }, moved = !!(drag && drag.moved);
    if (p.length < 2) return p.length ? { at: p[0], z, moved } : null;
    const [a, b] = p;
    return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z, moved };
  };
  const startDrag = (e) => {
    drag.moved = true;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* (gone already) */ }
    el.classList.add("dragging");
    showMosaicTrack(page, -1);
  };
  let moved = null; // (once a frame)
  canvas.addEventListener("pointermove", (e) => {
    const lm = page.lm;
    if (lm && lm.rects && drag && pts.has(e.pointerId)) {
      pts.set(e.pointerId, spot(e));
      const p = [...pts.values()];
      if (p.length >= 2 && drag.mid) {
        const [a, b] = p, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const s = Math.max(1, Math.min(lm.most, drag.z.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / drag.apart)), k = s / drag.z.s;
        if (!drag.moved) startDrag(e);
        lm.z = fitZoom(lm, { s, x: mid[0] - (drag.mid[0] - drag.z.x) * k, y: mid[1] - (drag.mid[1] - drag.z.y) * k });
        queueDraw(page, null);
        return;
      }
      if (p.length === 1 && drag.at) {
        const dx = p[0][0] - drag.at[0], dy = p[0][1] - drag.at[1];
        if (drag.moved || (drag.z.s > 1 && Math.hypot(dx, dy) >= ZOOM.drag)) {
          if (!drag.moved) startDrag(e);
          lm.z = fitZoom(lm, { s: drag.z.s, x: drag.z.x + dx, y: drag.z.y + dy });
          queueDraw(page, null);
          return;
        }
      }
    }
    if (e.pointerType === "touch") return;
    if (!moved) requestAnimationFrame(() => { const [x, y] = moved; moved = null; if (!drag || !drag.moved) showMosaicTrack(page, mosaicIndexAt(page.lm, x, y), [x, y]); });
    moved = spot(e);
  });
  // (a click focuses it too: only Tab starts at the first)
  let pressed = false;
  canvas.addEventListener("pointerdown", (e) => {
    pressed = true;
    setTimeout(() => { pressed = false; }, 0);
    if (!page.lm || !page.lm.rects || (e.pointerType === "mouse" && e.button !== 0)) return;
    pts.set(e.pointerId, spot(e));
    drag = grip();
  });
  // Let go: the click that follows a drag or pinch opens nothing (ACTIONS["lm-open"])
  const up = (e) => {
    if (!pts.delete(e.pointerId)) return;
    if (drag && drag.moved && page.lm) page.lm.dragged = performance.now();
    drag = grip();
    if (!pts.size) el.classList.remove("dragging");
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", () => {
    showMosaicTrack(page, -1);
    if (!drag || !drag.moved) { pts.clear(); drag = null; } // (let go outside it)
  });
  canvas.addEventListener("blur", () => showMosaicTrack(page, -1));
  canvas.addEventListener("focus", () => { if (!pressed && page.lm && page.lm.focus == null && page.lm.rows.length) showMosaicTrack(page, 0, null, true); });
  canvas.addEventListener("keydown", (e) => {
    const lm = page.lm, n = lm ? lm.rows.length : 0;
    if (!n) return;
    const at = lm.focus == null ? 0 : lm.focus;
    const go = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, PageDown: at + 10, PageUp: at - 10, Home: 0, End: n - 1 }[e.key];
    if (go != null) { e.preventDefault(); const to = Math.max(0, Math.min(n - 1, go)); keepInView(page, to); showMosaicTrack(page, to, null, true); return; }
    const by = { "+": "in", "=": "in", "-": "out", "_": "out", 0: "fit" }[e.key];
    if (by && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); zoomBy(page, by); return; }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openMosaicTrack(page, at, true); }
  });
}
// The card for i beside the pointer (at [x, y]) or, from the keyboard, beside its rectangle; its
// rectangle outlined, or its cover or photo out of the mosaic. -1: none of them.
function showMosaicTrack(page, i, at, byKeys = false) {
  const lm = page.lm, box = view.querySelector(".lmosaic");
  if (!lm || !box) return;
  const card = box.querySelector(".lm-card"), hi = box.querySelector(".lm-hi"), lens = box.querySelector(".lm-lens"), pop = box.querySelector(".lm-pop");
  const r = i >= 0 && lm.rects && onScreen(lm, lm.rects[i]), t = r && lm.rows[i], K = kindOf(lm);
  if (byKeys || i < 0) lm.focus = i < 0 ? null : i;
  const unpop = () => { if (pop) { pop.hidden = true; pop.dataset.i = ""; } }; // (only covers and photos have one)
  if (!t) { card.hidden = hi.hidden = lens.hidden = true; unpop(); return; }
  // A cover or photo: whole, out of the mosaic. Else, a small one: the magnifier, around the pointer (or the rectangle's middle)
  const popped = pop && t.image_src ? showMosaicPop(page, pop, r, t, i) : null;
  if (!popped) unpop();
  const small = !popped && Math.min(r.w, r.h) < LISTEN_MOSAIC.small, mid = [r.x + r.w / 2, r.y + r.h / 2];
  if (small) drawMosaicLens(page, lens, at || mid, i);
  lens.hidden = !small;
  const b = inBox(lm, r);
  Object.assign(hi.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${Math.max(3, b.w)}px`, height: `${Math.max(3, b.h)}px` });
  hi.hidden = false;
  if (card.dataset.i !== String(i)) {
    card.dataset.i = String(i);
    const sub = K.sub(t);
    card.innerHTML = `<b>${esc(K.name(t))}</b>
      ${sub ? `<span class="lm-c-sub">${sub}</span>` : ""}
      <span class="lm-c-plays">${playsText(t)}${t.last_played ? ` · last ${esc(timeAgo(t.last_played))}` : ""}</span>
      <span class="lm-c-rank">${fmtNum(i + 1)} of ${fmtNum(lm.rows.length)}</span>`;
    if (byKeys) box.querySelector(".lm-live").textContent = [K.name(t), K.by(t), playsText(t), `${fmtNum(i + 1)} of ${fmtNum(lm.rows.length)}`].filter(Boolean).join(", ");
  }
  card.hidden = false;
  if (popped) return placeBeside(card, popped, lm);
  // Beside the pointer, or the rectangle; turned the other way near an edge
  const [px, py] = small ? at || mid : at || [r.x + r.w, r.y + Math.min(r.h, 24)], cw = card.offsetWidth, ch = card.offsetHeight, W = lm.w, H = lm.h;
  const off = small ? LISTEN_MOSAIC.lens / 2 + 12 : 18;
  let left = px + off, top = small ? py - ch / 2 : py + 18;
  if (left + cw > W) left = Math.max(0, (at || small ? px : r.x) - cw - off);
  if (top < 0) top = 0;
  if (top + ch > H) top = Math.max(0, H - ch - 4);
  Object.assign(card.style, { left: `${left}px`, top: `${top}px` });
}
// The cover or photo of i (rectangle r, where it's seen), whole, sized and placed as popOutBox (wall.js)
// says, in the mosaic. The largest copy loaded shows at once, a sharper one when it comes. Where it is
// ({ x, y, w, h }).
function showMosaicPop(page, pop, r, t, i) {
  const lm = page.lm, b = inBox(lm, r), have = loadedPic(t.image_src, PIC_SIZES[PIC_SIZES.length - 1]);
  const shapes = lm.shapes || (lm.shapes = new Map()); // (each picture's, once seen)
  const guess = popOutBox(b, mosaicFrame(lm), shapes.get(i) || picAspect(have) || 1, kindOf(lm).pics);
  if (!guess) return null; // (all of it's seen already)
  const want = PIC_SIZES.find((s) => s >= Math.max(guess.w, guess.h) * (window.devicePixelRatio || 1)) || PIC_SIZES[PIC_SIZES.length - 1];
  const img = pop.querySelector("img"), had = loadedPic(t.image_src, want), url = thumb(t.image_src, want), fresh = pop.dataset.i !== String(i);
  if (fresh) {
    pop.dataset.i = String(i);
    img.src = had ? had.src : url;
    if (had && had.src !== url) { // (a smaller one for now)
      const big = new Image();
      big.addEventListener("load", () => { if (pop.dataset.i === String(i)) img.src = url; });
      big.src = url;
    }
    img.onload = () => { // (its shape known: perhaps all of it's seen already, after all; outlined instead)
      if (picAspect(img)) shapes.set(i, picAspect(img));
      if (pop.dataset.i !== String(i) || placePop(pop, lm, b, picAspect(img) || 1)) return;
      const hi = pop.parentNode.querySelector(".lm-hi");
      Object.assign(hi.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
      hi.hidden = false;
    };
  }
  const at = placePop(pop, lm, b, shapes.get(i) || picAspect(had) || (fresh ? 1 : picAspect(img) || 1));
  if (!at) return null;
  if (fresh) { pop.style.animation = "none"; void pop.offsetWidth; pop.style.animation = ""; } // (it pops again)
  pop.hidden = false;
  return at;
}
const mosaicFrame = (lm) => ({ x: 0, y: 0, w: lm.w, h: lm.h });
function placePop(pop, lm, b, a) {
  const p = popOutBox(b, mosaicFrame(lm), a, kindOf(lm).pics);
  if (!p) { pop.hidden = true; pop.dataset.i = ""; return null; }
  Object.assign(pop.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px`, transformOrigin: `${p.ox}px ${p.oy}px` });
  return p;
}
// The card beside p ({ x, y, w, h }), right or else left of it, level with its top; inside the mosaic
function placeBeside(card, p, lm) {
  const cw = card.offsetWidth, ch = card.offsetHeight, gap = 12;
  let left = p.x + p.w + gap;
  if (left + cw > lm.w) left = p.x - cw - gap >= 0 ? p.x - cw - gap : Math.max(0, lm.w - cw);
  const top = Math.max(0, Math.min(lm.h - ch - 4, p.y));
  Object.assign(card.style, { left: `${left}px`, top: `${top}px` });
}
// The magnifier: a round view of the mosaic around [x, y], enlarged until i is about `small` pixels
// across (at least twice, at most twelve times), with it outlined. Covers and photos too: the small ones'
// are asked for as they come into it.
function drawMosaicLens(page, lens, [x, y], i) {
  const lm = page.lm, L = LISTEN_MOSAIC.lens, dpr = window.devicePixelRatio || 1, r = onScreen(lm, lm.rects[i]), K = kindOf(lm);
  const zoom = Math.max(2, Math.min(12, (LISTEN_MOSAIC.small * 1.4) / Math.max(.5, Math.min(r.w, r.h))));
  Object.assign(lens.style, { left: `${x - L / 2}px`, top: `${y - L / 2}px`, width: `${L}px`, height: `${L}px` });
  if (lens.width !== Math.round(L * dpr)) { lens.width = Math.round(L * dpr); lens.height = Math.round(L * dpr); }
  const ctx = lens.getContext("2d");
  if (!ctx) return;
  const reach = L / 2 / zoom, gap = LISTEN_MOSAIC.gap / zoom;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, L, L);
  ctx.save();
  ctx.beginPath();
  ctx.arc(L / 2, L / 2, L / 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = getComputedStyle(lens).getPropertyValue("--lens-bg").trim() || "#141418";
  ctx.fillRect(0, 0, L, L);
  ctx.translate(L / 2, L / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-x, -y);
  let asked = false;
  lm.rects.forEach((at, k) => {
    const q = onScreen(lm, at);
    if (!q || q.x > x + reach || q.x + q.w < x - reach || q.y > y + reach || q.y + q.h < y - reach) return;
    const t = lm.rows[k], size = picSize({ w: q.w * zoom, h: q.h * zoom });
    const pic = K.pics && t.image_src ? loadedPic(t.image_src, size) : null;
    if (K.pics && t.image_src && !pic) { wantPic(page, t.image_src, size, true); asked = true; }
    drawMosaicTile(ctx, q, t, lm, null, 2 * gap, pic);
  });
  if (asked) pumpPics();
  ctx.lineWidth = 2.5 / zoom;
  ctx.strokeStyle = K.pics ? "#fff" : "#17171d";
  ctx.strokeRect(r.x + gap, r.y + gap, r.w - 2 * gap, r.h - 2 * gap);
  ctx.restore();
}
// i's card, opening where it was clicked ([x, y] in the mosaic), or from the keyboard, at the middle of
// its rectangle (an unseen point there for the card to open from). From the keyboard, closing it goes
// back to the mosaic.
function openMosaicTrack(page, i, byKeys = false, point = null) {
  const lm = page.lm, r = lm && lm.rects && onScreen(lm, lm.rects[i]), at = view.querySelector(".lm-at");
  if (!r || !at) return;
  const [x, y] = point || [r.x + r.w / 2, r.y + r.h / 2];
  Object.assign(at.style, { left: `${x}px`, top: `${y}px`, width: "1px", height: "1px" });
  showMosaicTrack(page, -1);
  const back = byKeys ? () => { const c = view.querySelector(".lmosaic canvas"); if (c) c.focus({ preventScroll: true }); } : null;
  ({ tracks: showTrackCard, albums: showAlbumCard, artists: showArtistCard, composers: showComposerCard })[lm.kind || "tracks"](lm.rows, i, at, back);
}

/* ---------- the cards ---------- */

// Larger cards than the menus: a track's name and plays, its album (cover) and artists (their photos from
// Roon, found by name) as large links to their pages, and the menu's actions as buttons. An album's: its
// cover, as a link to its page, its artists and what to play; an artist's: their photo, as a link to their
// page, and their tracks. rows: the list it's from (for Play From Here).
const TRACK_CARD = { artists: 3 };
const artistPhotos = new Map(); // name -> promise of Roon's image key for the artist, or null
function artistPhotoKey(name) {
  if (!artistPhotos.has(name)) {
    const find = findByName(lookupSession(), "artists", name).then((r) => (r.list && r.list.image_key) || null, () => null);
    artistPhotos.set(name, find);
    find.then((k) => { if (!k) artistPhotos.delete(name); }); // not found: ask again another time
  }
  return artistPhotos.get(name);
}
const cardArrow = () => `<span class="tc-arrow">${icon("chevron")}</span>`;
// An album's link: its cover, name, and whose it is
function cardAlbumHTML(title, by, year, src) {
  return `<button class="tc-link tc-album" ${albumAttrs(title, by).replace('data-action="open-album"', 'data-action="tc-go" data-kind="album"')}>
      <span class="tc-pic">${src ? `<img src="${esc(thumb(src, 320))}" alt="" loading="lazy">` : icon("album")}</span>
      <span class="tc-text"><span class="tc-what">Album</span><span class="tc-name">${esc(title)}</span>
        <span class="tc-sub">${esc(by)}${year ? ` · ${esc(String(year))}` : ""}</span></span>${cardArrow()}</button>`;
}
// Links to the artists credited (photos: see cardPhotos), Various Artists left out
const cardArtistsHTML = (text) => splitArtists(text || "").filter((a) => !/^various artists$/i.test(a)).slice(0, TRACK_CARD.artists)
  .map((a) => `<button class="tc-link tc-artist" data-action="tc-go" data-kind="artist" data-name="${esc(a)}">
      <span class="tc-pic round" data-photo="${esc(a)}"><span class="tc-initials">${esc(initials(a))}</span></span>
      <span class="tc-text"><span class="tc-what">Artist</span><span class="tc-name">${esc(a)}</span></span>${cardArrow()}</button>`).join("");
function popCardHTML({ what, title, plays, links, entries }) {
  return `<div class="tc">
    <div class="tc-head"><div class="tc-what">${what}</div>
      <h3 class="tc-title">${esc(title)}</h3>
      <div class="tc-plays">${plays}</div></div>
    <div class="tc-links">${links}</div>
    ${entries.length ? `<div class="tc-acts">${entries.map((m, k) => `<button class="menu-item" data-idx="${k}">${icon(m.icon || actionIcon(m.title))}<span>${esc(m.title)}</span></button>`).join("")}</div>` : ""}
  </div>`;
}
const cardPlays = (t, of = "") => `<b>${playsText(t)}</b>${t.plays > 0 ? of : ""}${t.last_played ? ` · last played ${esc(timeAgo(t.last_played))}` : ""}`;
function trackCardHTML(t, i, n, entries) {
  return popCardHTML({
    what: `${fmtNum(i + 1)} of ${fmtNum(n)}${t.length ? ` · ${esc(t.length)}` : ""}`, title: clean(t.title || ""), plays: cardPlays(t), entries,
    links: (t.album ? cardAlbumHTML(clean(t.album), clean(t.album_artist || t.artist || ""), t.year, t.image_src) : "") + cardArtistsHTML(t.artist),
  });
}
function albumCardHTML(a, i, n, entries) {
  return popCardHTML({
    what: `${fmtNum(i + 1)} of ${fmtNum(n)}${a.format ? ` · ${esc(a.format)}` : ""}${a.copies > 1 ? ` · ${a.copies} copies, this one played most` : ""}`, title: clean(a.title || ""), plays: cardPlays(a, " of its tracks"), entries,
    links: cardAlbumHTML(clean(a.title || ""), clean(a.artist || ""), a.year, a.image_src) + cardArtistsHTML(a.artist),
  });
}
function artistCardHTML(a, i, n, entries) {
  const name = a.name || "", pic = a.image_src ? `<img src="${esc(thumb(a.image_src, 256))}" alt="" loading="lazy">` : `<span class="tc-initials">${esc(initials(name))}</span>`;
  return popCardHTML({
    what: `${fmtNum(i + 1)} of ${fmtNum(n)}`, title: name, plays: cardPlays(a, " of their tracks"), entries,
    links: `<button class="tc-link tc-artist tc-big" data-action="tc-go" data-kind="artist" data-name="${esc(name)}">
        <span class="tc-pic round${a.image_src ? " has-photo" : ""}">${pic}</span>
        <span class="tc-text"><span class="tc-what">Artist</span><span class="tc-name">${esc(name)}</span>
          ${a.albums ? `<span class="tc-sub">${fmtNum(a.albums)} album${a.albums === 1 ? "" : "s"}</span>` : ""}</span>${cardArrow()}</button>
      <button class="tc-link tc-tracks" data-action="tc-go" data-kind="tracks" data-name="${esc(name)}">
        <span class="tc-pic">${icon("track")}</span>
        <span class="tc-text"><span class="tc-what">Tracks</span><span class="tc-name">All their tracks</span></span>${cardArrow()}</button>`,
  });
}
// The card at the point it opens from: its top left corner there, or turned the other way where there
// isn't room below or to the right; always inside the window
function openCard(anchor, html, entries, onDismiss) {
  openPopover(anchor, "track-card", html, {
    onPick: (btn) => {
      const m = entries[Number(btn.dataset.idx)];
      closePopover(true);
      if (m) m.run({ anchor, onDismiss });
    },
    onDismiss,
    place: (r, pw, ph) => {
      const fit = (at, size, room) => Math.min(Math.max(12, at + size <= room - 12 ? at : at - size), Math.max(12, room - size - 12));
      return { left: fit(r.left, pw, innerWidth), top: fit(r.top, ph, innerHeight) };
    },
  });
  // The artists' photos, as Roon finds them: over their initials, shown once they've loaded
  popEl.querySelectorAll(".tc-pic[data-photo]").forEach((el) => artistPhotoKey(el.dataset.photo).then((key) => {
    if (!key || !el.isConnected) return;
    const im = document.createElement("img");
    im.alt = "";
    im.addEventListener("load", () => el.classList.add("has-photo"));
    im.addEventListener("error", () => im.remove());
    im.src = img(key, 240);
    el.append(im);
  }));
}
function showTrackCard(rows, i, anchor, onDismiss) {
  const t = rows[i];
  if (!t) return;
  const entries = favTrackEntries({ items: rows }, i, 60);
  openCard(anchor, trackCardHTML(t, i, rows.length, entries), entries, onDismiss);
}
function showAlbumCard(rows, i, anchor, onDismiss) {
  const a = rows[i];
  if (!a) return;
  const entries = albumEntries(a);
  openCard(anchor, albumCardHTML(a, i, rows.length, entries), entries, onDismiss);
}
function showArtistCard(rows, i, anchor, onDismiss) {
  const entries = rows[i] && [laterEntry("artist", { title: clean(rows[i].name) })];
  if (entries) openCard(anchor, artistCardHTML(rows[i], i, rows.length, entries), entries, onDismiss);
}
// A composer's: their portrait, as a link to their page
function composerCardHTML(a, i, n, entries) {
  const name = a.name || "", pic = a.image_src ? `<img src="${esc(thumb(a.image_src, 256))}" alt="" loading="lazy">` : `<span class="tc-initials">${esc(initials(name))}</span>`;
  return popCardHTML({
    what: `${fmtNum(i + 1)} of ${fmtNum(n)}`, title: name, plays: cardPlays(a, " of their music"), entries,
    links: `<button class="tc-link tc-artist tc-big" data-action="tc-go" data-kind="composer" data-name="${esc(name)}">
        <span class="tc-pic round${a.image_src ? " has-photo" : ""}">${pic}</span>
        <span class="tc-text"><span class="tc-what">Composer</span><span class="tc-name">${esc(name)}</span>
          ${a.works ? `<span class="tc-sub">${esc(worksText(a))}</span>` : ""}</span>${cardArrow()}</button>`,
  });
}
function showComposerCard(rows, i, anchor, onDismiss) {
  const entries = rows[i] && [laterEntry("artist", { title: clean(rows[i].name) })];
  if (entries) openCard(anchor, composerCardHTML(rows[i], i, rows.length, entries), entries, onDismiss);
}
// Going to the album, the artist or their tracks: the card closes first
ACTIONS["tc-go"] = (a) => {
  closePopover(true);
  if (a.dataset.kind === "artist") openArtistByName(a.dataset.name);
  else if (a.dataset.kind === "composer") openComposerByName(a.dataset.name);
  else if (a.dataset.kind === "tracks") openNarrowed({ artist: a.dataset.name }, "tracks");
  else openAlbumByName(a.dataset.title, a.dataset.artist);
};
// A click: the one under it
ACTIONS["lm-open"] = (canvas, e) => {
  const page = cur(), b = canvas.getBoundingClientRect();
  if (page && page.lm && page.lm.dragged && performance.now() - page.lm.dragged < 400) return; // (the end of a drag)
  const i = mosaicIndexAt(page && page.lm, e.clientX - b.left, e.clientY - b.top);
  if (i >= 0) openMosaicTrack(page, i, false, [e.clientX - b.left, e.clientY - b.top]);
};
// What's playing now, outlined in the accent colour: the track, its album, or its artist (the first credited)
function markMosaicPlaying() {
  const page = cur(), lm = page && page.lm, el = view.querySelector(".lm-now");
  if (!el || !lm || !lm.rects) return;
  const np = playingTrack(), same = (a, b) => clean(a || "").toLowerCase() === clean(b || "").toLowerCase();
  const by = (name) => !!np.artist && (same(name, np.artist) || splitArtists(np.artist).some((x) => splitArtists(name || "").some((y) => same(x, y)))); // (either may credit several)
  let i = -1;
  if (np && (lm.kind || "tracks") === "tracks") i = lm.rows.findIndex((t) => isPlayingTrack(t, np));
  else if (np && lm.kind === "artists") i = lm.rows.findIndex((a) => by(a.name));
  else if (np && np.album && lm.kind === "albums") { // the album of that name (a composer: not known); of several, the one by the artist playing
    const named = lm.rows.map((a, k) => (same(a.title, np.album) ? k : -1)).filter((k) => k >= 0);
    i = named.length === 1 ? named[0] : named.find((k) => by(lm.rows[k].artist)) ?? -1;
  }
  const r = i >= 0 && onScreen(lm, lm.rects[i]), b = seen(lm, r) && inBox(lm, r);
  el.hidden = !b;
  if (b) Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${Math.max(4, b.w)}px`, height: `${Math.max(4, b.h)}px` });
}
