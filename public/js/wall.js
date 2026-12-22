"use strict";
// Roon Web: the image wall: Albums, Artists and Composers as a mosaic of pictures.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* Each of these pages shows either covers with their names (library.js, lists.js) or an image wall,
   as chosen with the button beside its title or in Settings; remembered per page. A wall has the same
   list in the same order, left to right and down, as pictures of different sizes; one opens what it
   shows, as its cover does, and says what that is when you point at it. What has no picture isn't on it (a line at the end says how many).
   In a list sorted by a name, a tile with the letter comes before the first picture of each letter; in albums sorted by year, one with
   the year. (Below, `letter` is what such a tile says, whichever it is.)
   Scrolling across (sideways.js), it's the same wall turned a quarter: its blocks are laid out as usual, as
   many squares across as fit the strip's height, and drawn with rows and columns swapped, so they stand side
   by side and each is read from the top down. */
const WALL = {
  square: 150, share: .052,  // how wide a square is, about: this, or on a very wide page this share of it
  phone: 108, narrow: 600,   // …and on a page narrower than `narrow`
  largest: 320,              // a short list has larger pictures, up to this much per square
  mix: 1.8,                  // squares per picture, about
  tries: 16,                 // arrangements of a block to choose the best from
  letters: 60,               // …and how many to try for one where no letter falls on a larger place
  swap: 12,                  // a wall of this many blocks has the far-off ones taken out of the page (windowing.js)
};
// Albums, Artists and Composers have a third layout, the listening mosaic (listening-mosaic.js): saved as
// "plays" in place of "on" or "off". was: the layout before it, to go back to (for as long as the page is open).
const PLAYS_MOSAIC = new Set(["albums", "artists", "composers"]);
const Wall = {
  on: Object.fromEntries([...FULL_WIDTH].map((id) => [id, lsGet(`roonweb.wall.${id}`) === "on"])),
  plays: Object.fromEntries([...PLAYS_MOSAIC].map((id) => [id, lsGet(`roonweb.wall.${id}`) === "plays"])),
  was: {},
  sizes: null, // watches its width
};
// The page's name if it's one that can be a wall. The albums or artists of one genre, or decade, are like the whole list.
const wallId = (page) => {
  const id = !page ? null : page.kind === "favs" ? page.favKind : page.kind === "list" && S.stack[0] === page && page.nav && page.nav.id;
  return FULL_WIDTH.has(id) ? id : null;
};
const isWall = (page) => !!Wall.on[wallId(page)];
// "off" (covers or photos, and names), "on" (the image wall) or "plays" (the listening mosaic)
const layoutOf = (id) => (Wall.plays[id] ? "plays" : onOff(Wall.on[id]));
function setLayout(id, v) {
  Wall.on[id] = v === "on";
  if (PLAYS_MOSAIC.has(id)) Wall.plays[id] = v === "plays";
  lsSet(`roonweb.wall.${id}`, PLAYS_MOSAIC.has(id) && v === "plays" ? "plays" : onOff(v === "on"));
}
function setWall(id, on) { setLayout(id, onOff(on)); }

function wallToggleHTML(id) {
  const on = !!Wall.on[id], label = on ? "Image wall; show the names again" : "Show as an image wall";
  return `<button class="fav-toggle wall-toggle${on ? " on" : ""}" data-action="wall-toggle" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("wall")}</button>`;
}
// The other way to show the same list, at the same place in it.
ACTIONS["wall-toggle"] = () => {
  const page = cur(), id = wallId(page);
  if (!id) return;
  keepPlace(page, barHeight());
  setWall(id, !Wall.on[id]);
  Library.frame = null; // the title row too, for its button
  render();
  returnToPlace(page);
  const btn = view.querySelector(".wall-toggle");
  if (btn) btn.focus({ preventScroll: true });
};

/* ---------- the mosaic ----------
   The wall is a stack of blocks a few squares high and as wide as the page. A block is arranged as the
   Genres page is (genre-tiles.js): some larger pictures at random places, single squares around them, no
   holes; then the pictures go in, in the list's order. How many a block takes follows from its
   arrangement, so it always comes out even. More of the list adds blocks; the ones there stay as they are. */

// The squares across for a wall this wide. A short list (`few` pictures, all there are) that
// wouldn't fill a window this high has fewer, larger ones.
function wallColumns(width, height, gap, few) {
  const wanted = width < WALL.narrow ? WALL.phone : Math.max(WALL.square, width * WALL.share);
  const cols = Math.max(3, Math.round((width + gap) / (wanted + gap)));
  if (!few || !(height > 0)) return cols;
  const least = Math.max(3, Math.ceil((width + gap) / (WALL.largest + gap)));
  return Math.min(cols, Math.max(least, Math.round(Math.sqrt(few * WALL.mix * width / height))));
}
// Larger pictures that use up exactly `extra` squares more than one each, or null. Covers are square
// and stay whole, so theirs are 2 × 2 and 3 × 3; people can also be twice as wide or as high.
function wallSizes(extra, huge, people) {
  const left = extra - 8 * huge, large = Math.floor(left / (people ? 3.6 : 3)), long = left - 3 * large;
  if (left < 0 || (long && !people)) return null;
  return [...Array(huge).fill([3, 3]), ...Array(large).fill([2, 2]), ...Array(long).fill([2, 1])];
}
// A block of this many squares across: as many pictures as suit it. { rows, tiles }
function wallBlock(cols, people, random) {
  const rows = (cols < 6 ? 6 : 4) + Math.floor(random() * 3), squares = cols * rows;
  const huge = random() < (cols < 6 ? .2 : .65) ? 1 + (cols > 13) : 0;
  let n = Math.round(squares / WALL.mix);
  if (!people) n += (squares - n - 8 * huge) % 3; // what 2 × 2 covers can use up
  const tiles = arrangeTiles(n, cols, rows, random, { larger: () => wallSizes(squares - n, huge, people), tries: WALL.tries });
  return tiles ? { rows, tiles } : wallBlock(cols, people, random);
}
// The last block: exactly n pictures. Where that can't come out even, the last places stay empty.
function lastWallBlock(n, cols, people, random) {
  for (let empty = 0; ; empty++) {
    const all = n + empty, ideal = all * WALL.mix / cols;
    const rows = Array.from({ length: Math.ceil(ideal * 1.5) + 1 }, (_, i) => i + 1).filter((r) => r * cols >= all).sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal));
    for (const r of rows) {
      if (Math.abs(r - ideal) > Math.max(1, ideal * .4) && empty < cols) continue; // rather another empty place than all small or all large
      for (const huge of [0, 1, 2]) { // (two: the only way for some numbers on a phone, three squares across)
        const larger = wallSizes(r * cols - all, huge, people);
        const tiles = larger && larger.length <= all && arrangeTiles(all, cols, r, random, { larger: () => larger, tries: WALL.tries });
        if (tiles && tiles.slice(n).every((t) => t.r === r - 1 && t.w === 1)) return { rows: r, tiles: tiles.slice(0, n), empty };
      }
    }
  }
}
// Blocks for these places in the list, one after the other, with a tile for each of `letters` (Map:
// place -> letter) before the picture at its place. More to come (`more`): the last ones wait for it,
// so that there's always enough left for a good last block. `then`: the place after these, already on
// the wall, where a letter turns out to start: that one's tile is the last.
function wallBlocks(places, cols, people, seed, more, letters = new Map(), then = null) {
  const blocks = [], all = places.flatMap((place) => (letters.has(place) ? [{ place, letter: letters.get(place) }, { place }] : [{ place }]));
  if (then !== null) all.push({ place: then, letter: letters.get(then) });
  for (let from = 0; from < all.length;) {
    const random = seededRandom(seed + all[from].place * 7919), left = all.length - from;
    // Letters are small tiles, and rather not the last of a block, away from their first picture
    const amiss = (b) => b.tiles.reduce((n, t, i) => (all[from + i].letter ? n + t.w * t.h - 1 + (i === b.tiles.length - 1 && from + i < all.length - 1 ? .5 : 0) : n), 0);
    let block = null, worst = Infinity;
    for (let k = 0; k < WALL.letters && worst; k++) {
      let b = wallBlock(cols, people, random);
      if (left - b.tiles.length < cols * 2) {
        if (more) return blocks;
        b = lastWallBlock(left, cols, people, random);
      }
      if (amiss(b) < worst) { block = b; worst = amiss(b); }
    }
    block.tiles.forEach((t, i) => Object.assign(t, all[from + i]));
    from += block.tiles.length;
    blocks.push(block);
  }
  return blocks;
}

/* ---------- a page's wall ----------
   page.wall: { cols, side, gap, width, filter, first, next, blocks, letters, across }. width: the room across (a
   strip's height, when `across`). Places count from the start of the
   whole list: it can start further on (A–Z) and have earlier ones added later. first…next is what the
   blocks cover; letters, where each letter starts (place -> letter). Where it gets other rows (another order, a filter), library.js sets it to null. */

const wallPicture = (x) => x.image_src || x.image_key;
// What the page lists, in order: { x: the album, artist or Roon's item, i: its place in page.items }.
const wallEntries = (page) => (page.kind === "favs" ? page.items.map((x, i) => ({ x, i })) : sectionsOf(page).flatMap((s) => s.items).map(({ item, i }) => ({ x: item, i })));
const wallMore = (page) => (page.kind === "favs" ? moreBelow(page) : hasMore(page));

const wallWidth = (el) => el.getBoundingClientRect().width; // not rounded: thousands of rows down, that adds up
// How much room there is across the wall: the page's width, or the height of a strip scrolling across (without its scroll bar).
function wallAcross(el) {
  const strip = el.closest(".hstrip");
  return strip ? stripHeight(strip) : wallWidth(el);
}

/* The letters: worked out from the names around each row (sort-letters.js), as the A–Z button does. */
const LETTER_ROWS = 300; // how many rows before (or after) the new ones are read along, to tell
// How a list sorted by name, or by year, has letters or years. of(x): what a row is sorted by; ranks(rows, asc):
// which letter or year each is under, as a number, or null for a row that's out of place; sign(rank): what the
// tile says; doubt(rows, ranks, before, step): from which of the rows on it could change once more come in
// (rows.length: none), where `before` is the rank of what comes before them.
const byName = (of) => ({
  of: (x) => SortLetters.plain(of(x)), ranks: SortLetters.ranks, sign: (r) => SortLetters.LETTERS[r] || "…",
  doubt: (names, ranks, before, step) => {
    let run = names.length - 1; // where the rows with the last name start
    while (run && names[run - 1] === names[run]) run--;
    const prior = ranks.slice(0, run).filter((r) => r !== null).pop() ?? before;
    const could = new Set(SortLetters.WAYS.map((way) => SortLetters.rank(way(names[run]))).filter((r) => (r - prior) * step >= 0));
    return could.size > 1 ? run : names.length;
  },
});
const NO_YEAR = [-1, 1e5]; // albums without a year come before all others, or after them
const BY_YEAR = {
  of: (x) => (x.year >= 1000 ? x.year : null), sign: (r) => (NO_YEAR.includes(r) ? "No year" : String(r)), ranks: yearsInOrder,
  // A few without a year after others: the ones at the end of the list, or just out of place?
  doubt: (years, ranks, before, step) => {
    const last = ranks.filter((r) => r === NO_YEAR[step > 0 ? 1 : 0]).length;
    return last && last < 20 ? ranks.indexOf(NO_YEAR[step > 0 ? 1 : 0]) : years.length;
  },
};
// The years that make the longest run in order; null for the others. (An album sorted by another date than
// the year it shows, between its neighbours, doesn't get a tile for it.)
function yearsInOrder(years, asc) {
  const sign = asc ? 1 : -1, ends = []; // ends[n]: the lowest end of a run of n + 1
  years.forEach((year, row) => {
    const could = (year === null ? NO_YEAR : [year]).map((y) => y * sign).sort((a, b) => b - a); // highest first: one row isn't in a run twice
    for (const y of could) {
      let lo = 0, hi = ends.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ends[mid].y <= y) lo = mid + 1; else hi = mid; }
      ends[lo] = { y, row, from: ends[lo - 1] };
    }
  });
  const out = years.map(() => null);
  for (let run = ends[ends.length - 1]; run; run = run.from) out[run.row] = run.y * sign;
  return out;
}
// Composers are always by last name.
function wallSort(page) {
  if (page.kind === "list") return { ...byName((x) => x.title), asc: true };
  const { by, asc } = page.sort || {};
  if (page.favKind === "albums" && by === "released") return { ...BY_YEAR, asc };
  return (BY_NAME[page.favKind] || []).includes(by) ? { ...byName((x) => x[by]), asc } : null;
}
// Adds where letters (or years) start among the places from…to. Each once: where the list starts halfway
// a letter (the rows before it, loading as you scroll up), that one waits for its first rows. Returns where the letters are certain up to:
// when all that's loaded ends with a hundred albums by "The Lanterns", only the next artist shows whether
// those are under L or T.
function markLetters(page, entries, letters, from, to) {
  const sort = wallSort(page), start = page.start || 0, { jumped } = page;
  if (!sort || from >= to) return to;
  const first = Math.max(start, from - LETTER_ROWS), last = Math.min(start + entries.length, to + LETTER_ROWS);
  const rows = entries.slice(first - start, last - start).map(({ x }) => sort.of(x)), ranks = sort.ranks(rows, sort.asc);
  const step = sort.asc ? 1 : -1, used = new Set(letters.values());
  // The letter the rows before are under
  const before = !start ? -step * 1e9 : start === (jumped && jumped.place) ? SortLetters.LETTERS.indexOf(jumped.letter) - step : null;
  let now = before;
  ranks.forEach((r, i) => {
    const place = first + i;
    if (r === null || place >= to || (now !== null && (r - now) * step <= 0)) return;
    if (now !== null && place >= from && !used.has(sort.sign(r))) {
      if (!wallPicture(entries[place - start].x)) return; // the next one under it
      letters.set(place, sort.sign(r));
    }
    now = r;
  });
  return Math.max(from, Math.min(to, first + sort.doubt(rows, ranks, before ?? -step * 1e9, step)));
}

// Arrange what isn't yet, for the width the page has now. Returns the blocks added at the end, or null if it's all to be drawn again.
function layWall(page, el, entries) {
  const people = wallId(page) !== "albums", more = wallMore(page), start = page.start || 0, end = start + entries.length;
  const places = (from, to) => Array.from({ length: to - from }, (_, k) => from + k).filter((p) => wallPicture(entries[p - start].x));
  const strip = el.closest(".hstrip"), gap = parseFloat(getComputedStyle(el).rowGap) || 8, width = wallAcross(el) || 1200;
  let wall = page.wall, again = false;
  const same = wall && wall.filter === page.filter && wall.next <= end && wall.across === !!strip, letters = same ? wall.letters : new Map(); // (another width: the letters stay)
  // The ones after what's on the wall again: they were at the end, with nothing after them to go by
  const next = same ? wall.next : start, tail = same && wall.blocks.length ? wall.blocks[wall.blocks.length - 1].tiles.slice(-1)[0] : null;
  for (const place of [...letters.keys()]) if (place >= next && !(tail && tail.letter && tail.place === place)) letters.delete(place);
  let then = null;
  if (same && start < wall.first) { // …up to the first picture there: its letter wasn't known to start with it
    const top = places(wall.first, end)[0] ?? wall.first, had = letters.has(top);
    markLetters(page, entries, letters, start, top + 1);
    if (!had && letters.has(top)) then = top;
  }
  const certain = markLetters(page, entries, letters, next, end), upTo = more ? certain : end; // the rest waits for what comes next
  const cols = wallColumns(width, strip ? strip.clientWidth : roomBelow(el).height, gap, !more && !start ? places(start, end).length + letters.size : 0);
  const size = { width, gap, side: (width - (cols - 1) * gap) / cols };
  page.seed = page.seed || 1 + Math.floor(Math.random() * 1e9); // another arrangement each time the page is opened; the same one on the way back
  if (!same || wall.cols !== cols) {
    wall = page.wall = { cols, filter: page.filter, first: start, next: start, blocks: [], letters, across: !!strip };
    again = true;
  }
  Object.assign(wall, size);
  if (start < wall.first) { // the rows before a letter: blocks of their own, above the others
    const above = wallBlocks(places(start, wall.first), cols, people, page.seed, false, letters, then);
    if (above.some((b) => b.empty)) { page.wall = null; return layWall(page, el, entries); } // a hole halfway: all of it again
    wall.blocks.unshift(...above);
    wall.first = start;
    again = true;
  }
  // (A letter can be the last tile there, with its first picture still to come: not again)
  const todo = tail && tail.letter && wall.blocks.length ? new Map([...letters].filter(([place]) => place !== tail.place)) : letters;
  const added = wallBlocks(places(wall.next, upTo), cols, people, page.seed, more, todo);
  wall.blocks.push(...added);
  if (added.length) { const t = added[added.length - 1].tiles.slice(-1)[0]; wall.next = t.place + (t.letter ? 0 : 1); }
  if (!more) wall.next = end;
  return again ? null : added;
}

// Where a tile goes in its block: as laid out, or turned a quarter on a wall scrolling across.
const wallArea = (t, across) => (across ? `grid-area:${t.c + 1} / ${t.r + 1} / span ${t.w} / span ${t.h}` : `grid-area:${t.r + 1} / ${t.c + 1} / span ${t.h} / span ${t.w}`);
const wallLetterHTML = (t, across) => `<div class="wl${t.letter.length > 1 ? " year" : ""}" role="heading" aria-level="2" style="${wallArea(t, across)}"${t.letter === "#" ? ' aria-label="Numbers and symbols"' : t.letter === "…" ? ' aria-label="Other alphabets"' : ""}>${t.letter}</div>`;
/* ---------- pointing at a picture: it pops out ---------- */

// A picture pointed at, out of its mosaic whole: the image wall's (below) and the listening mosaic's
// (listening-mosaic.js). A little taller than its tile (POP_OUT.grow), unless that's more than POP_OUT.most
// of the frame's height (the mosaic, or the part of the page in sight); a tiny tile's no smaller than
// POP_OUT.least. In the picture's own shape (a: its width over its height), over the tile's middle and
// inside the frame. tile and frame: { x, y, w, h }, measured alike. { x, y, w, h, ox, oy } (ox, oy: the
// tile's middle in it, to grow from); null when that's no larger than the tile and the tile already shows
// all of the picture (nothing more to see; shown false: the tile shows something else, a track's colour).
const POP_OUT = { grow: 1.12, most: .4, least: 180, side: .9 };
function popOutBox(tile, frame, a = 1, shown = true) {
  let h = Math.min(Math.max(tile.h * POP_OUT.grow, POP_OUT.least), frame.h * POP_OUT.most), w = h * a;
  if (w > frame.w * POP_OUT.side) { w = frame.w * POP_OUT.side; h = w / a; }
  if (shown && h <= tile.h && w <= tile.w && Math.abs(tile.w / tile.h - a) < a * .03) return null;
  const cx = tile.x + tile.w / 2, cy = tile.y + tile.h / 2;
  const x = Math.max(frame.x + 4, Math.min(frame.x + frame.w - w - 4, cx - w / 2));
  const y = Math.max(frame.y + 4, Math.min(frame.y + frame.h - h - 4, cy - h / 2));
  return { x, y, w, h, ox: cx - x, oy: cy - y };
}
const picAspect = (im) => (im && im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : 0);
// The wall's, and the Genres page's tiles' (genre-tiles.js): one, kept on the page body, with the tile's name on it. Pointing with a mouse only (a touch
// opens the tile); gone when the pointer leaves the tile, or anything scrolls, or is pressed.
const WallPop = { el: null, tile: null, tiles: ".wall .wt, .gmosaic .wt, .genre-grid .tile" };
function showWallPop(tile) {
  const im = tile.querySelector("img"), a = picAspect(im);
  if (!a || !tile.isConnected) return hideWallPop();
  if (!WallPop.el) {
    WallPop.el = Object.assign(document.createElement("div"), { className: "wall-pop", hidden: true, innerHTML: `<img alt=""><span class="wp-name"></span>` });
    WallPop.el.setAttribute("aria-hidden", "true");
    document.body.append(WallPop.el);
  }
  const el = WallPop.el, v = view.getBoundingClientRect(), t = tile.getBoundingClientRect();
  const top = Math.max(0, v.top), frame = { x: v.left, y: top, w: v.width, h: Math.min(v.bottom, window.innerHeight) - top };
  const p = popOutBox({ x: t.left, y: t.top, w: t.width, h: t.height }, frame, a);
  if (!p) return hideWallPop();
  if (WallPop.tile !== tile) {
    WallPop.tile = tile;
    el.querySelector("img").src = im.currentSrc || im.src;
    const named = tile.querySelector(".wt-name"), genre = tile.querySelector(":scope > span");
    el.querySelector(".wp-name").innerHTML = named ? named.innerHTML : genre ? `<b>${esc(genre.textContent)}</b>` : "";
    el.style.animation = "none"; void el.offsetWidth; el.style.animation = ""; // (it pops again)
  }
  Object.assign(el.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px`, transformOrigin: `${p.ox}px ${p.oy}px` });
  el.hidden = false;
}
function hideWallPop() {
  WallPop.tile = null;
  if (WallPop.el) WallPop.el.hidden = true;
}
document.addEventListener("pointerover", (e) => {
  const tile = e.pointerType === "mouse" && e.target.closest && e.target.closest(WallPop.tiles);
  if (tile) showWallPop(tile);
});
document.addEventListener("pointerout", (e) => {
  const tile = e.target.closest && e.target.closest(WallPop.tiles);
  if (tile && !(e.relatedTarget && tile.contains(e.relatedTarget))) hideWallPop();
});
document.addEventListener("scroll", hideWallPop, { capture: true, passive: true }); // (the page's, or a strip's across)
document.addEventListener("pointerdown", hideWallPop, true);
document.addEventListener("keydown", hideWallPop, true);
window.addEventListener("hashchange", hideWallPop);

function wallTileHTML(page, t, { x, i }) {
  const id = wallId(page), album = id === "albums", name = clean(x.title || x.name), by = album ? clean(x.artist || x.subtitle || "") : "";
  const open = page.kind === "list" ? `data-i="${i}"${album ? "" : ' data-round="1"'}` : album ? `data-fav-open="${i}"` : `data-lib-artist="${i}"`;
  const src = (w) => (x.image_key ? img(x.image_key, w) : thumb(x.image_src, w));
  const across = Math.ceil((page.wall.side + page.wall.gap) * Math.max(t.w, t.h) * (album ? 1 : 1.35)); // a photo that isn't square covers more
  return `<button class="wt" ${open} style="${wallArea(t, page.wall.across)};--s:${Math.min(t.w, t.h)}" aria-label="${esc(by ? `${name} by ${by}` : name)}">`
    + `<img loading="lazy" decoding="async" data-optional alt="" src="${esc(src(400))}" srcset="${esc([256, 400, 640, 1280].map((w) => `${src(w)} ${w}w`).join(", "))}" sizes="${across}px">`
    + `<span class="wt-name"><b>${esc(name)}</b>${by ? `<span>${esc(by)}</span>` : ""}</span></button>`; // shown when you point at it
}
// (Its height is said outright, or its width across: what's further on keeps its place while a block isn't drawn.)
const wallBlockHTML = (page, entries, b) => `<div class="wblock" style="${page.wall.across ? "width" : "height"}:calc(${b.rows} * (var(--sq) + var(--g)) - var(--g))">${
  b.tiles.map((t) => (t.letter ? wallLetterHTML(t, page.wall.across) : wallTileHTML(page, t, entries[t.place - (page.start || 0)]))).join("")}</div>`;

const wallBoxHTML = `<div class="wall"></div><p class="wall-end" hidden></p>`;
// Into the wall's box on the page: all of it…
function drawWall(page) { fillWall(page, true); }
// …or what was loaded since, at the end.
function growWall(page) { fillWall(page, false); }
function fillWall(page, all) {
  const el = view.querySelector(".wall");
  if (!el) return;
  const entries = wallEntries(page), added = layWall(page, el, entries), redraw = all || !added;
  const html = (redraw ? page.wall.blocks : added).map((b) => wallBlockHTML(page, entries, b)).join("");
  if (redraw) {
    windowing.reset();
    el.style.setProperty("--n", page.wall.cols);
    const strip = el.closest(".hstrip");
    if (strip) strip.style.setProperty("--h", `${page.wall.width}px`); // what its squares were worked out for
    el.innerHTML = html;
    if (Wall.sizes) Wall.sizes.disconnect();
    Wall.sizes = new ResizeObserver(() => fitWall(page));
    Wall.sizes.observe(el.closest(".hstrip") || el); // across: the strip's height
  } else el.insertAdjacentHTML("beforeend", html);
  windowing.watch(el, WALL.swap);
  sayWithout(page, entries);
}
// At the end: how many have no picture, so aren't on the wall.
function sayWithout(page, entries) {
  const end = view.querySelector(".wall-end"), n = wallMore(page) ? 0 : entries.filter(({ x }) => !wallPicture(x)).length;
  const what = wallId(page).slice(0, -1);
  end.hidden = !n;
  end.textContent = n ? `${fmtNum(n)} ${what}${n === 1 ? "" : "s"} without a picture ${n === 1 ? "isn’t" : "aren’t"} on the wall.` : "";
}

/* ---------- where you are on it ----------
   Every row is as high as a square is wide, so places are worked out rather than measured. Across, a
   "row" is a column of squares, and the place is along the strip. */
function wallAlong() {
  const strip = view.querySelector(".hstrip"), box = strip || view, at = strip ? "left" : "top", pos = strip ? "scrollLeft" : "scrollTop";
  return { across: !!strip, get: () => box[pos], set: (v) => { box[pos] = v; }, start: view.querySelector(".wall").getBoundingClientRect()[at] - box.getBoundingClientRect()[at] + box[pos] };
}
// Each picture (not the letters) with the row it starts on, counted from the top of the wall; stops at the first that `is` the one.
function findOnWall(wall, is) {
  let row = 0;
  for (const b of wall.blocks) {
    const t = b.tiles.find((x) => !x.letter && is(x, row + x.r));
    if (t) return { t, row: row + t.r };
    row += b.rows;
  }
  return null;
}
// A–Z on Composers (library.js jumpInList): the letter's own tile to the top (or the start of the strip), or
// the next letter's when it has none. In a mosaic a later picture can sit a row above an earlier one, and the
// first composer under the letter may have no picture: the tile is where the letter starts on the wall.
// Without letter tiles: the first picture from place n on.
function wallToLetter(page, want, n) {
  const wall = page.wall;
  if (!wall) return;
  let row = 0, at = null;
  for (const b of wall.blocks) {
    const t = b.tiles.find((x) => x.letter && SortLetters.LETTERS.indexOf(x.letter) >= want);
    if (t) { at = row + t.r; break; }
    row += b.rows;
  }
  if (at === null) { const p = findOnWall(wall, (t) => t.place >= n); if (!p) return; at = p.row; }
  const along = wallAlong();
  along.set(along.start + at * (wall.side + wall.gap));
}
// The bar that stays at the top while you scroll: pictures behind it can't be seen.
const barHeight = () => { const bar = view.querySelector(".fsortbar"); return bar ? bar.offsetHeight : 0; };
// The first picture in view: its place in what's loaded, and how far it is from the top of the screen.
// `under`: rather the first that starts at least this far down.
function wallPlace(page, under) {
  const wall = page.wall, step = wall.side + wall.gap, along = wallAlong(), y = along.get() - along.start;
  if (along.across) under = 0;
  const at = findOnWall(wall, (t, row) => (under ? row * step >= y + under - 1 : (row + t.h) * step - wall.gap > y));
  return at && { n: at.t.place - (page.start || 0), top: at.row * step - y, cols: wall.cols };
}
function returnToWall(page, { n, top, cols }) {
  const wall = page.wall, step = wall.side + wall.gap, at = findOnWall(wall, (t) => t.place >= n + (page.start || 0));
  if (!at) return;
  const along = wallAlong();
  if (cols !== wall.cols) top = Math.max(top, (along.across ? 0 : barHeight()) - (at.t.h - .5) * step); // it may be smaller here: then not quite as far up, to stay in view
  along.set(along.start + at.row * step - top);
}
// Another width (or height, across): larger or smaller squares, or more or fewer of them, with the picture at the top staying there.
function fitWall(page) {
  const el = view.querySelector(".wall");
  if (cur() !== page || !el || !page.wall || !wallAcross(el) || wallAcross(el) === page.wall.width) return;
  const place = wallAlong().get() > 0 ? wallPlace(page) : null; // with the old sizes: where it was
  const added = layWall(page, el, wallEntries(page));
  if (!added || added.length) drawWall(page);
  if (place) returnToWall(page, place);
}
