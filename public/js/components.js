"use strict";
// Roon Web: building blocks the pages share: cover art, cover cards, strip
// cards, and infinite loading for long lists.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ---------- updating only what changed ---------- */

// Set an element's content, unless it's exactly what's already there. Zone
// updates arrive often (any zone's volume, any zone starting a track) and most
// change nothing a given block shows; rebuilding it anyway re-creates its
// images, loses focus and hover, and forces layout. Every write to a patched
// element must go through patch (or clear el._html), or it may be skipped.
function patch(el, html) {
  if (!el || el._html === html) return false;
  el._html = html;
  el.innerHTML = html;
  return true;
}

// Redraw (part of) `el`, keeping the keyboard's place: the button or slider that
// had focus is found again in the new content by its data attributes.
function keepFocus(el, draw) {
  const a = document.activeElement;
  const key = a !== el && el.contains(a) && [...a.attributes].filter((x) => x.name.startsWith("data-")).map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join("");
  const r = draw();
  const again = key && !a.isConnected && el.querySelector(key);
  if (again) again.focus({ preventScroll: true });
  return r;
}
const patchInPlace = (el, html) => keepFocus(el, () => patch(el, html));

/* ---------- cover art and cards ---------- */

// A picture (src: a finished URL from img() or thumb()), or for a person
// without one their initials, or nothing (the placeholder colour shows).
function artImg(src, { round = false, name = "", lazy = true, set = "" } = {}) {
  if (src) return `<img${lazy ? ' loading="lazy" decoding="async"' : ""}${set ? ` sizes="auto, 200px" srcset="${esc(set)}"` : ""} src="${esc(src)}" alt="">`;
  return round && name ? `<span class="initials">${esc(initials(name))}</span>` : "";
}

// A cover in a list in two sizes, of which the browser takes the one that suits how large it's shown on this
// screen (sizes="auto"; one that doesn't know that takes it to be about 200 px). at: (width) => its address
function coverSizes(at) {
  const small = at(256), src = at(400);
  return { src, set: small !== src ? `${small} 256w, ${src} 400w` : "" };
}

// A cover in a grid (albums, artists, playlists …): the art and the text open
// it, optional Play and … buttons show on hover (a touch screen always shows
// the …, whose menu starts with Play Now). `open`, `play` and `more` are the
// data attributes that say what clicking does (already escaped), e.g. 'data-i="3"'.
function coverCard({ src, set, round = false, title, sub, open, play, more }) {
  return `<div class="card${round ? " round" : ""}">
    <div class="art-wrap">
      <button class="art${src ? "" : " placeholder"}" ${open} aria-label="${esc(title)}">${artImg(src, { round, name: title, set })}</button>
      ${play ? `<button class="hover-play" ${play} aria-label="Play ${esc(title)}">${icon("play")}</button>` : ""}
      ${more ? `<button class="cover-more" ${more} aria-label="Play options for ${esc(title)}" title="Play options">${icon("more")}</button>` : ""}
    </div>
    <button class="card-text" ${open} tabindex="-1">
      <div class="card-title">${esc(title)}</div>
      ${sub ? `<div class="card-sub">${esc(sub)}</div>` : ""}
    </button>
  </div>`;
}

// A card in a sideways-scrolling strip (Home's Recent activity, a genre's
// shelves): one button. `attrs` say what clicking does (already escaped); `play`
// adds a play button on its cover, as on the grids' cards.
// `links`: a line of links under the card, which can't be inside its button. `titleAttrs`: what
// clicking the title does, when that's something else: it's a button of its own then.
function stripCard({ src, round = false, title, titleAttrs, sub, kicker, attrs, play, links }) {
  const card = `<button class="strip-card${round ? " round" : ""}" ${attrs}${titleAttrs ? ` aria-label="${esc(title)}"` : ""}>
    <div class="art${src ? "" : " placeholder"}">${artImg(src, { round, name: title })}</div>
    ${kicker != null ? `<div class="kicker">${esc(kicker)}</div>` : ""}
    ${titleAttrs ? "" : `<div class="card-title">${esc(title)}</div>`}
    ${sub ? `<div class="card-sub">${esc(sub)}</div>` : ""}
  </button>`;
  if (!play && !links && !titleAttrs) return card;
  return `<div class="strip-cell">${card}${play ? `<span class="strip-over"><button class="strip-play" ${play} aria-label="Play ${esc(title)}" title="Play">${icon("play")}</button></span>` : ""}${titleAttrs ? `<button class="card-title title-link" ${titleAttrs} title="Go to ${esc(title)}">${esc(title)}</button>` : ""}${links ? `<div class="card-sub strip-links">${links}</div>` : ""}</div>`;
}

/* ---------- infinite loading ----------
   Long lists (browse lists, Albums / Artists / Tracks, History) load 100
   rows at a time. Each draws an end-of-list marker (a "sentinel", followed by
   a spinner) while there's more; the pager loads the next page when the marker
   comes within LIST_AHEAD of the bottom of the view (or of the right end of a
   strip scrolling across, sideways.js). Only the page showing
   loads, so one watcher serves them all. A list opened at a letter (A–Z) also
   has a marker at its start, with a watcher of its own (pagerBefore): the rows
   before it load as you near the top. */
const LIST_AHEAD = "2000px";
const makePager = () => ({
  observer: null,
  // After a list is drawn: watch its marker (if it has one).
  watch(page, sel, load) {
    this.stop();
    const s = view.querySelector(sel);
    if (!s) return;
    this.observer = new IntersectionObserver((en) => {
      if (en.some((x) => x.isIntersecting) && cur() === page) load();
    }, { root: s.closest(".hstrip") || view, rootMargin: LIST_AHEAD });
    this.observer.observe(s);
  },
  // After rows were added to the end: drop the marker (and its spinner) when
  // everything's here, or, if the marker is still close (short rows), go
  // straight on to the next page.
  added(page, sel, load, more) {
    const s = view.querySelector(sel);
    if (!s) return;
    if (!more) {
      this.stop();
      if (s.nextElementSibling && s.nextElementSibling.classList.contains("spinner")) s.nextElementSibling.remove();
      s.remove();
      return;
    }
    const strip = s.closest(".hstrip"), far = strip ? s.getBoundingClientRect().left - strip.getBoundingClientRect().right : s.getBoundingClientRect().top - view.getBoundingClientRect().bottom;
    if (far < parseInt(LIST_AHEAD, 10)) {
      setTimeout(() => { if (cur() === page) load(); }, 0);
    } else this.watch(page, sel, load); // afresh: someone quick is back at the end before the browser saw the marker leave, and it wouldn't say so
  },
  stop() { if (this.observer) this.observer.disconnect(); this.observer = null; },
});
const pager = makePager(), pagerBefore = makePager();
// The end-of-list marker a paged list draws while there's more to load.
const sentinelHTML = (id) => `<div class="sentinel" id="${id}"></div><div class="spinner"></div>`;
