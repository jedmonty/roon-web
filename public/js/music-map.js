"use strict";
// Roon Web: the music map: your artists as round dots with their photos, their albums around them, and lines
// between artists who worked together. The connector makes the map (features/music-map.js); this draws it
// on a canvas and zooms in on it, as the listening mosaics do (listening-mosaic.js).
// Two ways to look at it: Artists, everyone placed by whom they worked with; and Genres, a circle for each main
// genre, with its photo, that opens to show its artists and albums, those of a closer genre together.
// Plain script sharing one global scope with the others; index.html loads them in order.

const MAP = {
  out: .8, in: 14,        // how far out (of all of it in the window: 1) and in (pixels per unit of the map)
  step: 1.8, ms: 260,     // a button or key, and how long it takes
  pan: 80,                // pixels an arrow key moves it
  pic: 7, cover: 9,       // the smallest a photo's radius and a cover's side are drawn at, in pixels; under that, a dot
  name: 11, title: 64,    // …and an artist's radius and an album's side with its name whatever its rank
  names: 60,              // names shown at once otherwise, the artists with the most albums first
  loads: 8, pixels: 24e6, // pictures loading at once, and kept (the ones out of sight are forgotten past that)
  close: 1.2,             // how far in, at least, for going to one
  near: 6,                // pixels beside a dot that still count as on it
  poll: 2500,             // ms between questions while the connector is making the map
  opens: [1.7, 2.6],      // by genre: zoomed in this many times all circles begin to open, and have
  open: 320,              // ms a genre takes to open or close
  circle: 34,             // pixels: the smallest radius of a closer genre's circle that has its name
  partners: 60,           // the most listed in an artist's card
};
// The three main genres with the most albums have a colour each; the rest are grey (more couldn't be told apart).
// Blue, orange and aqua: checked for colour blindness against both themes' backgrounds.
const MAP_COLOURS = { light: ["#257de0", "#f47230", "#00b894"], dark: ["#338ced", "#e76624", "#00a888"] };
const MusicMap = {
  data: null,                // { at, dots, lines, genres, artists } (readMap)
  by: lsGet("roonweb.map") === "genres" ? "genres" : "artists", // which way it's looked at
  open: -1, shown: [],       // by genre: the main circle opened (its place in data.circles), and how open each is (0 to 1)
  kept: {},                  // where the other way was looked at
  z: null, fit: 1,           // where it's looked at: { k, x, y } (k pixels a unit; x, y of the map in the middle), and the k that shows all
  w: 0, h: 0, sel: -1, over: -1,
  pics: new Map(), queue: [], busy: 0, watch: null, anim: 0, queued: false, dragged: -1e9,
};
const mapCanvas = () => { const p = cur(); return p && p.kind === "map" ? view.querySelector(".mmap > canvas") : null; };

// The connector's answer, for drawing: every dot in one list, artists first, each knowing its lines
function readMap(r) {
  const dots = [
    ...r.artists.map((a) => ({ ...a, r: a.size, src: a.image ? `/api/dimage/${a.image}` : "" })),
    ...r.albums.map((a) => ({ ...a, album: true, name: a.title, r: a.size, src: a.image ? `/api/dimage/${a.image}` : "" })),
  ].map((d) => ({ ...d, lines: [] }));
  const lines = [], line = (a, b, l) => { const x = { a, b, l }; lines.push(x); dots[a].lines.push(x); dots[b].lines.push(x); };
  r.albums.forEach((al, i) => al.by.forEach((a) => line(a, r.artists.length + i, null)));
  for (const l of r.links) line(l.a, l.b, l);
  const ranked = dots.map((_, i) => i).slice(0, r.artists.length).sort((a, b) => dots[b].albums - dots[a].albums || dots[b].lines.length - dots[a].lines.length);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of dots) { x0 = Math.min(x0, d.x - d.r); x1 = Math.max(x1, d.x + d.r); y0 = Math.min(y0, d.y - d.r); y1 = Math.max(y1, d.y + d.r); }
  return { at: r.at, dots, lines, genres: r.genres, artists: r.artists.length, albums: r.albums.length, links: r.links.length, ranked, box: { x0, y0, x1, y1 }, circles: r.circles || [] };
}
// Everything put where it is in the way chosen
const byGenre = () => MusicMap.by === "genres";
function placeMap() {
  const { dots, circles } = MusicMap.data;
  for (const d of dots) {
    if (!d.home) d.home = [d.x, d.y];
    [d.x, d.y] = byGenre() ? [d.gx, d.gy] : d.home;
  }
  if (!MusicMap.data.boxes) {
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const c of circles) { box.x0 = Math.min(box.x0, c.x - c.r); box.x1 = Math.max(box.x1, c.x + c.r); box.y0 = Math.min(box.y0, c.y - c.r); box.y1 = Math.max(box.y1, c.y + c.r); }
    MusicMap.data.boxes = { artists: MusicMap.data.box, genres: box };
    circles.forEach((c, i) => { c.main = c.sub ? circles.findIndex((m) => !m.sub && m.genre === c.genre) : i; });
  }
  MusicMap.data.box = MusicMap.data.boxes[MusicMap.by];
}
// How far a dot's genre is open (1: not looking by genre)
const mainOf = (d) => MusicMap.data.circles[d.in].main;
const shownOf = (d) => (byGenre() ? MusicMap.shown[mainOf(d)] || 0 : 1);

/* ---------- the page ---------- */

function openMap(route) {
  S.stack = [{ kind: "map" }];
  render();
  view.scrollTop = 0;
  navigated(cur(), route);
}
const mapSub = (d) => byGenre() ? `${fmtNum(d.artists)} artists and ${fmtNum(d.albums)} albums in ${countOf(d.circles.filter((c) => !c.sub && c.genre >= 0).length, "genre")}. Click one to look inside` : `${fmtNum(d.artists)} artists and ${fmtNum(d.albums)} albums, with ${fmtNum(d.links)} lines between artists who worked together`;
function renderMap(page) {
  setTitle("Music map");
  view.innerHTML = `<div class="page full map-page"><div class="home-head"><h1 class="page-title">Music map</h1>
      <div class="home-tools"><div class="seg" role="radiogroup" aria-label="Show by">${[["artists", "Artists"], ["genres", "Genres"]].map(([v, name]) => `<label><input type="radio" name="mapBy" value="${v}" data-action="map-by"${MusicMap.by === v ? " checked" : ""}><span>${name}</span></label>`).join("")}</div></div></div>
    <p class="page-sub">${MusicMap.data ? mapSub(MusicMap.data) : "Your artists, their albums and who worked with whom"}</p>
    <div class="mmap"></div></div>`;
  if (MusicMap.data) drawMapPage(page);
  else view.querySelector(".mmap").innerHTML = `<div class="spinner"></div>`;
  loadMap(page);
}
const mapSays = (title, text, button = "") => {
  const el = view.querySelector(".mmap");
  if (el && !MusicMap.data) el.innerHTML = `<div class="empty"><div><h2>${title}</h2><p role="status">${esc(text)}</p>${button}</div></div>`;
};
// Ask for the map, and again while it's being made; `again`: also after it failed
async function loadMap(page, again = false) {
  let r;
  try { r = await api(`/api/map${again ? "?again=1" : ""}`); } catch (e) {
    if (cur() === page) mapSays("The map isn’t available", e.message, `<button class="chip" data-action="map-again">Try again</button>`);
    return;
  }
  if (cur() !== page) return;
  if (r.status === "error") return mapSays("Couldn’t make the map", r.error || "", `<button class="chip" data-action="map-again">Try again</button>`);
  if (r.status === "building") {
    const how = r.step ? `Reading your ${r.step}: ${fmtNum(r.done)} of ${fmtNum(r.total)}.` : "Working out where everything goes.";
    mapSays("Making your map", `${how} This takes some minutes the first time, and goes on if you leave this page.`);
    setTimeout(() => { if (cur() === page) loadMap(page); }, MAP.poll);
    return;
  }
  if (MusicMap.data && MusicMap.data.at === r.at) return;
  // (a newer one: what was chosen stays chosen, if it's still there)
  const had = MusicMap.data && MusicMap.data.dots[MusicMap.sel];
  MusicMap.data = readMap(r);
  MusicMap.open = -1; MusicMap.shown = []; MusicMap.kept = {};
  if (had) MusicMap.z = null; // (its place may be another)
  placeMap();
  MusicMap.sel = had ? MusicMap.data.dots.findIndex((d) => d.key === had.key && !!d.album === !!had.album) : -1;
  MusicMap.over = -1;
  if (byGenre() && MusicMap.sel >= 0) MusicMap.open = mainOf(MusicMap.data.dots[MusicMap.sel]);
  view.querySelector(".page-sub").textContent = mapSub(MusicMap.data);
  drawMapPage(page);
}
function drawMapPage(page) {
  const el = view.querySelector(".mmap"), d = MusicMap.data;
  if (!d.dots.length) { el.innerHTML = `<div class="empty"><p>Nothing in your library to show yet.</p></div>`; return; }
  const named = d.genres.slice(0, 3);
  el.innerHTML = `<canvas class="k-genre" tabindex="0" data-action="map-pick" role="img" aria-label="A map of your artists, their albums and who worked with whom. Arrow keys move it, plus and minus zoom, 0 shows all of it, Enter picks what’s in the middle, Escape lets go of it."></canvas>
    <div class="mm-crumb" hidden></div><div class="mm-legend"${byGenre() ? " hidden" : ""} aria-label="Colours">${named.map((g, i) => `<span><i class="g${i}"></i>${esc(g.name)}</span>`).join("")}${d.genres.length > 3 ? `<span><i></i>Other genres</span>` : ""}</div>
    <div class="lm-card mm-tip" hidden></div><div class="mm-card" hidden></div>
    <div class="lm-zoom" role="group" aria-label="Zoom">
      <button data-action="map-zoom" data-by="out" aria-label="Zoom out" title="Zoom out (−)">${icon("minus")}</button><button data-action="map-zoom" data-by="in" aria-label="Zoom in" title="Zoom in (+)">${icon("plus")}</button><button class="lm-z-fit" data-action="map-zoom" data-by="fit" aria-label="Show all of it" title="Show all of it (0)">Fit</button></div>
    <p class="mm-live sr-only" aria-live="polite"></p>`;
  watchMap(el);
  sizeMap();
  showMapCard();
  showMapCrumb();
  if (byGenre()) loadMapGenrePhotos(page);
  if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(queueMap);
}

/* ---------- where it's looked at ---------- */

const mapX = (x) => (x - MusicMap.z.x) * MusicMap.z.k + MusicMap.w / 2;
const mapY = (y) => (y - MusicMap.z.y) * MusicMap.z.k + MusicMap.h / 2;
// Never further out or in than there's something to see, and always with some of the map in the middle
function keepMap({ k, x, y }) {
  const { x0, y0, x1, y1 } = MusicMap.data.box, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  return { k: clamp(k, MusicMap.fit * MAP.out, MAP.in), x: clamp(x, x0, x1), y: clamp(y, y0, y1) };
}
// The view that shows a part of the map, no closer than k
function mapViewOf({ x0, y0, x1, y1 }, most = MAP.in, gap = 24) {
  const k = Math.min(most, (MusicMap.w - 2 * gap) / Math.max(1, x1 - x0), (MusicMap.h - 2 * gap) / Math.max(1, y1 - y0));
  return { k, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}
function sizeMap() {
  const canvas = mapCanvas(), M = MusicMap;
  if (!canvas || !M.data) return;
  const b = canvas.parentElement.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (!b.width || !b.height) return;
  M.w = b.width; M.h = b.height;
  canvas.width = Math.round(M.w * dpr); canvas.height = Math.round(M.h * dpr);
  const all = mapViewOf(M.data.box), whole = M.z && Math.abs(M.z.k - M.fit) < 1e-6;
  M.fit = all.k;
  M.z = !M.z || whole ? all : keepMap(M.z);
  drawMap();
  wantMapPics();
}
function moveMap(to, animate = false) {
  const M = MusicMap, from = { ...M.z }, t0 = performance.now();
  cancelAnimationFrame(M.anim);
  to = keepMap(to);
  if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) { M.z = to; return queueMap(); }
  const step = (now) => {
    const t = Math.min(1, Math.max(0, now - t0) / MAP.ms), e = 1 - (1 - t) ** 3, k = from.k * (to.k / from.k) ** e;
    // (the middle moves along with the zoom, so that it goes straight to where it's going)
    const s = Math.abs(to.k / from.k - 1) < .01 ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
    M.z = t >= 1 ? to : { k, x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s };
    drawMap();
    if (t < 1) M.anim = requestAnimationFrame(step); else wantMapPics();
  };
  M.anim = requestAnimationFrame(step);
}
// `by` times closer, with what's at [px, py] staying there
function zoomMap(by, px = MusicMap.w / 2, py = MusicMap.h / 2, animate = false, from = MusicMap.z) {
  const M = MusicMap, k = keepMap({ ...from, k: from.k * by }).k, dx = px - M.w / 2, dy = py - M.h / 2;
  moveMap({ k, x: from.x + dx / from.k - dx / k, y: from.y + dy / from.k - dy / k }, animate);
}
function queueMap() {
  if (MusicMap.queued) return;
  MusicMap.queued = true;
  requestAnimationFrame(() => { MusicMap.queued = false; if (mapCanvas()) { drawMap(); wantMapPics(); } });
}
// The dot at a point of the canvas: the one on top, else the nearest just beside it; -1 for none
function mapDotAt(px, py) {
  let best = -1, least = MAP.near;
  MusicMap.data.dots.forEach((d, i) => {
    if (shownOf(d) < .5) return;
    const off = Math.hypot(mapX(d.x) - px, mapY(d.y) - py) - d.r * MusicMap.z.k;
    if (off < least) { least = off; best = i; }
  });
  return best;
}

// By genre: the circle there, a closer genre's where its main one is open; -1 for none
function mapCircleAt(px, py) {
  if (!byGenre()) return -1;
  let best = -1;
  MusicMap.data.circles.forEach((c, i) => {
    if (Math.hypot(mapX(c.x) - px, mapY(c.y) - py) <= c.r * MusicMap.z.k && (!c.sub || MusicMap.shown[c.main] >= .5)) best = i; // (main ones come first)
  });
  return best;
}

/* ---------- pictures ---------- */

const mapPicSize = (px) => PIC_SIZES.find((s) => s >= px * (window.devicePixelRatio || 1)) || 640;
function mapPic(src, size) {
  let best = null;
  for (const s of PIC_SIZES) { const p = MusicMap.pics.get(`${src}@${s}`); if (p && p.ok) { best = p.im; if (s >= size) break; } }
  return best;
}
// The ones in sight and large enough, the largest first; the oldest others forgotten when there are too many
function wantMapPics() {
  const M = MusicMap, want = [], keep = new Set();
  for (const d of M.data.dots) {
    const r = d.r * M.z.k;
    if (!d.src || r < (d.album ? MAP.cover / 2 : MAP.pic) || !mapSeen(d, 0) || (byGenre() && !shownOf(d) && mainOf(d) !== M.open)) continue;
    want.push({ src: d.src, size: mapPicSize(2 * r), r });
  }
  if (byGenre()) for (const [i, c] of M.data.circles.entries()) {
    const src = !c.sub && genrePhoto(c.name);
    if (src && (M.shown[i] || 0) < 1 && mapSeen(c, 0)) want.push({ src, size: mapPicSize(2 * c.r * M.z.k), r: c.r * M.z.k });
  }
  for (const x of want) keep.add(x.k = `${x.src}@${x.size}`);
  let px = 0;
  for (const p of M.pics.values()) px += p.px;
  for (const [k, p] of M.pics) { if (px <= MAP.pixels) break; if (p.ok && !keep.has(k)) { px -= p.px; M.pics.delete(k); } }
  M.queue = want.filter((x) => !M.pics.has(x.k)).sort((a, b) => b.r - a.r);
  pumpMapPics();
}
function pumpMapPics() {
  const M = MusicMap;
  while (M.busy < MAP.loads && M.queue.length) {
    const { src, size, k } = M.queue.shift();
    if (M.pics.has(k)) continue;
    const im = new Image(), entry = { im, ok: null, px: size * size };
    M.pics.set(k, entry);
    M.busy++;
    const done = (ok) => {
      entry.ok = ok; M.busy--;
      if (!ok) entry.px = 0;
      pumpMapPics();
      if (ok && !M.queued) { M.queued = true; requestAnimationFrame(() => { M.queued = false; if (mapCanvas()) drawMap(); }); }
    };
    im.addEventListener("load", () => done(true));
    im.addEventListener("error", () => done(false));
    im.decoding = "async";
    im.src = thumb(src, size);
  }
}

/* ---------- drawing ---------- */

function mapSeen(d, more) {
  const x = mapX(d.x), y = mapY(d.y), r = d.r * MusicMap.z.k + more;
  return x + r > 0 && y + r > 0 && x - r < MusicMap.w && y - r < MusicMap.h;
}
function drawMap() {
  const canvas = mapCanvas(), ctx = canvas && canvas.getContext("2d"), M = MusicMap;
  if (!ctx || !M.data || !M.z || !M.w) return;
  const dpr = window.devicePixelRatio || 1, { dots, lines, ranked } = M.data, k = M.z.k;
  const css = getComputedStyle(canvas), v = (n, or) => css.getPropertyValue(n).trim() || or;
  const bg = v("--bg", "#fff"), text = v("--text", "#222"), faint = v("--faint", "#999"), accent = v("--accent", "#6256ea"), card = v("--card", "#eee");
  const hues = MAP_COLOURS[effectiveTheme()], hue = (d) => hues[d.genre] || faint;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, M.w, M.h);

  const genres = byGenre();
  if (genres) { openCircles(); drawCircles(ctx, { bg, text, faint, hues, css, accent }); }

  // What's pointed at, else chosen, stands out with what it's connected to; the rest steps back
  const at = M.over >= 0 ? M.over : M.sel, near = new Set();
  if (at >= 0) { near.add(at); for (const l of dots[at].lines) near.add(l.a === at ? l.b : l.a); }
  const back = at >= 0 ? .22 : 1;

  // Lines, one path for each look: an artist's to their album, to a partner, to a guest
  const stroke = (list, colour, width, alpha, all = !genres) => {
    ctx.beginPath();
    for (const { a, b } of list) {
      // (by genre, those within one open circle; the others only for what's chosen)
      if (!all && (dots[a].in !== dots[b].in || shownOf(dots[a]) < .5)) continue;
      const x0 = mapX(dots[a].x), y0 = mapY(dots[a].y), x1 = mapX(dots[b].x), y1 = mapY(dots[b].y);
      if (Math.max(x0, x1) < 0 || Math.max(y0, y1) < 0 || Math.min(x0, x1) > M.w || Math.min(y0, y1) > M.h) continue;
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    }
    ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.globalAlpha = alpha;
    ctx.stroke();
  };
  const onlyGuest = (l) => !(l.album || l.track || l.guest), wide = Math.max(.6, Math.min(2, k * 1.2));
  const looks = [[(x) => !x.l, faint, .55], [(x) => x.l && onlyGuest(x.l), accent, .16], [(x) => x.l && !onlyGuest(x.l), accent, .4]];
  for (const [is, colour, alpha] of looks) stroke(lines.filter(is), colour, wide, alpha * back);
  if (at >= 0) for (const [is, colour, alpha] of looks) stroke(dots[at].lines.filter(is), colour, wide + .8, Math.min(1, alpha * 2), true);

  const drawDot = (i) => {
    const d = dots[i], x = mapX(d.x), y = mapY(d.y), r = d.r * k;
    if (!mapSeen(d, 4)) return;
    const shown = near.has(i) ? 1 : shownOf(d);
    if (!shown) return;
    ctx.globalAlpha = (near.size && !near.has(i) ? back : 1) * shown;
    const im = d.src && r >= (d.album ? MAP.cover / 2 : MAP.pic) ? mapPic(d.src, mapPicSize(2 * r)) : null;
    if (d.album) {
      const s = r * 1.8, x0 = x - s / 2, y0 = y - s / 2;
      ctx.fillStyle = im || s >= 24 ? card : hue(d);
      if (!im && s < 24) ctx.globalAlpha *= .6; // (an album's dot is paler than an artist's)
      ctx.fillRect(x0, y0, s, s);
      if (im) drawCover(ctx, im, x0, y0, s, s);
      else if (s >= 24) { ctx.strokeStyle = faint; ctx.lineWidth = 1; ctx.strokeRect(x0 + .5, y0 + .5, s - 1, s - 1); }
      if (i === M.sel) { ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.strokeRect(x0 - 2, y0 - 2, s + 4, s + 4); }
      return;
    }
    ctx.beginPath(); ctx.arc(x, y, Math.max(1.2, r), 0, 7);
    ctx.fillStyle = r >= MAP.pic ? card : hue(d);
    ctx.fill();
    if (im) { ctx.save(); ctx.clip(); drawCover(ctx, im, x - r, y - r, 2 * r, 2 * r, true); ctx.restore(); }
    else if (r >= MAP.pic) {
      ctx.fillStyle = text; ctx.font = `600 ${r * .7}px ${sans}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(initials(d.name), x, y);
    }
    if (r >= MAP.pic) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.strokeStyle = i === M.sel ? accent : hue(d); ctx.lineWidth = i === M.sel ? 4 : Math.min(3, 1 + r / 20); ctx.stroke(); }
  };
  const sans = cssFont("--sans"), order = dots.map((_, i) => i).reverse(); // artists over their albums
  for (const i of order) if (!near.has(i)) drawDot(i);
  for (const i of order) if (near.has(i)) drawDot(i);

  // Names: what stands out first, then the artists with the most albums, wherever there's room
  const placed = genres ? nameCircles(ctx, { bg, text, sans }) : [], fonts = { artist: `600 13px ${sans}`, album: `12px ${sans}` };
  ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.lineJoin = "round";
  let named = 0;
  const name = (i, must) => {
    const d = dots[i], r = d.r * k;
    if (!mapSeen(d, 0) || (!near.has(i) && shownOf(d) < .6)) return;
    if (d.album ? r * 1.8 < MAP.title && i !== at : r < MAP.name && !must && named >= MAP.names) return;
    ctx.font = d.album ? fonts.album : fonts.artist;
    const label = fitLines(ctx, d.name || "", d.album ? Math.max(90, r * 2) : 170, 1)[0] || "", w = ctx.measureText(label).width;
    const x = mapX(d.x), y = mapY(d.y) + (d.album ? r * .9 : r) + (i === M.sel ? 7 : 4), q = [x - w / 2 - 4, y - 1, x + w / 2 + 4, y + 16];
    if (placed.some((p) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) return;
    placed.push(q);
    if (!d.album) named++;
    ctx.globalAlpha = near.size && !near.has(i) ? .35 : 1;
    ctx.strokeStyle = bg; ctx.lineWidth = 4; ctx.strokeText(label, x, y);
    ctx.fillStyle = text; ctx.fillText(label, x, y);
  };
  if (at >= 0) { name(at, true); for (const i of ranked) if (near.has(i)) name(i, true); }
  else for (const i of ranked) name(i, false);
  if (k * 8 * 1.8 >= MAP.title) dots.forEach((d, i) => { if (d.album && (at < 0 || near.has(i))) name(i, false); });
  ctx.globalAlpha = 1;
}

/* ---------- by genre ---------- */

const mapReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// How open each main circle should be now: the one opened, and all once zoomed in; a little closer to it at each frame
function openCircles() {
  const M = MusicMap, [from, to] = MAP.opens, all = Math.max(0, Math.min(1, (M.z.k / M.fit - from) / (to - from))), now = performance.now();
  const by = mapReduced() ? 1 : Math.min(1, Math.min(50, now - (M.drawnAt || now)) / MAP.open);
  let more = false;
  M.data.circles.forEach((c, i) => {
    if (c.sub) return;
    const want = i === M.open ? 1 : all, is = M.shown[i] || 0;
    M.shown[i] = mapReduced() || Math.abs(want - is) <= by ? want : is + Math.sign(want - is) * by;
    if (M.shown[i] !== want) more = true;
  });
  M.drawnAt = more ? now : 0;
  if (more) queueMap();
}
const genrePhoto = (name) => { const g = genreImgs.get(name.toLowerCase()); return g ? g.image_src : ""; }; // (genre-tiles.js)
async function loadMapGenrePhotos(page) {
  const names = MusicMap.data.circles.filter((c) => !c.sub && c.genre >= 0 && !genreImgs.has(c.name.toLowerCase())).map((c) => c.name);
  for (let s = 0; s < names.length; s += 4) {
    if (cur() !== page || !byGenre()) return;
    let r;
    try { r = await api("/api/genre-images", { names: names.slice(s, s + 4) }); } catch { return; }
    if (!r.available) return;
    for (const [name, v] of Object.entries(r.images || {})) genreImgs.set(name.toLowerCase(), v);
    queueMap();
  }
}
// The circles, under everything: a closed one filled with its genre's photo (in the look chosen in Settings), an open one
// tinted, with its closer genres' circles in it
function drawCircles(ctx, { text, faint, hues, css, accent }) {
  const M = MusicMap, { circles } = M.data, look = css.getPropertyValue("--gp-photo").trim() || "none", tint = css.getPropertyValue("--gp-tint").trim(), blend = css.getPropertyValue("--gp-blend").trim();
  const ring = (c, alpha, colour, width) => { ctx.globalAlpha = alpha; ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(mapX(c.x), mapY(c.y), c.r * M.z.k, 0, 7); ctx.stroke(); };
  circles.forEach((c, i) => {
    if (!mapSeen(c, 4)) return;
    const x = mapX(c.x), y = mapY(c.y), r = c.r * M.z.k, shown = M.shown[c.main] || 0, over = i === M.overCircle;
    const colour = hues[c.genre] || faint;
    if (c.sub) {
      if (!shown) return;
      ctx.globalAlpha = (over ? .13 : .07) * shown; ctx.fillStyle = text;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      return;
    }
    ctx.globalAlpha = .1; ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    if (shown < 1) {
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
      ctx.globalAlpha = 1 - shown;
      ctx.fillStyle = "#5c5c64"; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      const src = genrePhoto(c.name), im = src && mapPic(src, mapPicSize(2 * r));
      if (im) {
        if ("filter" in ctx) ctx.filter = look;
        drawCover(ctx, im, x - r, y - r, 2 * r, 2 * r, true);
        if ("filter" in ctx) ctx.filter = "none";
        if (tint && tint !== "transparent") { ctx.globalCompositeOperation = blend === "screen" ? "screen" : "source-over"; ctx.fillStyle = tint; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.globalCompositeOperation = "source-over"; }
      }
      ctx.fillStyle = over ? "rgba(0, 0, 0, .22)" : "rgba(0, 0, 0, .38)"; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      ctx.restore();
    }
    ring(c, over && shown < .5 ? 1 : .7, over && shown < .5 ? accent : colour, over && shown < .5 ? 3 : 1.5);
  });
}
// Their names: in a closed circle, with its albums under it; above a closer genre's. Gives the places taken, for the names that follow.
function nameCircles(ctx, { bg, text, sans }) {
  const M = MusicMap, serif = cssFont("--serif"), placed = [];
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  M.data.circles.forEach((c) => {
    const x = mapX(c.x), y = mapY(c.y), r = c.r * M.z.k, shown = M.shown[c.main] || 0;
    if (!mapSeen(c, 20)) return;
    if (c.sub) {
      if (shown < .5 || r < MAP.circle) return;
      ctx.font = `600 ${Math.max(12, Math.min(20, r / 7))}px ${sans}`;
      const name = fitLines(ctx, c.name, Math.max(90, r * 2), 1)[0] || "", w = ctx.measureText(name).width, top = Math.max(16, y - r + 4), q = [x - w / 2 - 4, top - 11, x + w / 2 + 4, top + 11];
      if (top > y + r || placed.some((p) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) return;
      placed.push(q);
      ctx.globalAlpha = shown; ctx.strokeStyle = bg; ctx.lineWidth = 5; ctx.strokeText(name, x, top); ctx.fillStyle = text; ctx.fillText(name, x, top);
      return;
    }
    if (shown >= 1) return;
    // As large as fits; a circle too small for its name has it at its foot
    const size = Math.max(12, Math.min(44, r / 3.2));
    ctx.globalAlpha = 1 - shown;
    ctx.font = `${size < 16 ? 700 : 400} ${size}px ${size < 16 ? sans : serif}`;
    if (r < 30) {
      ctx.font = `600 12px ${sans}`;
      const w = ctx.measureText(c.name).width, q = [x - w / 2 - 3, y + r + 3, x + w / 2 + 3, y + r + 19];
      if (placed.some((p) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) return;
      placed.push(q);
      ctx.strokeStyle = bg; ctx.lineWidth = 4; ctx.strokeText(c.name, x, y + r + 11); ctx.fillStyle = text; ctx.fillText(c.name, x, y + r + 11);
      return;
    }
    const lines = fitLines(ctx, c.name, r * 1.7, 2), high = size * 1.1, count = r > 60;
    ctx.fillStyle = "#fff"; ctx.shadowColor = "rgba(0, 0, 0, .55)"; ctx.shadowBlur = 8;
    lines.forEach((l, n) => ctx.fillText(l, x, y + (n - (lines.length - 1) / 2) * high - (count ? 9 : 0)));
    if (count) { ctx.font = `14px ${sans}`; ctx.fillText(countOf(c.albums, "album"), x, y + lines.length * high / 2 + 6); }
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0;
  });
  return placed;
}
const mapCircleSub = (c) => `${countOf(c.artists, "artist")}, ${countOf(c.albums, "album")}`;
// Into a genre, or a closer one; -1: all of them again
function openCircle(i) {
  const M = MusicMap, c = M.data.circles[i];
  M.open = c ? c.main : -1;
  M.over = M.overCircle = -1;
  const tip = view.querySelector(".mm-tip");
  if (tip) tip.hidden = true; // (until the pointer moves again)
  if (M.sel >= 0) pickMapDot(-1);
  showMapCrumb();
  const live = view.querySelector(".mm-live");
  if (live) live.textContent = c ? `${c.name}. ${mapCircleSub(c)}` : "All genres";
  moveMap(mapViewOf(c ? { x0: c.x - c.r, y0: c.y - c.r, x1: c.x + c.r, y1: c.y + c.r } : M.data.box), true);
}
// Which genre is open, the way back to all of them, and to its own page
function showMapCrumb() {
  const el = view.querySelector(".mm-crumb"), c = byGenre() && MusicMap.data.circles[MusicMap.open];
  if (!el) return;
  el.hidden = !c;
  patch(el, c ? `<button class="chip" data-action="map-genres">${icon("back")}<span>All genres</span></button><span class="mm-now"><b>${esc(c.name)}</b> <small>${mapCircleSub(c)}</small></span>${c.genre >= 0 ? `<button class="chip" data-action="open-genre-name" data-name="${esc(c.name)}">Open genre</button>` : ""}` : "");
}
function setMapBy(by) {
  const M = MusicMap, page = cur();
  if (by === M.by) return;
  lsSet("roonweb.map", by);
  if (!M.data) { M.by = by; return; }
  cancelAnimationFrame(M.anim);
  M.kept[M.by] = M.z;
  M.by = by;
  M.over = M.overCircle = -1;
  M.shown = [];
  placeMap();
  M.z = M.kept[by] || null;
  if (byGenre()) M.open = M.sel >= 0 ? mainOf(M.data.dots[M.sel]) : M.open;
  view.querySelector(".page-sub").textContent = mapSub(M.data);
  view.querySelector(".mm-legend").hidden = byGenre();
  const box = { ...M.data.box }; // (as large as fits, also when the other way's size was another)
  M.fit = mapViewOf(box).k;
  if (!M.z) M.z = mapViewOf(box);
  showMapCrumb();
  if (M.sel >= 0) pickMapDot(M.sel, true); else queueMap();
  if (byGenre()) loadMapGenrePhotos(page);
}

/* ---------- the pointer and the keys ---------- */

function watchMap(el) {
  const M = MusicMap, canvas = el.querySelector("canvas"), spot = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  if (M.watch) M.watch.disconnect();
  M.watch = new ResizeObserver(() => { if (el.isConnected) sizeMap(); else M.watch.disconnect(); });
  M.watch.observe(el);
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (!M.z) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? M.h : 1, dx = e.deltaX * unit, dy = e.deltaY * unit;
    if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy)) return moveMap({ ...M.z, x: M.z.x + dx / M.z.k, y: M.z.y });
    zoomMap(Math.max(.5, Math.min(2, Math.exp(-dy * (e.ctrlKey ? ZOOM.pinch : ZOOM.wheel)))), ...spot(e));
  }, { passive: false });
  // One pointer drags it about, two pinch it
  const pts = new Map();
  let grip = null;
  const hold = () => {
    const p = [...pts.values()], moved = !!(grip && grip.moved);
    if (!p.length) return null;
    const [a, b = a] = p;
    return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart: p.length > 1 ? Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 : 0, z: { ...M.z }, moved };
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (!M.z || (e.pointerType === "mouse" && e.button !== 0)) return;
    pts.set(e.pointerId, spot(e));
    grip = hold();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!M.z) return;
    if (grip && pts.has(e.pointerId)) {
      pts.set(e.pointerId, spot(e));
      const now = hold();
      if (!grip.moved && !grip.apart && Math.hypot(now.mid[0] - grip.mid[0], now.mid[1] - grip.mid[1]) < ZOOM.drag) return;
      if (!grip.moved) {
        grip.moved = true;
        try { canvas.setPointerCapture(e.pointerId); } catch { /* (gone already) */ }
        el.classList.add("dragging");
        pointAt(-1);
      }
      const k = keepMap({ ...grip.z, k: grip.z.k * (grip.apart ? now.apart / grip.apart : 1) }).k;
      moveMap({ k, x: grip.z.x + (grip.mid[0] - M.w / 2) / grip.z.k - (now.mid[0] - M.w / 2) / k, y: grip.z.y + (grip.mid[1] - M.h / 2) / grip.z.k - (now.mid[1] - M.h / 2) / k });
      return;
    }
    if (e.pointerType !== "touch") { const [x, y] = spot(e); pointAt(mapDotAt(x, y), [x, y]); }
  });
  const up = (e) => {
    if (!pts.delete(e.pointerId)) return;
    if (grip && grip.moved) M.dragged = performance.now(); // the click that follows picks nothing
    grip = hold();
    if (!pts.size) el.classList.remove("dragging");
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", () => { pointAt(-1); if (!grip || !grip.moved) { pts.clear(); grip = null; } });
  canvas.addEventListener("dblclick", (e) => { const i = mapDotAt(...spot(e)); if (i >= 0) openMapDot(i); });
  canvas.addEventListener("keydown", (e) => {
    if (!M.z || e.ctrlKey || e.metaKey || e.altKey) return;
    const go = !e.shiftKey && { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    const by = { "+": "in", "=": "in", "-": "out", _: "out", 0: "fit" }[e.key];
    if (go) moveMap({ ...M.z, x: M.z.x + go[0] * MAP.pan / M.z.k, y: M.z.y + go[1] * MAP.pan / M.z.k });
    else if (by) ACTIONS["map-zoom"]({ dataset: { by } });
    else if (e.key === "Enter") { const i = nearestToMiddle(); if (i >= 0) pickMapDot(i, false); else openCircle(mapCircleAt(M.w / 2, M.h / 2)); }
    else if (e.key === "Escape" && M.sel >= 0) pickMapDot(-1);
    else if (e.key === "Escape" && byGenre() && M.open >= 0) openCircle(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
}
function nearestToMiddle() {
  let best = -1, least = Infinity;
  MusicMap.data.dots.forEach((d, i) => { if (shownOf(d) < .5) return; const off = Math.hypot(d.x - MusicMap.z.x, d.y - MusicMap.z.y) - d.r; if (off < least) { least = off; best = i; } });
  return best;
}
// What's under the pointer: it stands out, with its name beside the pointer
function pointAt(i, at) {
  const M = MusicMap, tip = view.querySelector(".mm-tip"), d = M.data.dots[i], o = !d && at ? circleToOpen(...at) : -1, c = M.data.circles[o];
  if (i !== M.over || o !== M.overCircle) { M.over = i; M.overCircle = o; queueMap(); const el = mapCanvas(); if (el) el.style.cursor = d || c ? "pointer" : ""; }
  if (!tip) return;
  tip.hidden = !d && !c;
  if (tip.hidden) return;
  patch(tip, d ? `<b>${esc(d.name || "")}</b><span>${esc(mapDotSub(d))}</span>` : `<b>${esc(c.name)}</b><span>${esc(mapCircleSub(c))}</span>`);
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${at[0] + 16 + w > M.w ? Math.max(0, at[0] - 16 - w) : at[0] + 16}px`;
  tip.style.top = `${at[1] + 16 + h > M.h ? Math.max(0, at[1] - 16 - h) : at[1] + 16}px`;
}
// The circle a click there would open: not the one looked into already, which fills the window
function circleToOpen(px, py) {
  const M = MusicMap, i = mapCircleAt(px, py), c = M.data.circles[i];
  return c && (c.sub ? 2 * c.r * M.z.k < .75 * Math.min(M.w, M.h) : (M.shown[i] || 0) < .5 || (M.open >= 0 && M.open !== i)) ? i : -1;
}
const countOf = (n, what) => `${fmtNum(n)} ${what}${n === 1 ? "" : "s"}`;
function mapDotSub(d) {
  const genre = (MusicMap.data.genres[d.genre] || {}).name || "";
  if (d.album) return [d.artist, d.year].filter(Boolean).join(" · ");
  const partners = d.lines.filter((x) => x.l).length;
  return [d.albums ? countOf(d.albums, "album") : "No album of their own here", partners ? `worked with ${fmtNum(partners)}` : "", genre].filter(Boolean).join(" · ");
}

/* ---------- what's chosen ---------- */

// go: move there, so that it and what it's connected to fill the window
function pickMapDot(i, go = false) {
  const M = MusicMap, d = M.data.dots[i];
  M.sel = d ? i : -1;
  if (d && byGenre() && shownOf(d) < 1) { M.open = mainOf(d); showMapCrumb(); }
  showMapCard();
  const live = view.querySelector(".mm-live");
  if (live) live.textContent = d ? `${d.name}. ${mapDotSub(d)}` : "";
  if (!d || !go) return queueMap();
  const all = [d, ...d.lines.map((l) => M.data.dots[l.a === i ? l.b : l.a])], box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const o of all) { box.x0 = Math.min(box.x0, o.x - o.r); box.y0 = Math.min(box.y0, o.y - o.r); box.x1 = Math.max(box.x1, o.x + o.r); box.y1 = Math.max(box.y1, o.y + o.r); }
  // Partners can be anywhere: no further out than its own albums can still be seen
  const to = mapViewOf(box, 4, 70), at = to.k < MAP.close ? { k: MAP.close, x: d.x, y: d.y } : to, card = view.querySelector(".mm-card").getBoundingClientRect();
  // …in the middle of what the card leaves free: beside it, or above it on a phone
  const beside = card.width < M.w / 2;
  moveMap({ k: at.k, x: at.x + (beside ? card.width / 2 / at.k : 0), y: at.y + (beside ? 0 : card.height / 2 / at.k) }, true);
}
function whyLinked(l) {
  const why = [l.album && `${countOf(l.album, "album")} together`, l.track && `${countOf(l.track, "track")} together`,
    l.guest && `${countOf(l.guest, "track")} on the other’s album`, l.feature && `guest on ${countOf(l.feature, "track")}`].filter(Boolean);
  const of = l.example && (l.example.kind === "album" ? l.example.album : l.example.title);
  return why.join(", ") + (of ? `: ${l.album + l.track + l.guest + l.feature > 1 ? "such as " : ""}${of}` : "");
}
const mapPersonHTML = (i, sub) => {
  const d = MusicMap.data.dots[i];
  return `<button class="mm-row" data-action="map-go" data-i="${i}"><span class="mm-pic${d.album ? "" : " round"}">${d.src ? `<img data-optional alt="" loading="lazy" src="${esc(thumb(d.src, 128))}">` : d.album ? icon("album") : esc(initials(d.name))}</span>
    <span class="mm-text"><b>${esc(d.name || "")}</b><small>${esc(sub)}</small></span></button>`;
};
function showMapCard() {
  const M = MusicMap, el = view.querySelector(".mm-card"), i = M.sel, d = M.data.dots[i];
  if (!el) return;
  el.hidden = !d;
  if (!d) { el.innerHTML = ""; return; }
  const other = (l) => (l.a === i ? l.b : l.a), force = ({ l }) => l.album * 3 + l.track + l.guest + l.feature / 2;
  const partners = d.lines.filter((x) => x.l).sort((a, b) => force(b) - force(a)), own = d.lines.filter((x) => !x.l).map(other);
  const pic = d.src ? `<img data-optional alt="" src="${esc(thumb(d.src, 256))}">` : d.album ? icon("album") : esc(initials(d.name));
  const albums = own.sort((a, b) => (M.data.dots[a].year || 9999) - (M.data.dots[b].year || 9999));
  el.innerHTML = `<div class="mm-top"><span class="mm-pic big${d.album ? "" : " round"}">${pic}</span>
      <div class="mm-text"><h2>${esc(d.name || "")}</h2><small>${esc(mapDotSub(d))}</small></div>
      <button class="icon-btn" data-action="map-close" aria-label="Close" title="Close">${icon("close")}</button></div>
    <div class="mm-acts">${d.album ? `<button class="chip" data-action="map-play">${icon("play")}<span>Play</span></button>` : ""}<button class="chip" data-action="map-open">Open ${d.album ? "album" : "artist"}</button></div>
    <div class="mm-list">
      ${partners.length ? `<h3>Worked with</h3>${partners.slice(0, MAP.partners).map((x) => mapPersonHTML(other(x), whyLinked(x.l))).join("")}${partners.length > MAP.partners ? `<p>and ${fmtNum(partners.length - MAP.partners)} more</p>` : ""}` : ""}
      ${own.length ? `<h3>${d.album ? "By" : "Albums"}</h3>${(d.album ? own : albums).map((n) => mapPersonHTML(n, d.album ? mapDotSub(M.data.dots[n]) : String(M.data.dots[n].year || ""))).join("")}` : ""}
    </div>`;
}
function openMapDot(i) {
  const d = MusicMap.data.dots[i];
  if (d) return d.album ? openAlbumByName(d.title, d.artist || "") : openArtistByName(d.name);
}
Object.assign(ACTIONS, {
  "map-again": () => { const page = cur(); view.querySelector(".mmap").innerHTML = `<div class="spinner"></div>`; loadMap(page, true); },
  "map-zoom": (b) => (b.dataset.by === "fit" ? (byGenre() && MusicMap.sel < 0) ? openCircle(-1) : moveMap(mapViewOf(MusicMap.data.box), true) : zoomMap(b.dataset.by === "in" ? MAP.step : 1 / MAP.step, undefined, undefined, true)),
  "map-pick": (canvas, e) => {
    if (!MusicMap.z || !e || performance.now() - MusicMap.dragged < 300) return;
    const b = canvas.getBoundingClientRect(), i = mapDotAt(e.clientX - b.left, e.clientY - b.top);
    const c = i < 0 ? circleToOpen(e.clientX - b.left, e.clientY - b.top) : -1;
    if (c >= 0) return openCircle(c);
    pickMapDot(i, i >= 0 && MusicMap.z.k < 1); // far out: closer; else it stays put
  },
  "map-by": (input) => setMapBy(input.value),
  "map-genres": () => { openCircle(-1); const c = mapCanvas(); if (c) c.focus({ preventScroll: true }); },
  "map-go": (b) => pickMapDot(Number(b.dataset.i), true),
  "map-close": () => { pickMapDot(-1); const c = mapCanvas(); if (c) c.focus({ preventScroll: true }); },
  "map-open": () => openMapDot(MusicMap.sel),
  "map-play": () => { const d = MusicMap.data.dots[MusicMap.sel]; if (d) playFavourites({ kind: "album", key: d.key, mode: "now" }, `Playing ${d.title}`); },
});
