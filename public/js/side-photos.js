"use strict";
/* ---------- the large photo or cover, in the wide screen layout ---------- */
// An artist's or album's page starts with Roon's own picture. After 10 seconds it changes to
// a mosaic of others, about the size and shape of Roon's, and back again; each mosaic is a
// new pick. The connector finds and measures them: for an artist, photos from the sources Now
// Playing's slideshow uses; for an album, scans of its editions (other covers, the back, discs,
// posters, some of the booklet).
// The 10 seconds count from when a picture appears. One that isn't ready by then comes as
// soon as it is, and still gets its full time.
// They're only looked up while the large picture is showing. Point at one in the mosaic
// (or tab to it) to see its credit, and click it to open where it came from; the mosaic
// stays while you do.
//   page.roonSrc: Roon's picture. page.photos: the others, undefined until asked, null
//   while on their way. page.mosaic: the next mosaic, being got ready.
const SidePhotos = {
  on: { artist: lsGet("roonweb.artistphotos") !== "off", album: lsGet("roonweb.albumpictures") !== "off" }, // the Settings page
  every: 10000,   // how long each shows
  after: { artist: 400, album: 1200 }, // pages only passed through don't ask (an album takes longer to look up)
  patience: 4000, // then a mosaic does without the photos still loading, if it has a few
  linger: 3000,   // how long a mosaic stays once you stop pointing at it, if its time is up
  most: 7,        // photos in a mosaic
  tries: 400,     // arrangements to choose from
  timer: null,
  heldAt: -1e9,
};
const sideKind = (page) => (!page || page.kind !== "list" ? null : page.isAlbum ? "album" : page.round ? "artist" : null);
const otherPictures = (page, kind) => (kind === "album"
  ? `/api/album-images?${new URLSearchParams({ title: pageTitle(page), artist: clean(page.list.subtitle), key: photoKeyOf(page) })}`
  : `/api/artist-images/largest?${new URLSearchParams({ name: pageTitle(page), key: photoKeyOf(page) })}`);
const photoKeyOf = (page) => page.list.image_key || (page.from && page.from.image_key) || "";
const sideCoverShows = () => { const el = view.querySelector(".side-cover"); return !!el && getComputedStyle(el).display !== "none"; };

async function rotatePhotos(page) {
  clearTimeout(SidePhotos.timer);
  const kind = sideKind(page);
  if (!kind || !External.on || !SidePhotos.on[kind] || cur() !== page || !sideCoverShows()) return;
  if (page.photos === null) return;
  if (!page.photos) {
    page.photos = null;
    let found;
    await new Promise((done) => setTimeout(done, SidePhotos.after[kind]));
    if (cur() === page) {
      try { found = (await api(otherPictures(page, kind))).photos; } catch { /* asked again next time */ }
    }
    page.photos = found && found.filter((p) => p.url);
    if (!found || cur() !== page) return;
  }
  if (!page.photos.length) return;
  if (!page.mosaic) page.mosaic = makeMosaic(page);
  const box = view.querySelector(".side-cover-box:not(.off)");
  await appeared(box);
  if (cur() === page && box.isConnected) turnAfter(page, box.shownAt + SidePhotos.every - performance.now());
}
function turnAfter(page, ms) {
  clearTimeout(SidePhotos.timer);
  SidePhotos.timer = setTimeout(() => nextPhoto(page), Math.max(0, ms));
}
// When the page's first picture is on the screen (box.shownAt: artist-album.js sets it as it loads)
const appeared = (box) => new Promise((done) => {
  const im = box.querySelector("img"), seen = () => { box.shownAt = box.shownAt || performance.now(); done(); };
  if (box.shownAt || im.complete) return seen();
  im.addEventListener("load", seen, { once: true });
  im.addEventListener("error", seen, { once: true });
});

async function nextPhoto(page) {
  clearTimeout(SidePhotos.timer);
  const stack = view.querySelector(".side-cover-stack");
  if (cur() !== page || !stack || !sideCoverShows()) return; // showing it again starts anew
  const now = () => performance.now();
  const roonNext = !!stack.querySelector(".side-cover-box:not(.off) .photo-mosaic");
  const held = () => { // (a click on the button isn't :focus-visible)
    if (document.hidden || stack.querySelector(":focus-visible") || (roonNext && stack.matches(":hover"))) SidePhotos.heldAt = now();
    return now() - SidePhotos.heldAt < SidePhotos.linger;
  };
  if (page.turning || held()) return turnAfter(page, 250);
  page.turning = true;
  try {
    const next = roonNext ? page.roonPhoto : await (page.mosaic || (page.mosaic = makeMosaic(page)));
    if (!next) { page.mosaic = null; return; } // no others that load: Roon's stays
    if (cur() !== page || !stack.isConnected) return; // the mosaic keeps for next time
    if (held()) return turnAfter(page, 250);
    if (roonNext) showPhoto(stack, next, next.naturalWidth / next.naturalHeight);
    else {
      showPhoto(stack, mosaicElement(next), next.shape);
      page.mosaic = makeMosaic(page); // the next one, ready in time
    }
    turnAfter(page, SidePhotos.every);
  } finally { page.turning = false; }
}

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
  setTimeout(() => done(null), 20000);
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
function arrangePhotos(photos, want) {
  if (photos.length === 1) { const shape = photos[0].width / photos[0].height; return { shape, tiles: placePhotos({ photo: photos[0], shape }) }; }
  let best = null;
  for (let i = 0; i < SidePhotos.tries; i++) {
    const most = Math.min(SidePhotos.most, photos.length), count = 2 + Math.floor(Math.random() * (most - 1));
    const node = randomArrangement(inRandomOrder(photos).slice(0, count)), tiles = placePhotos(node);
    const short = Math.min(1, node.shape); // the whole is node.shape wide and 1 high
    const narrowest = Math.min(...tiles.map((t) => Math.min(t.w * node.shape, t.h))) / short;
    const biggest = Math.max(...tiles.map((t) => t.w * t.h));
    const cost = 6 * Math.abs(Math.log(node.shape / want)) + 8 * Math.max(0, 0.28 - narrowest) + 2 * Math.max(0, biggest - 0.55) - 0.12 * count;
    if (!best || cost < best.cost) best = { cost, tiles, natural: node.shape };
  }
  const near = between(want / FRAME_GIVES, best.natural, want * FRAME_GIVES);
  return { tiles: best.tiles, shape: between(best.natural * (1 - MOST_TRIMMED), near, best.natural / (1 - MOST_TRIMMED)) };
}

// Loads some of the page's photos and arranges them. It doesn't wait long for slow ones: they're
// there for a later mosaic. One that won't load is left out from then on.
async function makeMosaic(page) {
  page.roonPhoto = page.roonPhoto || await loadPhoto(page.roonSrc);
  const roon = page.roonPhoto;
  if (!roon) return null; // nothing to take turns with
  while (page.photos.length) {
    const some = inRandomOrder(page.photos).slice(0, SidePhotos.most + 1);
    await enoughLoaded(some);
    page.photos = page.photos.filter((p) => !p.dead);
    const ready = some.filter((p) => p.im);
    if (ready.length && ready.length >= Math.min(2, page.photos.length)) return arrangePhotos(ready, roon.naturalWidth / roon.naturalHeight || 1);
  }
  return null;
}
const loadOther = (p) => p.loading || (p.loading = loadPhoto(p.url).then((im) => {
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

function mosaicElement({ tiles }) {
  const all = document.createElement("span");
  all.className = `photo-mosaic${tiles.length === 1 ? " one" : ""}`;
  const pct = (n) => `${(n * 100).toFixed(3)}%`;
  for (const { photo, x, y, w, h } of tiles) {
    const a = document.createElement("a");
    Object.assign(a.style, { left: pct(x), top: pct(y), width: pct(w), height: pct(h) });
    const credit = [photo.credit, photo.im.naturalWidth && `${photo.im.naturalWidth}×${photo.im.naturalHeight}`].filter(Boolean).join(" · ");
    a.title = credit;
    if (/^https:\/\//.test(photo.page || "")) { a.href = photo.page; a.target = "_blank"; a.rel = "noopener noreferrer"; a.setAttribute("aria-label", `${credit}: open the original`); }
    a.append(photo.im);
    if (photo.credit) a.insertAdjacentHTML("beforeend", `<span class="side-credit"><span>${esc(photo.credit)}</span>${a.href ? icon("external") : ""}</span>`);
    all.append(a);
  }
  return all;
}

// A wider window can bring the large photo on
matchMedia("(min-aspect-ratio: 4/3) and (min-width: 1200px)").addEventListener("change", () => rotatePhotos(cur()));
