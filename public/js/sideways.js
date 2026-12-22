"use strict";
// Roon Web: scrolling Albums, Artists, Composers and a genre's mosaic sideways instead of down.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* Each of these pages scrolls down (as it always has) or across, as chosen with the button beside its title
   or in Settings; remembered per page. Across, the list is one strip filling the window below the title
   and sort bar: covers with their names fill a few rows from the top down, then the next column; an image
   wall's blocks stand side by side, each read from the top down (wall.js lays them out turned a quarter).
   Loading more (at either end), A–Z, windowing and Back's place work the same way along the strip. A
   mouse wheel turned over the strip moves it across; Page Up / Page Down, Home and End do too. */
const SIDEWAYS = {
  text: 70,          // px under each cover for its name (two lines) and what's under that (app.css: --ct)
  gap: 22,           // px between rows (app.css: the strip's .grid row-gap)
  least: 2, most: 8, // rows of covers
  line: 40,          // px a wheel's line is
};
const Sideways = {
  on: Object.fromEntries([...FULL_WIDTH, "genre"].map((id) => [id, lsGet(`roonweb.sideways.${id}`) === "on"])),
  sizes: null, // watches the strip's height
};
// Whether this page scrolls across (wallId: the albums or artists of one genre are like the whole list)
const isSideways = (page) => !!Sideways.on[wallId(page)] && !playsMosaicOn(page); // (the listening mosaic doesn't scroll)
function setSideways(id, on) { Sideways.on[id] = on; lsSet(`roonweb.sideways.${id}`, onOff(on)); }

function sidewaysToggleHTML(id) {
  const on = !!Sideways.on[id], label = on ? "Scrolls horizontally; scroll vertically instead" : "Scroll horizontally instead of vertically";
  return `<button class="fav-toggle sideways-toggle${on ? " on" : ""}" data-action="sideways-toggle" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("across")}</button>`;
}
// The other way of scrolling the same list, with the cover or picture first in view still first.
ACTIONS["sideways-toggle"] = () => {
  const page = cur(), id = wallId(page);
  if (view.querySelector(".genre-page")) return turnMix(); // a genre's mosaic (genre-mosaic.js)
  if (!id) return;
  keepPlace(page, barHeight());
  setSideways(id, !Sideways.on[id]);
  Library.frame = null; // the title row too, for its button
  render();
  Object.assign(page, { scroll: 0, side: 0 });
  if (page.place) page.place.top = stripOf() ? 0 : barHeight();
  returnToPlace(page);
  const btn = view.querySelector(".sideways-toggle");
  if (btn) btn.focus({ preventScroll: true });
};

// The strip on the page now, if it scrolls across.
const stripOf = () => view.querySelector(".hstrip");

/* ---------- covers with names, in rows ----------
   As many rows as fit the strip's height with covers about the size they have scrolling down; each
   column is as wide as its covers (app.css works that out from --rows and --h). */
// The room in a strip from top to bottom, without its scroll bar (which the container's own size, 100cqb, includes). Not rounded.
const stripHeight = (strip) => strip.getBoundingClientRect().height - (strip.offsetHeight - strip.clientHeight);
function stripRows(height, width) {
  const want = width < 600 ? 128 : Math.max(150, width * .052) + 20; // a cover's side, about (app.css .page.full .grid)
  const rows = Math.round((height + SIDEWAYS.gap) / (want + SIDEWAYS.text + SIDEWAYS.gap));
  return Math.max(SIDEWAYS.least, Math.min(SIDEWAYS.most, rows));
}
// After a strip is drawn: its rows, now and whenever its height changes.
function fitStrip() {
  const strip = stripOf();
  if (Sideways.sizes) Sideways.sizes.disconnect();
  Sideways.sizes = null;
  if (!strip) return;
  const fit = () => {
    const h = stripHeight(strip);
    if (!(h > 0)) return;
    strip.style.setProperty("--h", `${h}px`);
    strip.style.setProperty("--rows", stripRows(h, view.clientWidth));
  };
  fit();
  if (typeof ResizeObserver === "undefined") return;
  Sideways.sizes = new ResizeObserver(fit);
  Sideways.sizes.observe(strip);
}

/* ---------- moving it ---------- */

// Mice have a wheel for going down: over a strip, it goes across (a touchpad's sideways swipe already does).
view.addEventListener("wheel", (e) => {
  const strip = e.target.closest && e.target.closest(".hstrip");
  if (!strip || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
  const by = e.deltaY * (e.deltaMode === 1 ? SIDEWAYS.line : e.deltaMode === 2 ? strip.clientWidth : 1);
  const room = by > 0 ? strip.scrollWidth - strip.clientWidth - strip.scrollLeft : strip.scrollLeft;
  if (room < 1) return; // at its end: the page itself, if it can
  e.preventDefault();
  strip.scrollLeft += by;
}, { passive: false });

// Page Up / Page Down a screen across, Home and End to its ends; not while typing, or on the seek bar.
document.addEventListener("keydown", (e) => {
  const strip = stripOf(), key = e.key;
  if (!strip || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (!["PageDown", "PageUp", "Home", "End"].includes(key)) return;
  if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable], [role=slider], .popover, .panel")) return;
  e.preventDefault();
  const page = strip.clientWidth * .9;
  strip.scrollLeft = key === "Home" ? 0 : key === "End" ? strip.scrollWidth : strip.scrollLeft + (key === "PageDown" ? page : -page);
});
