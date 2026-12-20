"use strict";
// Roon Web: Artist and album pages: biography, reviews, genres, appearances and similar artists (Deep Roon).
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ---------- bios & reviews (via deep-roon) ---------- */

// Biography / review, from Deep Roon via the connector. It can take a few
// seconds (Deep Roon answers one request at a time), so artist pages say it's
// coming; a failed request (connector restarting, say) is tried again.
const DEEP_LOADING = `<p class="deep-loading">Loading artist info…</p>`;
async function loadDeepInfo(page, kind, q, attempt = 1) {
  if (page.deep === null) { // already on its way (the page was redrawn meanwhile)
    const el = $("#deepInfo");
    if (kind === "artist" && el && cur() === page) el.innerHTML = DEEP_LOADING;
    return;
  }
  if (page.deep === undefined) {
    page.deep = null;
    const el = $("#deepInfo");
    if (kind === "artist" && el) el.innerHTML = DEEP_LOADING;
    try {
      page.deep = await api(`/api/deep/${kind}?${new URLSearchParams(q)}`);
    } catch {
      page.deep = undefined;
      if (attempt < 3) {
        setTimeout(() => { if (cur() === page && page.deep === undefined) loadDeepInfo(page, kind, q, attempt + 1); }, 3000 * attempt);
        return;
      }
      page.deep = { found: false };
    }
  }
  const el = $("#deepInfo");
  if (cur() !== page || !el) return;
  const more = $("#deepMore");
  if (!page.deep.found) { el.innerHTML = ""; if (more) more.innerHTML = ""; return; }
  if (kind === "artist") {
    el.innerHTML = artistInfoHTML(page.deep);
    // Appearances and Similar artists go below the artist's own albums.
    if (more) more.innerHTML = artistMoreHTML(page.deep);
    else el.insertAdjacentHTML("beforeend", artistMoreHTML(page.deep));
  } else {
    el.innerHTML = albumInfoHTML(page.deep);
    applyAlbumTracks(page); // the tracks' Length, Plays and Last played
  }
}

/* ---------- an album opened from an artist's Appearances ----------
   Above the tracks, a section shows that artist and the album's tracks that
   credit them (page.featuring, their name). The rows are the album's own, so
   they play and open menus the same way; the full list below is unchanged. */
async function loadFeaturing(page) {
  if (!page.featuring) return;
  if (page.featured === undefined) {
    page.featured = null; // on its way
    const q = { artist: page.featuring, title: clean(page.list.title), by: page.featuringBy || "" };
    try { page.featured = await api(`/api/deep/featuring?${new URLSearchParams(q)}`); } catch { page.featured = { found: false }; }
  }
  renderFeaturing(page);
}
// The album's rows among the artist's tracks: by track when Deep Roon's
// details are in, else (or for another version of the album) by title.
function featuredRows(page) {
  const { tracks } = page.featured;
  const keys = new Set(tracks.map((t) => t.key).filter(Boolean));
  const rows = page.items.map((item, i) => ({ item, i })).filter(({ item }) => item.hint === "action_list" && TRACK_NUM.test(clean(item.title)));
  const byKey = rows.filter(({ i }) => { const x = page.trackInfo && page.trackInfo.get(i); return x && keys.has(x.key); });
  if (byKey.length) return { rows: byKey, of: rows.length };
  return { rows: rows.filter(({ item }) => tracks.some((t) => sameTitle(t.title, clean(item.title).match(TRACK_NUM)[2]))), of: rows.length };
}
function renderFeaturing(page) {
  const el = $("#featuring");
  if (!el || cur() !== page) return;
  if (page.featured && !page.featured.found) { el.innerHTML = ""; return; }
  const name = page.featuring;
  let sub = "Finding their tracks…", list = "";
  if (page.featured) {
    const { rows, of } = featuredRows(page);
    sub = rows.length ? `${rows.length} of ${of} tracks` : "Roon credits them on this album, but not on particular tracks.";
    if (rows.length) list = itemsHTML("album", rows, page);
  }
  const src = page.featured && page.featured.image_src;
  el.innerHTML = `<section class="featuring" aria-labelledby="featHead">
    <div class="feat-head">
      <span class="feat-art">${artImg(thumb(src, 256), { round: true, name })}</span>
      <div><h2 id="featHead">Tracks featuring <button class="artist-link" data-action="open-artist" data-name="${esc(name)}" title="Go to ${esc(name)}">${esc(name)}</button></h2>
        <p>${sub}</p></div>
    </div>
    ${list}
  </section>`;
}

// Genre pills (artist and album pages): each opens that genre's page.
const chipsHTML = (genres) => genres && genres.length
  ? `<div class="chips">${genres.map((g) => `<button class="gchip" data-action="open-genre-name" data-name="${esc(g)}" title="Go to ${esc(g)}">${esc(g)}</button>`).join("")}</div>` : "";

// Long texts are set in columns where there's room (app.css), but no more than the text fills:
// a short one over the whole width would be a line or two in each.
const TEXT_PER_COLUMN = 700; // characters, at least about ten lines
function longTextHTML(t, label) {
  if (!t || !t.text) return "";
  const text = clean(t.text), cols = Math.min(5, Math.ceil(text.length / TEXT_PER_COLUMN) || 1);
  const paras = text.split(/\n{2,}|\r?\n/).filter((p) => p.trim()).map((p) => `<p>${esc(p)}</p>`).join("");
  const by = [t.author, t.source].filter(Boolean).join(" · ");
  return `<div class="longtext">
      <div class="lt-body" style="--cols:${cols}">${paras}</div>
      ${by ? `<div class="lt-by">${esc(label)} by ${esc(by)}</div>` : ""}
    </div>`;
}

// The biography or review sits behind a blind: a button at the start of the
// genre row opens it below. Closed until opened; albums and artists each
// remember whether it was left open.
const blindKey = (kind) => `roonweb.blind.${kind}`;
const blindOpen = (kind) => lsGet(blindKey(kind)) === "open";
const blindBtnHTML = (kind, label) => {
  const open = blindOpen(kind);
  return `<button class="blind-btn${open ? " open" : ""}" data-action="toggle-blind" data-kind="${kind}" aria-expanded="${open}" aria-controls="deepBlind">${icon("down")}<span>${esc(label)}</span></button>`;
};
// The genre row: the blind's button (if there's text behind it), then the pills.
const deepRowHTML = (btn, genres) => (btn || (genres && genres.length) ? `<div class="deep-row">${btn}${chipsHTML(genres)}</div>` : "");
const blindBodyHTML = (kind, inner) => `<div class="blind-body" id="deepBlind"${blindOpen(kind) ? "" : " hidden"}>${inner}</div>`;

function artistInfoHTML(d) {
  const facts = [["From", d.from || d.country], ["Active since", d.active_since]].filter(([, v]) => v);
  const factsHTML = facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : "";
  const hasBio = d.bio && d.bio.text;
  return `<section class="deep-info">
    ${deepRowHTML(hasBio ? blindBtnHTML("artist", "Biography") : "", d.genres)}
    ${hasBio ? blindBodyHTML("artist", factsHTML + longTextHTML(d.bio, "Biography"))
      : `${factsHTML}<p class="deep-none">Roon has no biography for this artist.</p>`}
  </section>`;
}
// The rest of an artist's info, shown below their own albums.
function artistMoreHTML(d) {
  const has = (d.appearances && d.appearances.length) || (d.similar && d.similar.length);
  if (!has) return "";
  return `<section class="deep-more">
    ${d.appearances && d.appearances.length ? `<h2 class="section-title">Appearances</h2>
      <div class="appears">${d.appearances.map((a) => `<button class="app-card" data-action="open-album" data-title="${esc(a.title)}" data-artist="${esc(clean(a.artist || ""))}" data-featuring="${esc(d.name || "")}" title="${esc(`${a.title} · ${clean(a.artist || "")}`)}">
        <span class="app-art">${artImg(thumb(a.image_src, 320))}</span>
        <span class="app-title">${esc(a.title)}</span>
        <span class="app-sub">${esc(clean(a.artist || ""))}${a.year ? ` · ${esc(a.year)}` : ""}</span></button>`).join("")}</div>` : ""}
    ${d.similar && d.similar.length ? `<h2 class="section-title">Similar artists</h2>
      <div class="similar">${d.similar.map((s) => `<button class="sim" data-action="open-artist" data-name="${esc(s.name)}">
        <span class="sim-art">${artImg(thumb(s.image_src, 256), { round: true, name: s.name })}</span>
        <span class="sim-name">${esc(s.name)}</span></button>`).join("")}</div>` : ""}
  </section>`;
}

function albumInfoHTML(d) {
  const full = Math.max(0, Math.min(5, Math.round(Number(d.stars)) || 0));
  const stars = d.stars ? `<span class="stars" aria-label="${esc(d.stars)} of 5 stars">${"★".repeat(full)}${"☆".repeat(5 - full)}</span>` : "";
  const meta = [d.year, d.label, d.format].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join("");
  const hasReview = !!(d.review && d.review.text);
  return `<section class="deep-info">
    ${meta || stars ? `<div class="album-meta">${meta}${stars}</div>` : ""}
    ${deepRowHTML(hasReview ? blindBtnHTML("album", "Review") : "", d.genres)}
    ${hasReview ? blindBodyHTML("album", longTextHTML(d.review, "Review")) : ""}
  </section>`;
}

// The banner at the top of an album or artist page comes in three sizes:
// full, 35% smaller, and half that. The button in its corner steps
// through them; albums and artists each remember their own.
const HERO_SIZES = 3;
const heroSizeKey = (kind) => `roonweb.hero.${kind}`;
function heroSize(kind) {
  const n = Number(lsGet(heroSizeKey(kind)));
  return Number.isInteger(n) && n >= 0 && n < HERO_SIZES ? n : 0;
}
const HERO_SIZE_LABELS = ["Make the banner smaller", "Make the banner smaller still", "Make the banner full size"];
const heroSizeBtnHTML = (kind) => {
  const label = HERO_SIZE_LABELS[heroSize(kind)];
  return `<button class="hero-size" data-action="hero-size" data-kind="${kind}" aria-label="${label}" title="${label}">${icon("resize")}</button>`;
};

// The cover beside the banner's text is as large as the banner's height
// allows: the banner's height less its padding (260 px at full size, scaled
// with the banner), or the height of the title, subtitle and buttons if
// that's more (at the smallest size it is). Measured after drawing, on
// resizing and once the fonts are in. Not in the phone layout, where app.css
// gives the cover a set size, so that the text beside it has room.
function fitHeroArt() {
  const hero = view.querySelector(".hero");
  if (!hero) return;
  const art = hero.querySelector(".hero-art"), text = hero.querySelector(".hero-text"), inner = hero.querySelector(".hero-inner");
  if (!art || !text || !inner) return;
  hero.style.removeProperty("--art-size");
  if (getComputedStyle(hero).getPropertyValue("--art-fixed").trim() === "1") return;
  const base = 260 * (parseFloat(getComputedStyle(hero).getPropertyValue("--hs")) || 1); // (340 px banner − 2 × 40 px padding) × size
  // A bigger cover leaves the title less room, so it may wrap: settle in a few steps.
  for (let k = 0; k < 3; k++) {
    const want = Math.round(Math.max(base, text.offsetHeight));
    if (Math.abs(art.offsetHeight - want) < 1) break;
    hero.style.setProperty("--art-size", `${want}px`);
  }
}
let heroFitFrame = 0;
window.addEventListener("resize", () => { cancelAnimationFrame(heroFitFrame); heroFitFrame = requestAnimationFrame(fitHeroArt); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitHeroArt);

// The album's cover, or the artist's photo, behind the track list (or, on an
// artist page, their albums and everything below: Appearances, Similar
// artists), across its full width and faded so the text reads. A
// small button at the list's top right turns it on and off; albums and
// artists each remember their own choice (off at first).
const listArtKey = (kind) => `roonweb.listart.${kind}`;
const listArtOn = (kind) => lsGet(listArtKey(kind)) === "on";
const listArtAttrs = (kind, src) => ` data-art="${kind}"${listArtOn(kind) ? ' data-art-on=""' : ""} style="--list-art: url('${esc(String(src).replace(/'/g, "%27"))}')"`;
function listArtBtnHTML(kind) {
  const on = listArtOn(kind);
  const what = kind === "album" ? "the cover behind the tracks" : "the photo behind the albums";
  const label = `${on ? "Hide" : "Show"} ${what}`;
  return `<button class="list-art-btn${on ? " on" : ""}" data-action="toggle-list-art" data-kind="${kind}" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("images")}</button>`;
}

// The wide screen layout: in a window with room for it, an album's cover (or the artist's photo) also
// shows large on one half of the page, with the banner and list on the other
// (the layout, and how much room it takes, are in app.css). The button in the
// picture's bottom-right corner steps through right, left and off; when off,
// the page looks as it does in other windows, and the same button on the
// banner's picture starts again at the right. Albums and artists each
// remember their own; on the right at first.
// Settings can turn the whole layout off: then there's no picture and no button.
const wideLayouts = () => lsGet("roonweb.wide") !== "off";
const SIDE_COVER_STATES = ["right", "left", "off"];
const sideCoverKey = (kind) => `roonweb.sidecover.${kind}`;
function sideCoverState(kind) {
  const v = lsGet(sideCoverKey(kind));
  return SIDE_COVER_STATES.includes(v) ? v : "right";
}
const sideCoverClass = (kind) => (wideLayouts() ? { right: " side-cover-on", left: " side-cover-on side-cover-left", off: "" }[sideCoverState(kind)] : "");
function sideCoverBtnHTML(kind) {
  if (!wideLayouts()) return "";
  const what = kind === "album" ? "cover" : "photo";
  const label = { right: `Move the large ${what} to the left`, left: `Hide the large ${what}`, off: `Show a large ${what} on the right` }[sideCoverState(kind)];
  return `<button class="side-cover-btn" data-action="side-cover" data-kind="${kind}" aria-label="${label}" title="${label}">${icon("resize")}</button>`;
}
// lazy: a browser that isn't showing the large picture doesn't download it
const sideCoverHTML = (kind, src) => (wideLayouts() ? `<aside class="side-cover"><div class="side-cover-stack"><span class="side-cover-box"><img src="${esc(src)}" alt="" loading="lazy">${sideCoverBtnHTML(kind)}</span></div></aside>` : "");
// Artist photos (and some covers) aren't square: give the frame the picture's
// own shape, so all of it shows and the button sits on its corner.
view.addEventListener("load", (e) => {
  const box = e.target.closest && e.target.closest(".side-cover-box");
  if (box && e.target.naturalWidth) box.style.setProperty("--ar", (e.target.naturalWidth / e.target.naturalHeight).toFixed(4));
}, true); // load doesn't bubble

/* An artist's large photo takes turns with others: the three largest there are, in pixels, of Roon's own and
   the ones Now Playing's slideshow uses (the connector finds and measures them). Only looked up while the
   large photo is showing. It waits while you point at it or tab to it, so its credit and button stay put.
   page.photos: largest first, undefined until asked, null while on their way; page.photo: the one showing. */
const SidePhotos = {
  on: lsGet("roonweb.artistphotos") !== "off", // the Settings page
  turns: 3,
  every: 10000,  // how long each shows
  after: 1000,   // pages only passed through don't ask
  timer: null,
};
const photoId = (p) => p.key || p.url;
const photoKeyOf = (page) => page.list.image_key || (page.from && page.from.image_key) || ""; // Roon's own, which the page starts with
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
    page.photos = found;
    if (!found || cur() !== page) return;
  }
  clearInterval(SidePhotos.timer);
  SidePhotos.timer = setInterval(() => nextPhoto(page), SidePhotos.every);
}
function nextPhoto(page) {
  const stack = view.querySelector(".side-cover-stack");
  if (cur() !== page || !stack) return clearInterval(SidePhotos.timer);
  if (document.hidden || !sideCoverShows() || stack.matches(":hover") || stack.querySelector(":focus-visible")) return; // (a click on the button isn't :focus-visible)
  const turns = page.photos.slice(0, SidePhotos.turns), at = turns.findIndex((p) => photoId(p) === page.photo);
  const next = turns[(at + 1) % turns.length];
  if (!next || photoId(next) === page.photo) return;
  const im = new Image();
  im.alt = "";
  im.onerror = () => { page.photos = page.photos.filter((p) => p !== next); }; // the next largest takes its place
  im.onload = () => { if (cur() === page && stack.isConnected) showPhoto(page, stack, next, im); };
  im.src = next.key ? img(next.key, 1500) : next.url;
}
// The new one fades in over the old one, each in a frame of its own shape.
function showPhoto(page, stack, photo, im) {
  const credit = [photo.credit, photo.width && `${photo.width}×${photo.height}`].filter(Boolean).join(" · ");
  const box = document.createElement("span");
  box.className = "side-cover-box off";
  if (im.naturalWidth) box.style.setProperty("--ar", (im.naturalWidth / im.naturalHeight).toFixed(4));
  box.innerHTML = (photo.credit ? `<a class="side-credit" ${photo.page ? `href="${esc(photo.page)}" target="_blank" rel="noopener noreferrer"` : ""} title="${esc(credit)}">${esc(photo.credit)}</a>` : "") + sideCoverBtnHTML("artist");
  box.prepend(im);
  const old = [...stack.children];
  stack.append(box);
  box.getBoundingClientRect(); // so that it fades in
  box.classList.remove("off");
  old.forEach((e) => e.classList.add("off"));
  setTimeout(() => old.forEach((e) => e.remove()), 1500); // after the fade (app.css)
  page.photo = photoId(photo);
}
// A wider window, or the photo's button, can bring the large photo on
matchMedia("(min-aspect-ratio: 4/3) and (min-width: 1200px)").addEventListener("change", () => rotatePhotos(cur()));

Object.assign(ACTIONS, {
  "side-cover": (a) => {
    const kind = a.dataset.kind;
    const next = SIDE_COVER_STATES[(SIDE_COVER_STATES.indexOf(sideCoverState(kind)) + 1) % SIDE_COVER_STATES.length];
    lsSet(sideCoverKey(kind), next);
    const page = a.closest(".page");
    page.classList.toggle("side-cover-on", next !== "off");
    page.classList.toggle("side-cover-left", next === "left");
    for (const b of page.querySelectorAll(".side-cover-btn")) b.outerHTML = sideCoverBtnHTML(kind);
    fitHeroArt(); // the banner's width changed
    if (kind === "artist") rotatePhotos(cur());
    // Keep the keyboard on the button that's showing now.
    const btn = page.querySelector(next === "off" ? ".hero .side-cover-btn" : ".side-cover-box:not(.off) .side-cover-btn");
    if (btn) btn.focus({ preventScroll: true });
  },
  "toggle-list-art": (a) => {
    const kind = a.dataset.kind;
    const on = !listArtOn(kind);
    lsSet(listArtKey(kind), on ? "on" : "off");
    const wrap = a.closest(".list-wrap");
    if (wrap) wrap.toggleAttribute("data-art-on", on);
    a.outerHTML = listArtBtnHTML(kind);
  },
  "toggle-blind": (a) => {
    const body = $("#deepBlind");
    if (!body) return;
    const open = body.hidden;
    body.hidden = !open;
    a.classList.toggle("open", open);
    a.setAttribute("aria-expanded", String(open));
    lsSet(blindKey(a.dataset.kind), open ? "open" : "closed");
  },
  "hero-size": (a) => {
    const kind = a.dataset.kind;
    const next = (heroSize(kind) + 1) % HERO_SIZES;
    lsSet(heroSizeKey(kind), String(next));
    const hero = a.closest(".hero");
    for (let i = 1; i < HERO_SIZES; i++) hero.classList.toggle(`size-${i}`, i === next);
    a.outerHTML = heroSizeBtnHTML(kind);
    fitHeroArt();
  },
  // The page's Play now button, and the menu beside it
  "page-play": () => { const p = cur(); if (p && p.playItem) quickPlay(p.playItem, p); },
  "page-play-menu": (a) => { const p = cur(); if (p && p.playItem) showActions(p.playItem, a); },
});

function playButtonsHTML() {
  return `<div class="split">
    <button data-action="page-play">${icon("play")}<span>Play now</span></button>
    <button data-action="page-play-menu" aria-label="More play options">${icon("down")}</button>
  </div>`;
}

/* ---------- the heart on an album, artist or composer page ---------- */
// Hearts this thing in Roon (through Deep Roon) and shows whether it is. The
// button appears once the connector has found it in Roon; the Albums, Artists
// and Composers lists are refreshed by the connector when a heart changes.
function pageHeartOf(page) {
  if (S.stack.length < 2 && !page.isAlbum) return null; // a list root has the filter heart instead
  const title = pageTitle(page);
  if (page.isAlbum) return { kind: "album", title, artist: clean(page.list.subtitle || "") };
  if (page.round) return { kind: page.hierarchy === "composers" ? "composer" : "artist", title };
  return null;
}
const heartHTML = (h, action) => {
  const label = h.favorite ? "Remove from favourites" : "Add to favourites";
  return `<button class="fav-toggle page-heart${h.favorite ? " on" : ""}" data-action="${action}" aria-pressed="${!!h.favorite}" aria-label="${label}" title="${label}">${icon("heart")}</button>`;
};
function showPageHeart(page) {
  const slot = $("#pageHeart");
  if (!slot || cur() !== page) return;
  slot.innerHTML = page.heart && page.heart.found ? heartHTML(page.heart, "page-heart") : "";
}
async function loadPageHeart(page) {
  const id = pageHeartOf(page);
  if (!id) return;
  if (page.heart === undefined) {
    page.heart = null; // on its way
    try { page.heart = await api(`/api/favourite?${new URLSearchParams(id)}`); } catch { page.heart = undefined; return; }
  }
  if (page.heart) showPageHeart(page);
}
// Heart it, or take the heart away. id: what it's on; heart: { found, favorite }; show: draws it again.
async function toggleHeart(id, heart, show) {
  if (!id || !heart || !heart.found || heart.busy) return;
  const was = heart.favorite;
  heart.busy = true;
  heart.favorite = !was; // shown at once; put back if Roon refuses
  show();
  try {
    const r = await api("/api/favourite", { ...id, on: !was });
    heart.favorite = r.favorite;
    toast(r.note || `${r.favorite ? "Added to" : "Removed from"} favourites: ${id.title}`);
  } catch (e) { heart.favorite = was; toast(e.message); }
  finally { heart.busy = false; show(); }
}
ACTIONS["page-heart"] = () => {
  const page = cur();
  if (page) return toggleHeart(pageHeartOf(page), page.heart, () => showPageHeart(page));
};
