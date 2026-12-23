"use strict";
// Roon Web: An artist's page with one row of albums, fitted to the window's height, Similar artists and all.
// Plain script sharing one global scope with the others; index.html loads them in order.

// Only as much as it takes: first less space around the headings, then smaller covers under Appearances
// and photos under Similar artists, then the albums' own covers too. Where even the smallest don't fit
// (a low window, or a large banner above), or with more rows of albums, the page scrolls as it always did.
// An open biography or Top 10 doesn't count: opening one moves what's below it and resizes nothing.
const ArtistFit = {
  steps: [ // the least each may be, in pixels, one step after the other
    { app: 100, sim: 80 },
    { cover: 120, app: 84, sim: 64 },
  ],
};
function fitArtist(page) {
  const main = view.querySelector(".page-main") || view.querySelector(".page"), more = $("#deepMore");
  if (!main || cur() !== page) return;
  const asItWas = () => { main.classList.remove("fits"); for (const v of ["--fit-cover", "--fit-app", "--fit-sim"]) main.style.removeProperty(v); };
  asItWas();
  if (!more || !more.firstElementChild || phoneScreen.matches) return;
  const cards = [...main.querySelectorAll("#listBody .card")];
  if (!cards.length || cards.some((c) => c.offsetTop !== cards[0].offsetTop)) return;

  const folds = () => ["#deepBlind", "#topBody"].reduce((n, q) => { const e = main.querySelector(q); return n + (e && !e.hidden ? e.offsetHeight : 0); }, 0);
  const top = view.getBoundingClientRect().top;
  const over = () => Math.ceil(more.getBoundingClientRect().bottom - top + view.scrollTop - folds() - view.clientHeight + 8);
  if (over() <= 0) return;
  const width = (q) => { const e = main.querySelector(q); return e ? e.getBoundingClientRect().width : 0; };
  const now = { cover: width("#listBody .art"), app: width(".app-art"), sim: width(".sim-art") };
  main.classList.add("fits");
  for (const least of ArtistFit.steps) {
    // Narrower covers can give their names a second line, so it's measured again
    for (let i = 0, left; i < 4 && (left = over()) > 0; i++) {
      const give = Object.entries(least).map(([k, min]) => [k, Math.max(0, now[k] - min)]), all = give.reduce((n, [, g]) => n + g, 0);
      if (!all) break;
      for (const [k, g] of give) {
        if (!g) continue;
        now[k] -= Math.min(g, left * g / all);
        main.style.setProperty(`--fit-${k}`, `${Math.floor(now[k])}px`);
      }
    }
    if (over() <= 0) return;
  }
  asItWas(); // no use
}
// The window, the menu, the queue or the split view's bar changed the room (each sends a resize)
let artistFitFrame = 0;
window.addEventListener("resize", () => {
  cancelAnimationFrame(artistFitFrame);
  artistFitFrame = requestAnimationFrame(() => { const page = cur(); if (page && page.kind === "list" && $("#deepMore")) fitArtist(page); });
});
