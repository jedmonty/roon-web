"use strict";
// Roon Web: the Discover page: what Roon picks at random from your library, as a
// mosaic of large and small tiles that fills the window.
// Plain script sharing one global scope with the others; index.html loads them in order.

const DISC = {
  column: 240, gap: 24,     // a column's width to aim for, and the space between (app.css has its own for phones)
  least: 165, widest: 400,  // how narrow and wide one may be, to fill the window's height
  flat: .87, high: 1.3,     // …and a row's height, against a column's width
  snug: 220,                // columns narrower than this have smaller, shorter text
  most: 480,                // tiles on one page: after that, Shuffle for others
  keepMs: 30 * 60000,       // how long a selection is kept for when you come back
  ahead: 24,                // how far down the tiles waiting to look for one that suits a place
};

/* ---------- the mosaic ----------
   The page is a stack of bands, each two squares high and as wide as the page. A
   band is made of blocks: B a large tile (2 × 2 squares), T a tall one (1 × 2)
   and P a pair of small ones, one above the other. Every pattern fills its width
   exactly, so there are never any holes. Where the window allows it the squares are
   a little higher or lower than they are wide, so that whole bands fill its height. */
const MOSAIC = {
  2: ["B", "PT", "B", "TP"],
  3: ["BT", "PB", "TPT", "BP", "TB"],
  4: ["BPT", "TBP", "BB", "PBT", "TPB"],
  5: ["BBT", "PBB", "TBPT", "BPB", "TBB", "PBTP"],
  6: ["BBTP", "PBBT", "BTBP", "TPBB", "BPTB"],
  7: ["BBTB", "PBBTP", "BPBB", "TBPBT", "BTBB"],
  8: ["BBTBP", "PBBTB", "BTBPB", "TBPBB", "BPBTB"],
};
const PLACES = { B: ["big"], T: ["tall"], P: ["small", "small"] };
const placesIn = (pattern) => [...pattern].flatMap((b) => PLACES[b]);
// Where each kind of tile looks right: a name over a picture can be small; a title with people under it needs room.
const SUITS = {
  artist: ["big", "small"], musician: ["small", "big", "tall"], collab: ["big", "tall"], track: ["big", "tall"],
  album: ["big", "tall"], work: ["tall"], genre: ["small"], label: ["small"], decade: ["small"],
};
// The patterns for this many columns. Beyond eight: two narrower ones side by side.
function patternsFor(cols) {
  if (!MOSAIC[cols]) {
    const a = patternsFor(Math.ceil(cols / 2)), b = patternsFor(Math.floor(cols / 2));
    MOSAIC[cols] = [0, 1, 2, 3, 4].map((i) => a[i % a.length] + b[(i + 2) % b.length]);
  }
  return MOSAIC[cols];
}
// The columns for a mosaic this wide with this much height left in the window ({ cols, side, row }):
// `side` is a column's width, `row` the height of a square when whole bands can fill the window
// (null: they can't, as on a phone, and squares are square).
function mosaicFit(width, height, gap = DISC.gap) {
  const side = (cols) => (width - (cols - 1) * gap) / cols;
  let best = null;
  for (let cols = 2; side(cols) >= DISC.least; cols++) {
    if (side(cols) > DISC.widest) continue;
    for (let bands = 1; bands <= 8; bands++) {
      const row = (height - (2 * bands - 1) * gap) / (2 * bands), shape = row / side(cols);
      if (!(shape >= DISC.flat && shape <= DISC.high)) continue;
      const off = Math.abs(Math.log(shape)) + Math.abs(Math.log(side(cols) / DISC.column));
      if (!best || off < best.off) best = { cols, side: side(cols), row, off };
    }
  }
  if (best) return { cols: best.cols, side: best.side, row: best.row };
  const cols = Math.max(2, Math.round((width + gap) / (DISC.column + gap)));
  return { cols, side: side(cols), row: null };
}
// Take from `left` the tile for one place: the first that suits it, rather not of the kind just placed; else the first of all.
function takeTile(left, place, after) {
  const near = left.slice(0, DISC.ahead);
  const suits = (t) => (SUITS[t.kind] || ["tall"]).includes(place);
  let i = near.findIndex((t) => suits(t) && t.kind !== after);
  if (i < 0) i = near.findIndex(suits);
  return left.splice(Math.max(0, i), 1)[0];
}
// The next band for a mosaic of this many columns, or null when there aren't enough tiles left for it.
function nextBand(set, cols) {
  const patterns = patternsFor(cols), pattern = patterns[(set.turn + set.bands.length) % patterns.length], places = placesIn(pattern);
  if (set.left.length < places.length) return null;
  let last = null;
  const tiles = places.map((place) => { const tile = takeTile(set.left, place, last); last = tile.kind; return { tile, place }; });
  const band = { pattern, tiles };
  set.bands.push(band);
  return band;
}
// What's left over when there is no more to come: rows of small ones, full ones only if there are other bands.
function lastBand(set, cols) {
  const n = set.bands.length ? Math.floor(set.left.length / cols) * cols : set.left.length;
  if (!n) return null;
  const band = { pattern: "", tiles: set.left.splice(0, n).map((tile) => ({ tile, place: "small" })) };
  set.bands.push(band);
  return band;
}

/* ---------- what a tile says ---------- */

const decadeName = (d) => `${d}s`;
function tileKicker(t) {
  const year = t.year && t.year < new Date().getFullYear() ? ` in ${t.year}` : "";
  if (t.kind === "album") {
    return {
      month: `Released this month${year}`, past: t.year ? `Released in ${t.year}` : "Album", added: "Recently added",
      released: "New release", blast: "Blast from the past", genre: t.genre ? `You play a lot of ${t.genre}` : "For you",
    }[t.why] || "Album";
  }
  return { artist: "Featured artist", musician: "Featured musician", collab: "Featured collaboration", track: "Popular track",
    work: "Featured composition", genre: "Genre", label: "Label", decade: "Decade" }[t.kind] || "";
}
function tileTitle(t) {
  if (t.kind === "decade") return `The ${decadeName(t.decade)}`;
  if (t.kind === "genre" && t.decade) return `${decadeName(t.decade)} ${t.title}`;
  if (t.kind === "label" && t.decade) return `${t.title} in the ${decadeName(t.decade)}`;
  return t.title;
}
const canPlayTile = (t) => !!t.key && (t.kind === "album" || t.kind === "collab" || t.kind === "track");
// Under the title: who it's by and what it's on. Links, except on a small tile, where the words lie on the picture.
function tileSub(t, small) {
  const by = t.artists ? t.artists.join(" / ") : t.kind === "album" ? t.artist : "";
  if (small) return by ? `<div class="dt-sub">${esc(by.replaceAll(" / ", ", "))}</div>` : "";
  return `${by ? `<div class="dt-sub">${t.kind === "album" ? "" : "<span>by</span> "}${artistLinks(by)}</div>` : ""}
    ${t.album ? `<div class="dt-sub"><span>on</span> ${albumLink(t.album, t.artist)}</div>` : ""}`;
}
function discTileHTML({ tile: t, place }) {
  const small = place === "small", title = tileTitle(t), kicker = tileKicker(t), d = `data-d="${t.n}"`;
  const { side, row } = Discover.fit, across = Math.ceil(Math.max(side, row || 0) * (place === "big" ? 2.2 : 1)) || 400;
  const art = `<img loading="lazy" decoding="async" data-optional alt="" src="${esc(thumb(t.image_src, 400))}" srcset="${esc(thumbSet(t.image_src))}" sizes="${across}px">`;
  return `<article class="dt ${place} k-${esc(t.kind)}">
    <div class="dt-pic">
      <button class="dt-art" data-action="disc-open" ${d} aria-label="${esc(`${kicker}: ${title}`)}">${art}</button>
      ${canPlayTile(t) ? `<button class="hover-play" data-action="disc-play" ${d} aria-label="Play ${esc(title)}">${icon("play")}</button>
      <button class="cover-more" data-action="disc-more" ${d} aria-label="Play options for ${esc(title)}" title="Play options">${icon("more")}</button>` : ""}
    </div>
    <div class="dt-text">
      <div class="dt-kicker">${esc(kicker)}</div>
      ${small ? `<div class="dt-title">${esc(title)}</div>` : `<button class="dt-title" data-action="disc-open" ${d} tabindex="-1">${esc(title)}</button>`}
      ${tileSub(t, small)}
    </div>
  </article>`;
}
const bandHTML = (b) => `<div class="mband${b.pattern ? "" : " last"}">${b.tiles.map(discTileHTML).join("")}</div>`;

/* ---------- a selection, and showing it ---------- */

const Discover = {
  set: null,    // what's showing
  sizes: null,  // watches the page's width, and the window's height
  fit: { cols: 2, side: 0, row: null }, // how the tiles are laid out (mosaicFit)
};
const newDiscoverSet = () => ({
  at: Date.now(),
  turn: Math.floor(Math.random() * 60), // which pattern it starts with
  tiles: [],       // all of them so far (a tile's n is its place here)
  ids: new Set(),
  left: [],        // the ones not on the page yet
  bands: [], cols: 0,
  ended: false, loading: false, error: null, unavailable: null,
});

// Ask for (more) tiles. Ones that already came by are left out; when hardly any are new, that was all.
async function askDiscover(set) {
  if (set.loading || set.ended) return;
  set.loading = true;
  set.error = null;
  try {
    const r = await api("/api/discover");
    if (!r.available) { set.unavailable = r.deep ? "old" : "off"; set.ended = true; return; }
    const fresh = (r.tiles || []).filter((t) => !set.ids.has(t.id));
    for (const t of fresh) { set.ids.add(t.id); t.n = set.tiles.length; set.tiles.push(t); set.left.push(t); }
    set.ended = fresh.length < 16 || set.tiles.length >= DISC.most;
  } catch (e) { set.error = e.message; }
  finally { set.loading = false; }
}
// Bands added to the page: up to `most`, as far as the tiles go.
function addBands(set, most) {
  const added = [];
  while (added.length < most) {
    const b = nextBand(set, set.cols) || (set.ended ? lastBand(set, set.cols) : null);
    if (!b) break;
    added.push(b);
  }
  return added;
}
// The same tiles for another number of columns, at least as many as were showing.
function layAgain(set, cols) {
  const shown = set.tiles.length - set.left.length;
  Object.assign(set, { cols, left: [...set.tiles], bands: [] });
  while (set.tiles.length - set.left.length < shown && addBands(set, 1).length);
}

const DISC_WHY = {
  off: "Discover needs Deep Roon, which isn’t running.",
  old: "This version of Roon or Deep Roon doesn’t give its Discover picks. Restarting Roon Web’s connector may help, if it was just updated.",
};
function renderDiscover(page) {
  const set = Discover.set;
  setTitle("Discover");
  view.innerHTML = `<div class="page wide discover">
    <div class="home-head"><h1 class="page-title">Discover</h1><div class="home-tools">
      <button class="chip" data-action="discover-shuffle" title="Another selection">${icon("shuffle")}<span>Shuffle</span></button></div></div>
    <p class="page-sub">Picked at random from your library, by Roon</p>
    <div class="mosaic" id="mosaic"></div><div id="mosaicEnd"></div>
  </div>`;
  if (Discover.sizes) Discover.sizes.disconnect();
  Discover.sizes = new ResizeObserver(() => fitMosaic(page));
  Discover.sizes.observe($("#mosaic"));
  Discover.sizes.observe(view);
  if (!set.tiles.length && !set.ended && !set.error) {
    $("#mosaicEnd").innerHTML = `<div class="spinner"></div>`;
    if (!set.loading) askDiscover(set).then(() => { if (cur() === page && Discover.set === set) drawMosaic(page); });
    return;
  }
  drawMosaic(page);
}
// The room in the window for a mosaic: under the page's heading, with a gap left at the bottom
function roomBelow(el) {
  const gap = parseFloat(getComputedStyle(el).columnGap) || DISC.gap;
  const top = el.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop;
  return { width: el.clientWidth, height: view.clientHeight - top - gap, gap };
}
function measureMosaic(el) {
  const room = roomBelow(el);
  return mosaicFit(room.width, room.height, room.gap);
}
function shapeMosaic(el, fit) {
  Discover.fit = fit;
  el.style.setProperty("--n", fit.cols);
  if (fit.row) el.style.setProperty("--row", `${fit.row}px`); else el.style.removeProperty("--row");
  el.classList.toggle("snug", fit.side < DISC.snug);
}
function drawMosaic(page) {
  const set = Discover.set, el = $("#mosaic");
  if (!el) return;
  shapeMosaic(el, measureMosaic(el));
  if (set.cols !== Discover.fit.cols) layAgain(set, Discover.fit.cols);
  if (!set.bands.length) addBands(set, 4);
  el.innerHTML = set.bands.map(bandHTML).join("");
  mosaicEnd(page);
  pager.watch(page, "#discSentinel", () => moreDiscover(page));
}
// Below the tiles: more to come, or how that went.
function mosaicEnd(page) {
  const set = Discover.set, el = $("#mosaicEnd");
  const say = (title, text, button) => `<div class="empty"><div><h2>${title}</h2><p>${esc(text)}</p>${button ? `<button class="chip" data-action="discover-${button === "Try again" ? "retry" : "shuffle"}">${button}</button>` : ""}</div></div>`;
  if (!set.bands.length && set.unavailable) el.innerHTML = say("Discover isn’t available", DISC_WHY[set.unavailable]);
  else if (!set.bands.length && set.error) el.innerHTML = say("Couldn’t load Discover", set.error, "Try again");
  else if (!set.bands.length && set.ended) el.innerHTML = say("Nothing to discover yet", "Roon picks these from your library, so there’s nothing here until it has some music.");
  else if (set.error) el.innerHTML = say("Couldn’t load more", set.error, "Try again");
  else if (set.ended && set.left.length < placesIn(patternsFor(set.cols)[0]).length) el.innerHTML = say("That’s this selection", "Shuffle for another one.", "Shuffle");
  else if (!$("#discSentinel")) { el.innerHTML = sentinelHTML("discSentinel"); pager.watch(page, "#discSentinel", () => moreDiscover(page)); }
}
// Scrolling down: some more bands, asking for more tiles when they run out.
async function moreDiscover(page) {
  const set = Discover.set;
  if (cur() !== page || set.loading || set.error) return;
  let added = addBands(set, 4);
  if (!added.length && !set.ended) {
    await askDiscover(set);
    if (cur() !== page || Discover.set !== set) return;
    added = addBands(set, 4);
  }
  const el = $("#mosaic");
  if (!el) return;
  el.insertAdjacentHTML("beforeend", added.map(bandHTML).join(""));
  mosaicEnd(page);
  pager.added(page, "#discSentinel", () => moreDiscover(page), true);
}
// The window's size changed: other squares and perhaps another number of columns, with the tile at the top staying there.
function fitMosaic(page) {
  const set = Discover.set, el = $("#mosaic");
  if (cur() !== page || !el || !set || !set.bands.length || !el.clientWidth) return;
  const fit = measureMosaic(el), close = (a, b) => Math.abs((a || 0) - (b || 0)) < 1;
  if (fit.cols === set.cols && close(fit.row, Discover.fit.row) && close(fit.side, Discover.fit.side)) return;
  const top = view.getBoundingClientRect().top;
  const first = [...el.querySelectorAll(".dt")].find((x) => x.getBoundingClientRect().bottom > top + 60);
  const n = first && view.scrollTop > 0 ? first.querySelector("[data-d]").dataset.d : null;
  if (fit.cols === set.cols) shapeMosaic(el, fit); else drawMosaic(page);
  const same = n && el.querySelector(`[data-d="${n}"]`);
  if (same) view.scrollTop += same.getBoundingClientRect().top - top - 8;
}

/* ---------- opening the page, and what its buttons do ---------- */

function openDiscover(route) {
  const set = Discover.set;
  if (!set || set.error || set.unavailable || Date.now() - set.at > DISC.keepMs) Discover.set = newDiscoverSet();
  S.stack = [{ kind: "discover" }];
  render();
  view.scrollTop = 0;
  navigated(cur(), route);
}
const tileOf = (a) => Discover.set && Discover.set.tiles[Number(a.dataset.d)];
function openTile(t) {
  switch (t.kind) {
    case "artist": case "musician": return openArtistByName(t.title);
    case "album": return openAlbumByName(t.title, t.artist);
    case "collab": case "track": return openAlbumByName(t.album, t.artist);
    case "work": return openWork(t.title, t.artists[0]);
    case "genre": return t.decade ? openNarrowed({ genre: t.title, decade: t.decade }) : openGenreByName(t.title);
    case "label": return openNarrowed({ label: t.title, ...(t.decade ? { decade: t.decade } : {}) });
    case "decade": return openNarrowed({ decade: t.decade });
  }
}
// A composition, on its composer's page. One Roon doesn't list among the first there leaves you on that page.
async function openWork(title, composer) {
  await openComposerByName(composer);
  const page = cur();
  if (page && page.kind === "list" && sameTitle(page.list.title, composer)) await walk([{ title, through: true }]);
}
const playTile = (t, mode, done) => playFavourites(t.kind === "album" ? { kind: "album", key: t.key, mode } : { kind: "tracks", keys: [t.key], mode }, done);

Object.assign(ACTIONS, {
  "disc-open": (a) => { const t = tileOf(a); if (t) openTile(t); },
  "disc-play": (a) => { const t = tileOf(a); if (t) playTile(t, "now", `Playing ${t.title}`); },
  "disc-more": (a) => {
    const t = tileOf(a);
    if (!t) return;
    if (t.kind === "album") return albumMenu(a, t);
    actionMenu(a, t.title, [
      { title: "Play Now", run: () => playTile(t, "now", `Playing ${t.title}`) },
      { title: "Add Next", run: () => playTile(t, "next", `Add Next: ${t.title}`) },
      { title: "Queue", run: () => playTile(t, "queue", `Queued ${t.title}`) },
      toPlaylistEntry({ key: t.key, title: t.title, artist: t.artists.join(", "), album: t.album }),
    ]);
  },
  // Another selection. The one showing stays until the new one is in.
  "discover-shuffle": async () => {
    const page = cur(), set = newDiscoverSet();
    if (!page || page.kind !== "discover" || Discover.shuffling) return;
    Discover.shuffling = true;
    setBusy(true);
    try { await askDiscover(set); } finally { Discover.shuffling = false; setBusy(false); }
    if (set.error && Discover.set && Discover.set.bands.length) return toast(set.error);
    Discover.set = set;
    if (cur() !== page) return;
    keepFocus(view, () => renderDiscover(page));
    view.scrollTop = 0;
    $("#announce").textContent = "Another selection";
  },
  "discover-retry": async () => {
    const page = cur(), set = Discover.set;
    if (!set.bands.length) { Discover.set = newDiscoverSet(); return renderDiscover(page); }
    set.error = null;
    $("#mosaicEnd").innerHTML = `<div class="spinner"></div>`;
    await moreDiscover(page);
  },
});
