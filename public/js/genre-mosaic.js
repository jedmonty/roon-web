"use strict";
// Roon Web: a genre's page as a mosaic: its artists, large, among its albums, with the subgenres above it.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* The page shows either shelves of albums and artists (genres.js) or this, as chosen with the button beside
   its name (the image wall's) or in Settings; remembered per browser. Each artist's photo, 2 × 2 or 3 × 3 squares,
   has that artist's albums of the genre around it, a square each, the most played nearest. Those clusters fill the
   page from the top, the artists you play most first, fitted together so that no places stay empty. What's next to
   what depends on all of them, so everything is read first; it's drawn a few blocks of rows at a time as you scroll. */
const GMIX = {
  most: 6000,  // no more of each than this
  at: 6,       // requests of 100 at once
  large: 9,    // an artist with this many albums here is 3 × 3
  down: 5,     // how many rows under the first with room an artist may go
  few: 80,     // up to this many artists…
  tries: 12,   // …are arranged so many times over, until nothing's left empty
  rows: 6,     // rows in a block…
  draw: 8,     // …and how many blocks are drawn at a time
  swap: 12,    // a mosaic of this many blocks has the far-off ones taken out of the page (windowing.js)
};
const GenreView = { mosaic: lsGet("roonweb.genreview") === "mosaic", sizes: null };

/* ---------- the arrangement ---------- */

/** Clusters ({ artist, albums }: what's in them, artist null for albums without a photo to go round) and loose
    albums (used to fill gaps, the rest at the end) on a page cols squares wide: { rows, tiles }, a tile being
    { r, c, w, h, kind: "artists" | "albums", n } with n as given. */
function mixLayout(cols, clusters, loose, random) {
  let best = null;
  for (let t = 0; t < (clusters.length > GMIX.few ? 1 : GMIX.tries) && !(best && !best.gaps); t++) {
    const one = mixOnce(cols, clusters, loose, random);
    if (!best || one.gaps < best.gaps) best = one;
  }
  return best;
}
function mixOnce(cols, clusters, loose, random) {
  const grid = [], tiles = [], pool = [...loose];
  let top = 0, bottom = 0; // the first row with room, and the first with nothing in it
  const row = (r) => grid[r] || (grid[r] = new Uint8Array(cols));
  const free = (r, c) => r >= 0 && c >= 0 && c < cols && !(grid[r] && grid[r][c]);
  const fits = (r, c, w, h) => { for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (!free(y, x)) return false; return true; };
  const mark = (r, c, w, h, on) => { for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) row(y)[x] = on; };
  // Would an artist still fit somewhere over this place? If not, it's a gap for an album
  const roomy = (r, c) => fits(r, c, 2, 2) || fits(r, c - 1, 2, 2) || fits(r - 1, c, 2, 2) || fits(r - 1, c - 1, 2, 2);
  const put = (t) => {
    mark(t.r, t.c, t.w, t.h, 1);
    tiles.push(t);
    bottom = Math.max(bottom, t.r + t.h);
    while (row(top).every(Boolean)) top++;
  };
  // n places for albums around a middle, near it, rather in gaps and beside what's there than out in the open
  const around = (y, x, size, n) => {
    const got = [], wide = size + 2 + Math.ceil(Math.sqrt(n)), reach = 2 + Math.ceil(n / cols) + size, from = Math.max(top, Math.floor(y) - reach), to = Math.max(Math.ceil(y) + reach, bottom + size + Math.ceil(n / cols)); // (rows with nothing in them for all of these)
    let left = Math.max(0, Math.floor(x) - wide), right = Math.min(cols, Math.ceil(x) + wide + 1);
    while (got.length < n) {
      let best = null;
      for (let r = from; r <= to; r++) for (let c = left; c < right; c++) {
        if (!free(r, c)) continue;
        const dy = r - y, dx = c - x, sides = !free(r - 1, c) + !free(r, c - 1) + !free(r, c + 1) + !free(r + 1, c);
        const cost = dy * dy + dx * dx + dy * .4 - sides * (.45 + size * .2) - (roomy(r, c) ? 0 : 1.6);
        if (!best || cost < best.cost) best = { cost, r, c };
      }
      if (!best) { left = 0; right = cols; continue; } // none so near; across the page there is
      mark(best.r, best.c, 1, 1, 1);
      got.push(best);
    }
    for (const g of got) mark(g.r, g.c, 1, 1, 0);
    return got;
  };
  const place = ({ artist, albums }) => {
    const size = artist === null ? 0 : albums.length >= GMIX.large && cols >= 6 ? 3 : 2;
    let best = null;
    for (let r = top; r <= bottom && (r <= top + GMIX.down || !best); r++) for (let c = 0; c + (size || 1) <= cols; c++) {
      if (!fits(r, c, size || 1, size || 1)) continue;
      mark(r, c, size, size, 1);
      const y = r + Math.max(0, size - 1) / 2, x = c + Math.max(0, size - 1) / 2, at = around(y, x, size, albums.length);
      for (const g of at) mark(g.r, g.c, 1, 1, 1);
      let score = (r - top) * 1.2 + random() * .8, end = r + size;
      for (const g of at) { score += Math.hypot(g.r - y, g.c - x) / Math.sqrt(at.length); end = Math.max(end, g.r + 1); }
      for (let k = top; k < end; k++) for (let x2 = Math.max(0, c - 5); x2 < Math.min(cols, c + size + 5); x2++) if (free(k, x2) && !roomy(k, x2)) score += 2.5;
      for (const g of at) mark(g.r, g.c, 1, 1, 0);
      mark(r, c, size, size, 0);
      if (!best || score < best.score) best = { score, r, c, at };
    }
    if (size) put({ r: best.r, c: best.c, w: size, h: size, kind: "artists", n: artist });
    best.at.forEach((g, i) => put({ r: g.r, c: g.c, w: 1, h: 1, kind: "albums", n: albums[i] }));
  };
  // Gaps nothing has gone into by now: a loose album
  const fill = (to) => { for (let r = top; r < to && pool.length; r++) for (let c = 0; c < cols && pool.length; c++) if (free(r, c) && !roomy(r, c)) put({ r, c, w: 1, h: 1, kind: "albums", n: pool.shift() }); };
  for (const cluster of clusters) {
    place(cluster);
    fill(bottom - 3);
  }
  for (let r = top; pool.length; r++) for (let c = 0; c < cols && pool.length; c++) if (free(r, c)) put({ r, c, w: 1, h: 1, kind: "albums", n: pool.shift() });
  const gaps = closeGaps(tiles, cols, bottom, free, (r, c, w, h) => mark(r, c, w, h, 1));
  return { rows: bottom, tiles, gaps };
}
// What's still empty with something under it: an artist beside it as wide or high as the gap grows into it, or else
// an album. How many places are still empty after that
function closeGaps(tiles, cols, bottom, free, mark) {
  const at = new Map();
  const note = (t) => { for (let y = t.r; y < t.r + t.h; y++) for (let x = t.c; x < t.c + t.w; x++) at.set(y * cols + x, t); };
  tiles.forEach(note);
  const grow = (t, r, c) => { // into the row or column that r, c is in
    const across = c < t.c || c >= t.c + t.w, x = across ? c : t.c, y = across ? t.r : r, w = across ? 1 : t.w, h = across ? t.h : 1;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (!free(j, i)) return false;
    Object.assign(t, { r: Math.min(t.r, y), c: Math.min(t.c, x), ...(across ? { w: t.w + 1 } : { h: t.h + 1 }) });
    mark(y, x, w, h);
    note(t);
    return true;
  };
  const covered = (r, c) => { while (++r < bottom) if (!free(r, c)) return true; return false; };
  for (const kind of ["artists", "albums"]) for (let r = 0; r < bottom - 1; r++) for (let c = 0; c < cols; c++) {
    if (!free(r, c) || !covered(r, c)) continue;
    const near = [[r, c - 1], [r, c + 1], [r - 1, c], [r + 1, c]].filter(([, x]) => x >= 0 && x < cols).map(([y, x]) => at.get(y * cols + x));
    near.some((t) => t && t.kind === kind && t.w * t.h < (kind === "albums" ? 2 : 12) && grow(t, r, c));
  }
  let gaps = 0;
  for (let r = 0; r < bottom - 1; r++) for (let c = 0; c < cols; c++) if (free(r, c) && covered(r, c)) gaps++;
  return gaps;
}

/* ---------- what's in it ----------
   page.mix: { artists, albums: { rows, total }, deep, clusters, loose, without, cols, blocks, shown }. In clusters and
   loose, artists and albums are numbers in their rows. without: how many of each have no picture, and aren't in it. */

// Each artist with their albums, the most played first. An album of several goes with the first who's here; one whose
// artist has no photo, with the others by the same name; alone, or a compilation, it's loose.
function mixClusters(artists, albums) {
  const key = (s) => plainMarks(clean(s || "")).trim().toLowerCase(), groups = new Map(), loose = [], without = { artists: 0, albums: 0 };
  const known = new Map();
  artists.forEach((x, i) => {
    const k = key(x.title || x.name);
    if (!wallPicture(x)) without.artists++;
    if (known.has(k) && (wallPicture(artists[known.get(k)]) || !wallPicture(x))) return; // (twice in Roon: once)
    known.set(k, i);
  });
  for (const [k, i] of known) groups.set(k, { artist: wallPicture(artists[i]) ? i : null, albums: [], plays: 0 });
  albums.forEach((x, i) => {
    if (!wallPicture(x)) return void without.albums++;
    const by = clean(x.artist || x.subtitle || ""), names = [by, ...splitArtists(by)].map(key), k = names.find((n) => known.has(n)) || names[0];
    if (!k || k === "various artists") return void loose.push(i);
    if (!groups.has(k)) groups.set(k, { artist: null, albums: [], plays: 0 });
    const g = groups.get(k);
    g.albums.push(i);
    g.plays += x.plays || 0;
  });
  const clusters = [];
  for (const g of groups.values()) {
    if (g.artist === null && g.albums.length < 2) loose.push(...g.albums);
    else clusters.push(g);
  }
  for (const g of clusters) g.albums.sort((a, b) => (albums[b].plays || 0) - (albums[a].plays || 0));
  return { clusters: clusters.sort((a, b) => b.plays - a.plays || b.albums.length - a.albums.length), loose, without };
}
// All of a genre's albums or artists: { rows, total }
async function readMix(kind, genre, say) {
  const block = (offset) => api(`/api/favourites?${new URLSearchParams({ kind, all: "1", sort: kind === "albums" ? "most_played" : "albums", asc: "0", genre, offset })}`);
  const first = await block(0), total = first.total || 0, rows = [...first.rows], offsets = [];
  for (let at = 100; at < Math.min(total, GMIX.most); at += 100) offsets.push(at);
  say(rows.length, total);
  for (let k = 0; k < offsets.length; k += GMIX.at) {
    for (const r of await Promise.all(offsets.slice(k, k + GMIX.at).map(block))) rows.push(...r.rows);
    say(rows.length, total);
  }
  return { rows, total };
}
async function loadMix(page) {
  if (page.mixBusy) return;
  page.mixBusy = true;
  const genre = clean(page.list.title), got = {};
  const say = (kind) => (n, of) => {
    got[kind] = [n, of];
    const el = cur() === page && $(".gm-progress"), sum = (i) => Object.values(got).reduce((a, x) => a + x[i], 0);
    if (el && sum(1) > 600) el.textContent = `Reading ${fmtNum(sum(0))} of ${fmtNum(sum(1))} albums and artists`;
  };
  let deep = true, artists, albums;
  try {
    [artists, albums] = await Promise.all([readMix("artists", genre, say("artists")), readMix("albums", genre, say("albums"))]);
    if (!artists.total && !albums.total) throw new Error("not in Deep Roon");
  } catch { // without Deep Roon, or a genre it doesn't know: Roon's own lists of them
    deep = false;
    const r = await api("/api/genre-shelves", { session: S.session, path: genrePathOf(page), all: true }).catch(() => ({}));
    [artists, albums] = ["artists", "albums"].map((k) => ({ rows: r[k] || [], total: r[`${k}_total`] || 0 }));
  }
  page.mix = { artists, albums, deep, ...mixClusters(artists.rows, albums.rows), cols: 0, blocks: [], shown: 0 };
  page.mixBusy = false;
  if (cur() === page && $("#genreMosaic")) drawMix(page, true);
}

/* ---------- on the page ---------- */

const genreViewHTML = () => {
  const on = GenreView.mosaic, label = on ? "Mosaic; show the shelves again" : "Show as a mosaic of artists and their albums";
  return `<button class="fav-toggle wall-toggle${on ? " on" : ""}" data-action="genre-view" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("wall")}</button>${on ? sidewaysToggleHTML("genre") : ""}`;
};
function setGenreView(v) {
  GenreView.mosaic = v === "mosaic";
  lsSet("roonweb.genreview", v);
}
function renderGenreMosaic(page, subs) {
  $("#genreBar").innerHTML = !subs.length ? "" : `<div class="gpills" role="group" aria-label="Subgenres">${subs.map((s) =>
    `<button class="gpill" data-i="${page.items.indexOf(s)}"${s.subtitle ? ` title="${esc(clean(s.subtitle))}"` : ""}>${esc(clean(s.title))}</button>`).join("")}<button class="gpill gpill-more" data-action="genre-pills" hidden></button></div>`;
  $("#genreBody").innerHTML = `<div id="genreMosaic"${Sideways.on.genre ? ' class="hstrip"' : ""}><div class="gmosaic"></div><p class="wall-end" hidden></p><p class="wall-end gm-progress"></p>${sentinelHTML("gmSentinel")}</div>`;
  fitPills(page);
  if (GenreView.sizes) GenreView.sizes.disconnect();
  GenreView.sizes = new ResizeObserver(() => { fitPills(page); fitMix(page); });
  GenreView.sizes.observe($("#genreBar"));
  if (stripOf()) GenreView.sizes.observe(stripOf());
  fitStrip();
  if (page.mix) drawMix(page, true); else loadMix(page);
}
// Two rows of subgenres; the rest behind a button, so the mosaic isn't pushed off the screen (Pop/Rock has dozens).
function fitPills(page) {
  const more = $(".gpill-more");
  if (cur() !== page || !more) return;
  const pills = [...more.parentElement.children].slice(0, -1), focused = document.activeElement;
  for (const p of pills) p.hidden = false;
  more.hidden = true;
  if (page.allPills || !pills.length) return;
  const tops = [...new Set(pills.map((p) => p.offsetTop))], third = tops[2];
  if (third === undefined) return;
  let shown = pills.findIndex((p) => p.offsetTop === third);
  more.hidden = false;
  do {
    pills.forEach((p, i) => { p.hidden = i >= shown; });
    more.textContent = `${fmtNum(pills.length - shown)} more`;
  } while (more.offsetTop >= third && --shown > 1);
  if (focused && focused.hidden) more.focus({ preventScroll: true });
}

// How many squares across; scrolling horizontally (sideways.js), how many down: it's the same mosaic turned a quarter
function mixColumns(mix, el) {
  const strip = stripOf(), width = wallAcross(el) || 1200, squares = mix.clusters.reduce((n, g) => n + (g.artist === null ? 0 : 4) + g.albums.length, mix.loose.length); // a small genre has larger squares
  return Math.max(strip && width < 380 ? 3 : 4, wallColumns(width, strip ? strip.clientWidth : Math.max(360, roomBelow(el).height), parseFloat(getComputedStyle(el).rowGap) || 8, squares / WALL.mix));
}
// Rows in blocks, a tile in the one its top is in: it may hang over into the next
function layMix(page, cols) {
  const { mix } = page;
  page.seed = page.seed || 1 + Math.floor(Math.random() * 1e9); // the same mosaic on the way back
  const { rows, tiles } = mixLayout(cols, mix.clusters, mix.loose, seededRandom(page.seed));
  const blocks = Array.from({ length: Math.ceil(rows / GMIX.rows) }, (_, i) => ({ rows: Math.min(GMIX.rows, rows - i * GMIX.rows), tiles: [] }));
  for (const t of tiles) blocks[Math.floor(t.r / GMIX.rows)].tiles.push(t);
  Object.assign(mix, { cols, blocks, tiles });
}
function mixTileHTML(mix, t, side) {
  const x = mix[t.kind].rows[t.n], artist = t.kind === "artists", name = clean(x.title || x.name), long = Math.max(t.w, t.h);
  const by = artist ? "" : clean(x.artist || x.subtitle || ""), src = (w) => (x.image_key ? img(x.image_key, w) : thumb(x.image_src, w));
  return `<button class="wt${artist ? " gm-artist" : ""}" data-action="genre-mosaic-open" data-kind="${t.kind}" data-n="${t.n}" style="${wallArea({ ...t, r: t.r % GMIX.rows }, !!stripOf())};--s:${Math.min(3, t.w)}" aria-label="${esc(by ? `${name} by ${by}` : name)}">`
    + `<img loading="lazy" decoding="async" data-optional alt="" src="${esc(src(400))}" srcset="${esc([256, 400, 640, 1280].map((w) => `${src(w)} ${w}w`).join(", "))}" sizes="${Math.ceil(side * long * (artist ? 1.35 : 1))}px">`
    + `<span class="wt-name"><b>${esc(name)}</b>${by ? `<span>${esc(by)}</span>` : ""}</span></button>`;
}
// All that's been drawn before (at least the first blocks), or (all: false) the next few, at the end.
function drawMix(page, all) {
  const el = $(".gmosaic"), { mix } = page;
  if (!el || !mix) return;
  $(".gm-progress").hidden = true;
  showGenreBackdrop(page);
  if (all) {
    const cols = mixColumns(mix, el);
    if (cols !== mix.cols) layMix(page, cols);
  }
  const from = all ? 0 : mix.shown, side = (wallAcross(el) || 1200) / mix.cols;
  mix.shown = Math.min(mix.blocks.length, all ? Math.max(mix.shown, GMIX.draw) : mix.shown + GMIX.draw);
  const html = mix.blocks.slice(from, mix.shown).map((b) => `<div class="wblock" style="${stripOf() ? "width" : "height"}:calc(${b.rows} * (var(--sq) + var(--g)) - var(--g))">${b.tiles.map((t) => mixTileHTML(mix, t, side)).join("")}</div>`).join("");
  if (all) {
    windowing.reset();
    el.style.setProperty("--n", mix.cols);
    el.innerHTML = html;
  } else el.insertAdjacentHTML("beforeend", html);
  windowing.watch(el, GMIX.swap);
  const more = mix.shown < mix.blocks.length, end = $("#genreMosaic .wall-end");
  if (!more) {
    const count = (of) => ["artists", "albums"].map((k) => [of(k), k.slice(0, -1)]).filter(([n]) => n > 0).map(([n, what]) => `${fmtNum(n)} ${what}${n === 1 ? "" : "s"}`).join(" and ");
    const without = count((k) => mix.without[k]), rest = count((k) => mix[k].total - mix[k].rows.length);
    end.textContent = [without && `Not in the mosaic: ${without} without a picture.`, rest && `${rest} more in this genre.`].filter(Boolean).join(" ") || "No albums or artists here.";
    end.hidden = mix.blocks.length > 0 && !without && !rest;
  }
  pager.added(page, "#gmSentinel", () => drawMix(page, false), more);
}
// Which tile is first in sight, and how far along the mosaic a row is
function mixAxis(el, mix) {
  const strip = stripOf(), gap = parseFloat(getComputedStyle(el).rowGap) || 8, step = (wallAcross(el) + gap) / mix.cols;
  const box = strip || view, [pos, at] = strip ? ["scrollLeft", "left"] : ["scrollTop", "top"];
  return { box, pos, step, start: el.getBoundingClientRect()[at] - box.getBoundingClientRect()[at] };
}
function firstMixTile(el, mix) {
  const { step, start } = mixAxis(el, mix);
  return start < 0 ? mix.tiles.filter((t) => t.r * step >= -start - 1).sort((a, b) => a.r - b.r || a.c - b.c)[0] : null;
}
function showMixTile(page, first) {
  const el = $(".gmosaic"), { mix } = page, now = first && mix.tiles.find((t) => t.kind === first.kind && t.n === first.n);
  if (!now) return;
  while (mix.shown <= Math.floor(now.r / GMIX.rows) + 2 && mix.shown < mix.blocks.length) drawMix(page, false);
  const { box, pos, step, start } = mixAxis(el, mix);
  box[pos] += start + now.r * step;
}
// Another width (or height, scrolling across): more or fewer squares, with what was first in sight staying so.
function fitMix(page) {
  const el = $(".gmosaic"), { mix } = page;
  if (cur() !== page || !el || !mix || !wallAcross(el) || mixColumns(mix, el) === mix.cols) return;
  const first = firstMixTile(el, mix);
  drawMix(page, true);
  showMixTile(page, first);
}
// Scrolling the other way: the same, from the button beside the genre's name (sideways.js)
function turnMix() {
  const page = cur(), first = page.mix ? firstMixTile($(".gmosaic"), page.mix) : null;
  setSideways("genre", !Sideways.on.genre);
  renderGenreBody(page);
  if (stripOf()) view.scrollTop = 0;
  if (first) showMixTile(page, first);
  $("#genreView .sideways-toggle").focus({ preventScroll: true });
}

Object.assign(ACTIONS, {
  "genre-view": () => {
    setGenreView(GenreView.mosaic ? "shelves" : "mosaic");
    renderGenreBody(cur());
    $("#genreView .wall-toggle").focus({ preventScroll: true });
  },
  "genre-pills": () => {
    const page = cur(), first = view.querySelector(".gpill[hidden]");
    page.allPills = true;
    fitPills(page);
    if (first) first.focus({ preventScroll: true });
  },
  "genre-mosaic-open": (a) => {
    const { mix } = cur(), { kind } = a.dataset, x = mix[kind].rows[Number(a.dataset.n)];
    if (!mix.deep) return openGenreChild(kind, x.title, x.subtitle);
    return kind === "artists" ? openArtistByName(x.name) : openAlbumByName(x.title, clean(x.artist || ""));
  },
});
