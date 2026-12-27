"use strict";
// Roon Web: Albums / Artists / Tracks: favourites, sorting and infinite loading.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ---------- favourites filter (Albums, Artists, Composers and Tracks pages) ---------- */
// The heart beside the page title shows only hearted albums / artists / composers / tracks. Roon's
// browse lists can't be filtered, so the favourites come from deep-roon (via
// the connector) and are drawn here. The choice is remembered per page.
const FAV_PAGES = { albums: "albums", artists: "artists", composers: "composers", tracks: "tracks" };
const Library = {
  // The heart on Albums / Tracks, remembered per page
  favOn: Object.fromEntries(Object.keys(FAV_PAGES).map((id) => [id, lsGet(`roonweb.fav.${id}`) === "on"])),
};
function favToggleHTML(id, on = !!Library.favOn[id]) {
  const label = on ? `Showing favourite ${id} only; show all` : `Show favourite ${id} only`;
  return `<button class="fav-toggle${on ? " on" : ""}" data-action="fav-toggle" data-nav="${id}" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("heart")}</button>`;
}
ACTIONS["fav-toggle"] = (a) => (cur().only ? favouritesHere(cur()) : toggleFavourites(a.dataset.nav));
function toggleFavourites(id) {
  if (!FAV_PAGES[id]) return;
  Library.favOn[id] = !Library.favOn[id];
  lsSet(`roonweb.fav.${id}`, Library.favOn[id] ? "on" : "off");
  Library.refresh = true; // the next load reads the list afresh: the heart doubles as a refresh
  S.replaceNext = true; // same page, filtered: no new history entry
  openNav(id);
}
// On the albums or artists of one genre (or decade …) the heart is for that page only, and not remembered.
function favouritesHere(page) {
  page.all = !page.all;
  Library.refresh = true;
  Library.frame = null; // the title row too, for its button
  loadAfresh(page);
}
// Sortable library pages (Albums, Artists, Tracks): the columns or
// fields each can sort by, first = default. Clicking one sorts by it A to Z
// (▲), or newest or most first where that's what it's for (▼); clicking it
// again reverses. Remembered per page, per browser.
const LIB_SORTS = {
  albums: { title: "Album", artist: "Artist", released: "Year", added: "Recently added", most_played: "Most played" },
  artists: { name: "Name", albums: "Albums" },
  tracks: { title: "Track name", artist: "Artist", album: "Album", released: "Year", most_played: "Plays", last_played: "Last played" },
};
const mostFirst = (kind, by) => (kind === "albums" && by === "added") || by === "most_played" || by === "last_played";
// The sorts that are by a name, where the A–Z button can jump to a letter.
const BY_NAME = { albums: ["title", "artist"], artists: ["name"], tracks: ["title", "artist", "album"] };
// Extra track columns (Tracks and History), shown left to right as the
// table gets wide enough (see the container queries in app.css).
const fmtPlays = (n) => (n == null ? "" : fmtNum(n));
const fmtLast = (ms) => (ms ? timeAgo(ms) : "");
const fullDate = (ms) => (ms ? new Date(ms).toLocaleString() : "");
const fmtKB = (bytes) => (bytes ? `${fmtNum(Math.max(1, Math.round(bytes / 1024)))} KB` : "");
function extraCellsHTML(t) {
  return `<span class="f-x f-year">${esc(t.year || "")}</span>
    <span class="f-x f-plays">${t.plays === 0 ? "" : fmtPlays(t.plays)}${playsBarHTML(t.plays)}</span>
    <span class="f-x f-last" title="${esc(fullDate(t.last_played))}">${esc(fmtLast(t.last_played))}</span>
    <span class="f-x f-format" title="${esc(t.format || "")}">${esc(t.format || "")}</span>`;
}
// A column's sort button (Tracks, and a playlist's tracks): ▲ A to Z, ▼ reversed.
// `cycle`: a third click goes back to the list's own order (a playlist's).
function sortButtonHTML(names, by, sort, attr, cycle = false) {
  const on = sort && sort.by === by;
  const dir = on ? (sort.asc ? "ascending" : "descending") : "none";
  const next = on ? (!sort.asc && cycle ? " (playlist order next)" : " (reverse next)") : "";
  return `<button class="fsort${on ? " on" : ""}" ${attr}="${by}" aria-sort="${dir}" title="Sort by ${names[by].toLowerCase()}${next}">${names[by]}<span class="fsort-arrow">${on ? (sort.asc ? "▲" : "▼") : ""}</span></button>`;
}
function libSort(kind) {
  const opts = LIB_SORTS[kind];
  try {
    const s = JSON.parse(lsGet(`roonweb.sort.${kind}`) || "null");
    if (s && opts[s.by]) return { by: s.by, asc: s.asc !== false };
  } catch {}
  return { by: Object.keys(opts)[0], asc: true };
}
function sortLibrary(page, by) {
  if (!LIB_SORTS[page.favKind] || !LIB_SORTS[page.favKind][by]) return;
  page.sort = page.sort && page.sort.by === by ? { by, asc: !page.sort.asc } : { by, asc: !mostFirst(page.favKind, by) };
  if (!page.only) lsSet(`roonweb.sort.${page.favKind}`, JSON.stringify(page.sort));
  loadAfresh(page);
}
function loadAfresh(page) {
  page.items = page.kept = null;
  page.total = 0;
  page.start = 0;
  page.jumped = null;
  page.gen = (page.gen || 0) + 1; // answers for the old order are dropped
  renderFavourites(page);
  view.scrollTop = 0;
  loadFavourites(page, true);
}
// What's typed in the filter box: only rows with those words. The rows shown stay until the new ones are in.
async function filterLibrary(page, text) {
  const q = text.trim();
  if (q === page.q) return;
  page.q = q;
  page.start = 0;
  page.jumped = null;
  page.gen = (page.gen || 0) + 1;
  setBusy(true);
  try { await loadFavourites(page, true); } finally { if (page.q === q) setBusy(false); }
  if (cur() !== page || page.q !== q) return;
  view.scrollTop = 0;
  if (page.error && page.items.length) toast(page.error); // the rows still shown aren't filtered
}
// The list this page shows, as the connector needs to hear it.
function listQuery(page, extra) {
  const q = new URLSearchParams({ kind: page.favKind });
  if (page.all) q.set("all", "1");
  if (page.sort) { q.set("sort", page.sort.by); q.set("asc", page.sort.asc ? "1" : "0"); }
  if (page.q) q.set("q", page.q);
  for (const [k, v] of Object.entries({ ...page.only, ...extra })) q.set(k, v);
  return q;
}

/* The albums of one genre, label and/or decade ({ genre, label, decade }), or the artists of a genre, as
   opened from Discover or with More on a genre's page: the Albums or Artists page, with only those.
   The same for the tracks that credit an artist ({ artist }), from their page: the Tracks page. */
function narrowName({ genre, label, decade, artist }, kind) {
  if (artist) return `${artist} Tracks`;
  if (genre) return `${decade ? `${decade}s ` : ""}${genre} ${kind === "artists" ? "Artists" : "Albums"}`;
  if (label) return decade ? `${label} in the ${decade}s` : label;
  return `The ${decade}s`;
}
const narrowRoute = ({ genre, label, decade, artist }, kind) => artist ? `/only/tracks/artist/${enc(artist)}` : `/only/${kind === "artists" ? "artists/" : ""}${[...(genre ? ["genre", genre] : label ? ["label", label] : ["decade"]), ...(decade ? [decade] : [])].map(enc).join("/")}`;
// …and back from an address: ["genre", "Art Rock", "1970"] (null if it makes no sense)
function narrowFrom([what, ...rest]) {
  if (what === "tracks") return rest[0] === "artist" && rest[1] ? { artist: rest[1] } : null;
  if (what === "artists") return rest[0] === "genre" && rest[1] ? { genre: rest[1] } : null;
  const decade = (d) => (/^\d{3}0$/.test(d || "") ? { decade: Number(d) } : {});
  if (what === "decade") return /^\d{3}0$/.test(rest[0] || "") ? decade(rest[0]) : null;
  return (what === "genre" || what === "label") && rest[0] ? { [what]: rest[0], ...decade(rest[1]) } : null;
}
const narrowedPage = (only, kind) => ({ kind: "favs", nav: NAV.find((n) => n.id === kind), favKind: kind, all: true, only, sort: libSort(kind), items: null, total: 0, start: 0, q: "" });
function openNarrowed(only, kind = "albums") {
  const from = cur();
  ++S.token;
  keepPlace(from);
  S.stack.push(narrowedPage(only, kind));
  render();
  view.scrollTop = 0;
  navigated(cur(), narrowRoute(only, kind));
  return loadFavourites(cur(), true);
}

/* A–Z: a letter's place in a long list sorted by name. Albums, Artists and Tracks then start there,
   and what's before it loads as you scroll back. Composers is Roon's own list, all of it on the page
   (sorted by surname, features/browse.js): there A–Z scrolls to the letter. */
const LETTERS = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const canJump = (page) => page.total > 100 && !!page.sort && BY_NAME[page.favKind].includes(page.sort.by);
const COMPOSERS_AZ = 40; // composers on the page before it has an A–Z button: more than a screenful or so
const canJumpInList = (page) => page.kind === "list" && page.hierarchy === "composers" && S.stack.length === 1
  && page.items.length > COMPOSERS_AZ && !page.items.some((x) => x.hint === "header");
const azButtonHTML = () => `<button class="az-btn" data-action="letters" aria-haspopup="true" title="Jump to a letter">A–Z</button>`;
ACTIONS.letters = (a) => {
  const page = cur();
  if (S.pop && S.pop.kind === "letters") return closePopover();
  openPopover(a, "letters", `<div class="pop-title">Jump to</div><div class="az-grid">${LETTERS.map((l) =>
    `<button data-letter="${l}" aria-label="${l === "#" ? "Numbers and symbols" : l}">${l}</button>`).join("")}</div>`, {
    onPick: (b) => { closePopover(true); (page.kind === "list" ? jumpInList : jumpToLetter)(page, b.dataset.letter); },
  });
};
// Composers: the first one under the letter (or after it, when none is) comes to the top of the
// screen, or the start of the strip scrolling across; with the filter box, among those it shows.
// Which letter a composer is under is worked out as on the image wall (sort-letters.js): by surname. From
// the whole list, not only what the filter shows: filtered to "Johann", the names alone can't say that.
function jumpInList(page, letter) {
  if (cur() !== page) return;
  const shown = sectionsOf(page).flatMap((s) => s.items);
  if (!shown.length) return;
  const ranks = SortLetters.ranks(page.items.map((x) => SortLetters.plain(clean(x.title))), true), want = LETTERS.indexOf(letter);
  let n = shown.findIndex(({ i }) => ranks[i] !== null && ranks[i] >= want);
  if (n < 0) n = shown.length - 1; // after the last one: the end of the list
  if (view.querySelector(".wall")) return wallToLetter(page, want, n);
  const strip = stripOf();
  Object.assign(page, { scroll: view.scrollTop, side: strip ? strip.scrollLeft : 0, place: { n, top: 0 } });
  returnToPlace(page);
}
// The rows on screen stay until the letter's are in. If another letter is picked meanwhile, that one counts.
async function jumpToLetter(page, letter) {
  const gen = page.gen || 0, turn = page.jumps = (page.jumps || 0) + 1;
  const wanted = () => cur() === page && gen === (page.gen || 0) && turn === page.jumps;
  setBusy(true);
  try {
    const { offset } = await api(`/api/favourites/jump?${listQuery(page, { letter })}`);
    if (!wanted()) return;
    const r = await api(`/api/favourites?${listQuery(page, { offset })}`);
    if (!wanted()) return;
    // (gen: rows still on their way for the old place are dropped)
    Object.assign(page, { items: r.rows, total: r.total, start: offset, jumped: { place: offset, letter }, kept: null, error: null, loading: false, gen: gen + 1, wall: null });
    renderFavourites(page);
    showListStart();
  } catch (e) { if (wanted()) toast(e.message); }
  finally { if (turn === page.jumps) setBusy(false); }
}
// Scroll the title and filter box away, so the list's first row is right under the sort bar. (Across, the strip starts with it.)
function showListStart() {
  const strip = stripOf();
  if (strip) { view.scrollTop = 0; strip.scrollLeft = 0; return; }
  const head = view.querySelector(".fsortbar, .fhead");
  view.scrollTop = 0; // the bar in its own place, not held at the top
  if (head) view.scrollTop = head.getBoundingClientRect().top - view.getBoundingClientRect().top;
}
// Opened at a letter: the rows before it, 100 at a time, as the list nears its start (pagerBefore).
// What's on screen stays where it is. While more is coming in at the end, this waits for it.
async function loadEarlier(page) {
  if (!page || page.kind !== "favs" || !page.start || !page.items) return;
  if (page.loading) { page.wantEarlier = true; return; }
  page.loading = true;
  const gen = page.gen || 0, from = Math.max(0, page.start - 100);
  try {
    const r = await api(`/api/favourites?${listQuery(page, { offset: from })}`);
    if (cur() !== page || gen !== (page.gen || 0)) return;
    const added = page.start - from;
    page.items = r.rows.slice(0, added).concat(page.items);
    page.start = from;
    // What was on screen stays there: the same row or cover at the same place. (A wall's blocks are as
    // high as they'll be when drawn, so there the same distance from the end will do.)
    const was = view.querySelector(".wall") ? null : rowInView();
    const strip = stripOf(), after = strip ? strip.scrollWidth - strip.scrollLeft : view.scrollHeight - view.scrollTop;
    renderFavourites(page);
    if (was) return backToRow(was, added);
    const now = stripOf();
    if (now) now.scrollLeft = now.scrollWidth - after;
    else view.scrollTop = view.scrollHeight - after;
  } catch (e) { toast(e.message); }
  finally { if (gen === (page.gen || 0)) page.loading = false; }
}
// The first row or cover in view (along a strip, scrolling across), which of the page's items it is, and how
// far it is from the start of the view. (By item: in album groups one element holds several rows.)
const shownRows = () => [...view.querySelectorAll(".fgrid .card, .ftable .frow")];
const itemOfRow = (el) => Number(el.matches(".frow") ? el.dataset.favTrack : (el.querySelector("[data-fav-open]") || el).dataset.favOpen);
function rowInView() {
  const a = listAxis(), top = a.box.getBoundingClientRect()[a.from];
  const el = shownRows().find((x) => x.getBoundingClientRect()[a.to] > top);
  return el ? { i: itemOfRow(el), at: el.getBoundingClientRect()[a.from] - top } : null;
}
// …and the same one back there once `added` items came in before it. Covers off screen have only a guessed size
// (content-visibility in app.css): those near it are drawn now, at their real size, and it's put back again.
function backToRow(was, added) {
  const a = listAxis(), box = a.box.getBoundingClientRect(), top = box[a.from], size = box[a.size];
  const rows = shownRows(), el = rows.find((x) => itemOfRow(x) === was.i + added);
  if (!el) return;
  const land = () => { a.box[a.pos] += el.getBoundingClientRect()[a.from] - top - was.at; };
  land();
  for (const x of rows) { const r = x.getBoundingClientRect(); if (r[a.to] > top - 2 * size && r[a.from] < top + 3 * size) x.style.contentVisibility = "visible"; }
  land();
}
const moreBelow = (page) => page.start + page.items.length < page.total;
async function loadFavourites(page, reset) {
  if (page.loading && !reset) return;
  page.loading = true;
  const gen = page.gen || 0;
  const had = reset ? 0 : (page.items || []).length;
  try {
    const refresh = reset && Library.refresh;
    if (refresh) Library.refresh = false;
    const r = await api(`/api/favourites?${listQuery(page, { offset: page.start + had, ...(refresh ? { refresh: "1" } : {}) })}`);
    if (!S.stack.includes(page) || gen !== (page.gen || 0)) return;
    const showing = page.kept && r.total === page.total && sameRows(r.rows, page.items);
    page.kept = null;
    page.total = r.total;
    if (page.favKind === "tracks") page.uncounted = r.counted === false ? { error: r.counting === false ? r.count_error : null } : page.uncounted && !reset ? page.uncounted : null;
    if (reset || !page.items) Object.assign(page, { items: r.rows, wall: null });
    else page.items = page.items.concat(r.rows);
    page.error = null;
    if (reset && !page.only && !page.q && !page.start && !showing) keepList(page.favKind, String(listQuery(page)), r.total, r.rows);
    if (reset && !showing) page.grouping = null; // (tracks-view.js: decided on the rows it starts with)
    if (showing && cur() === page) { // as it was last time: it's on the screen already
      page.loading = false;
      sayListed(page);
      waitForPlays(page);
      fillTrackShelves(page);
      return pager.added(page, "#fSentinel", () => loadFavourites(page, false), moreBelow(page));
    }
  } catch (e) {
    if (cur() !== page || gen !== (page.gen || 0)) return;
    if (page.kept) page.items = page.kept = null;
    // The whole list without Deep Roon: fall back to Roon's own (unsortable) list.
    if (page.all && !page.only && !(page.items && page.items.length)) { page.loading = false; S.replaceNext = true; return openNav(page.favKind, { browse: true }); }
    page.error = e.message;
    if (!page.items) page.items = [];
  } finally { if (gen === (page.gen || 0)) page.loading = false; }
  if (cur() !== page) return; // drawn when they're back
  // A further page: add its rows to the end (redrawing thousands of rows on
  // every page made long lists stutter). The first page draws the whole view.
  if (!(had && !page.error && appendFavourites(page, had))) keepScroll(() => renderFavourites(page));
  if (page.wantEarlier && !page.loading) { page.wantEarlier = false; setTimeout(() => loadEarlier(page), 0); }
}
function appendFavourites(page, from) {
  const box = view.querySelector(page.favKind === "tracks" ? ".ftable" : isWall(page) ? ".wall" : ".fgrid .grid:not(.before)");
  if (!box) return false;
  if (isWall(page)) growWall(page);
  else if (page.favKind === "tracks") { appendTracks(page, from, box); windowing.watch(box); } // in album groups, or with headings: tracks-view.js
  else {
    const rowHTML = { albums: favAlbumCardHTML, artists: libArtistCardHTML }[page.favKind];
    box.insertAdjacentHTML("beforeend", page.items.slice(from).map((x, k) => rowHTML(x, from + k)).join(""));
    watchCards();
  }
  pager.added(page, "#fSentinel", () => loadFavourites(page, false), moreBelow(page));
  return true;
}
// Covers: one grid, or after A–Z two. The letter's covers start a row of their own, and those before
// it (loading as you scroll up) fill a grid above, which only ever grows at its start: what's on
// screen doesn't move, and 100 more covers before never shift the letter's along its rows.
function cardGrids(page, rowHTML) {
  const { items } = page, split = page.jumped && page.start < page.jumped.place ? page.jumped.place - page.start : 0;
  const grid = (cls, from, to) => `<div class="${cls}">${items.slice(from, to).map((x, k) => rowHTML(x, from + k)).join("")}</div>`;
  return (split ? grid("grid before", 0, split) : "") + grid("grid", split, items.length);
}
// Rows far off screen are put away once the list is long, counting both grids
function watchCards() {
  const grids = [...view.querySelectorAll(".fgrid .grid")], n = grids.reduce((s, g) => s + g.children.length, 0);
  for (const g of grids) windowing.watch(g, n >= WINDOW_MIN ? 0 : WINDOW_MIN);
}
const favAlbumCardHTML = (a, i) => coverCard({
  ...coverSizes((w) => thumb(a.image_src, w)), title: a.title, sub: `${clean(a.artist || "")}${a.year ? ` · ${a.year}` : ""}`,
  open: `data-fav-open="${i}"`, play: `data-fav-play="${i}"`, more: `data-fav-more="${i}"`,
});
const libArtistCardHTML = (a, i) => coverCard({
  ...coverSizes((w) => thumb(a.image_src, w)), round: true, title: a.name,
  sub: a.albums ? `${fmtNum(a.albums)} album${a.albums === 1 ? "" : "s"}` : "",
  open: `data-lib-artist="${i}"`,
});
// inGroup: under its album's cover (tracks-view.js). On a phone its line then says only who, if that's not whose album it is.
function favTrackRowHTML(t, i, inGroup) {
  // Under its album's heading, the artist only where it's another than the album's, and no year
  const group = inGroup === true, guest = group && clean(t.artist || "") && clean(t.artist) !== clean(t.album_artist || t.artist);
  const by = group ? (guest ? artistLinks(t.artist) : "") : trackLinksHTML(t.artist, t.album, t.album_artist);
  const play = `<button class="f-play" data-action="track-play" data-i="${i}" aria-label="Play ${esc(t.title)}" title="Play">${icon("play")}</button>`;
  return `<div class="frow${isPlayingTrack(t) ? " playing" : ""}" data-fav-track="${i}" tabindex="0" role="button" aria-label="${esc(t.title)}">
    ${t.image_src ? `<img class="f-art" loading="lazy" decoding="async" src="${esc(thumb(t.image_src, 128))}" alt="">` : `<span class="f-art"></span>`}
    <span class="f-title"><span class="f-line"><span class="f-name">${esc(t.title)}</span>${hiResBadgeHTML(t.format)}${group ? play : ""}</span>${by ? `<span class="f-mobile">${by}</span>` : ""}</span>
    <span class="f-artist">${group && !guest ? "" : artistLinks(t.artist || "")}</span>
    <span class="f-album">${albumLink(t.album, t.album_artist || t.artist)}</span>
    ${extraCellsHTML(group ? { ...t, year: "" } : t)}
    <span class="f-x f-size">${fmtKB(t.size)}</span>
    <span class="f-len">${esc(t.length || "")}</span>
    <button class="h-more" data-fav-more="${i}" aria-label="Actions for ${esc(t.title)}">${icon("more")}</button>${group ? "" : play}
  </div>`;
}
// The play button on a row's cover (or beside its name, in an album's group): just that track
ACTIONS["track-play"] = (a) => {
  const page = cur(), i = Number(a.dataset.i), go = (t) => { if (t) playTracks([t.key], "now", `Playing ${clean(t.title)}`); };
  if (page.kind !== "favs" && page.kind !== "later") return go(listedArtistTracks(page)[i]); // artist-tracks.js
  const t = page.items && page.items[i];
  if (t) withKey(page, t, go);
};
// Under the title: how many there are (and on Tracks, that their plays aren't counted yet)
function sayListed(page) {
  const unit = { albums: "album", artists: "artist", tracks: "track" }[page.favKind], what = page.all ? unit : `favourite ${unit}`, el = view.querySelector(".page-sub");
  if (el) el.textContent = page.items ? `${fmtNum(page.total)} ${what}${page.total === 1 ? "" : "s"}${page.q ? ` matching “${page.q}”` : ""}${uncountedText(page)}` : page.all ? "" : "Favourites";
}
function renderFavourites(page) {
  const nav = page.nav;
  const title = page.only ? narrowName(page.only, page.favKind) : nav.pageTitle || nav.title;
  setTitle(title);
  const items = page.items;
  const unit = { albums: "album", artists: "artist", tracks: "track" }[page.favKind];
  // Sort buttons: the table's column headers on Tracks (Length doesn't
  // sort), a bar of the same buttons above the grid on Albums / Artists.
  const names = LIB_SORTS[page.favKind] || {};
  const sortHead = (by) => sortButtonHTML(names, by, page.sort, "data-fav-sort");
  const az = items && canJump(page) ? azButtonHTML() : "";
  const head = page.favKind === "tracks" ? trackHeadHTML(page, az, sortHead) // tracks-view.js
    : `<div class="fsortbar"><span class="fsortbar-label">Sort by</span>${Object.keys(names).map(sortHead).join("")}${az}</div>`;
  const earlier = items && items.length && page.start ? `<div class="sentinel" id="fEarlier"></div>` : ""; // opened at a letter: the marker for what's before it
  // Scrolling across (sideways.js): the covers or the wall in a strip, with the markers for what's before and after in it
  const across = !!(items && items.length && isSideways(page));
  const list = (html) => (across ? `<div class="hstrip">${earlier}${html}${moreBelow(page) ? sentinelHTML("fSentinel") : ""}</div>` : earlier + html);
  let body;
  if (items == null) body = head + `<div class="spinner"></div>`;
  else if (page.error && !items.length) body = `<div class="empty"><div><h2>Couldn’t load ${page.all ? `${unit}s` : "favourites"}</h2><p>${esc(page.error)}</p></div></div>`;
  else if (!items.length && page.q) body = `<div class="empty"><div><h2>Nothing matches “${esc(page.q)}”</h2><p>The filter looks for words in ${page.favKind === "artists" ? "the artist’s name" : "the title and the artist"}.</p></div></div>`;
  else if (!items.length) body = page.all ? `<div class="empty"><p>No ${unit}s.</p></div>` : `<div class="empty"><div><h2>No favourite ${unit}s ${page.only ? "here" : "yet"}</h2><p>Heart ${unit}s in Roon and they’ll show up here.</p></div></div>`;
  else if (playsMosaicOn(page)) body = mosaicBoxHTML({ albums: "album", artists: "artist" }[page.favKind]); // listening-mosaic.js
  else if (isWall(page)) body = `<div class="fgrid">${head}${list(wallBoxHTML)}</div>`;
  else if (page.favKind === "albums") body = `<div class="fgrid">${head}${list(cardGrids(page, favAlbumCardHTML))}</div>`;
  else if (page.favKind === "artists") body = `<div class="fgrid">${head}${list(cardGrids(page, libArtistCardHTML))}</div>`;
  else body = trackShelvesBoxHTML(page) + tracksTableHTML(page, head, earlier);
  windowing.reset();
  // The title and the filter box are drawn once and stay, so typing in the box is never interrupted.
  if (!Library.frame || Library.frame.page !== page || !Library.frame.el.isConnected) {
    view.innerHTML = `<div class="page wide${fullPage(page.favKind) ? " full" : ""}">
      <div class="title-row"><h1 class="page-title">${esc(title)}</h1><span class="title-btns">${FAV_PAGES[page.favKind] ? favToggleHTML(page.favKind, page.only ? !page.all : undefined) : ""}${wallId(page) ? wallToggleHTML(wallId(page)) + playsMosaicToggleHTML(wallId(page)) + (playsMosaicOn(page) ? "" : sidewaysToggleHTML(wallId(page))) : ""}${page.favKind === "tracks" ? tracksMosaicToggleHTML() + tracksPlayHTML() : ""}</span>
        <label class="lib-filter">${icon("search")}<input id="libFilter" type="search" placeholder="Filter ${unit}s" aria-label="Filter ${unit}s" value="${esc(page.q)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"></label></div>
      <p class="page-sub" role="status"></p>
      <div class="fav-body"></div>
    </div>`;
    Library.frame = { page, el: view.firstElementChild };
  }
  const frame = Library.frame.el, bodyEl = frame.querySelector(".fav-body");
  sayListed(page);
  keepFocus(bodyEl, () => { bodyEl.innerHTML = body + (items && moreBelow(page) && !across && !playsMosaicOn(page) ? sentinelHTML("fSentinel") : ""); });
  fitStrip();
  if (view.querySelector(".wall")) drawWall(page);
  else if (view.querySelector(".ftable")) { windowing.watch(view.querySelector(".ftable")); fitTrackHead(); }
  else watchCards();
  if (view.querySelector(".lmosaic")) drawPlaysMosaic(page);
  waitForPlays(page);
  fillTrackShelves(page);
  pager.watch(page, "#fSentinel", () => loadFavourites(page, false));
  pagerBefore.watch(page, "#fEarlier", () => loadEarlier(page));
}
const playFavourites = (body, done) => playVia("/api/favourites/play", body, (r) => toast(done, r.undo));
const playTracks = (keys, mode, done) => playFavourites({ kind: "tracks", keys, mode }, done); // in this order
function showFavAlbumActions(page, i, anchor) {
  const al = page.items[i];
  if (al) albumMenu(anchor, al, (go) => withKey(page, al, go));
}
// The … on an album's cover ({ key, title, artist }). Deep Roon plays it by its key; it has no
// radio for an album, so that goes through Roon's own list (home.js).
// ready: calls back with the album once its key is there (kept-lists.js): the menu itself opens at once.
// more: entries for the end of the menu
function albumMenu(anchor, al, ready = null, more = []) {
  actionMenu(anchor, al.title, [...albumEntries(al, ready || undefined), ...more]);
}
// (also the listening mosaic's album card)
const albumEntries = (al, ready = (go) => go(al)) => [
  ...(al.key === null ? ["Play Now", "Add Next", "Queue"].map((title) => ({ title, run: () => playAlbumByName(al.title, clean(al.artist || ""), title) })) // Deep Roon hasn't got it
    : playModes(al.title, (mode, done) => ready((x) => playFavourites({ kind: "album", key: x.key, mode }, done)))),
  { title: "Start Radio", run: () => playAlbumByName(al.title, clean(al.artist || ""), "Start Radio") },
  laterEntry("album", al, al.key === null ? undefined : ready),
];
// most: how many tracks Play From Here goes on for.
// What can be done with track i of a list: play it, play from it (with up to `most` after it), add
// it next, queue it, add it to a playlist. For actionMenu, and the listening mosaic's track card.
// ready: calls back with the tracks and its place among them, once their keys are there. Only what's
// picked waits for that: the menu opens at once.
function favTrackEntries(page, i, most = 60, ready = null) {
  const items = page.items, t = items[i];
  if (!t) return [];
  const when = ready || ((go) => go(items, i));
  const [now, ...adding] = playModes(t.title, (mode, done) => when((rows, k) => playTracks([rows[k].key], mode, done)));
  return [
    now,
    ...(Math.min(most, items.length - i) > 1 ? [{ title: "Play From Here", icon: "playlist", run: () => when((rows, k) => {
      const keys = rows.slice(k, k + most).map((x) => x.key);
      return playTracks(keys, "now", `Playing from ${t.title}, ${keys.length - 1} more queued`);
    }) }] : []),
    ...adding,
    { ...toPlaylistEntry(t), run: (menu) => when((rows, k) => { const { key, title, artist, album } = rows[k]; return toPlaylistEntry({ key, title, artist, album }).run(menu); }) },
    laterEntry("track", t, (go) => when((rows, k) => go(rows[k]))),
  ];
}
// more: entries for the end of the menu. ready: as in favTrackEntries; else for the page's own rows
function showFavTrackActions(page, i, anchor, most = 60, more = [], ready = null) {
  const t = page.items[i];
  if (!t) return;
  const own = (go) => withKey(page, t, (now) => {
    const k = (page.items || []).indexOf(now);
    return k < 0 ? go([now], 0) : go(page.items, k); // (on its own when the list is another one by now)
  });
  actionMenu(anchor, t.title, [...favTrackEntries(page, i, most, ready || own), ...more]);
}

setInterval(() => {
  const page = cur();
  if (!page || page.kind !== "history") return;
  view.querySelectorAll("[data-at]").forEach((el) => { el.textContent = timeAgo(Number(el.dataset.at)); });
}, 60000);

/* ---------- more of a browse list (see the pager in components.js) ---------- */

const hasMore = (page) => page.items.length < (page.list.count || 0);

async function loadMore(page) {
  if (page.loading || !hasMore(page) || cur() !== page) return;
  page.loading = true;
  try {
    const r = await api("/api/load", { ...bbase(page.hierarchy, page), offset: page.items.length, count: 100 });
    if (cur() !== page) return;
    const start = page.items.length;
    const fresh = r.items || [];
    if (!fresh.length) { page.list.count = page.items.length; }
    page.items = page.items.concat(fresh);
    if (page.deepRows) matchPlaylistRows(page); // (lists.js)
    if (isWall(page)) {
      growWall(page);
      return pager.added(page, "#sentinel", () => loadMore(page), hasMore(page));
    }
    const hasHeaders = fresh.some((i) => i.hint === "header");
    const containers = $("#listBody").querySelectorAll(".grid, .rows, .tiles, .ftable");
    const last = containers[containers.length - 1];
    if (!hasHeaders && !page.filter && !page.sort && last && page.lastMode) {
      // Add the new rows to the end of the last section (no redraw).
      last.insertAdjacentHTML("beforeend", itemsInnerHTML(page.lastMode, fresh.map((item, k) => ({ item, i: start + k })), page));
      windowing.watch(last);
      pager.added(page, "#sentinel", () => loadMore(page), hasMore(page));
    } else {
      keepScroll(() => renderListBody(page));
    }
  } catch (e) { toast(e.message); }
  finally { page.loading = false; }
}
