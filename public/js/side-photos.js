"use strict";
/* ---------- the large photo or cover, in the wide screen layout ---------- */
// An artist's or album's page starts with Roon's own picture. After 10 seconds it changes to
// a mosaic of others, about the size and shape of Roon's, and back again; each mosaic is a
// new pick. The connector finds and measures them: for an artist, photos from the sources Now
// Playing's slideshow uses; for an album, scans of its editions (other covers, the back, discs,
// posters, some of the booklet), and for one by several artists (a compilation) photos of each of them too.
// The 10 seconds count from when a picture appears. One that isn't ready by then comes as
// soon as it is, and still gets its full time.
// Where Roon's picture alone would leave much of the height empty (a narrow side, or a wide photo:
// under 2/3 of it), the mosaics have Roon's picture among the others and fill the space. One comes at
// once if the connector knows of others already; else Roon's shows by itself meanwhile, as above.
// They're only looked up while the large picture is showing. Point at one in the mosaic
// (or tab to it) to see its credit, and click it to open where it came from; the mosaic
// stays while you do.
//   page.roonSrc: Roon's picture. page.photos: the others, undefined until asked, null
//   while on their way. page.mosaic: the next mosaic, being got ready. page.showing: the mosaic on
//   the screen. page.quick: its others are at hand.
const SidePhotos = {
  on: { artist: lsGet("roonweb.artistphotos") !== "off", album: lsGet("roonweb.albumpictures") !== "off" }, // the Settings page
  every: 10000,   // how long each shows
  after: { artist: 400, album: 1200 }, // pages only passed through don't ask (an album takes longer to look up)
  patience: 4000, // then a mosaic does without the photos still loading, if it has a few
  linger: 3000,   // how long a mosaic stays once you stop pointing at it, if its time is up
  most: 7,        // photos in a mosaic
  enough: 2 / 3,  // of the height: less than this and Roon's picture gets company
  smallest: 130,  // pixels: no picture in a mosaic much narrower or lower
  tries: 400,     // arrangements to choose from
  several: 3,     // artists on an album's tracks: from here on it gets their photos too
  coverEvery: 5,  // such an album's own cover, once it has more photos than fit a mosaic: every so many pictures
  each: 2,        // photos of each from outside, besides Roon's own
  timer: null,
  heldAt: -1e9,
};
const sideKind = (page) => (!page || page.kind !== "list" ? null : page.isAlbum ? "album" : page.round ? "artist" : null);
const otherPictures = (page, kind) => (kind === "album"
  ? `/api/album-images?${new URLSearchParams({ title: pageTitle(page), artist: clean(page.list.subtitle), key: photoKeyOf(page) })}`
  : `/api/artist-images/largest?${new URLSearchParams({ name: pageTitle(page), key: photoKeyOf(page) })}`);
const photoKeyOf = (page) => page.list.image_key || (page.from && page.from.image_key) || "";
const sideCoverShows = () => { const el = view.querySelector(".side-cover"); return !!el && getComputedStyle(el).display !== "none"; };

// The room for the picture: its side's width, and the page's height less the gaps
function photoRoom() {
  const stack = view.querySelector(".side-cover-stack");
  return stack ? { w: stack.clientWidth, h: stack.clientHeight - 24 } : { w: 0, h: 0 };
}
const roonShape = () => { const box = view.querySelector(".page.can-split"); return parseFloat(box && box.style.getPropertyValue("--shape")) || 1; };
// Would Roon's picture alone leave much of the height empty?
function wantsCompany() {
  const { w, h } = photoRoom();
  return w > 0 && h > 0 && w / roonShape() < h * SidePhotos.enough;
}
const mayTurn = (page) => { const kind = sideKind(page); return !!kind && External.on && SidePhotos.on[kind] && cur() === page && sideCoverShows(); };

async function rotatePhotos(page) {
  clearTimeout(SidePhotos.timer);
  const kind = sideKind(page);
  if (!mayTurn(page)) return;
  if (!view.querySelector(".side-cover-box:not(.off) .photo-mosaic")) page.showing = null; // (drawn anew)
  if (kind === "album") findTheirPhotos(page); // they join the others as they're found
  if (page.photos === null) return;
  if (page.photos) page.quick = true;
  else {
    page.photos = null;
    let found;
    const ask = async (extra) => { try { found = (await api(otherPictures(page, kind) + extra)).photos; } catch { /* asked again next time */ } };
    if (photoRoom().w > 0) { // once the picture's shape is known
      await Promise.race([appeared(view.querySelector(".side-cover-box:not(.off)")), new Promise((done) => setTimeout(done, 3000))]);
      if (mayTurn(page) && wantsCompany()) await ask("&known=1");
    }
    if (found) page.quick = true;
    else {
      await new Promise((done) => setTimeout(done, SidePhotos.after[kind]));
      if (cur() === page) await ask("");
    }
    page.photos = found ? [...found.filter((p) => p.url), ...(page.photos || [])] : page.photos || undefined; // (its artists' may be there already)
    if (!page.photos || cur() !== page) return;
  }
  if (!page.photos.length) return;
  if (!page.mosaic) page.mosaic = makeMosaic(page);
  const box = view.querySelector(".side-cover-box:not(.off)");
  await appeared(box);
  if (cur() === page && box.isConnected) turnAfter(page, page.quick && wantsCompany() && !page.showing ? 0 : box.shownAt + SidePhotos.every - performance.now());
}
/* ---------- photos of everyone on an album by several artists ---------- */

// Who's on the album: the artists of its tracks, those on most of them first
function artistsOnAlbum(page) {
  const count = new Map(), names = new Map();
  const add = (text) => splitArtists(text || "").forEach((n) => {
    const k = n.toLowerCase();
    if (!isVarious(n)) { names.set(k, names.get(k) || n); count.set(k, (count.get(k) || 0) + 1); }
  });
  page.items.forEach((it) => { if (TRACK_NUM.test(clean(it.title))) add(it.subtitle); });
  ((page.deep && page.deep.tracks) || []).forEach((t) => add(t.artist)); // also those of rows not loaded yet
  if (names.size < SidePhotos.several && !isVarious(page.list.subtitle || "")) return [];
  return [...names.keys()].sort((a, b) => count.get(b) - count.get(a)).map((k) => names.get(k));
}
// Why one of them is there, for the photo's caption: the tracks whose credits name them. Roon's credits can
// include who wrote a song, and don't say who did what. The page's rows can be the first of many, and Deep
// Roon's list can be missing: whichever knows more tracks of theirs.
function whyOnAlbum(page, name) {
  const theirs = (rows) => rows.filter((r) => splitArtists(r.by || "").some((n) => n.toLowerCase() === name.toLowerCase())).map((r) => r.title);
  const shown = theirs(page.items.map((it) => ({ by: it.subtitle, at: TRACK_NUM.exec(clean(it.title)) })).filter((r) => r.at).map((r) => ({ by: r.by, title: r.at[2] })));
  const all = theirs(((page.deep && page.deep.tracks) || []).map((t) => ({ by: t.artist, title: t.title }))), titles = all.length > shown.length ? all : shown;
  if (!titles.length) return name;
  return `${name} · credited on ${titles.length > 2 ? `${titles.length} tracks` : titles.map((t) => `“${clean(t)}”`).join(" and ")}`;
}
// Roon's own photo of each first (a few artists at a time), then more from outside, an artist at a time.
// Only while the page is open with its large picture showing: it goes on where it was on coming back.
async function findTheirPhotos(page) {
  if (page.finding || !artistsOnAlbum(page).length) return;
  page.finding = true;
  const asked = page.askedOf = page.askedOf || new Set(), more = page.moreOf = page.moreOf || [];
  const join = (photos) => {
    if (!photos.length) return;
    const few = (page.photos || []).filter((p) => p.artist).length < SidePhotos.most;
    page.photos = [...(page.photos || []), ...photos];
    if (few) page.mosaic = null; // the next one was got ready without them
    if (cur() === page && !page.mosaic) rotatePhotos(page);
  };
  try {
    await new Promise((done) => setTimeout(done, SidePhotos.after.album));
    while (mayTurn(page)) {
      const names = artistsOnAlbum(page).filter((n) => !asked.has(n)).slice(0, 6);
      if (names.length) {
        names.forEach((n) => asked.add(n));
        let rows = names.map((name) => ({ name }));
        try { rows = (await api(`/api/deep/artist-photos?${new URLSearchParams(names.map((n) => ["name", n]))}`)).artists; } catch { /* from outside, then */ }
        more.push(...rows.filter((r) => r.found !== false)); // a name Roon doesn't know may be a part of one
        join(rows.filter((r) => r.image_src).map((r) => ({ url: thumb(r.image_src, 1280), artist: r.name, credit: "", roon: true })));
      } else if (more.length) {
        const { name, image_src } = more.shift();
        let found = [];
        try { found = (await api(`/api/artist-images/largest?${new URLSearchParams({ name, key: (image_src || "").split("/").pop() })}`)).photos || []; } catch { /* without */ }
        join(found.filter((p) => p.url).slice(0, SidePhotos.each).map((p) => ({ ...p, artist: name })));
      } else break;
    }
  } finally { page.finding = false; }
}
// Is it the turn of Roon's picture? (page.since: mosaics without it since it was last seen.) Every
// other time, but less often on an album by several artists with plenty of photos.
const roonsTurn = (page) => !(page.photos.length > SidePhotos.most && page.photos.some((p) => p.artist)) || (page.since || 0) >= SidePhotos.coverEvery - 1;
// Which photos to pick from: any, in random order; with an album's artists among them, whoever has been
// seen least comes first, so that everyone gets a turn (the album's own pictures count as one of them),
// and second photos of anyone only after a first of all.
function pickPhotos(photos) {
  const mixed = inRandomOrder(photos);
  if (!photos.some((p) => p.artist)) return mixed;
  const seen = new Map(), had = new Map();
  photos.forEach((p) => seen.set(p.artist, (seen.get(p.artist) || 0) + (p.seen || 0)));
  return mixed.sort((a, b) => (a.seen || 0) - (b.seen || 0)).map((photo) => {
    const nth = had.get(photo.artist) || 0;
    had.set(photo.artist, nth + 1);
    return { photo, nth, seen: seen.get(photo.artist) };
  }).sort((a, b) => a.nth - b.nth || a.seen - b.seen).map((x) => x.photo);
}

function turnAfter(page, ms, now) {
  clearTimeout(SidePhotos.timer);
  SidePhotos.timer = setTimeout(() => nextPhoto(page, now), Math.max(0, ms));
}
// Does a mosaic made for one room still suit? (about the same shape, and with Roon's picture or without)
const suits = (mosaic) => {
  const { w, h } = photoRoom();
  return mosaic.company === wantsCompany() && (!(w > 0 && h > 0) || Math.abs(Math.log(mosaic.want / (w / h))) < 0.08);
};
// The room changed (the bar was dragged, the window, menu or queue): a picture that no longer suits it changes at once.
let refitTimer = null;
window.addEventListener("resize", () => { clearTimeout(refitTimer); refitTimer = setTimeout(refitPhotos, 200); });
function refitPhotos() {
  const page = cur();
  if (!mayTurn(page) || page.photos === null) return;
  if (!page.photos) { rotatePhotos(page); return; }
  if (!page.photos.length) return;
  if (page.showing ? (page.showing.company || wantsCompany()) && !suits(page.showing) : wantsCompany()) nextPhoto(page, true);
}
// When the page's first picture is on the screen (box.shownAt: artist-album.js sets it as it loads)
const appeared = (box) => new Promise((done) => {
  const im = box.querySelector("img"), seen = () => { box.shownAt = box.shownAt || performance.now(); done(); };
  if (box.shownAt || im.complete) return seen();
  im.addEventListener("load", seen, { once: true });
  im.addEventListener("error", seen, { once: true });
});

// now: also while it's being pointed at
async function nextPhoto(page, now = false) {
  clearTimeout(SidePhotos.timer);
  const stack = view.querySelector(".side-cover-stack");
  if (cur() !== page || !stack || !sideCoverShows()) return; // showing it again starts anew
  const tiled = !!stack.querySelector(".side-cover-box:not(.off) .photo-mosaic"), company = wantsCompany();
  const roonNext = tiled && !company && roonsTurn(page); // (it's in the mosaics otherwise)
  const held = () => { // (a click on the button isn't :focus-visible)
    if (document.hidden || stack.querySelector(":focus-visible") || (tiled && stack.matches(":hover"))) SidePhotos.heldAt = performance.now();
    return performance.now() - SidePhotos.heldAt < SidePhotos.linger;
  };
  if (page.turning || (!now && held())) return turnAfter(page, 250, now);
  page.turning = true;
  let shown = false;
  try {
    let next = roonNext ? page.roonPhoto : await (page.mosaic || (page.mosaic = makeMosaic(page)));
    if (next && !roonNext && !suits(next)) next = await (page.mosaic = makeMosaic(page)); // the room changed since
    if (!next) { page.mosaic = null; return; } // no others that load: Roon's stays
    if (cur() !== page || !stack.isConnected) return; // the mosaic keeps for next time
    if (!now && held()) return turnAfter(page, 250);
    if (roonNext) { page.showing = null; page.since = 0; showPhoto(stack, next, next.naturalWidth / next.naturalHeight); }
    else if (company && page.showing && suits(page.showing) && samePhotos(next, page.showing)) page.mosaic = makeMosaic(page); // there are no others: no point in shuffling them
    else {
      const all = mosaicElement(next, page);
      await drawn(all);
      if (cur() !== page || !stack.isConnected) return;
      page.showing = next;
      page.since = next.tiles.some((t) => t.photo === page.roonTile) ? 0 : (page.since || 0) + 1;
      next.tiles.forEach((t) => { t.photo.seen = (t.photo.seen || 0) + 1; });
      showPhoto(stack, all, next.shape);
      page.mosaic = makeMosaic(page); // the next one, ready in time
    }
    turnAfter(page, SidePhotos.every);
    shown = true;
  } finally { page.turning = false; }
  if (shown) refitPhotos(); // the room may have changed meanwhile
}

const samePhotos = (a, b) => a.tiles.length === b.tiles.length && a.tiles.every((t) => b.tiles.some((u) => u.photo === t.photo));
// Copies of loaded pictures are ready almost at once; this makes sure of it, so that none fades in empty.
const drawn = (el) => Promise.race([new Promise((done) => setTimeout(done, 1000)),
  Promise.all([...el.querySelectorAll("img")].map((im) => im.decode && im.decode().catch(() => {})))]);

// The new one fades in over the old one.
function showPhoto(stack, content, shape) {
  const box = document.createElement("span");
  box.className = "side-cover-box off";
  if (shape) box.style.setProperty("--ar", shape.toFixed(4));
  box.innerHTML = sideCoverBtnHTML(sideKind(cur()));
  box.prepend(content);
  const old = [...stack.querySelectorAll(".side-cover-box")];
  stack.append(box);
  box.getBoundingClientRect(); // so that it fades in
  box.classList.remove("off");
  box.shownAt = performance.now();
  old.forEach((e) => e.classList.add("off"));
  setTimeout(() => old.forEach((e) => e.remove()), 1500); // after the fade (app.css)
}

// A loaded picture, or null if it can't be had (or takes very long)
const loadPhoto = (src) => new Promise((done) => {
  const im = new Image();
  im.alt = "";
  im.onload = () => Promise.resolve(im.decode && im.decode()).then(() => done(im), () => done(im));
  im.onerror = () => done(null);
  setTimeout(() => { done(null); if (!im.complete) im.removeAttribute("src"); }, 20000);
  im.src = src;
});

/* ---------- the mosaic ---------- */

// An arrangement: a picture (its shape, width / height), or two arrangements side by side
// or one above the other. Its shape follows from its pictures', so none needs cropping.
function randomArrangement(photos) {
  if (photos.length === 1) return { photo: photos[0], shape: photos[0].width / photos[0].height };
  const cut = 1 + Math.floor(Math.random() * (photos.length - 1));
  const a = randomArrangement(photos.slice(0, cut)), b = randomArrangement(photos.slice(cut));
  const beside = Math.random() < 0.5;
  return { a, b, beside, shape: beside ? a.shape + b.shape : 1 / (1 / a.shape + 1 / b.shape) };
}
// Where each picture goes, as parts (0 to 1) of the whole
function placePhotos(node, x = 0, y = 0, w = 1, h = 1) {
  if (node.photo) return [{ photo: node.photo, x, y, w, h }];
  const { a, b } = node, part = node.beside ? a.shape / node.shape : node.shape / a.shape;
  return node.beside ? [...placePhotos(a, x, y, w * part, h), ...placePhotos(b, x + w * part, y, w * (1 - part), h)]
    : [...placePhotos(a, x, y, w, h * part), ...placePhotos(b, x, y + h * part, w, h * (1 - part))];
}
const inRandomOrder = (list) => list.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

// The best of many random arrangements of some of the photos: closest to the shape wanted,
// without slivers or one photo taking over, and rather more photos than fewer.
// A small difference in shape is made up by the frame, then a little by trimming the photos;
// two or three photos that don't go together any better get a frame of another shape.
const FRAME_GIVES = 1.12, MOST_TRIMMED = 0.15;
const between = (low, n, high) => Math.max(low, Math.min(n, high));
// must: a picture that's always in it, and not among the smallest. fill: it's to fill the room, whatever its shape. least: how narrow one may be, as a part of the whole's shorter side.
function arrangePhotos(photos, want, { must = null, fill = !!must, least = 0.28 } = {}) {
  if (photos.length === 1) { const shape = photos[0].width / photos[0].height; return { shape, tiles: placePhotos({ photo: photos[0], shape }) }; }
  let best = null;
  for (let i = 0; i < SidePhotos.tries; i++) {
    const most = Math.min(SidePhotos.most, photos.length), count = 2 + Math.floor(Math.random() * (most - 1));
    const some = inRandomOrder(photos).filter((p) => p !== must).slice(0, must ? count - 1 : count);
    const node = randomArrangement(must ? inRandomOrder([must, ...some]) : some), tiles = placePhotos(node);
    const short = Math.min(1, node.shape); // the whole is node.shape wide and 1 high
    const narrowest = Math.min(...tiles.map((t) => Math.min(t.w * node.shape, t.h))) / short;
    const biggest = Math.max(...tiles.map((t) => t.w * t.h));
    const cost = 6 * Math.abs(Math.log(node.shape / want)) + 8 * Math.max(0, least - narrowest) + (must ? 3 * Math.max(0, 1.2 / count - tiles.filter((t) => t.photo === must).reduce((n, t) => n + t.w * t.h, 0)) : 0) + 2 * Math.max(0, biggest - 0.55) - 0.12 * count;
    if (!best || cost < best.cost) best = { cost, tiles, natural: node.shape };
  }
  const gives = fill ? 1 : FRAME_GIVES;
  const near = between(want / gives, best.natural, want * gives);
  return { tiles: best.tiles, shape: between(best.natural * (1 - MOST_TRIMMED), near, best.natural / (1 - MOST_TRIMMED)) };
}

// Loads some of the page's photos and arranges them. It doesn't wait long for slow ones: they're
// there for a later mosaic. One that won't load is left out from then on.
async function makeMosaic(page) {
  page.roonPhoto = page.roonPhoto || await loadPhoto(page.roonSrc);
  const roon = page.roonPhoto;
  if (!roon) return null; // nothing to take turns with
  while (page.photos.length) {
    const some = pickPhotos(page.photos).slice(0, SidePhotos.most + 1);
    await enoughLoaded(some);
    page.photos = page.photos.filter((p) => !p.dead);
    const ready = some.filter((p) => p.im);
    if (!ready.length || ready.length < Math.min(2, page.photos.length)) continue;
    const { w, h } = photoRoom(), company = wantsCompany(), shape = roon.naturalWidth / roon.naturalHeight || 1;
    const want = w > 0 && h > 0 ? w / h : shape;
    page.roonTile = page.roonTile || { im: roon, width: roon.naturalWidth, height: roon.naturalHeight, credit: "", page: null };
    const must = roonsTurn(page) ? page.roonTile : null;
    return { ...(company ? arrangePhotos(must ? [must, ...ready] : ready, want, { must, fill: true, least: between(0.28, SidePhotos.smallest / Math.min(w, h), 0.6) })
      : arrangePhotos(ready, want)), want, company };
  }
  return null;
}
// Two at a time: the connector may still have to fetch them from outside, and the browser has only six
// connections for these, the page's covers and what's clicked. Those for the page on the screen go first.
const photoLine = { now: 0, most: 2, waiting: [] };
function nextInLine() {
  while (photoLine.now < photoLine.most && photoLine.waiting.length) {
    const here = photoLine.waiting.findIndex((x) => x.page === cur()), [{ src, done }] = photoLine.waiting.splice(Math.max(0, here), 1);
    photoLine.now++;
    loadPhoto(src).then((im) => { photoLine.now--; done(im); nextInLine(); });
  }
}
const loadInLine = (src) => new Promise((done) => { photoLine.waiting.push({ src, done, page: cur() }); nextInLine(); });
const loadOther = (p) => p.loading || (p.loading = loadInLine(p.url).then((im) => {
  if (!im) { p.dead = true; return; }
  p.im = im;
  if (!(p.width && p.height)) { p.width = im.naturalWidth; p.height = im.naturalHeight; } // the connector couldn't measure it
}));
const enoughLoaded = (photos) => new Promise((done) => {
  let late = false;
  const check = () => { if (late && photos.filter((p) => p.im).length >= 3) done(); };
  Promise.all(photos.map((p) => loadOther(p).then(check))).then(done);
  setTimeout(() => { late = true; check(); }, SidePhotos.patience);
});

function mosaicElement({ tiles }, page) {
  const all = document.createElement("span");
  all.className = `photo-mosaic${tiles.length === 1 ? " one" : ""}`;
  const pct = (n) => `${(n * 100).toFixed(3)}%`;
  for (const { photo, x, y, w, h } of tiles) {
    const a = document.createElement(photo.roon ? "button" : "a");
    Object.assign(a.style, { left: pct(x), top: pct(y), width: pct(w), height: pct(h) });
    const why = photo.artist ? whyOnAlbum(page, photo.artist) : "";
    const credit = [why, photo.credit, photo.im.naturalWidth && `${photo.im.naturalWidth}×${photo.im.naturalHeight}`].filter(Boolean).join(" · ");
    a.title = credit;
    if (photo.roon) { a.dataset.action = "open-artist"; a.dataset.name = photo.artist; a.title = `${why}\nGo to ${photo.artist}`; } // Roon's photo of one of an album's artists
    if (/^https:\/\//.test(photo.page || "")) { a.href = photo.page; a.target = "_blank"; a.rel = "noopener noreferrer"; a.setAttribute("aria-label", `${credit}: open the original`); }
    a.append(photo.im.cloneNode()); // a copy: the mosaic before may still be fading out with it
    if (why || photo.credit) a.insertAdjacentHTML("beforeend", `<span class="side-credit"><span>${[why, photo.credit].filter(Boolean).map(esc).join("<br>")}</span>${a.href ? icon("external") : ""}</span>`);
    all.append(a);
  }
  return all;
}

// A wider window can bring the large photo on
matchMedia("(min-aspect-ratio: 4/3) and (min-width: 1200px)").addEventListener("change", () => rotatePhotos(cur()));
