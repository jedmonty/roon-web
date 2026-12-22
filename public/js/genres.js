"use strict";
// Roon Web: A genre's own page: title, shelves and subgenres.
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
  const sub = [parent && `Subgenre of ${esc(parent)}`, page.list.subtitle && esc(clean(page.list.subtitle))].filter(Boolean).join(" · ");
  view.innerHTML = `<div class="page genre-page">
    <div class="title-row"><h1 class="page-title">${esc(title)}</h1><span class="title-btns" id="genreView"></span>${playItem ? playButtonsHTML() : ""}</div>
    ${sub ? `<p class="page-sub">${sub}</p>` : ""}
    <div class="genre-bar" id="genreBar"></div>
    <div id="genreBody"></div>
  </div>`;
  setTitle(title);
  renderGenreBody(page);
}
// Below the title: shelves with the subgenres after them, or the mosaic with those above it (genre-mosaic.js).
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
  loadGenreShelves(page);
}

/* ---------- the shelves ---------- */

async function loadGenreShelves(page) {
  if (!page.shelves) {
    const path = genrePathOf(page);
    try { page.shelves = await api("/api/genre-shelves", { session: S.session, path }); }
    catch { page.shelves = { albums: [], artists: [] }; }
  }
  if (cur() !== page) return;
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
