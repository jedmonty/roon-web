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
const mostFirst = (kind, by) => kind === "albums" && (by === "added" || by === "most_played");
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
    <span class="f-x f-plays">${fmtPlays(t.plays)}</span>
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
  page.items = null;
  page.total = 0;
  page.start = 0;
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

/* A–Z: a letter's place in a long list sorted by name. The list then starts there,
   with a button to show what comes before it. */
const LETTERS = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const canJump = (page) => page.total > 100 && !!page.sort && BY_NAME[page.favKind].includes(page.sort.by);
ACTIONS.letters = (a) => {
  const page = cur();
  if (S.pop && S.pop.kind === "letters") return closePopover();
  openPopover(a, "letters", `<div class="pop-title">Jump to</div><div class="az-grid">${LETTERS.map((l) =>
    `<button data-letter="${l}" aria-label="${l === "#" ? "Numbers and symbols" : l}">${l}</button>`).join("")}</div>`, {
    onPick: (b) => { closePopover(true); jumpToLetter(page, b.dataset.letter); },
  });
};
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
    Object.assign(page, { items: r.rows, total: r.total, start: offset, jumped: { place: offset, letter }, error: null, loading: false, gen: gen + 1, wall: null });
    renderFavourites(page);
    showListStart();
  } catch (e) { if (wanted()) toast(e.message); }
  finally { if (turn === page.jumps) setBusy(false); }
}
// Scroll the title and filter box away, so the list's first row is right under the sort bar.
function showListStart() {
  const head = view.querySelector(".fsortbar, .fhead");
  view.scrollTop = 0; // the bar in its own place, not held at the top
  if (head) view.scrollTop = head.getBoundingClientRect().top - view.getBoundingClientRect().top;
}
ACTIONS["fav-earlier"] = () => loadEarlier(cur());
async function loadEarlier(page) {
  if (!page || page.kind !== "favs" || page.loading || !page.start || !page.items) return;
  page.loading = true;
  const gen = page.gen || 0, from = Math.max(0, page.start - 100);
  try {
    const r = await api(`/api/favourites?${listQuery(page, { offset: from })}`);
    if (cur() !== page || gen !== (page.gen || 0)) return;
    page.items = r.rows.slice(0, page.start - from).concat(page.items);
    page.start = from;
    const below = view.scrollHeight - view.scrollTop; // what was on screen stays there
    renderFavourites(page);
    view.scrollTop = view.scrollHeight - below;
  } catch (e) { toast(e.message); }
  finally { if (gen === (page.gen || 0)) page.loading = false; }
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
    if (cur() !== page || gen !== (page.gen || 0)) return;
    page.total = r.total;
    if (reset || !page.items) Object.assign(page, { items: r.rows, wall: null });
    else page.items = page.items.concat(r.rows);
    page.error = null;
  } catch (e) {
    if (cur() !== page || gen !== (page.gen || 0)) return;
    // The whole list without Deep Roon: fall back to Roon's own (unsortable) list.
    if (page.all && !page.only && !(page.items && page.items.length)) { page.loading = false; S.replaceNext = true; return openNav(page.favKind, { browse: true }); }
    page.error = e.message;
    if (!page.items) page.items = [];
  } finally { if (gen === (page.gen || 0)) page.loading = false; }
  // A further page: add its rows to the end (redrawing thousands of rows on
  // every page made long lists stutter). The first page draws the whole view.
  if (had && !page.error && appendFavourites(page, had)) return;
  const top = view.scrollTop;
  renderFavourites(page);
  view.scrollTop = top;
}
function appendFavourites(page, from) {
  const box = view.querySelector(page.favKind === "tracks" ? ".ftable" : isWall(page) ? ".wall" : ".fgrid .grid");
  if (!box) return false;
  if (isWall(page)) growWall(page);
  else {
    const rowHTML = { tracks: favTrackRowHTML, albums: favAlbumCardHTML, artists: libArtistCardHTML }[page.favKind];
    box.insertAdjacentHTML("beforeend", page.items.slice(from).map((x, k) => rowHTML(x, from + k)).join(""));
    windowing.watch(box);
  }
  pager.added(page, "#fSentinel", () => loadFavourites(page, false), moreBelow(page));
  return true;
}
const favAlbumCardHTML = (a, i) => coverCard({
  src: thumb(a.image_src, 400), title: a.title, sub: `${clean(a.artist || "")}${a.year ? ` · ${a.year}` : ""}`,
  open: `data-fav-open="${i}"`, play: `data-fav-play="${i}"`, more: `data-fav-more="${i}"`,
});
const libArtistCardHTML = (a, i) => coverCard({
  src: thumb(a.image_src, 400), round: true, title: a.name,
  sub: a.albums ? `${fmtNum(a.albums)} album${a.albums === 1 ? "" : "s"}` : "",
  open: `data-lib-artist="${i}"`,
});
function favTrackRowHTML(t, i) {
  return `<div class="frow" data-fav-track="${i}" tabindex="0" role="button" aria-label="${esc(t.title)}">
    ${t.image_src ? `<img class="f-art" loading="lazy" decoding="async" src="${esc(thumb(t.image_src, 128))}" alt="">` : `<span class="f-art"></span>`}
    <span class="f-title"><span class="f-name">${esc(t.title)}</span><span class="f-mobile">${trackLinksHTML(t.artist, t.album, t.album_artist)}</span></span>
    <span class="f-artist">${artistLinks(t.artist || "")}</span>
    <span class="f-album">${albumLink(t.album, t.album_artist || t.artist)}</span>
    ${extraCellsHTML(t)}
    <span class="f-x f-size">${fmtKB(t.size)}</span>
    <span class="f-len">${esc(t.length || "")}</span>
    <button class="h-more" data-fav-more="${i}" aria-label="Actions for ${esc(t.title)}">${icon("more")}</button>
  </div>`;
}
function renderFavourites(page) {
  const nav = page.nav;
  const title = page.only ? narrowName(page.only, page.favKind) : nav.pageTitle || nav.title;
  setTitle(title);
  const items = page.items;
  const unit = { albums: "album", artists: "artist", tracks: "track" }[page.favKind];
  const what = page.all ? unit : `favourite ${unit}`;
  // Sort buttons: the table's column headers on Tracks (Length doesn't
  // sort), a bar of the same buttons above the grid on Albums / Artists.
  const names = LIB_SORTS[page.favKind] || {};
  const sortHead = (by) => sortButtonHTML(names, by, page.sort, "data-fav-sort");
  const az = items && canJump(page) ? `<button class="az-btn" data-action="letters" aria-haspopup="true" title="Jump to a letter">A–Z</button>` : "";
  const head = page.favKind === "tracks"
    ? `<div class="fhead">${az || "<span></span>"}${sortHead("title")}${sortHead("artist")}${sortHead("album")}<span class="f-x f-year">${sortHead("released")}</span><span class="f-x f-plays">${sortHead("most_played")}</span><span class="f-x f-last">${sortHead("last_played")}</span><span class="f-x f-format">Format</span><span class="f-x f-size">Size</span><span class="f-len-head">Length</span><span></span></div>`
    : `<div class="fsortbar"><span class="fsortbar-label">Sort by</span>${Object.keys(names).map(sortHead).join("")}${az}</div>`;
  const earlier = items && page.start ? `<button class="more-btn earlier" data-action="fav-earlier">Show earlier</button>` : "";
  let body;
  if (items == null) body = head + `<div class="spinner"></div>`;
  else if (page.error && !items.length) body = `<div class="empty"><div><h2>Couldn’t load ${page.all ? `${unit}s` : "favourites"}</h2><p>${esc(page.error)}</p></div></div>`;
  else if (!items.length && page.q) body = `<div class="empty"><div><h2>Nothing matches “${esc(page.q)}”</h2><p>The filter looks for words in ${page.favKind === "artists" ? "the artist’s name" : "the title and the artist"}.</p></div></div>`;
  else if (!items.length) body = page.all ? `<div class="empty"><p>No ${unit}s.</p></div>` : `<div class="empty"><div><h2>No favourite ${unit}s ${page.only ? "here" : "yet"}</h2><p>Heart ${unit}s in Roon and they’ll show up here.</p></div></div>`;
  else if (isWall(page)) body = `<div class="fgrid">${head}${earlier}${wallBoxHTML}</div>`;
  else if (page.favKind === "albums") body = `<div class="fgrid">${head}${earlier}<div class="grid">${items.map(favAlbumCardHTML).join("")}</div></div>`;
  else if (page.favKind === "artists") body = `<div class="fgrid">${head}${earlier}<div class="grid">${items.map(libArtistCardHTML).join("")}</div></div>`;
  else body = `<div class="ftable sized">${head}${earlier}${items.map(favTrackRowHTML).join("")}</div>`;
  windowing.reset();
  // The title and the filter box are drawn once and stay, so typing in the box is never interrupted.
  if (!Library.frame || Library.frame.page !== page || !Library.frame.el.isConnected) {
    view.innerHTML = `<div class="page wide${FULL_WIDTH.has(page.favKind) ? " full" : ""}">
      <div class="title-row"><h1 class="page-title">${esc(title)}</h1><span class="title-btns">${FAV_PAGES[page.favKind] ? favToggleHTML(page.favKind, page.only ? !page.all : undefined) : ""}${wallId(page) ? wallToggleHTML(wallId(page)) : ""}</span>
        <label class="lib-filter">${icon("search")}<input id="libFilter" type="search" placeholder="Filter ${unit}s" aria-label="Filter ${unit}s" value="${esc(page.q)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"></label></div>
      <p class="page-sub" role="status"></p>
      <div class="fav-body"></div>
    </div>`;
    Library.frame = { page, el: view.firstElementChild };
  }
  const frame = Library.frame.el, bodyEl = frame.querySelector(".fav-body");
  frame.querySelector(".page-sub").textContent = items ? `${fmtNum(page.total)} ${what}${page.total === 1 ? "" : "s"}${page.q ? ` matching “${page.q}”` : ""}` : page.all ? "" : "Favourites";
  keepFocus(bodyEl, () => { bodyEl.innerHTML = body + (items && moreBelow(page) ? sentinelHTML("fSentinel") : ""); });
  if (view.querySelector(".wall")) drawWall(page);
  else windowing.watch(view.querySelector(".ftable, .fgrid .grid"));
  pager.watch(page, "#fSentinel", () => loadFavourites(page, false));
}
async function playFavourites(body, done) {
  if (!S.zoneId) return toast("Pick a zone first");
  setBusy(true);
  try {
    const r = await api("/api/favourites/play", { zone_id: S.zoneId, ...body });
    toast(done, r.undo);
  } catch (e) { toast(e.message); }
  finally { setBusy(false); }
}
function showFavAlbumActions(page, i, anchor) {
  if (page.items[i]) albumMenu(anchor, page.items[i]);
}
// The … on an album's cover ({ key, title, artist }). Deep Roon plays it by its key; it has no
// radio for an album, so that goes through Roon's own list (home.js).
function albumMenu(anchor, al) {
  const play = (mode, done) => () => playFavourites({ kind: "album", key: al.key, mode }, done);
  actionMenu(anchor, al.title, [
    { title: "Play Now", run: play("now", `Playing ${al.title}`) },
    { title: "Add Next", run: play("next", `Add Next: ${al.title}`) },
    { title: "Queue", run: play("queue", `Queued ${al.title}`) },
    { title: "Start Radio", run: () => startAlbumRadio(al.title, clean(al.artist || "")) },
  ]);
}
// most: how many tracks Play From Here goes on for.
function showFavTrackActions(page, i, anchor, most = 60) {
  const t = page.items[i];
  if (!t) return;
  const later = page.items.slice(i, i + most).map((x) => x.key);
  const play = (keys, mode, done) => () => playFavourites({ kind: "tracks", keys, mode }, done);
  actionMenu(anchor, t.title, [
    { title: "Play Now", run: play([t.key], "now", `Playing ${t.title}`) },
    ...(later.length > 1 ? [{ title: "Play From Here", icon: "playlist", run: play(later, "now", `Playing from ${t.title}, ${later.length - 1} more queued`) }] : []),
    { title: "Add Next", run: play([t.key], "next", `Add Next: ${t.title}`) },
    { title: "Queue", run: play([t.key], "queue", `Queued ${t.title}`) },
    toPlaylistEntry({ key: t.key, title: t.title, artist: t.artist, album: t.album }),
  ]);
}

setInterval(() => {
  const page = cur();
  if (!page || page.kind !== "history") return;
  view.querySelectorAll("[data-at]").forEach((el) => { el.textContent = timeAgo(Number(el.dataset.at)); });
}, 60000);

function showHistoryActions(e, anchor) {
  const page = cur();
  // History that changed while the menu was open is reloaded once it closes.
  const catchUp = () => { if (page.stale) loadHistory(page, true); };
  const play = (action) => async () => {
    catchUp();
    if (!S.zoneId) return toast("Pick a zone first");
    setBusy(true);
    try {
      const res = await api("/api/history/play", {
        session: S.session, zone_id: S.zoneId, title: clean(e.title), artist: clean(e.track_artist || e.artist), album: clean(e.album), action,
      });
      feedback(res, `${action}: ${clean(e.title)}`);
    } catch (er) { toast(er.message); }
    finally { setBusy(false); }
  };
  actionMenu(anchor, clean(e.title), [
    ...PLAY_ACTIONS.map((a) => ({ title: a, run: play(a) })),
    toPlaylistEntry({ key: e.track_key || undefined, title: clean(e.title), artist: clean(e.track_artist || e.artist), album: clean(e.album) }),
    { title: "Find in library", icon: "search", run: () => { catchUp(); openSearch(clean(e.title) + " " + clean(e.artist).split(" / ")[0]); } },
  ], { onDismiss: catchUp });
}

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
      const top = view.scrollTop;
      renderListBody(page);
      view.scrollTop = top;
    }
  } catch (e) { toast(e.message); }
  finally { page.loading = false; }
}
