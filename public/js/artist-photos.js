"use strict";
/* ---------- the artist's large photo, in the wide screen layout ---------- */
// It starts with Roon's own photo. Every 10 seconds it changes to a mosaic of photos
// from the sources Now Playing's slideshow uses (the connector finds and measures them),
// about the size and shape of Roon's, and back again; each mosaic is a new pick.
// Photos are only looked up while the large photo is showing. It waits while you point
// at it or tab to it: each photo in the mosaic then shows its credit, and a click opens
// where it came from.
//   page.roonSrc: Roon's photo. page.photos: the others, undefined until asked, null
//   while on their way. page.mosaic: the next mosaic, being got ready.
const SidePhotos = {
  on: lsGet("roonweb.artistphotos") !== "off", // the Settings page
  every: 10000,  // how long each shows
  after: 1000,   // pages only passed through don't ask
  most: 7,       // photos in a mosaic
  tries: 400,    // arrangements to choose from
  timer: null,
};
const photoKeyOf = (page) => page.list.image_key || (page.from && page.from.image_key) || "";
const sideCoverShows = () => { const el = view.querySelector(".side-cover"); return !!el && getComputedStyle(el).display !== "none"; };

async function rotatePhotos(page) {
  clearInterval(SidePhotos.timer);
  if (!SidePhotos.on || !page || page.kind !== "list" || !page.round || cur() !== page || !sideCoverShows()) return;
  if (page.photos === null) return;
  if (!page.photos) {
    page.photos = null;
    let found;
    await new Promise((done) => setTimeout(done, SidePhotos.after));
    if (cur() === page) {
      try { found = (await api(`/api/artist-images/largest?${new URLSearchParams({ name: pageTitle(page), key: photoKeyOf(page) })}`)).photos; } catch { /* asked again next time */ }
    }
    page.photos = found && found.filter((p) => p.url);
    if (!found || cur() !== page) return;
  }
  if (!page.photos.length) return;
  if (!page.mosaic) page.mosaic = makeMosaic(page);
  clearInterval(SidePhotos.timer);
  SidePhotos.timer = setInterval(() => nextPhoto(page), SidePhotos.every);
}

async function nextPhoto(page) {
  const stack = view.querySelector(".side-cover-stack");
  if (cur() !== page || !stack) return clearInterval(SidePhotos.timer);
  const held = () => document.hidden || !sideCoverShows() || stack.matches(":hover") || !!stack.querySelector(":focus-visible"); // (a click on the button isn't :focus-visible)
  if (page.turning || held()) return;
  page.turning = true;
  try {
    const roonNext = !!stack.querySelector(".side-cover-box:not(.off) .photo-mosaic");
    const next = roonNext ? await loadPhoto(page.roonSrc) : await (page.mosaic || (page.mosaic = makeMosaic(page)));
    if (!next) { page.mosaic = null; return; }
    if (cur() !== page || !stack.isConnected || held()) return; // a mosaic keeps for next time
    if (roonNext) return showPhoto(stack, next, next.naturalWidth / next.naturalHeight);
    showPhoto(stack, mosaicElement(next), next.shape);
    page.mosaic = null;
    setTimeout(() => { if (cur() === page && stack.isConnected && !page.mosaic) page.mosaic = makeMosaic(page); }, 2000); // the next one, ready in time
  } finally { page.turning = false; }
}

// The new one fades in over the old one.
function showPhoto(stack, content, shape) {
  const box = document.createElement("span");
  box.className = "side-cover-box off";
  if (shape) box.style.setProperty("--ar", shape.toFixed(4));
  box.innerHTML = sideCoverBtnHTML("artist");
  box.prepend(content);
  const old = [...stack.children];
  stack.append(box);
  box.getBoundingClientRect(); // so that it fades in
  box.classList.remove("off");
  old.forEach((e) => e.classList.add("off"));
  setTimeout(() => old.forEach((e) => e.remove()), 1500); // after the fade (app.css)
}

// A loaded picture, or null if it can't be had
const loadPhoto = (src) => new Promise((done) => {
  const im = new Image();
  im.alt = "";
  im.onload = () => done(im);
  im.onerror = () => done(null);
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

// Arranges some of the page's photos and loads them. One that won't load is left out from then on.
async function makeMosaic(page) {
  const roon = await loadPhoto(page.roonSrc);
  const want = roon && roon.naturalWidth ? roon.naturalWidth / roon.naturalHeight : 1;
  while (page.photos.length) {
    // The connector couldn't measure these: see for ourselves
    await Promise.all(page.photos.filter((p) => !(p.width && p.height)).map(async (p) => {
      const im = await loadPhoto(p.url);
      if (im && im.naturalWidth) { p.width = im.naturalWidth; p.height = im.naturalHeight; } else p.dead = true;
    }));
    page.photos = page.photos.filter((p) => !p.dead);
    if (!page.photos.length) break;
    const made = arrangePhotos(page.photos, want);
    await Promise.all(made.tiles.map(async (t) => { t.im = await loadPhoto(t.photo.url); if (!t.im) t.photo.dead = true; }));
    if (made.tiles.every((t) => t.im)) return made;
    page.photos = page.photos.filter((p) => !p.dead);
  }
  return null;
}

function mosaicElement({ tiles }) {
  const all = document.createElement("span");
  all.className = `photo-mosaic${tiles.length === 1 ? " one" : ""}`;
  const pct = (n) => `${(n * 100).toFixed(3)}%`;
  for (const { photo, im, x, y, w, h } of tiles) {
    const a = document.createElement("a");
    Object.assign(a.style, { left: pct(x), top: pct(y), width: pct(w), height: pct(h) });
    const credit = [photo.credit, `${photo.width}×${photo.height}`].filter(Boolean).join(" · ");
    a.title = credit;
    if (/^https:\/\//.test(photo.page || "")) { a.href = photo.page; a.target = "_blank"; a.rel = "noopener noreferrer"; a.setAttribute("aria-label", `${credit}: open the original`); }
    a.append(im);
    if (photo.credit) a.insertAdjacentHTML("beforeend", `<span class="side-credit">${esc(photo.credit)}</span>`);
    all.append(a);
  }
  return all;
}

// A wider window can bring the large photo on
matchMedia("(min-aspect-ratio: 4/3) and (min-width: 1200px)").addEventListener("change", () => rotatePhotos(cur()));
