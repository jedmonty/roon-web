"use strict";
// Roon Web: the listening mosaic, the other way to show the Tracks page (tracks-view.js draws the table).
// Plain script sharing one global scope with the others; index.html loads it after tracks-view.js.
//
// Every track in the list (up to LISTEN_MOSAIC.most), as one picture that fills the window below the title, with
// no scrolling: a treemap, each track a rectangle whose area is in proportion to how often it's been
// played (one never played counts as LISTEN_MOSAIC.never of a play), the most played first, from the top left.
// Each is a light colour of its own, the same every time; never played ones are paler. Names are written
// where there's room. Point at one for a card with its details (over the smallest, a magnifier shows
// the tracks around the pointer larger); click it for its track card (where you click): its album and artists, with their
// pictures, to go to, and what to play. From the
// keyboard: Tab to the mosaic, the arrow keys go from track to track in order of plays, Enter opens the
// menu. It keeps to the list's filters (favourites only, one artist's tracks) and redraws as the window
// changes size. It's drawn on a canvas: thousands of rectangles, most of them a few pixels across.

const LISTEN_MOSAIC = {
  most: 20000,  // tracks at most (the most played, when there are more)
  never: .5,    // a track never played is drawn as if played this often
  at: 4,        // blocks of 100 read at once
  gap: 1,       // between rectangles large enough to have one
  lens: 190,    // across, the magnifier over small rectangles (those under `small` pixels either way)
  small: 18,
};
const Mosaic = { on: lsGet("roonweb.wall.tracks") === "on", watch: null };
const tracksMosaicOn = (page) => Mosaic.on && page && page.favKind === "tracks";
function setTracksMosaic(on) { Mosaic.on = on; lsSet("roonweb.wall.tracks", onOff(on)); }
function tracksMosaicToggleHTML() {
  const on = Mosaic.on, label = on ? "Listening mosaic; show the table again" : "Show every track as a mosaic of how often it's played";
  return `<button class="fav-toggle wall-toggle${on ? " on" : ""}" data-action="tracks-mosaic" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("wall")}</button>`;
}
ACTIONS["tracks-mosaic"] = () => {
  const page = cur();
  if (!page || page.favKind !== "tracks") return;
  setTracksMosaic(!Mosaic.on);
  Library.frame = null; // the title row too, for its button
  render();
  view.scrollTop = 0;
  const btn = view.querySelector('[data-action="tracks-mosaic"]');
  if (btn) btn.focus({ preventScroll: true });
};

/* ---------- the tracks ---------- */

const mosaicWeight = (t) => (t.plays > 0 ? t.plays : LISTEN_MOSAIC.never);
const playsText = (t) => (t.plays > 0 ? `${fmtNum(t.plays)} play${t.plays === 1 ? "" : "s"}` : "Never played");
// Every track of the list, most played first: { rows, total }. Read 100 at a time (LISTEN_MOSAIC.at at once),
// saying how far it's got; kept on the page for its filters.
function everyTrack(page) {
  const sig = shelvesSig(page);
  if (page.every && page.every.sig === sig) return page.every.read;
  const say = (got, of) => { const el = cur() === page && view.querySelector(".lm-progress"); if (el) el.textContent = `Reading your tracks: ${fmtNum(got)} of ${fmtNum(of)}`; };
  const read = (async () => {
    const first = await tracksSorted(page, "most_played", false, 0), all = Number(first.total) || 0, total = Math.min(all, LISTEN_MOSAIC.most);
    if (first.counted === false) return { rows: [], all, counted: false, counting: first.counting, error: first.count_error }; // (and read again: see drawTracksMosaic)
    const parts = [first.rows || []], offsets = [];
    for (let at = 100; at < total; at += 100) offsets.push(at);
    let got = parts[0].length;
    say(got, total);
    for (let k = 0; k < offsets.length; k += LISTEN_MOSAIC.at) {
      const more = await Promise.all(offsets.slice(k, k + LISTEN_MOSAIC.at).map((at) => tracksSorted(page, "most_played", false, at).then((r) => r.rows || [], () => [])));
      more.forEach((r) => { parts.push(r); got += r.length; });
      say(Math.min(got, total), total);
    }
    const seen = new Set(), rows = parts.flat().filter((t) => t && !seen.has(t.key) && seen.add(t.key)).slice(0, total);
    rows.sort((a, b) => mosaicWeight(b) - mosaicWeight(a)); // (in place, keeping Roon's order among equals)
    return { rows, all };
  })();
  page.every = { sig, read };
  read.catch(() => { if (page.every && page.every.read === read) page.every = null; });
  return read;
}

/* ---------- the layout ---------- */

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
// Which track is at this point of the mosaic (its own pixels), or -1
function mosaicIndexAt(lm, px, py) {
  if (!lm || !lm.rects) return -1;
  return lm.rects.findIndex((r) => r && px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h);
}

/* ---------- drawing ---------- */

// A track's colour: light, of a hue picked at random but always the same for the same track (from its
// key); paler and greyer when it's never been played.
function mosaicColour(key, never = false) {
  let h = 2166136261;
  for (const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return never ? `hsl(${h % 360} ${18 + ((h >>> 9) % 14)}% ${84 + ((h >>> 17) % 6)}%)` : `hsl(${h % 360} ${52 + ((h >>> 9) % 28)}% ${74 + ((h >>> 17) % 10)}%)`;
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
// Its name (and, with room, who and how often) on a track's rectangle
function drawMosaicLabel(ctx, r, t, fonts) {
  const pad = Math.max(3, Math.min(12, r.w * .07, r.h * .07)), w = r.w - 2 * pad, h = r.h - 2 * pad;
  if (w < 28 || h < 12) return;
  // The largest type (up to 46px) that fits the whole name, if it can before 11px; then as much as fits
  const name = clean(t.title || "");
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
  ctx.fillText(fitLines(ctx, clean(t.artist || ""), w, 1)[0] || "", r.x + pad, r.y + r.h - pad - small * 2.5);
  ctx.globalAlpha = .9;
  ctx.font = `400 ${small}px ${fonts.sans}`;
  ctx.fillText(playsText(t), r.x + pad, r.y + r.h - pad - small * 1.2);
  ctx.globalAlpha = 1;
}
// Lay the tracks out for the mosaic's size (again only when that changed) and draw them
function paintMosaic(page) {
  const box = cur() === page && view.querySelector(".lmosaic"), lm = page.lm;
  const canvas = box && box.querySelector("canvas");
  if (!canvas || !lm) return;
  const { width: w, height: h } = box.getBoundingClientRect();
  if (w < 40 || h < 40) return;
  if (lm.w !== w || lm.h !== h) Object.assign(lm, { w, h, rects: treemap(lm.rows.map(mosaicWeight), 0, 0, w, h) });
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  lm.rects.forEach((r, i) => {
    if (!r) return;
    const g = r.w > 5 && r.h > 5 ? LISTEN_MOSAIC.gap : 0, t = lm.rows[i];
    ctx.fillStyle = mosaicColour(t.key || t.title, !(t.plays > 0));
    ctx.fillRect(r.x + g / 2, r.y + g / 2, Math.max(.5, r.w - g), Math.max(.5, r.h - g));
  });
  const fonts = { serif: cssFont("--serif"), sans: cssFont("--sans") };
  ctx.fillStyle = "#17171d";
  ctx.textBaseline = "top";
  lm.rects.forEach((r, i) => r && drawMosaicLabel(ctx, r, lm.rows[i], fonts));
  markMosaicPlaying();
  if (lm.focus != null) showMosaicTrack(page, lm.focus, null);
}

/* ---------- the page ---------- */

const mosaicBoxHTML = `<div class="lmosaic-wrap"><div class="lmosaic"><p class="lm-progress" role="status">Reading your tracks…</p></div></div>`;
async function drawTracksMosaic(page) {
  const box = () => (cur() === page ? view.querySelector(".lmosaic") : null), sig = shelvesSig(page);
  let got;
  try { got = await everyTrack(page); } catch (e) { const el = box(); if (el) el.innerHTML = `<div class="empty"><p>Couldn’t read the tracks: ${esc(e.message)}</p></div>`; return; }
  const el = box();
  if (!el || shelvesSig(page) !== sig) return;
  if (got.counted === false) { // the connector has only just started and is reading Roon's play history, or can't
    page.every = null;
    el.innerHTML = got.counting === false
      ? `<div class="empty"><p>The mosaic needs your play counts, and Roon Web couldn’t read your play history from Roon${got.error ? ` (${esc(got.error)})` : ""}. It keeps trying; the table shows your tracks meanwhile.</p></div>`
      : `<p class="lm-progress" role="status">Counting your plays. Roon Web reads your whole play history from Roon after it starts; the mosaic appears when that’s done.</p>`;
    setTimeout(() => { if (box() && tracksMosaicOn(page)) drawTracksMosaic(page); }, SHELF.recount);
    return;
  }
  const { rows, all } = got, played = rows.filter((t) => t.plays > 0).length;
  if (!rows.length) { page.lm = null; el.innerHTML = `<div class="empty"><p>No tracks here to show.</p></div>`; return; }
  page.lm = { rows, focus: null };
  el.innerHTML = `<canvas data-action="lm-open" tabindex="0" role="img" aria-label="Your ${fmtNum(rows.length)} tracks, each as large as how often you've played it. Arrow keys go from one to the next, Enter opens its menu."></canvas>
    <div class="lm-now" hidden></div><div class="lm-hi" hidden></div><canvas class="lm-lens" hidden aria-hidden="true"></canvas><div class="lm-card" hidden></div><div class="lm-at"></div><p class="lm-live sr-only" aria-live="polite"></p>`;
  const sub = view.querySelector(".page-sub");
  if (sub) sub.textContent = `${rows.length < all ? `The ${fmtNum(rows.length)} played most of ${fmtNum(all)} tracks` : `All ${fmtNum(rows.length)} ${page.all ? "" : "favourite "}tracks`}, each as large as how often you’ve played it: ${fmtNum(played)} played, ${fmtNum(rows.length - played)} never (paler)`;
  watchMosaic(page, el);
  paintMosaic(page);
  if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(() => { if (page.lm) { page.lm.w = 0; paintMosaic(page); } });
}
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
  let moved = null; // (once a frame)
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    if (!moved) requestAnimationFrame(() => { const [x, y] = moved; moved = null; showMosaicTrack(page, mosaicIndexAt(page.lm, x, y), [x, y]); });
    moved = spot(e);
  });
  // (a click focuses it too: only Tab starts at the first track)
  let pressed = false;
  canvas.addEventListener("pointerdown", () => { pressed = true; setTimeout(() => { pressed = false; }, 0); });
  canvas.addEventListener("pointerleave", () => showMosaicTrack(page, -1));
  canvas.addEventListener("blur", () => showMosaicTrack(page, -1));
  canvas.addEventListener("focus", () => { if (!pressed && page.lm && page.lm.focus == null && page.lm.rows.length) showMosaicTrack(page, 0, null, true); });
  canvas.addEventListener("keydown", (e) => {
    const lm = page.lm, n = lm ? lm.rows.length : 0;
    if (!n) return;
    const at = lm.focus == null ? 0 : lm.focus;
    const go = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, PageDown: at + 10, PageUp: at - 10, Home: 0, End: n - 1 }[e.key];
    if (go != null) { e.preventDefault(); showMosaicTrack(page, Math.max(0, Math.min(n - 1, go)), null, true); return; }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openMosaicTrack(page, at, true); }
  });
}
// The card for track i beside the pointer (at [x, y]) or, from the keyboard, beside its rectangle;
// its rectangle outlined. -1: neither.
function showMosaicTrack(page, i, at, byKeys = false) {
  const lm = page.lm, box = view.querySelector(".lmosaic");
  if (!lm || !box) return;
  const card = box.querySelector(".lm-card"), hi = box.querySelector(".lm-hi"), lens = box.querySelector(".lm-lens");
  const r = i >= 0 && lm.rects && lm.rects[i], t = r && lm.rows[i];
  if (byKeys || i < 0) lm.focus = i < 0 ? null : i;
  if (!t) { card.hidden = hi.hidden = lens.hidden = true; return; }
  // A small one: the magnifier, around the pointer (or the rectangle's middle)
  const small = Math.min(r.w, r.h) < LISTEN_MOSAIC.small, mid = [r.x + r.w / 2, r.y + r.h / 2];
  if (small) drawMosaicLens(lm, lens, at || mid, i);
  lens.hidden = !small;
  Object.assign(hi.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${Math.max(3, r.w)}px`, height: `${Math.max(3, r.h)}px` });
  hi.hidden = false;
  if (card.dataset.i !== String(i)) {
    card.dataset.i = String(i);
    card.innerHTML = `<b>${esc(clean(t.title || ""))}</b>
      <span class="lm-c-sub">${esc(clean(t.artist || ""))}${t.album ? ` · ${esc(clean(t.album))}` : ""}</span>
      <span class="lm-c-plays">${playsText(t)}${t.last_played ? ` · last ${esc(timeAgo(t.last_played))}` : ""}</span>
      <span class="lm-c-rank">${fmtNum(i + 1)} of ${fmtNum(lm.rows.length)}</span>`;
    if (byKeys) box.querySelector(".lm-live").textContent = `${clean(t.title || "")}, ${clean(t.artist || "")}, ${playsText(t)}, ${fmtNum(i + 1)} of ${fmtNum(lm.rows.length)}`;
  }
  card.hidden = false;
  // Beside the pointer, or the rectangle; turned the other way near an edge
  const [px, py] = small ? at || mid : at || [r.x + r.w, r.y + Math.min(r.h, 24)], cw = card.offsetWidth, ch = card.offsetHeight, W = lm.w, H = lm.h;
  const off = small ? LISTEN_MOSAIC.lens / 2 + 12 : 18;
  let left = px + off, top = small ? py - ch / 2 : py + 18;
  if (left + cw > W) left = Math.max(0, (at || small ? px : r.x) - cw - off);
  if (top < 0) top = 0;
  if (top + ch > H) top = Math.max(0, H - ch - 4);
  Object.assign(card.style, { left: `${left}px`, top: `${top}px` });
}
// The magnifier: a round view of the mosaic around [x, y], enlarged until track i is about `small`
// pixels across (at least twice, at most twelve times), with it outlined
function drawMosaicLens(lm, lens, [x, y], i) {
  const L = LISTEN_MOSAIC.lens, dpr = window.devicePixelRatio || 1, r = lm.rects[i];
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
  lm.rects.forEach((q, k) => {
    if (!q || q.x > x + reach || q.x + q.w < x - reach || q.y > y + reach || q.y + q.h < y - reach) return;
    const t = lm.rows[k];
    ctx.fillStyle = mosaicColour(t.key || t.title, !(t.plays > 0));
    ctx.fillRect(q.x + gap, q.y + gap, Math.max(gap, q.w - 2 * gap), Math.max(gap, q.h - 2 * gap));
  });
  ctx.lineWidth = 2.5 / zoom;
  ctx.strokeStyle = "#17171d";
  ctx.strokeRect(r.x + gap, r.y + gap, r.w - 2 * gap, r.h - 2 * gap);
  ctx.restore();
}
// Track i's card, opening where it was clicked ([x, y] in the mosaic), or from the keyboard, at the
// middle of its rectangle (an unseen point there for the card to open from). From the keyboard,
// closing it goes back to the mosaic.
function openMosaicTrack(page, i, byKeys = false, point = null) {
  const lm = page.lm, r = lm && lm.rects && lm.rects[i], at = view.querySelector(".lm-at");
  if (!r || !at) return;
  const [x, y] = point || [r.x + r.w / 2, r.y + r.h / 2];
  Object.assign(at.style, { left: `${x}px`, top: `${y}px`, width: "1px", height: "1px" });
  showMosaicTrack(page, -1);
  showTrackCard(lm.rows, i, at, byKeys ? () => { const c = view.querySelector(".lmosaic canvas"); if (c) c.focus({ preventScroll: true }); } : null);
}

/* ---------- the track card ---------- */

// A larger card than the track menu: the track's name and plays, its album (cover) and artists (their
// photos from Roon, found by name) as large links to their pages, and the menu's actions as buttons.
// rows: the list it's from (for Play From Here).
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
function trackCardHTML(t, i, n, entries) {
  const album = clean(t.album || ""), albumBy = clean(t.album_artist || t.artist || "");
  const artists = splitArtists(t.artist || "").filter((a) => !/^various artists$/i.test(a)).slice(0, TRACK_CARD.artists);
  const when = t.last_played ? ` · last played ${esc(timeAgo(t.last_played))}` : "";
  const albumHTML = album ? `<button class="tc-link tc-album" ${albumAttrs(album, albumBy).replace('data-action="open-album"', 'data-action="tc-go" data-kind="album"')}>
      <span class="tc-pic">${t.image_src ? `<img src="${esc(thumb(t.image_src, 320))}" alt="" loading="lazy">` : icon("album")}</span>
      <span class="tc-text"><span class="tc-what">Album</span><span class="tc-name">${esc(album)}</span>
        <span class="tc-sub">${esc(albumBy)}${t.year ? ` · ${esc(String(t.year))}` : ""}</span></span>
      <span class="tc-arrow">${icon("chevron")}</span></button>` : "";
  const artistsHTML = artists.map((a) => `<button class="tc-link tc-artist" data-action="tc-go" data-kind="artist" data-name="${esc(a)}">
      <span class="tc-pic round" data-photo="${esc(a)}"><span class="tc-initials">${esc(initials(a))}</span></span>
      <span class="tc-text"><span class="tc-what">Artist</span><span class="tc-name">${esc(a)}</span></span>
      <span class="tc-arrow">${icon("chevron")}</span></button>`).join("");
  return `<div class="tc">
    <div class="tc-head"><div class="tc-what">${fmtNum(i + 1)} of ${fmtNum(n)}${t.length ? ` · ${esc(t.length)}` : ""}</div>
      <h3 class="tc-title">${esc(clean(t.title || ""))}</h3>
      <div class="tc-plays"><b>${playsText(t)}</b>${when}</div></div>
    <div class="tc-links">${albumHTML}${artistsHTML}</div>
    <div class="tc-acts">${entries.map((m, k) => `<button class="menu-item" data-idx="${k}">${icon(m.icon || actionIcon(m.title))}<span>${esc(m.title)}</span></button>`).join("")}</div>
  </div>`;
}
function showTrackCard(rows, i, anchor, onDismiss) {
  const t = rows[i];
  if (!t) return;
  const entries = favTrackEntries({ items: rows }, i, 60);
  openPopover(anchor, "track-card", trackCardHTML(t, i, rows.length, entries), {
    onPick: (btn) => {
      const m = entries[Number(btn.dataset.idx)];
      closePopover(true);
      if (m) m.run({ anchor, onDismiss });
    },
    onDismiss,
    // At the point it opens from (r): its top left corner there, or turned the other way where there
    // isn't room below or to the right; always inside the window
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
// Going to the album or artist: the card closes first
ACTIONS["tc-go"] = (a) => {
  closePopover(true);
  if (a.dataset.kind === "artist") openArtistByName(a.dataset.name);
  else openAlbumByName(a.dataset.title, a.dataset.artist);
};
// A click: the track under it
ACTIONS["lm-open"] = (canvas, e) => {
  const page = cur(), b = canvas.getBoundingClientRect();
  const i = mosaicIndexAt(page && page.lm, e.clientX - b.left, e.clientY - b.top);
  if (i >= 0) openMosaicTrack(page, i, false, [e.clientX - b.left, e.clientY - b.top]);
};
// The track playing now, outlined in the accent colour
function markMosaicPlaying() {
  const page = cur(), lm = page && page.lm, el = view.querySelector(".lm-now");
  if (!el || !lm || !lm.rects) return;
  const np = playingTrack(), i = np ? lm.rows.findIndex((t) => isPlayingTrack(t, np)) : -1, r = i >= 0 && lm.rects[i];
  el.hidden = !r;
  if (r) Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${Math.max(4, r.w)}px`, height: `${Math.max(4, r.h)}px` });
}
