"use strict";
// Roon Web: The History page.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   History (recorded by this server while it runs)
   ====================================================================== */

function timeAgo(ms) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// Something was played: Recent activity and Recent listening on Home and the History page update.
// msg.progress: a play only got further (Roon Web's own history: "% heard"
// changed). That doesn't change Recent activity, and Roon's history is untouched.
ON_MESSAGE.history = (msg) => {
  const page = cur();
  if (!msg.progress) {
    if (Home.shelves) Home.shelves.at = 0;
    if (Home.listening) Home.listening.at = 0;
    if (page && page.kind === "home" && homeShows("activity")) {
      loadShelves(true);
    }
    if (page && page.kind === "home" && homeShows("listening")) loadListening(true);
  }
  if (page && page.kind === "timeline" && !msg.progress) timelinePlayed(page); // timeline.js
  if (page && page.kind === "history" && (!msg.progress || page.source === "local")) {
    if (S.pop) page.stale = true; // reloaded once its menu closes
    else loadHistory(page, true);
  }
};

async function loadHistory(page, reset, more = 100) {
  if (page.loading) { if (reset) page.reloadAfter = true; return; }
  page.loading = true;
  try {
    const have = page.items ? page.items.length : 0;
    const offset = reset ? 0 : have;
    const limit = reset ? Math.min(Math.max(100, have), 500) : more;
    const r = await api(`/api/history?offset=${offset}&limit=${limit}`);
    if (cur() !== page) return;
    page.total = r.total;
    page.source = r.source;
    page.items = reset ? r.items : page.items.concat(r.items);
    page.stale = false;
    // A further page is added to the end; only the first (or a reload) redraws.
    const table = !reset && have && !page.sort && view.querySelector(".htable");
    if (table) {
      table.insertAdjacentHTML("beforeend", page.items.slice(have).map((e, k) => historyRowHTML(e, have + k)).join(""));
      pager.added(page, "#hSentinel", () => loadHistory(page, false), page.items.length < page.total);
    } else {
      keepScroll(() => renderHistory(page));
    }
    fillHistoryExtras(page);
  } catch (e) { toast(e.message); }
  finally {
    page.loading = false;
    if (page.reloadAfter) { page.reloadAfter = false; loadHistory(page, true); }
    else if (reset && page.sort && !page.sortLoading && cur() === page) loadForSort(page); // a reload shrinks a sorted list back to its first page
  }
}

/* ---------- sorting the history ----------
   Roon gives its history newest first and nothing else, so the column buttons sort the plays
   loaded so far (as many as HISTORY_SORT_MAX of the most recent): choosing a sort loads them
   first. Year, Plays, Last played and Length arrive per track (fillHistoryExtras); a play without
   one goes last. ▲ A to Z (oldest first for Played), ▼ reversed, a third click back to newest first. */
const HISTORY_SORT_MAX = 2000;
const HISTORY_SORTS = { at: "Played", title: "Track name", artist: "Artist", album: "Album/Show", released: "Year", most_played: "Plays", last_played: "Last played", length: "Length", percent: "Heard" };
function historySortKey(e, by) {
  if (by === "at") return e.at;
  if (by === "title") return clean(e.title);
  if (by === "artist") return clean(e.track_artist || e.artist);
  if (by === "album") return clean(e.album);
  if (by === "released") return e.year;
  if (by === "most_played") return e.plays;
  if (by === "last_played") return e.last_played;
  if (by === "percent") return e.percent;
  // length: seconds (Roon Web's own history) or "3:42" / "1:02:03"
  if (typeof e.length === "number") return e.length;
  const p = String(e.length || "").split(":").map(Number);
  return p.length > 1 && p.every(Number.isFinite) ? p.reduce((t, n) => t * 60 + n, 0) : null;
}
// The positions of page.items in the order to show them.
function historyOrder(page) {
  const idx = page.items.map((_, i) => i);
  return page.sort ? sortByKey(idx, (i) => historySortKey(page.items[i], page.sort.by), page.sort.asc) : idx;
}
function nextHistorySort(sort, by) {
  if (by === "at") return sort && sort.by === "at" ? null : { by, asc: true }; // newest first is the unsorted order
  if (!sort || sort.by !== by) return { by, asc: true };
  return sort.asc ? { by, asc: false } : null;
}
function historySortButton(page, by) {
  const s = page.sort || { by: "at", asc: false }; // newest first, shown on Played
  const on = s.by === by;
  const label = HISTORY_SORTS[by].toLowerCase();
  const next = !on ? "" : by === "at" ? (s.asc ? " (newest first next)" : " (oldest first next)") : s.asc ? " (reverse next)" : " (newest first next)";
  return `<button class="fsort${on ? " on" : ""}" data-h-sort="${by}" aria-sort="${on ? (s.asc ? "ascending" : "descending") : "none"}" title="Sort by ${esc(label)}${next}">${HISTORY_SORTS[by]}<span class="fsort-arrow">${on ? (s.asc ? "▲" : "▼") : ""}</span></button>`;
}
function historySubText(page) {
  const n = fmtNum(page.total);
  if (page.sortLoading) return `Loading plays to sort… ${fmtNum(page.items.length)} of ${fmtNum(Math.min(page.total, HISTORY_SORT_MAX))}`;
  const some = page.sort && page.items.length < page.total;
  return some ? `Sorted from the most recent ${fmtNum(page.items.length)} of ${n} plays` : `${n} play${page.total === 1 ? "" : "s"}${page.source === "local" ? " recorded by Roon Web" : ""}`;
}
async function loadForSort(page) {
  const want = Math.min(page.total, HISTORY_SORT_MAX);
  if (page.sortLoading || page.items.length >= want) return;
  page.sortLoading = true;
  try {
    while (page.sort && cur() === page && page.items.length < want) {
      if (page.loading) { await new Promise((r) => setTimeout(r, 150)); continue; }
      const n = page.items.length;
      const sub = view.querySelector(".page-sub");
      if (sub) sub.textContent = historySubText(page);
      await loadHistory(page, false, Math.min(500, want - n));
      if (page.items.length === n) break; // nothing more came
    }
  } finally {
    page.sortLoading = false;
    if (cur() === page) { const sub = view.querySelector(".page-sub"); if (sub) sub.textContent = historySubText(page); }
  }
}
async function sortHistory(page, by) {
  if (!HISTORY_SORTS[by]) return;
  page.sort = nextHistorySort(page.sort, by);
  renderHistory(page);
  view.scrollTop = 0;
  if (page.sort) await loadForSort(page);
}

// The artists in one of Roon's credit lines. Roon separates them with ", "
// (track rows: performers, then composers) or " / " (albums). A few band names
// contain a comma themselves ("Earth, Wind & Fire", "Crosby, Stills, Nash &
// Young", "Peter, Paul and Mary"): a single word followed by a part with "&" /
// "and" is kept together with it.
function splitArtists(text) {
  const out = [];
  for (const group of clean(text).split(" / ")) {
    const parts = group.split(", ").map((p) => p.trim()).filter(Boolean);
    for (let i = parts.length - 2; i >= 0; i--) {
      if (!/\s/.test(parts[i]) && /(&| and )/i.test(parts[i + 1])) parts.splice(i, 2, `${parts[i]}, ${parts[i + 1]}`);
    }
    out.push(...parts);
  }
  return out;
}
// Artist names that open the artist's page: an album's artist in its header,
// and each artist credited on a track, each its own link. "Various Artists"
// isn't a real artist, so it stays plain text.
function artistLinks(text, cls = "artist-link") {
  return splitArtists(text).map((p) => (/^various artists$/i.test(p)
    ? esc(p)
    : `<button class="${cls}" data-action="open-artist" data-name="${esc(p)}" title="Go to ${esc(p)}">${esc(p)}</button>`))
    .join(`<span class="sep">, </span>`);
}
// "Artist · Album" with both links: the line under a track's name where the
// Artist and Album columns don't fit (phones, narrow windows), Now Playing's
// mini player. albumArtist: whose album it is, when not the track's artist.
function trackLinksHTML(artist, album, albumArtist, cls = "artist-link") {
  const a = artistLinks(artist || "", cls);
  const al = albumLink(album, albumArtist || artist, cls);
  return a && al ? `${a}<span class="sep"> · </span>${al}` : a || al;
}
// An album's name that opens the album's page. `artist` (whose album it is,
// or failing that the track's first artist) picks the right one of several
// albums with the same title.
function albumLink(title, artist, cls = "artist-link") {
  const t = clean(title);
  return t ? `<button class="${cls}" ${albumAttrs(t, artist)} title="Go to ${esc(t)}">${esc(t)}</button>` : "";
}
// What opens an album's page: also on the Tracks page's album covers (tracks-view.js)
const isVarious = (name) => /^various artists$/i.test(clean(name));
const albumBy = (artist) => (isVarious(artist) ? clean(artist) : splitArtists(artist)[0] || "");
function albumAttrs(title, artist) {
  return `data-action="open-album" data-title="${esc(clean(title))}" data-artist="${esc(albumBy(artist))}"`;
}

// Roon's history rows get length, year and format from album details the
// connector looks up in the background; ask again until they've all arrived.
async function fillHistoryExtras(page, tries = 0) {
  if (page.source !== "roon" || !page.items || cur() !== page || tries > 20) return;
  // Rows still missing a length or year, and compilation rows still waiting
  // for their performer (Roon's history gives only "Various Artists").
  const missing = page.items.filter((e) => e.album_key && (e.length == null || e.year == null
    || (e.track_artist == null && /^various artists$/i.test(clean(e.artist)))));
  if (!missing.length) return;
  let r;
  try {
    r = await api("/api/track-extras", { items: missing.map((e) => ({ track_key: e.track_key, album_key: e.album_key, title: e.title, artist: e.artist, album: e.album })) });
  } catch { return; }
  if (cur() !== page) return;
  // Update just the rows that got something new (not the whole table), unless the order
  // depends on what arrived: then the list is put in order again.
  const resort = !!page.sort && ["released", "most_played", "last_played", "length"].includes(page.sort.by);
  let any = false;
  missing.forEach((e, k) => {
    const x = r.extras[k];
    if (!x) return;
    let changed = false;
    for (const f of ["length", "format", "year", "plays", "last_played", "track_artist"]) if (x[f] != null && e[f] !== x[f]) { e[f] = x[f]; changed = true; }
    if (!changed) return;
    any = true;
    const i = page.items.indexOf(e);
    const row = resort ? null : view.querySelector(`.hrow[data-hrow="${i}"]`);
    if (row) row.outerHTML = historyRowHTML(e, i);
  });
  if (any && resort) keepScroll(() => renderHistory(page));
  if (r.pending) setTimeout(() => fillHistoryExtras(page, tries + 1), 4000);
}

function historyRowHTML(e, i) {
  const pct = e.percent == null ? "" : `${e.percent}%`;
  // Roon's history has the length only via the album lookup; Roon Web's own history stores seconds.
  const len = typeof e.length === "number" ? fmtTime(e.length) : e.length || "";
  const when = e.at ? new Date(e.at).toLocaleString() : "";
  // Who performed it (a compilation's history names only "Various Artists";
  // the performer arrives with the album's details), and whose album it is.
  const artist = e.track_artist || e.artist;
  const artists = artistLinks(artist, "link");
  const album = albumLink(e.album, e.artist, "link");
  return `<div class="hrow" data-hrow="${i}" tabindex="0" role="button" aria-label="${esc(clean(e.title))}">
    <span class="h-when" title="${esc(when)}${e.zone ? ` · ${esc(e.zone)}` : ""}" data-at="${esc(e.at)}">${esc(timeAgo(e.at))}</span>
    ${e.image_src ? `<img class="h-art" loading="lazy" decoding="async" src="${esc(thumb(e.image_src, 128))}" alt="">` : `<span class="h-art"></span>`}
    <span class="h-title">
      <span class="h-name">${esc(clean(e.title))}</span>
      <span class="h-mobile">${artists}${album ? `<span class="sep"> · </span>${album}` : ""}</span>
      <span class="h-mobile h-small"><span data-at="${esc(e.at)}">${esc(timeAgo(e.at))}</span>${pct ? ` · ${esc(pct)}` : ""}${len ? ` · ${esc(len)}` : ""}</span>
    </span>
    <span class="h-artist">${artists}</span>
    <span class="h-album">${album}</span>
    ${extraCellsHTML(e)}
    <span class="h-len">${esc(len)}</span>
    <span class="h-pct" title="How much of the track was heard">${esc(pct)}</span>
    <button class="h-more" data-hmore="${i}" aria-label="Actions for ${esc(clean(e.title))}">${icon("more")}</button>
  </div>`;
}

function renderHistory(page) {
  setTitle("History");
  const items = page.items;
  let body;
  if (items == null) body = `<div class="spinner"></div>`;
  else if (!items.length) body = `<div class="empty"><div>
      <h2>Nothing yet</h2>
      <p>Roon doesn’t share its own play history with extensions, so Roon Web keeps its own.<br>
      Every track played in any zone is recorded here from now on, while the Roon Web server is running.</p>
    </div></div>`;
  else body = `<div class="htable">
      <div class="hhead">${historySortButton(page, "at")}<span></span>${historySortButton(page, "title")}${historySortButton(page, "artist")}${historySortButton(page, "album")}<span class="f-x f-year">${historySortButton(page, "released")}</span><span class="f-x f-plays">${historySortButton(page, "most_played")}</span><span class="f-x f-last">${historySortButton(page, "last_played")}</span><span class="f-x f-format">Format</span><span class="h-len">${historySortButton(page, "length")}</span><span class="h-pct">${historySortButton(page, "percent")}</span><span></span></div>
      ${historyOrder(page).map((i) => historyRowHTML(items[i], i)).join("")}
    </div>
    ${items.length < page.total ? sentinelHTML("hSentinel") : ""}`;
  view.innerHTML = `<div class="page history">
    <h1 class="page-title">History</h1>
    <p class="page-sub">${items ? historySubText(page) : ""}</p>
    ${body}
  </div>`;
  pager.watch(page, "#hSentinel", () => loadHistory(page, false));
}

// The … on a row
function showHistoryActions(e, anchor) {
  const page = cur();
  // History that changed while the menu was open is reloaded once it closes.
  const catchUp = () => { if (page.stale) loadHistory(page, true); };
  const track = { title: clean(e.title), artist: clean(e.track_artist || e.artist), album: clean(e.album) };
  const play = (action) => () => {
    catchUp();
    return playVia("/api/history/play", { session: S.session, ...track, action }, (r) => feedback(r, `${action}: ${track.title}`));
  };
  actionMenu(anchor, track.title, [
    ...PLAY_ACTIONS.map((a) => ({ title: a, run: play(a) })),
    toPlaylistEntry({ key: e.track_key || undefined, ...track }),
    { title: "Find in library", icon: "search", run: () => { catchUp(); openSearch(`${track.title} ${clean(e.artist).split(" / ")[0]}`); } },
  ], { onDismiss: catchUp });
}
