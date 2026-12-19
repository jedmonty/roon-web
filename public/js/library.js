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
function favToggleHTML(id) {
  const on = !!Library.favOn[id];
  const label = on ? `Showing favourite ${id} only; show all` : `Show favourite ${id} only`;
  return `<button class="fav-toggle${on ? " on" : ""}" data-action="fav-toggle" data-nav="${id}" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("heart")}</button>`;
}
ACTIONS["fav-toggle"] = (a) => toggleFavourites(a.dataset.nav);
function toggleFavourites(id) {
  if (!FAV_PAGES[id]) return;
  Library.favOn[id] = !Library.favOn[id];
  lsSet(`roonweb.fav.${id}`, Library.favOn[id] ? "on" : "off");
  Library.refresh = true; // the next load reads the list afresh: the heart doubles as a refresh
  S.replaceNext = true; // same page, filtered: no new history entry
  openNav(id);
}
// Sortable library pages (Albums, Artists, Tracks): the columns or
// fields each can sort by, first = default. Clicking one sorts by it A to Z
// (▲); clicking it again reverses (▼). Remembered per page, per browser.
const LIB_SORTS = {
  albums: { title: "Album", artist: "Artist", released: "Year" },
  artists: { name: "Name", albums: "Albums" },
  tracks: { title: "Track name", artist: "Artist", album: "Album", released: "Year", most_played: "Plays", last_played: "Last played" },
};
// Extra track columns (Tracks and History), shown left to right as the
// table gets wide enough (see the container queries in app.css).
const fmtPlays = (n) => (n == null ? "" : fmtNum(n));
const fmtLast = (ms) => (ms ? timeAgo(ms) : "");
const fullDate = (ms) => (ms ? new Date(ms).toLocaleString() : "");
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
  const next = on ? (sort.asc ? " (reverse next)" : cycle ? " (playlist order next)" : " (A to Z next)") : "";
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
  page.sort = page.sort && page.sort.by === by ? { by, asc: !page.sort.asc } : { by, asc: true };
  lsSet(`roonweb.sort.${page.favKind}`, JSON.stringify(page.sort));
  page.items = null;
  page.total = 0;
  page.gen = (page.gen || 0) + 1; // answers for the old order are dropped
  renderFavourites(page);
  view.scrollTop = 0;
  loadFavourites(page, true);
}
async function loadFavourites(page, reset) {
  if (page.loading && !reset) return;
  page.loading = true;
  const gen = page.gen || 0;
  const had = reset ? 0 : (page.items || []).length;
  try {
    const offset = had;
    const q = new URLSearchParams({ kind: page.favKind, offset: String(offset) });
    if (page.all) q.set("all", "1");
    if (reset && Library.refresh) { q.set("refresh", "1"); Library.refresh = false; }
    if (page.sort) { q.set("sort", page.sort.by); q.set("asc", page.sort.asc ? "1" : "0"); }
    const r = await api(`/api/favourites?${q}`);
    if (cur() !== page || gen !== (page.gen || 0)) return;
    page.total = r.total;
    page.items = reset || !page.items ? r.rows : page.items.concat(r.rows);
    page.error = null;
  } catch (e) {
    if (cur() !== page || gen !== (page.gen || 0)) return;
    // The whole list without Deep Roon: fall back to Roon's own (unsortable) list.
    if (page.all && !(page.items && page.items.length)) { page.loading = false; S.replaceNext = true; return openNav(page.favKind, { browse: true }); }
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
  const box = page.favKind === "tracks" ? view.querySelector(".ftable") : view.querySelector(".fgrid .grid");
  if (!box) return false;
  const rowHTML = { tracks: favTrackRowHTML, albums: favAlbumCardHTML, artists: libArtistCardHTML }[page.favKind];
  box.insertAdjacentHTML("beforeend", page.items.slice(from).map((x, k) => rowHTML(x, from + k)).join(""));
  windowing.watch(box);
  pager.added(page, "#fSentinel", () => loadFavourites(page, false), page.items.length < page.total);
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
    <span class="f-len">${esc(t.length || "")}</span>
    <button class="h-more" data-fav-more="${i}" aria-label="Actions for ${esc(t.title)}">${icon("more")}</button>
  </div>`;
}
function renderFavourites(page) {
  const nav = page.nav;
  const title = nav.pageTitle || nav.title;
  setTitle(title);
  const items = page.items;
  const unit = { albums: "album", artists: "artist", tracks: "track" }[page.favKind];
  const what = page.all ? unit : `favourite ${unit}`;
  // Sort buttons: the table's column headers on Tracks (Length doesn't
  // sort), a bar of the same buttons above the grid on Albums / Artists.
  const names = LIB_SORTS[page.favKind] || {};
  const sortHead = (by) => sortButtonHTML(names, by, page.sort, "data-fav-sort");
  const head = page.favKind === "tracks"
    ? `<div class="fhead"><span></span>${sortHead("title")}${sortHead("artist")}${sortHead("album")}<span class="f-x f-year">${sortHead("released")}</span><span class="f-x f-plays">${sortHead("most_played")}</span><span class="f-x f-last">${sortHead("last_played")}</span><span class="f-x f-format">Format</span><span class="f-len-head">Length</span><span></span></div>`
    : `<div class="fsortbar"><span class="fsortbar-label">Sort by</span>${Object.keys(names).map(sortHead).join("")}</div>`;
  let body;
  if (items == null) body = head + `<div class="spinner"></div>`;
  else if (page.error && !items.length) body = `<div class="empty"><div><h2>Couldn’t load ${page.all ? `${unit}s` : "favourites"}</h2><p>${esc(page.error)}</p></div></div>`;
  else if (!items.length) body = page.all ? `<div class="empty"><p>No ${unit}s.</p></div>` : `<div class="empty"><div><h2>No favourite ${unit}s yet</h2><p>Heart ${unit}s in Roon and they’ll show up here.</p></div></div>`;
  else if (page.favKind === "albums") body = `<div class="fgrid">${head}<div class="grid">${items.map(favAlbumCardHTML).join("")}</div></div>`;
  else if (page.favKind === "artists") body = `<div class="fgrid">${head}<div class="grid">${items.map(libArtistCardHTML).join("")}</div></div>`;
  else body = `<div class="ftable">${head}${items.map(favTrackRowHTML).join("")}</div>`;
  const more = items && items.length < page.total;
  windowing.reset();
  view.innerHTML = `<div class="page wide">
    <div class="title-row"><h1 class="page-title">${esc(title)}</h1>${FAV_PAGES[page.favKind] ? favToggleHTML(page.favKind) : ""}</div>
    <p class="page-sub">${items ? `${fmtNum(page.total)} ${what}${page.total === 1 ? "" : "s"}` : page.all ? "" : "Favourites"}</p>
    ${body}
    ${more ? sentinelHTML("fSentinel") : ""}
  </div>`;
  windowing.watch(view.querySelector(".ftable, .fgrid .grid"));
  pager.watch(page, "#fSentinel", () => loadFavourites(page, false));
}
async function playFavourites(body, done) {
  if (!S.zoneId) return toast("Pick a zone first");
  setBusy(true);
  try {
    await api("/api/favourites/play", { zone_id: S.zoneId, ...body });
    toast(done);
  } catch (e) { toast(e.message); }
  finally { setBusy(false); }
}
// The … on an album's cover. Deep Roon plays it by its key; it has no radio for
// an album, so that goes through Roon's own list (home.js).
function showFavAlbumActions(page, i, anchor) {
  const al = page.items[i];
  if (!al) return;
  const play = (mode, done) => () => playFavourites({ kind: "album", key: al.key, mode }, done);
  actionMenu(anchor, al.title, [
    { title: "Play Now", run: play("now", `Playing ${al.title}`) },
    { title: "Add Next", run: play("next", `Add Next: ${al.title}`) },
    { title: "Queue", run: play("queue", `Queued ${al.title}`) },
    { title: "Start Radio", run: () => startAlbumRadio(al.title, clean(al.artist || "")) },
  ]);
}
function showFavTrackActions(page, i, anchor) {
  const t = page.items[i];
  if (!t) return;
  const later = page.items.slice(i, i + 60).map((x) => x.key);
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
