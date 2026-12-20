"use strict";
// Roon Web: the Genres page's tiles: a mosaic of different sizes that fills the window, and their photos.
// Plain script sharing one global scope with the others; index.html loads them in order.

const GTILES = {
  wide: 140, high: 120, // a square is at least this much: with more genres than fit that way, the page scrolls
  column: 210,  // …and its squares are about this wide
  mix: 1.75,    // squares per genre to aim for: a large tile takes four, a wide or tall one two, the others one
  tries: 60,    // arrangements to choose the best from
};

/* ---------- the mosaic ----------
   Unlike Discover's, it has each genre exactly once. So first a grid of squares is picked
   that fills the window, with more squares than genres; then the ones left over are used up
   by making some tiles larger, at random places. That always comes out even: no holes. */

// Grids for n genres in this much room, best first: { cols, rows, side, row } (a square's width and height).
function genreGrids(n, width, height, gap) {
  const size = (count, length) => (length - (count - 1) * gap) / count;
  const grids = [];
  for (let cols = 1; size(cols, width) >= GTILES.wide; cols++) {
    for (let rows = 1; size(rows, height) >= GTILES.high; rows++) {
      const squares = cols * rows, side = size(cols, width), row = size(rows, height), shape = Math.abs(Math.log(row / side));
      // Enough of them for at least one large tile, and not too far from square (a handful of genres can be any shape)
      if (squares < (n > 3 ? Math.max(n + 3, n * 1.25) : n) || squares > n * 4 || (n > 3 && shape > .5)) continue;
      grids.push({ cols, rows, side, row, off: shape + Math.abs(Math.log(squares / n / GTILES.mix)) / 2 });
    }
  }
  grids.sort((a, b) => a.off - b.off);
  // More than fit in the window: squares, as many rows as it takes
  const cols = Math.min(n, Math.max(2, Math.round((width + gap) / (GTILES.column + gap)))), side = size(cols, width);
  for (let rows = Math.round(n * 1.6 / cols); rows >= Math.ceil(n / cols); rows--) grids.push({ cols, rows, side, row: side });
  grids.push({ cols: 1, rows: n, side: width, row: Math.min(width, GTILES.column) }); // always possible
  return grids;
}

// Random numbers that are the same again for the same seed: a page keeps its arrangement.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Larger tiles that make n of them fill cols × rows, as [w, h]: different ones each time, or null when that can't be done.
function largerTiles(n, cols, rows, random) {
  const extra = cols * rows - n; // a large tile uses up three of these, a wide or tall one a single one
  const most = cols > 1 && rows > 1 ? Math.floor(extra / 3) : 0, least = Math.max(0, Math.ceil((extra - n) / 2));
  if (extra < 0 || least > most) return null;
  const from = Math.max(least, Math.min(1, most)), large = from + Math.floor(random() * (most - from + 1));
  return [...Array(large).fill([2, 2]), ...Array(extra - 3 * large).fill([2, 1])];
}
// n tiles that fill cols × rows exactly, in reading order: [{ r, c, w, h }], or null when that can't be done.
// (The image wall, wall.js, has its own larger ones.)
function arrangeTiles(n, cols, rows, random, { larger = largerTiles, tries = GTILES.tries } = {}) {
  let best = null;
  for (let t = 0; t < tries; t++) {
    const sizes = larger(n, cols, rows, random);
    if (!sizes) return null;
    const tiles = placeTiles(cols, rows, sizes, random);
    if (!tiles) continue;
    const dull = dullness(tiles, cols, rows);
    if (!best || dull < best.dull) best = { tiles, dull };
  }
  return best && best.tiles.sort((a, b) => a.r - b.r || a.c - b.c);
}
// The larger ones at random places, biggest first (an oblong one lying or standing), and single squares in the rest.
function placeTiles(cols, rows, larger, random) {
  const taken = Array.from({ length: rows }, () => Array(cols).fill(false)), tiles = [];
  const free = (r, c, w, h) => {
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (taken[y][x]) return false;
    return true;
  };
  const put = (r, c, w, h) => {
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) taken[y][x] = true;
    tiles.push({ r, c, w, h });
  };
  const somewhere = (w, h) => {
    const spots = [];
    for (let r = 0; r + h <= rows; r++) for (let c = 0; c + w <= cols; c++) if (free(r, c, w, h)) spots.push([r, c]);
    if (!spots.length) return false;
    put(...spots[Math.floor(random() * spots.length)], w, h);
    return true;
  };
  for (const [a, b] of larger) {
    const turn = a !== b && random() < .5;
    if (!somewhere(turn ? b : a, turn ? a : b) && !(a !== b && somewhere(turn ? a : b, turn ? b : a))) return null;
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!taken[r][c]) put(r, c, 1, 1);
  return tiles;
}
// How little an arrangement looks like a mosaic: lines right across it, the same larger tiles side by side, blocks of four small ones.
function dullness(tiles, cols, rows) {
  let dull = -new Set(tiles.map((t) => `${t.w}${t.h}`)).size; // all kinds is best
  for (let r = 1; r < rows; r++) if (!tiles.some((t) => t.r < r && t.r + t.h > r)) dull += 3;
  for (let c = 1; c < cols; c++) if (!tiles.some((t) => t.c < c && t.c + t.w > c)) dull += 3;
  const larger = tiles.filter((t) => t.w * t.h > 1), small = new Set(tiles.filter((t) => t.w * t.h === 1).map((t) => `${t.r},${t.c}`));
  larger.forEach((a, i) => {
    for (const b of larger.slice(i + 1)) {
      if (a.w !== b.w || a.h !== b.h) continue;
      const across = a.c < b.c + b.w && b.c < a.c + a.w, down = a.r < b.r + b.h && b.r < a.r + a.h;
      if ((across && (a.r + a.h === b.r || b.r + b.h === a.r)) || (down && (a.c + a.w === b.c || b.c + b.w === a.c))) dull += a.w * a.h / 2;
    }
  });
  for (const t of tiles) if (small.has(`${t.r},${t.c}`) && small.has(`${t.r},${t.c + 1}`) && small.has(`${t.r + 1},${t.c}`) && small.has(`${t.r + 1},${t.c + 1}`)) dull += .7;
  return dull;
}
// The best grid that works out, with its tiles.
function layGenres(n, width, height, gap, seed) {
  for (const grid of genreGrids(n, width, height, gap)) {
    const tiles = arrangeTiles(n, grid.cols, grid.rows, seededRandom(seed));
    if (tiles) return { ...grid, tiles };
  }
}

// Size and place the tiles on the page, for the window as it is now. The tiles themselves stay, so their photos do too.
let genreSizes = null;
function fitGenres(page) {
  const el = $("#listBody .genre-grid");
  if (!el || !el.clientWidth) return;
  const room = roomBelow(el), tiles = [...el.children];
  page.seed = page.seed || 1 + Math.floor(Math.random() * 1e9); // another arrangement each time the page is opened; the same one on the way back
  const fit = layGenres(tiles.length, room.width, room.height, room.gap, page.seed);
  el.style.setProperty("--n", fit.cols);
  el.style.setProperty("--row", `${Math.floor(fit.row * 10) / 10}px`);
  tiles.forEach((tile, k) => {
    const { r, c, w, h } = fit.tiles[k];
    tile.style.gridArea = `${r + 1} / ${c + 1} / span ${h} / span ${w}`;
  });
  for (const im of el.querySelectorAll("img")) im.sizes = photoSize(im.parentElement);
  if (genreSizes) return;
  genreSizes = new ResizeObserver(() => fitGenres(cur()));
  genreSizes.observe(view);
}
// How wide a photo is shown on its tile, for picking the file: it covers the tile, so on a tall one it's wider than that.
const photoSize = (tile) => `${Math.ceil(Math.max(tile.clientWidth, tile.clientHeight * 1.3)) || 400}px`;

/* ---------- a tile, and its photo ----------
   Photos arrive separately (loadGenreImages). */
const genreImgs = new Map(); // genre name (lower case) -> { image_src, artist } | null
function tileHTML(item, i) {
  const name = clean(item.title);
  const known = genreImgs.get(name.toLowerCase());
  const src = item.image_key ? `src="${esc(img(item.image_key, 800))}"` : known ? `src="${esc(thumb(known.image_src, 640))}" srcset="${esc(thumbSet(known.image_src))}"` : "";
  return `<button class="tile" data-i="${i}" data-genre="${esc(name)}"${known ? ` title="${esc(`Photo: ${known.artist}`)}"` : ""}>
    ${src ? `<img loading="lazy" decoding="async" ${src} alt="" data-optional>` : ""}<span>${esc(name)}</span></button>`;
}

// Fetch artist photos for the genre tiles on screen, a few at a time, filling
// each tile in as its photo arrives. The connector caches them for a week.
async function loadGenreImages(page) {
  const names = [...new Set(page.items.filter((i) => i.hint === "list").map((i) => clean(i.title)))]
    .filter((n) => !genreImgs.has(n.toLowerCase()));
  for (let s = 0; s < names.length; s += 4) {
    if (cur() !== page) return;
    let r;
    try { r = await api("/api/genre-images", { names: names.slice(s, s + 4) }); } catch { return; }
    if (!r.available) return;
    for (const [name, v] of Object.entries(r.images || {})) {
      genreImgs.set(name.toLowerCase(), v);
      if (!v || cur() !== page) continue;
      const tile = view.querySelector(`.genre-grid .tile[data-genre="${CSS.escape(name)}"]`);
      if (tile && !tile.querySelector("img")) {
        const im = new Image();
        im.alt = "";
        im.decoding = "async";
        im.className = "fade-in";
        im.onerror = () => im.remove();
        im.onload = () => { v.ratio = im.naturalWidth / im.naturalHeight || 1; }; // for its page's banner (genres.js)
        im.sizes = photoSize(tile);
        im.srcset = thumbSet(v.image_src);
        im.src = thumb(v.image_src, 640);
        tile.prepend(im);
        tile.title = `Photo: ${v.artist}`;
      }
    }
  }
}
