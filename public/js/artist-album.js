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

// Genre pills (artist and album pages): each opens that genre's page.
const chipsHTML = (genres) => genres && genres.length
  ? `<div class="chips">${genres.map((g) => `<button class="gchip" data-action="open-genre-name" data-name="${esc(g)}" title="Go to ${esc(g)}">${esc(g)}</button>`).join("")}</div>` : "";

function longTextHTML(t, label) {
  if (!t || !t.text) return "";
  const paras = clean(t.text).split(/\n{2,}|\r?\n/).filter((p) => p.trim()).map((p) => `<p>${esc(p)}</p>`).join("");
  const by = [t.author, t.source].filter(Boolean).join(" · ");
  return `<div class="longtext clamped" data-longtext>
      <div class="lt-body">${paras}</div>
      <button class="lt-more" data-action="toggle-longtext">${icon("down")}<span>Read more</span></button>
      ${by ? `<div class="lt-by">${esc(label)} by ${esc(by)}</div>` : ""}
    </div>`;
}

function artistInfoHTML(d) {
  const facts = [["From", d.from || d.country], ["Active since", d.active_since]].filter(([, v]) => v);
  return `<section class="deep-info">
    ${chipsHTML(d.genres)}
    <div class="deep-cols">
      <div>${d.bio && d.bio.text ? longTextHTML(d.bio, "Biography") : `<p class="deep-none">Roon has no biography for this artist.</p>`}</div>
      ${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
    </div>
  </section>`;
}
// The rest of an artist's info, shown below their own albums.
function artistMoreHTML(d) {
  const has = (d.appearances && d.appearances.length) || (d.similar && d.similar.length);
  if (!has) return "";
  return `<section class="deep-more">
    ${d.appearances && d.appearances.length ? `<h2 class="section-title">Appearances</h2>
      <div class="appears">${d.appearances.map((a) => `<button class="app-card" data-action="open-album" data-title="${esc(a.title)}" data-artist="${esc(clean(a.artist || ""))}" title="${esc(`${a.title} · ${clean(a.artist || "")}`)}">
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
  return `<section class="deep-info">
    <div class="album-meta">${meta}${stars}</div>
    ${chipsHTML(d.genres)}
    ${d.review ? `<h2 class="section-title">Review</h2>${longTextHTML(d.review, "Review")}` : ""}
  </section>`;
}

Object.assign(ACTIONS, {
  "toggle-longtext": (a) => {
    const open = a.closest("[data-longtext]").classList.toggle("clamped") === false;
    a.querySelector("span").textContent = open ? "Show less" : "Read more";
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
