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
    if (more) { more.innerHTML = artistMoreHTML(page.deep); fitArtist(page); }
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
// A very long one goes in blocks, one below the other, each with its own columns: a column is then
// about a screen high at most, not several to scroll back up for the next.
const TEXT_PER_BLOCK = 2800;
function textBlocks(paras) {
  const blocks = [];
  let len = Infinity;
  for (const p of paras) {
    if (len >= TEXT_PER_BLOCK) { blocks.push([]); len = 0; }
    blocks[blocks.length - 1].push(p);
    len += p.length;
  }
  if (blocks.length > 1 && len < TEXT_PER_BLOCK / 2) { const rest = blocks.pop(); blocks[blocks.length - 1].push(...rest); } // a little left over
  return blocks;
}
function longTextHTML(t, label) {
  if (!t || !t.text) return "";
  const text = clean(t.text), cols = Math.min(5, Math.ceil(text.length / TEXT_PER_COLUMN) || 1);
  const blocks = textBlocks(text.split(/\r?\n/).filter((p) => p.trim()));
  const by = [t.author, t.source].filter(Boolean).join(" · ");
  return `<div class="longtext">
      ${blocks.map((b) => `<div class="lt-body" style="--cols:${cols}">${b.map((p) => `<p>${esc(p)}</p>`).join("")}</div>`).join("")}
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
// Lists of other artists, one at a time in the same row: d.near is the one chosen
const NEAR_ARTISTS = [["similar", "Similar artists"], ["influenced_by", "Influenced by"], ["influenced", "Influenced"]];
// The rest of an artist's info, shown below their own albums.
function artistMoreHTML(d) {
  const near = NEAR_ARTISTS.filter(([k]) => d[k] && d[k].length), at = near.some(([k]) => k === d.near) ? d.near : near.length ? near[0][0] : "";
  const has = (d.appearances && d.appearances.length) || near.length;
  if (!has) return "";
  return `<section class="deep-more">
    ${d.appearances && d.appearances.length ? `<h2 class="section-title">Appearances</h2>
      <div class="appears">${d.appearances.map((a) => `<button class="app-card" data-action="open-album" data-title="${esc(a.title)}" data-artist="${esc(clean(a.artist || ""))}" data-featuring="${esc(d.name || "")}" title="${esc(`${a.title} · ${clean(a.artist || "")}`)}">
        <span class="app-art">${artImg(thumb(a.image_src, 320))}</span>
        <span class="app-title">${esc(a.title)}</span>
        <span class="app-sub">${esc(clean(a.artist || ""))}${a.year ? ` · ${esc(a.year)}` : ""}</span></button>`).join("")}</div>` : ""}
    ${near.length ? `<h2 class="section-title near-tabs">${near.length < 2 ? near[0][1] : near.map(([k, name]) => `<button data-action="near-artists" data-near="${k}" aria-pressed="${k === at}">${name}</button>`).join("")}</h2>
      <div class="similar">${d[at].map((s) => `<button class="sim" data-action="open-artist" data-name="${esc(s.name)}">
        <span class="sim-art">${artImg(thumb(s.image_src, 256), { round: true, name: s.name })}</span>
        <span class="sim-name">${esc(s.name)}</span></button>`).join("")}</div>` : ""}
  </section>`;
}

ACTIONS["near-artists"] = (b) => {
  const page = cur(), more = $("#deepMore") || $("#deepInfo");
  if (!page || !page.deep || !more) return;
  page.deep.near = b.dataset.near;
  const now = document.createElement("div");
  now.innerHTML = artistMoreHTML(page.deep);
  for (const q of [".near-tabs", ".similar"]) more.querySelector(q).replaceWith(now.querySelector(q)); // (the rest stays as it is)
  more.querySelector(`[data-near="${page.deep.near}"]`).focus({ preventScroll: true });
};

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
const listArtAttrs = (kind, src) => ` data-art="${kind}"${listArtOn(kind) ? ' data-art-on=""' : ""} style="--list-art: ${cssUrl(src)}"`;
function listArtBtnHTML(kind) {
  const on = listArtOn(kind);
  const what = kind === "album" ? "the cover behind the tracks" : "the photo behind the albums";
  const label = `${on ? "Hide" : "Show"} ${what}`;
  return `<button class="list-art-btn${on ? " on" : ""}" data-action="toggle-list-art" data-kind="${kind}" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("images")}</button>`;
}

// The wide screen layout: in a window with room for it, an album's cover (or the artist's photo) also
// shows large at one side of the page, with the banner and list beside it
// (the layout, and how much room it takes, are in app.css). The button in the
// picture's bottom-right corner steps through right, left and off; when off,
// the page looks as it does in other windows, and the same button on the
// banner's picture starts again at the right. Albums and artists each
// remember their own; on the right at first.
// The button beside the page's title (split-view.js), and Settings, turn the whole layout off and on: off, there's
// no picture and no button on it.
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
const sideCoverHTML = (kind, src) => (wideLayouts() ? `<aside class="side-cover"><div class="side-cover-stack"><span class="side-cover-box"><img src="${esc(src)}" alt="" loading="lazy">${sideCoverBtnHTML(kind)}</span>${splitterHTML()}</div></aside>` : "");
// Artist photos (and some covers) aren't square: give the frame the picture's
// own shape, so all of it shows and the button sits on its corner.
view.addEventListener("load", (e) => {
  const box = e.target.closest && e.target.closest(".side-cover-box");
  if (box) box.shownAt = box.shownAt || performance.now(); // it takes turns with others from then (side-photos.js)
  if (box && e.target.naturalWidth && !e.target.closest(".photo-mosaic")) {
    const shape = (e.target.naturalWidth / e.target.naturalHeight).toFixed(4);
    box.style.setProperty("--ar", shape);
    box.closest(".page").style.setProperty("--shape", shape); // a wide one gets more of the page, where there's room
  }
}, true); // load doesn't bubble

Object.assign(ACTIONS, {
  "side-cover": (a) => {
    const kind = a.dataset.kind;
    const next = SIDE_COVER_STATES[(SIDE_COVER_STATES.indexOf(sideCoverState(kind)) + 1) % SIDE_COVER_STATES.length];
    lsSet(sideCoverKey(kind), next);
    const page = a.closest(".page");
    redrawSplit(); // split-view.js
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
  slot.innerHTML = page.heart && page.heart.found ? heartHTML(page.heart, "page-heart") + laterButtonHTML(page) : "";
}
async function loadPageHeart(page) {
  const id = pageHeartOf(page);
  if (!id) return;
  if (page.heart === undefined) {
    page.heart = null; // on its way
    try { page.heart = await api(`/api/favourite?${new URLSearchParams(id)}`); } catch { page.heart = undefined; return; }
  }
  if (page.heart) showPageHeart(page);
  if (page.heart && page.heart.found) { await warmLater(); showPageHeart(page); }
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
