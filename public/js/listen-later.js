"use strict";
// Roon Web: Listen Later: its page (the artists, albums and tracks marked in Roon to hear another time), the entry
// for it in menus, and the bookmark beside the heart on an album's or a person's page.
// Plain script sharing one global scope with the others; index.html loads them in order.

const Later = {
  data: null,   // { available, artists, albums, tracks, others }, once here
  at: 0,        // when it was read
  asking: null,
  keep: 5 * 60000, // for menus: the page always reads it afresh
};

/* ---------- what's on the list ---------- */

function readLater() {
  if (Later.asking) return Later.asking;
  const asking = api("/api/later").then((d) => { if (Later.asking === asking) { Later.data = d; Later.at = Date.now(); } return d; }) // (else it has changed since)
    .finally(() => { if (Later.asking === asking) Later.asking = null; });
  return Later.asking = asking;
}
// For menus and bookmarks: the first asks for it, and says "Add" until it's here (adding something twice does no harm).
const warmLater = () => (Later.data && Date.now() - Later.at < Later.keep ? Promise.resolve(Later.data) : readLater().catch(() => null));
// x: { key } or, where the key isn't known, { title, artist, album }; an artist's name is its title
function laterRow(kind, x) {
  const rows = (Later.data && Later.data[`${kind}s`]) || [];
  if (x.key) return rows.find((r) => r.key === String(x.key));
  return rows.find((r) => sameTitle(kind === "artist" ? r.name : r.title, x.title) && (kind === "artist" || !x.artist || sameArtists(r.artist, x.artist))
    && (kind !== "track" || !x.album || !r.album || sameTitle(r.album, x.album)));
}

/* ---------- marking something, and taking it off ---------- */

// ready: calls back with x once its key is there (kept-lists.js)
function laterEntry(kind, x, ready = (go) => go(x)) {
  warmLater();
  const row = laterRow(kind, x), on = !row;
  return { title: on ? "Add to Listen Later" : "Remove from Listen Later", icon: "later", run: (menu) => (row ? setLater(kind, { ...x, key: row.key }, false, menu) : ready((now) => setLater(kind, now, true, menu))) }; // (off goes the very one that's on it: there can be other copies)
}
// What a track's menu ends with
const keepEntries = (track) => [toPlaylistEntry(track), laterEntry("track", track)];

// menu: where it was picked from (popovers.js), for the question which track is meant. Says whether it's done.
async function setLater(kind, x, on, menu = {}) {
  if (menu.onDismiss) menu.onDismiss();
  const { key, title, artist, album } = x, name = clean(title || "");
  setBusy(true);
  let r;
  try { r = await api("/api/later", { kind, on, ...(key ? { key: String(key) } : {}), title: name, artist: clean(artist || ""), album: clean(album || "") }); }
  catch (e) { toast(e.message); return false; }
  finally { setBusy(false); }
  if (r.choices) {
    actionMenu(menu.anchor, `Which “${name}”?`, r.choices.map((c) => ({
      title: c.album || c.title, icon: "album", sub: [clean(c.artist || ""), c.length, c.format].filter(Boolean).join(" · "),
      run: (m) => setLater(kind, { ...x, key: c.key }, on, m),
    })), menu);
    return false;
  }
  toast(`${on ? "Added to" : "Removed from"} Listen Later: ${name}`);
  Object.assign(Later, { asking: null, at: 0 }); // read again: what was asked before this is old
  const page = cur(), rows = !on && Later.data && Later.data[`${kind}s`];
  if (rows) { Later.data[`${kind}s`] = rows.filter((x) => x.key !== String(r.key)); if (page.kind === "later") showLater(page); } // (gone at once)
  readLater().catch(() => {}).then(() => { if (cur() === page) (page.kind === "later" ? showLater(page) : showPageHeart(page)); });
  return true;
}

// Beside the heart on an album's or a person's page (artist-album.js)
const laterOfPage = (page) => { const id = pageHeartOf(page); return id && { kind: id.kind === "album" ? "album" : "artist", title: id.title, artist: id.artist || "" }; };
function laterButtonHTML(page) {
  const x = laterOfPage(page);
  if (!x || !Later.data || !Later.data.available) return "";
  const on = !!laterRow(x.kind, x), label = on ? "Remove from Listen Later" : "Add to Listen Later";
  return `<button class="fav-toggle page-heart${on ? " on" : ""}" data-action="page-later" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("later")}</button>`;
}

/* ---------- the page ---------- */

function openLater() {
  S.navId = "later";
  holdPictures(false);
  renderNav();
  closeSidebar();
  closeNowPlaying({ leaving: true });
  ++S.token;
  const page = { kind: "later", items: null, error: null };
  S.stack = [page];
  render();
  view.scrollTop = 0;
  navigated(page, "/nav/later");
  return loadLater(page);
}
async function loadLater(page) {
  try { await readLater(); page.error = null; } catch (e) { page.error = e.message; }
  if (cur() === page) showLater(page);
}
function renderLater(page) {
  setTitle("Listen Later");
  view.innerHTML = `<div class="page wide listen-later"><div class="title-row"><h1 class="page-title">Listen Later</h1></div><p class="page-sub"></p><div id="laterBody"></div></div>`;
  showLater(page);
}
function showLater(page) {
  const d = Later.data, el = $("#laterBody");
  if (!el) return;
  const empty = (title, text) => `<div class="empty"><div><h2>${title}</h2><p>${esc(text)}</p></div></div>`;
  const plural = (n, what) => `${fmtNum(n)} ${what}${n === 1 ? "" : "s"}`;
  let html, sub = "";
  page.items = d && d.available ? d.tracks : null; // (what the rows' menus go by: library.js)
  if (!d) html = page.error ? empty("Couldn’t load Listen Later", page.error) : `<div class="spinner"></div>`;
  else if (!d.available) html = empty("Listen Later needs Deep Roon", "It isn’t running, or can’t do this.");
  else {
    const { artists, albums, tracks, others } = d;
    sub = [artists.length && plural(artists.length, "artist"), albums.length && plural(albums.length, "album"), tracks.length && plural(tracks.length, "track")].filter(Boolean).join(" · ");
    const section = (title, body, extra = "") => `<section class="ll-sec"><h2 class="section-title"><span>${title}</span>${extra}</h2>${body}</section>`;
    html = (artists.length ? section("Artists", `<div class="grid">${artists.map(laterArtistHTML).join("")}</div>`) : "")
      + (albums.length ? section("Albums", `<div class="grid">${albums.map(laterAlbumHTML).join("")}</div>`) : "")
      + (tracks.length ? section("Tracks", `<div class="ftable ptable">${TOP_HEAD}${tracks.map(favTrackRowHTML).join("")}</div>`, `<button class="chip" data-action="later-play-all">Play all</button>`) : "");
    const more = others ? `Roon’s own list has ${fmtNum(others)} more, of other kinds (such as compositions or playlists).` : "";
    html = html ? html + (more ? `<p class="ll-note">${more}</p>` : "")
      : empty("Nothing to listen to later", more || "Add to Listen Later is in the menu of every album and track, and beside the heart on an album’s or artist’s page. Once played, they leave this list.");
  }
  $(".listen-later .page-sub").textContent = sub;
  keepFocus(el, () => patchInPlace(el, html));
}
const laterCard = (kind, i) => { const at = (action) => `data-action="later-${action}" data-kind="${kind}" data-i="${i}"`; return { open: at("open"), play: at("play"), more: at("more") }; };
const laterArtistHTML = (a, i) => coverCard({ ...coverSizes((w) => thumb(a.image_src, w)), round: true, title: a.name, sub: a.albums ? `${fmtNum(a.albums)} album${a.albums === 1 ? "" : "s"}` : "", ...laterCard("artist", i) });
const laterAlbumHTML = (a, i) => coverCard({ ...coverSizes((w) => thumb(a.image_src, w)), title: a.title, sub: `${clean(a.artist)}${a.year ? ` · ${a.year}` : ""}`, ...laterCard("album", i) });

const laterOf = (a) => ((Later.data && Later.data[`${a.dataset.kind}s`]) || [])[Number(a.dataset.i)];
Object.assign(ACTIONS, {
  "page-later": () => { const page = cur(), x = page && laterOfPage(page); if (!x) return; const row = laterRow(x.kind, x); return setLater(x.kind, row ? { ...x, key: row.key } : x, !row); },
  "later-open": (a) => { const x = laterOf(a); if (x) return a.dataset.kind === "artist" ? openArtistByName(x.name) : openAlbumByName(x.title, clean(x.artist)); },
  "later-play": (a) => {
    const x = laterOf(a);
    if (x) return a.dataset.kind === "artist" ? playPersonByName("artists", x.name) : playFavourites({ kind: "album", key: x.key, mode: "now" }, `Playing ${x.title}`);
  },
  "later-more": (a) => {
    const x = laterOf(a);
    if (!x) return;
    if (a.dataset.kind === "album") return albumMenu(a, x, null, goToEntries({ album: x.title, artist: x.artist }));
    actionMenu(a, x.name, [
      { title: "Play", icon: "play", run: () => playPersonByName("artists", x.name) },
      laterEntry("artist", { key: x.key, title: x.name }),
      { title: "Go to Artist", icon: "artist", run: () => openArtistByName(x.name) },
    ]);
  },
  "later-play-all": () => { const t = (Later.data && Later.data.tracks) || []; if (t.length) return playTracks(t.map((x) => x.key), "now", `Playing ${fmtNum(t.length)} track${t.length === 1 ? "" : "s"}`); },
});
