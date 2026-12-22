"use strict";
// Roon Web: A genre's own page: banner, shelves and subgenres.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ---------- a single genre's page ---------- */

// Roon's genre pages carry a "Play Genre" action plus Artists / Albums lists.
const isGenrePage = (page) => page.hierarchy === "genres" && S.stack.indexOf(page) >= 1 &&
  page.items.some((i) => i.hint === "action_list" && /^play genre/i.test(i.title));

// A genre page's place in Roon's Genres browser (["Pop/Rock", "Art Rock"]).
// Pages opened from a genre pill carry it; pages reached through the Genres
// list work it out from the pages beneath them (Genres → Pop/Rock → …).
function genrePathOf(page) {
  if (page.genrePath) return page.genrePath;
  return S.stack.slice(1, S.stack.indexOf(page) + 1).map((p) => clean(p.list.title));
}
function renderGenrePage(page) {
  const title = clean(page.list.title);
  const gpath = genrePathOf(page);
  const parent = gpath.length >= 2 ? gpath[gpath.length - 2] : null;
  const playItem = page.items.find((i) => i.hint === "action_list" && /^play genre/i.test(i.title));
  page.playItem = playItem;
  view.innerHTML = `<div class="page genre-page">
    <section class="genre-hero">
      <div class="gh-inner">
        <div class="gh-kicker">${parent ? `Subgenre of ${esc(parent)}` : "Genre"}</div>
        <div class="gh-titlerow"><h1 class="gh-title">${esc(title).replaceAll("/", "/<wbr>")}</h1><span id="genreView"></span></div>
        <div class="gh-foot">${playItem ? playButtonsHTML() : ""}${page.list.subtitle ? `<div class="gh-sub">${esc(clean(page.list.subtitle))}</div>` : ""}</div>
      </div>
      <div class="gh-pics"><div class="gh-back"></div><div class="gh-photo" aria-hidden="true"></div><div class="gh-tiles"></div></div>
    </section>
    <div class="genre-bar" id="genreBar"></div>
    <div id="genreBody"></div>
  </div>`;
  setTitle(title);
  if (GenreBanner.sizes) GenreBanner.sizes.disconnect();
  GenreBanner.sizes = new ResizeObserver(() => fitBanner(page));
  GenreBanner.sizes.observe($(".genre-hero"));
  showBannerPhoto(page);
  if (!bannerPhoto(page)) {
    api("/api/genre-images", { names: [title] })
      .then((r) => { genreImgs.set(title.toLowerCase(), (r.images && r.images[title]) || null); })
      .catch(() => {})
      .then(() => {
        page.photoAsked = true;
        if (cur() === page) showBannerPhoto(page);
      });
  }
  renderGenreBody(page);
  loadGenreShelves(page); // in the mosaic too: the banner's pictures are of what's on them
}
// Below the banner: shelves with the subgenres after them, or the mosaic with those above it (genre-mosaic.js).
function renderGenreBody(page) {
  const subs = page.items.filter((i) => i.hint === "list" && !/^(artists|albums)$/i.test(i.title));
  pager.stop();
  windowing.reset();
  $("#genreView").innerHTML = genreViewHTML();
  if (GenreView.mosaic) return renderGenreMosaic(page, subs);
  if (GenreView.sizes) GenreView.sizes.disconnect();
  $("#genreBar").innerHTML = "";
  $("#genreBody").innerHTML = `<div id="genreShelves"><div class="spinner"></div></div>
    ${subs.length ? `<section class="shelf">
        <div class="shelf-head"><h2>Subgenres</h2></div>
        <div class="subgenres">${subs.map((s) => `<button class="subg" data-i="${page.items.indexOf(s)}">
          <span>${esc(clean(s.title))}</span>${s.subtitle ? `<small>${esc(clean(s.subtitle))}</small>` : ""}</button>`).join("")}</div>
      </section>` : ""}`;
  if (page.shelves) drawGenreShelves(page);
}

/* ---------- the banner ----------
   The genre's photo, whole, at the left, with the genre's name on it. The rest is filled with
   covers and photos of the genre's albums and artists (the ones on the shelves below, in random
   order), each as high as the banner; one opens its album or artist, as on the shelves. Behind
   them, for whatever they leave open: the genre's photo, blurred. */
const GenreBanner = {
  sizes: null,   // watches the banner's size
  words: 190,    // the name and Play now have at least this much width, on a narrower photo too
  letters: 22,   // the smallest a long name gets, to stay on the photo and keep the banner's height
};
const bannerPhoto = (page) => genreImgs.get(clean(page.list.title).toLowerCase());

function showBannerPhoto(page) {
  const photo = bannerPhoto(page), box = $(".gh-photo");
  if (!box) return;
  if (photo && !box.firstChild) {
    $(".gh-back").style.backgroundImage = `url('${thumb(photo.image_src, 400)}')`;
    const im = new Image();
    im.alt = "";
    im.decoding = "async";
    im.className = "fade-in";
    // Its shape is known once it has loaded. One address and no srcset: with one, setting the width
    // loads it again, with a slightly different (rounded) shape each time, and the width never settles.
    im.onload = () => {
      const ratio = im.naturalWidth / im.naturalHeight || 1;
      if (!photo.ratio || Math.abs(ratio / photo.ratio - 1) > .02) photo.ratio = ratio; // known from the Genres page: keep it
      fitBanner(page);
    };
    im.onerror = () => { photo.ratio = 0; fitBanner(page); };
    im.src = thumb(photo.image_src, devicePixelRatio > 1.25 ? 1280 : 640);
    box.append(im);
    box.title = `Photo: ${photo.artist}`;
  }
  fitBanner(page);
}

// The columns that fill this much room with the least cropping (covers are square): `full` ones
// of a single picture, then one of `stack` smaller ones above each other (0: none).
function bannerColumns(room, high) {
  const wide = room / high; // in pictures
  let best = { full: 0, stack: 0, off: Infinity };
  const consider = (full, stack) => {
    const off = Math.abs(Math.log(wide / (full + (stack ? 1 / stack : 0)))) + (full && stack ? .03 : 0);
    if (off < best.off) best = { full, stack, off };
  };
  if (wide < .12) return { full: 0, stack: 0 };
  for (let full = 1; full <= Math.ceil(wide); full++) { consider(full, 0); consider(full, 2); }
  for (let stack = 2; stack <= 8; stack++) consider(0, stack); // beside a photo that takes nearly all of it (phones)
  return { full: best.full, stack: best.stack };
}
// What there is to fill it with: albums and artists by turns, in an order that stays the same for this page.
function bannerPictures(page) {
  const { albums = [], artists = [] } = page.shelves || {}, photo = bannerPhoto(page);
  page.seed = page.seed || 1 + Math.floor(Math.random() * 1e9);
  const random = seededRandom(page.seed), seen = new Set();
  const shuffled = (list, person) => list.map((x) => ({ key: x.image_key, title: x.title, sub: x.subtitle || "", person, at: random() })).sort((a, b) => a.at - b.at)
    .filter((x) => x.key && !(person && photo && sameTitle(x.title, photo.artist)) && !seen.has(x.key) && seen.add(x.key));
  const a = shuffled(albums, false), b = shuffled(artists, true);
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter(Boolean);
}

function fitBanner(page) {
  const hero = $(".genre-hero"), photo = bannerPhoto(page);
  if (!hero || cur() !== page || !hero.clientHeight) return;
  const wide = hero.clientWidth, name = $(".gh-title"), ratio = photo ? photo.ratio ?? 1 : 0;
  // The photo ends on a whole dot of the screen, also on one scaled to 125%: else its edge is a blend of what's beside and behind it
  const left = hero.getBoundingClientRect().left, dots = devicePixelRatio || 1;
  const widthAt = (high) => (high * ratio >= wide ? wide : ratio && +(Math.round((left + high * ratio) * dots) / dots - left).toFixed(3));
  const place = (high) => {
    const taken = widthAt(high);
    hero.style.setProperty("--photo", `${taken}px`);
    hero.style.setProperty("--words", taken ? `${Math.min(wide, Math.max(GenreBanner.words, taken))}px` : "100%");
    hero.classList.toggle("no-photo", !taken); // the words are then on the pictures
    $(".gh-photo").classList.toggle("whole", high * ratio > wide); // wider than the banner: as wide as it, less high
    return taken;
  };
  const usual = parseFloat(getComputedStyle(hero).minHeight) || hero.clientHeight;
  place(usual);
  // A name too long for the photo, or that makes the banner higher than usual, gets smaller letters
  name.style.fontSize = "";
  name.style.overflowWrap = "normal";
  const fits = () => hero.clientHeight <= usual + 1 && name.scrollWidth <= name.clientWidth;
  for (let size = parseFloat(getComputedStyle(name).fontSize); !fits() && size > GenreBanner.letters;) {
    size = Math.max(GenreBanner.letters, size * .94);
    name.style.fontSize = `${size}px`;
  }
  name.style.overflowWrap = "";
  const high = hero.clientHeight, taken = place(high);
  // The pictures beside it wait until the photo's shape is known, so they don't jump
  if (photo ? photo.ratio === undefined : !page.photoAsked) return;
  const pictures = bannerPictures(page), columns = bannerColumns(wide - taken, high);
  let count = columns.full + columns.stack, { full, stack } = columns;
  // Too few to go round: the same ones again, unless that would be one or two over and over
  if (pictures.length < 3 && pictures.length < count) { full = Math.min(full, pictures.length); stack = 0; count = full; }
  const tiles = $(".gh-tiles"), shape = `${full}/${stack}/${count ? pictures.map((p) => p.key).join() : ""}`;
  tiles.style.setProperty("--w", full < columns.full ? `${high}px` : "100%");
  if (tiles.dataset.shape === shape) return;
  tiles.dataset.shape = shape;
  const pic = (i, size) => {
    const p = pictures[i % pictures.length], across = Math.ceil(size * (p.person ? 1.4 : 1)); // a photo that isn't square covers more
    const title = clean(p.title), by = p.person ? "" : clean(p.sub);
    return `<button class="gh-pic" data-action="genre-open" data-kind="${p.person ? "artists" : "albums"}" data-title="${esc(p.title)}" data-sub="${esc(p.sub)}" aria-label="${esc(by ? `${title} by ${by}` : title)}">
      <img class="fade-in${p.person ? " person" : ""}" alt="" decoding="async" data-optional src="${esc(img(p.key, 340))}" srcset="${esc([340, 680].map((w) => `${img(p.key, w)} ${w}w`).join(", "))}" sizes="${across}px">
      <span class="gh-name"><b>${esc(title)}</b>${by ? `<span>${esc(by)}</span>` : ""}</span></button>`;
  };
  tiles.innerHTML = !pictures.length ? "" : Array.from({ length: full }, (_, i) => `<div>${pic(i, high)}</div>`).join("")
    + (stack ? `<div style="flex-grow:${12 / stack}">${Array.from({ length: stack }, (_, i) => pic(full + i, high / stack)).join("")}</div>` : "");
}

async function loadGenreShelves(page) {
  if (!page.shelves) {
    const path = genrePathOf(page);
    try { page.shelves = await api("/api/genre-shelves", { session: S.session, path }); }
    catch { page.shelves = { albums: [], artists: [] }; }
  }
  if (cur() !== page) return;
  fitBanner(page);
  drawGenreShelves(page);
}
function drawGenreShelves(page) {
  const el = $("#genreShelves"), sh = page.shelves;
  if (!el) return;
  const shelf = (kind, heading, items, total) => !items.length ? "" : `<section class="shelf">
      <div class="shelf-head">
        <h2>${heading}</h2>
        <span class="shelf-nav">
          <button class="snav" data-action="shelf-scroll" data-target="shelf-${kind}" data-dir="-1" aria-label="Scroll left">${icon("back")}</button>
          <button class="snav" data-action="shelf-scroll" data-target="shelf-${kind}" data-dir="1" aria-label="Scroll right">${icon("chevron")}</button>
          <button class="more-btn" data-action="genre-more" data-kind="${kind}">More${total > items.length ? ` (${fmtNum(total)})` : ""}</button>
        </span>
      </div>
      <div class="strip light" id="shelf-${kind}" style="--count:${items.length}">${items.map((a) => stripCard({
        src: img(a.image_key, 340), round: kind === "artists", title: clean(a.title),
        sub: kind === "albums" ? clean(a.subtitle) : "",
        attrs: `data-action="genre-open" data-kind="${kind}" data-title="${esc(a.title)}" data-sub="${esc(a.subtitle || "")}"`,
      })).join("")}
      </div>
    </section>`;
  el.innerHTML = shelf("albums", "Albums in your library", sh.albums || [], sh.albums_total || 0) +
    shelf("artists", "Artists in your library", sh.artists || [], sh.artists_total || 0);
}

Object.assign(ACTIONS, {
  "genre-more": (a) => openGenreMore(a.dataset.kind),
  "genre-open": (a) => openGenreChild(a.dataset.kind, a.dataset.title, a.dataset.sub),
  "shelf-scroll": (a) => scrollStrip(document.getElementById(a.dataset.target), a.dataset.dir),
});

// More on a shelf: the Albums or Artists page, narrowed to this genre (library.js). Its first rows are asked
// for before leaving: when Deep Roon can't give them, Roon's own list of them opens instead.
async function openGenreMore(kind) {
  const from = cur(), t = ++S.token, only = { genre: clean(from.list.title) };
  setBusy(true);
  let any = false;
  try { any = (await api(`/api/favourites?${listQuery(narrowedPage(only, kind), { offset: 0 })}`)).total > 0; } catch { /* Roon's own */ }
  finally { setBusy(false); }
  if (t !== S.token || cur() !== from) return;
  return any ? openNarrowed(only, kind) : openGenreChild(kind);
}

// From a genre page, open Roon's own list of its albums or artists, and optionally one item in
// it. Titles repeat ("Greatest Hits" by several artists), so the artist is
// matched too where it can be. Back from the album returns to the genre, not
// its Albums list.
async function openGenreChild(kind, title, subtitle) {
  await walk([
    { title: kind, list: true },
    ...(title ? [{ title, preferSub: subtitle || "", round: kind === "artists", through: true }] : []),
  ]);
}
