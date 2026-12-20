"use strict";
// Roon Web: windowing for the big lists (Albums, Artists, Tracks, Composers…).
// Plain script sharing one global scope with the others; index.html loads it after components.js.
//
// A list of thousands of rows or cards is thousands of DOM nodes, most of them far off screen.
// Once a list has WINDOW_MIN rows, each row or card that is further than WINDOW_MARGIN from the
// visible part of the page (or of a strip scrolling across, sideways.js) is swapped for an empty placeholder of the same height, and swapped back
// when it comes near again. The list keeps its length (so the scroll bar and scroll position hold)
// and the renderers don't change: a row's own HTML is kept on its placeholder and put back as it was.
// A row someone is focused in is left alone. Lists shorter than WINDOW_MIN are never touched, and
// without IntersectionObserver nothing happens.

const WINDOW_MIN = 300;
const WINDOW_MARGIN = "3000px 0px";
const WINDOW_MARGIN_ACROSS = "0px 3000px";
const WINDOW_ITEM = ".frow, .row, .card, .wblock, .fgroup"; // what a list is made of (not its header, nor its end marker); an image wall: blocks of pictures; Tracks: an album's group

const windowing = {
  observer: null,
  seen: new WeakSet(),

  // A list is redrawn from scratch: forget everything watched.
  reset() {
    if (this.observer) this.observer.disconnect();
    this.observer = null;
    this.seen = new WeakSet();
  },

  // After rows were drawn or added in `container`: watch the ones not watched yet.
  watch(container, min = WINDOW_MIN) {
    if (!container || container.children.length < min || typeof IntersectionObserver === "undefined") return;
    if (!this.observer) {
      const strip = container.closest(".hstrip");
      this.observer = new IntersectionObserver((en) => this.changed(en), { root: strip || view, rootMargin: strip ? WINDOW_MARGIN_ACROSS : WINDOW_MARGIN });
    }
    for (const el of container.children) if (el.matches(WINDOW_ITEM)) this.track(el);
  },

  track(el) {
    if (this.seen.has(el)) return;
    this.seen.add(el);
    this.observer.observe(el);
  },

  changed(entries) {
    for (const e of entries) {
      const el = e.target;
      if (!el.isConnected) { this.observer.unobserve(el); continue; } // the page was redrawn
      if (e.isIntersecting) { if (el.dataset.wh !== undefined) this.inflate(el); }
      else if (el.dataset.wh === undefined) this.deflate(el, e.boundingClientRect.height);
    }
  },

  deflate(el, height) {
    if (!(height > 0) || el.contains(document.activeElement)) return; // not measured, or in use
    const ph = document.createElement("div");
    ph.className = "wph";
    ph.setAttribute("aria-hidden", "true");
    if (el.style.width) ph.style.width = el.style.width; // a block of a wall across: how wide it is
    else ph.style.height = el.style.height || `${height}px`; // (a block of a wall says how high it is, also at another width)
    ph.dataset.wh = el.outerHTML;
    this.observer.unobserve(el);
    el.replaceWith(ph);
    this.track(ph);
  },

  inflate(ph) {
    const html = ph.dataset.wh;
    ph.insertAdjacentHTML("afterend", html);
    const el = ph.nextElementSibling;
    this.observer.unobserve(ph);
    ph.remove();
    this.track(el);
  },
};
