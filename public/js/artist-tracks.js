"use strict";
// Roon Web: An artist's tracks (Deep Roon). With no albums of their own (only appearances on others')
// they're all listed where Main albums would be, and played like an album's; otherwise their top 10
// are folded up below Main albums.
// Plain script sharing one global scope with the others; index.html loads them in order.

// Whether a page shows tracks in place of albums (page.tracksInstead, set as it's drawn).
// Not a composer's page: that lists their compositions.
const wantsArtistTracks = (page, hasAlbums) => !!page.round && page.hierarchy !== "composers" && !hasAlbums;

// The tracks, once (page.artistTracks: undefined = not asked, null = on their way).
async function loadArtistTracks(page) {
  if (page.artistTracks !== undefined) return;
  page.artistTracks = null;
  let d;
  try { d = await api(`/api/deep/artist-tracks?${new URLSearchParams({ name: pageTitle(page) })}`); } catch { d = {}; }
  page.artistTracks = d.rows || [];
  page.artistTracksTotal = Math.max(d.total || 0, page.artistTracks.length);
  page.sort = { by: "title", asc: true };
  if (cur() !== page) return;
  drawArtistTracksHead(page);
  redrawListBody(page);
}

// As the page shows them now: filtered, and in the order of the column chosen.
const TRACK_SORT_KEY = {
  title: (t) => t.title, artist: (t) => t.artist, album: (t) => t.album,
  released: (t) => t.year, most_played: (t) => t.plays, last_played: (t) => t.last_played,
};
function shownArtistTracks(page) {
  const q = page.filter.trim().toLowerCase();
  const rows = (page.artistTracks || []).filter((t) => !q || `${t.title} ${t.artist || ""} ${t.album || ""}`.toLowerCase().includes(q));
  return sortByKey(rows, TRACK_SORT_KEY[page.sort.by], page.sort.asc);
}
function sortArtistTracks(page, by) {
  if (!TRACK_SORT_KEY[by]) return;
  page.sort = { by, asc: page.sort.by === by ? !page.sort.asc : true };
  redrawListBody(page);
}

// The heading with Play all and the filter box: drawn once, so typing isn't interrupted.
function drawArtistTracksHead(page) {
  const el = $("#tracksHead");
  if (!el || !page.artistTracks || !page.artistTracks.length) return;
  const n = page.artistTracks.length, total = page.artistTracksTotal;
  el.innerHTML = `<h2 class="section-title">Tracks</h2>
    <div class="at-bar">
      <div class="split"><button data-action="artist-tracks-play">${icon("play")}<span>Play all</span></button><button data-action="artist-tracks-menu" aria-label="More play options">${icon("down")}</button></div>
      <span class="at-count">${total > n ? `The first ${fmtNum(n)} of ${fmtNum(total)} tracks` : `${fmtNum(n)} track${n === 1 ? "" : "s"}`}</span>
      ${n > 24 ? `<label class="filter">${icon("search")}<input id="filterInput" type="search" placeholder="Filter" value="${esc(page.filter)}" aria-label="Filter these tracks"></label>` : ""}
    </div>`;
}
// The table, in the list's place. False when there's nothing to show instead of the usual note.
function drawArtistTracks(page, body) {
  if (!page.artistTracks) { body.innerHTML = `<p class="deep-loading">Finding their tracks…</p>`; return true; }
  if (!page.artistTracks.length) return false;
  const rows = shownArtistTracks(page);
  body.innerHTML = rows.length
    ? `<div class="ftable ptable">${trackTableHead(page, false)}${rows.map(favTrackRowHTML).join("")}</div>`
    : `<div class="empty"><p>Nothing matches that filter.</p></div>`;
  const table = body.querySelector(".ftable");
  if (table) windowing.watch(table);
  return true;
}

/* ---------- the top 10, below Main albums ----------
   page.topOpen: unfolded (kept while the page is in memory); page.topTracks: { by, rows } once here,
   asked for when it's first unfolded. `by` says what they're in the order of (features/deep-pages.js). */
const TOP_BY = { popular: "most popular", played: "most played by you", title: "in alphabetical order" };
const topByText = (by) => { const s = (by || []).map((x) => TOP_BY[x]).filter(Boolean).join(", then "); return s.charAt(0).toUpperCase() + s.slice(1); };
function drawTopTracks(page) {
  const el = $("#topTracks");
  if (!el) return;
  const open = !!page.topOpen, top = page.topTracks, n = top ? top.rows.length : 0;
  const body = !open ? "" : !top ? `<p class="deep-loading">Finding their top tracks…</p>`
    : !n ? `<p class="deep-none">Couldn’t find their tracks.</p>`
    : `<div class="at-bar">
        <div class="split"><button data-action="artist-tracks-play">${icon("play")}<span>Play all</span></button><button data-action="artist-tracks-menu" aria-label="More play options">${icon("down")}</button></div>
        <span class="at-count">${esc(topByText(top.by))}</span>
      </div>
      <div class="ftable ptable">${TOP_HEAD}${top.rows.map(favTrackRowHTML).join("")}</div>`;
  el.innerHTML = `<div class="shelf-head"><h2 class="section-title"><button class="fold-btn" data-action="top-tracks" aria-expanded="${open}" aria-controls="topBody">${icon("down")}<span>Tracks</span> <span class="fold-note">${n && n < 10 ? `${n} track${n === 1 ? "" : "s"}` : "Top 10"}</span></button></h2>
      <button class="more-btn" data-action="all-artist-tracks">All tracks</button></div>
    <div id="topBody"${open ? "" : " hidden"}>${body}</div>`;
}
const TOP_HEAD = `<div class="fhead plain"><span></span><span>Title</span><span>Artist</span><span>Album</span>`
  + `<span class="f-x f-year">Year</span><span class="f-x f-plays">Plays</span><span class="f-x f-last">Last played</span>`
  + `<span class="f-x f-format">Format</span><span class="f-len-head">Length</span><span></span></div>`;
async function loadTopTracks(page) {
  if (page.topTracks || page.topBusy) return;
  page.topBusy = true;
  let d;
  try { d = await api(`/api/deep/artist-top?${new URLSearchParams({ name: pageTitle(page) })}`); } catch { d = {}; }
  page.topBusy = false;
  page.topTracks = { by: d.by || [], rows: d.rows || [] };
  if (cur() === page) drawTopTracks(page);
}
// Every track of theirs: the Tracks page, narrowed to this artist (library.js).
ACTIONS["all-artist-tracks"] = () => { const page = cur(); if (page && page.kind === "list") openNarrowed({ artist: pageTitle(page) }, "tracks"); };
ACTIONS["top-tracks"] = () => {
  const page = cur();
  if (!page || page.kind !== "list") return;
  page.topOpen = !page.topOpen;
  if (page.topOpen && page.topTracks && !page.topTracks.rows.length) page.topTracks = null; // nothing last time: ask again
  if (page.topOpen) loadTopTracks(page);
  drawTopTracks(page);
  $("#topTracks .fold-btn").focus({ preventScroll: true });
};

// The tracks a page lists: all of them as shown, or the top 10.
const listedArtistTracks = (page) => (page.tracksInstead ? shownArtistTracks(page) : (page.topTracks && page.topTracks.rows) || []);
// Play them, in their order.
function playArtistTracks(page, mode) {
  const keys = listedArtistTracks(page).map((t) => t.key);
  if (!keys.length) return toast("No tracks to play");
  const n = `${fmtNum(keys.length)} track${keys.length === 1 ? "" : "s"}`;
  playFavourites({ kind: "tracks", keys, mode }, { now: `Playing ${n}`, next: `Add Next: ${n}`, queue: `Queued ${n}` }[mode]);
}
Object.assign(ACTIONS, {
  "artist-tracks-play": () => { const p = cur(); if (p) playArtistTracks(p, "now"); },
  "artist-tracks-menu": (a) => {
    const p = cur();
    if (!p || !listedArtistTracks(p).length) return;
    actionMenu(a, pageTitle(p), [
      { title: "Play Now", run: () => playArtistTracks(p, "now") },
      { title: "Add Next", run: () => playArtistTracks(p, "next") },
      { title: "Queue", run: () => playArtistTracks(p, "queue") },
    ]);
  },
});
// A row, or its …: the track's menu (Play From Here goes on to the end of the list).
const artistTrackMenu = (page, i, anchor) => showFavTrackActions({ items: listedArtistTracks(page) }, i, anchor, Infinity);
