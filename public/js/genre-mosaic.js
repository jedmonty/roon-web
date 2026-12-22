"use strict";
// Roon Web: a genre's page as a mosaic: its artists, large, among its albums, with the subgenres above it.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* The page shows either shelves of albums and artists (genres.js) or this, as chosen with the switch under
   its banner or in Settings; remembered per browser. It's laid out like the image wall (wall.js): blocks a few
   squares high and as wide as the page, more of them as you scroll. An album is always one square and an artist
   2 × 2 or 3 × 3, so the albums fill whatever the artists leave. Both lists run through the whole of it: the albums
   you play most and the artists with most albums first, and as many of each in a block as makes them end together. */
const GMIX = {
  ahead: 200, // fewer than this many of a kind left to place, and more to load: load them
  huge: .5,   // the chance of a 3 × 3 artist in a block
  random: .6, // how much of a block artists can take at random places; with more they're in a grid
  tries: 12,
  swap: 12,   // a mosaic of this many blocks has the far-off ones taken out of the page (windowing.js)
};
const GenreView = { mosaic: lsGet("roonweb.genreview") === "mosaic", sizes: null };
const GMIX_KINDS = ["artists", "albums"];

/* ---------- the arrangement ---------- */

// Artists in a grid of 2 × 2, at random places in it or (ordered) one after the other, and the albums in what's left.
function mixGrid(cols, rows, artists, random, ordered) {
  const cells = Array.from({ length: (cols / 2) * (rows / 2) }, (_, i) => ({ i, at: ordered ? i : random() }));
  const taken = new Set(cells.sort((a, b) => a.at - b.at).slice(0, artists).map((c) => c.i)), tiles = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!taken.has((r >> 1) * (cols / 2) + (c >> 1))) tiles.push({ r, c, w: 1, h: 1 });
    else if (!(r % 2) && !(c % 2)) tiles.push({ r, c, w: 2, h: 2 });
  }
  return tiles;
}
const mixArrange = (cols, rows, larger, random) => arrangeTiles(0, cols, rows, random, { larger: () => larger, tries: GMIX.tries });
const mixSizes = (artists, huge) => [...Array(huge).fill([3, 3]), ...Array(artists - huge).fill([2, 2])];
// The last block: everything that's left. Where it can't come out even, the last places stay empty.
function lastMixBlock(cols, artists, albums, random) {
  const squares = 4 * artists + albums, least = Math.max(artists ? 2 : 1, Math.ceil(squares / cols));
  const filled = (tiles) => { let n = 0; return tiles.filter((t) => t.w > 1 || n++ < albums); }; // the first places
  for (let rows = least; rows < least + 2; rows++) {
    const empty = rows * cols - squares;
    if (empty >= cols) break;
    for (let k = 0; k < GMIX.tries * 3; k++) { // the empty places at the end of the last row, nothing after them
      const all = mixArrange(cols, rows, mixSizes(artists, 0), random);
      if (all && all.filter((t) => t.w === 1).slice(albums).every((t) => t.r === rows - 1 && t.c >= cols - empty)) return { rows, tiles: filled(all) };
    }
  }
  const tiles = filled(mixGrid(cols, 2 * Math.ceil(squares / cols / 2), artists, random, true));
  return { rows: Math.max(...tiles.map((t) => t.r + t.h)), tiles };
}
/** The next block for a mosaic `cols` (an even number) across, or null when it has to wait for more to load.
    left: how many are still to come, { artists, albums }; here: how many of those are loaded. */
function mixBlock(cols, left, here, random) {
  const whole = here.artists === left.artists && here.albums === left.albums, all = 4 * left.artists + left.albums;
  if (!all) return null;
  const rows = cols < 6 ? 6 : 4 + 2 * Math.floor(random() * 2), squares = cols * rows;
  if (all < squares * 2) return whole ? lastMixBlock(cols, left.artists, left.albums, random) : null;
  const share = (4 * left.artists) / all, most = Math.min(left.artists, squares / 4);
  let artists = Math.min(most, Math.floor((share * squares) / 4 + random())); // (now and then one more, so that a few among hundreds of albums are spread out too)
  artists = Math.max(artists, Math.ceil((squares - left.albums) / 4)); // too few albums for the rest
  const huge = artists && cols >= 6 && share < GMIX.random - .1 && squares - 4 * artists >= 5 && random() < GMIX.huge ? 1 : 0;
  const albums = squares - 4 * artists - 5 * huge;
  if (artists > here.artists || albums > here.albums) return null;
  const tiles = ((4 * artists + 5 * huge) / squares <= GMIX.random && mixArrange(cols, rows, mixSizes(artists, huge), random)) || null;
  return tiles ? { rows, tiles } : { rows, tiles: mixGrid(cols, rows, artists, random) };
}

/* ---------- what's in it ----------
   page.mix: { artists, albums: { rows, total, pics }, deep, cols, blocks, used }. pics: which rows have a picture,
   in order (the others aren't in the mosaic; a line at the end says how many); used: how many of those are placed. */

const mixMore = (mix) => GMIX_KINDS.some((k) => mix[k].rows.length < mix[k].total);
function addToMix(list, rows, total) {
  rows.forEach((x, i) => { if (wallPicture(x)) list.pics.push(list.rows.length + i); });
  list.rows.push(...rows);
  list.total = rows.length ? Math.max(total, list.rows.length) : list.rows.length; // (nothing came: that was all)
}
async function loadMix(page) {
  if (page.mixBusy) return;
  page.mixBusy = true;
  const mix = page.mix || { artists: { rows: [], total: 1, pics: [] }, albums: { rows: [], total: 1, pics: [] }, deep: true, cols: 0, blocks: [], used: { artists: 0, albums: 0 } };
  const genre = clean(page.list.title), sorts = { artists: "albums", albums: "most_played" };
  try {
    const kinds = GMIX_KINDS.filter((k) => mix[k].rows.length < mix[k].total && mix[k].pics.length - mix.used[k] < GMIX.ahead);
    const got = await Promise.all(kinds.map((kind) => api(`/api/favourites?${new URLSearchParams({ kind, all: "1", sort: sorts[kind], asc: "0", genre, offset: mix[kind].rows.length })}`)));
    if (!page.mix && !got.some((r) => r.total > 0)) throw new Error("not in Deep Roon");
    kinds.forEach((kind, i) => addToMix(mix[kind], got[i].rows, got[i].total));
  } catch (e) {
    if (page.mix) { for (const k of GMIX_KINDS) mix[k].total = mix[k].rows.length; toast(e.message); } // what's here stays
    else { // without Deep Roon, or a genre it doesn't know: Roon's own lists of them
      mix.deep = false;
      const r = await api("/api/genre-shelves", { session: S.session, path: genrePathOf(page), all: true }).catch(() => ({}));
      for (const k of GMIX_KINDS) addToMix(mix[k], r[k] || [], 0);
    }
  }
  page.mix = mix;
  page.mixBusy = false;
  if (cur() === page && $("#genreMosaic")) drawMix(page, false);
}

/* ---------- on the page ---------- */

const genreViewHTML = () => `<div class="seg gview" role="group" aria-label="Show albums and artists as">${[["shelves", "Shelves"], ["mosaic", "Mosaic"]].map(([v, name]) =>
  `<button data-action="genre-view" data-view="${v}" aria-pressed="${(v === "mosaic") === GenreView.mosaic}">${name}</button>`).join("")}</div>`;
function setGenreView(v) {
  GenreView.mosaic = v === "mosaic";
  lsSet("roonweb.genreview", v);
}
function renderGenreMosaic(page, subs) {
  $("#genreBar").innerHTML = `<div class="gpills" role="group" aria-label="Subgenres">${subs.map((s) =>
    `<button class="gpill" data-i="${page.items.indexOf(s)}"${s.subtitle ? ` title="${esc(clean(s.subtitle))}"` : ""}>${esc(clean(s.title))}</button>`).join("")}${
    subs.length ? `<button class="gpill gpill-more" data-action="genre-pills" hidden></button>` : ""}</div>${genreViewHTML()}`;
  $("#genreBody").innerHTML = `<div id="genreMosaic"><div class="gmosaic"></div><p class="wall-end" hidden></p>${sentinelHTML("gmSentinel")}</div>`;
  fitPills(page);
  if (GenreView.sizes) GenreView.sizes.disconnect();
  GenreView.sizes = new ResizeObserver(() => { fitPills(page); fitMix(page); });
  GenreView.sizes.observe($("#genreBar"));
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

function mixColumns(mix, el) {
  const width = wallWidth(el) || 1200, few = mixMore(mix) ? 0 : (4 * mix.artists.pics.length + mix.albums.pics.length) / WALL.mix; // a small genre has larger squares
  const cols = wallColumns(width, Math.max(360, roomBelow(el).height), parseFloat(getComputedStyle(el).rowGap) || 8, few);
  return Math.max(4, cols + (cols % 2));
}
// The blocks that can be laid out with what's loaded; returns the new ones.
function layMix(page) {
  const { mix } = page, added = [];
  page.seed = page.seed || 1 + Math.floor(Math.random() * 1e9); // the same mosaic on the way back
  for (;;) {
    const here = {}, left = {};
    for (const k of GMIX_KINDS) { here[k] = mix[k].pics.length - mix.used[k]; left[k] = here[k] + mix[k].total - mix[k].rows.length; }
    const b = mixBlock(mix.cols, left, here, seededRandom(page.seed + (mix.blocks.length + 1) * 7919));
    if (!b) return added;
    for (const t of b.tiles) { t.kind = t.w > 1 ? "artists" : "albums"; t.n = mix[t.kind].pics[mix.used[t.kind]++]; }
    mix.blocks.push(b);
    added.push(b);
  }
}
function mixTileHTML(mix, t, side) {
  const x = mix[t.kind].rows[t.n], artist = t.kind === "artists", name = clean(x.title || x.name);
  const by = artist ? "" : clean(x.artist || x.subtitle || ""), src = (w) => (x.image_key ? img(x.image_key, w) : thumb(x.image_src, w));
  return `<button class="wt${artist ? " gm-artist" : ""}" data-action="genre-mosaic-open" data-kind="${t.kind}" data-n="${t.n}" style="${wallArea(t)};--s:${t.w}" aria-label="${esc(by ? `${name} by ${by}` : name)}">`
    + `<img loading="lazy" decoding="async" data-optional alt="" src="${esc(src(400))}" srcset="${esc([256, 400, 640, 1280].map((w) => `${src(w)} ${w}w`).join(", "))}" sizes="${Math.ceil(side * t.w * (artist ? 1.35 : 1))}px">`
    + `<span class="wt-name"><b>${esc(name)}</b>${by ? `<span>${esc(by)}</span>` : ""}</span></button>`;
}
// All of it, or (all: false) what was loaded since, at the end.
function drawMix(page, all) {
  const el = $(".gmosaic"), { mix } = page;
  if (!el || !mix) return;
  // (A genre that turns out to be small, now that all of it is here, keeps its squares: only at first are they chosen)
  const cols = mix.cols && !all ? mix.cols : mixColumns(mix, el);
  if (cols !== mix.cols) { Object.assign(mix, { cols, blocks: [], used: { artists: 0, albums: 0 } }); all = true; }
  const added = layMix(page), side = (wallWidth(el) || 1200) / mix.cols;
  const html = (all ? mix.blocks : added).map((b) => `<div class="wblock" style="height:calc(${b.rows} * (var(--sq) + var(--g)) - var(--g))">${b.tiles.map((t) => mixTileHTML(mix, t, side)).join("")}</div>`).join("");
  if (all) {
    windowing.reset();
    el.style.setProperty("--n", mix.cols);
    el.innerHTML = html;
  } else el.insertAdjacentHTML("beforeend", html);
  windowing.watch(el, GMIX.swap);
  const more = mixMore(mix), end = $("#genreMosaic .wall-end");
  if (!more) {
    const without = GMIX_KINDS.map((k) => [mix[k].rows.length - mix[k].pics.length, k.slice(0, -1)]).filter(([n]) => n).map(([n, what]) => `${fmtNum(n)} ${what}${n === 1 ? "" : "s"}`);
    end.hidden = mix.blocks.length > 0 && !without.length;
    end.textContent = without.length ? `Not in the mosaic: ${without.join(" and ")} without a picture.` : "No albums or artists here.";
  }
  pager.added(page, "#gmSentinel", () => loadMix(page), more);
}
// Another width: more or fewer squares across, with what was at the top of the screen staying there.
function fitMix(page) {
  const el = $(".gmosaic"), { mix } = page;
  if (cur() !== page || !el || !mix || !wallWidth(el) || mixColumns(mix, el) === mix.cols) return;
  const top = () => el.getBoundingClientRect().top - view.getBoundingClientRect().top, step = () => (wallWidth(el) + 8) / mix.cols;
  const find = (is) => { let row = 0; for (const b of mix.blocks) { const t = b.tiles.find((x) => is(x, row + x.r)); if (t) return { t, row: row + t.r }; row += b.rows; } return null; };
  const down = -top(), at = down > 0 && find((t, row) => row * step() >= down);
  drawMix(page, true);
  const now = at && find((t) => t.kind === at.t.kind && t.n === at.t.n);
  if (now) view.scrollTop += top() + now.row * step();
}

Object.assign(ACTIONS, {
  "genre-view": (a) => {
    if ((a.dataset.view === "mosaic") === GenreView.mosaic) return;
    setGenreView(a.dataset.view);
    renderGenreBody(cur());
    view.querySelector(`.gview [data-view="${a.dataset.view}"]`).focus({ preventScroll: true });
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
