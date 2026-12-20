"use strict";
// Roon Web: The tracks of an artist with no albums of their own (only appearances on others'),
// listed where Main albums would be and played like an album's (Deep Roon).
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

// Play what's shown, in its order.
function playArtistTracks(page, mode) {
  const keys = shownArtistTracks(page).map((t) => t.key);
  if (!keys.length) return toast("No tracks to play");
  const n = `${fmtNum(keys.length)} track${keys.length === 1 ? "" : "s"}`;
  playFavourites({ kind: "tracks", keys, mode }, { now: `Playing ${n}`, next: `Add Next: ${n}`, queue: `Queued ${n}` }[mode]);
}
Object.assign(ACTIONS, {
  "artist-tracks-play": () => { const p = cur(); if (p && p.artistTracks) playArtistTracks(p, "now"); },
  "artist-tracks-menu": (a) => {
    const p = cur();
    if (!p || !p.artistTracks) return;
    actionMenu(a, pageTitle(p), [
      { title: "Play Now", run: () => playArtistTracks(p, "now") },
      { title: "Add Next", run: () => playArtistTracks(p, "next") },
      { title: "Queue", run: () => playArtistTracks(p, "queue") },
    ]);
  },
});
// A row, or its …: the track's menu (Play From Here goes on to the end of the list).
const artistTrackMenu = (page, i, anchor) => showFavTrackActions({ items: shownArtistTracks(page) }, i, anchor, Infinity);
