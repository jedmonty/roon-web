"use strict";
// Roon Web: Folders: the library's local tracks laid out by the folders their files are in.
// Plain script sharing one global scope with the others; index.html loads them in order.
// The connector builds the tree (features/folders.js) from where Deep Roon says each file is;
// the first time it takes a while, so the page shows its progress and asks again.

const FOLDER_POLL_MS = 2000;

// Open the Folders page at `path` (a list of folder names; none = the top).
// A folder opened from another sits on top of it, so Back goes up.
// opts.stack: re-opening an address, so the folders above it join the stack too (loaded when shown).
async function openFolders(path, { stack } = {}) {
  const route = `/nav/folders${path.map((s) => "/" + encodeURIComponent(s)).join("")}`;
  const blank = (p) => ({ kind: "folders", path: p, data: null, loading: false, error: null, status: null });
  const page = blank(path);
  if (stack) {
    S.stack = [];
    for (let n = 0; n < path.length; n++) S.stack.push(blank(path.slice(0, n)));
    S.stack.push(page);
  } else if (!path.length) {
    S.navId = "folders";
    renderNav();
    closeSidebar();
    closeNowPlaying({ leaving: true });
    if (S.stack.length === 1 && S.stack[0].route === route) S.replaceNext = true;
    S.stack = [page];
  } else {
    S.stack.push(page);
  }
  ++S.token;
  render();
  navigated(page, route);
}

// opts.refresh: ask the connector to read the library again (the Refresh button).
// It keeps serving the old tree meanwhile, so the page asks again until it says it's done.
async function loadFolders(page, { refresh } = {}) {
  if (page.loading) return;
  page.loading = true;
  try {
    const r = await api(`/api/folders?path=${encodeURIComponent(JSON.stringify(page.path))}${refresh ? "&refresh=1" : ""}`);
    if (!S.stack.includes(page)) return;
    page.error = null;
    if (r.status === "ready") {
      page.data = r; page.status = null; page.refreshing = !!r.refreshing;
      if (r.refreshing) setTimeout(() => { if (cur() === page) loadFolders(page); }, FOLDER_POLL_MS);
    } else { page.status = r; setTimeout(() => { if (cur() === page && !page.data) loadFolders(page); }, FOLDER_POLL_MS); }
  } catch (e) {
    if (!S.stack.includes(page)) return;
    page.error = e.message;
  } finally { page.loading = false; }
  if (cur() === page) renderFolders(page);
}

const folderTitle = (page) => (page.path.length ? page.path[page.path.length - 1] : "Folders");

// "42%" while the connector reads the library again; nothing until it knows the total.
const refreshPercent = (d) => (d && d.total ? `${Math.min(100, Math.floor((d.done / d.total) * 100))}%` : "");

function folderCrumbsHTML(page) {
  if (!page.path.length) return "";
  const crumb = (name, upTo) => `<button class="linkish" data-action="folder-go" data-up="${upTo}">${esc(name)}</button>`;
  return `<p class="page-sub folder-crumbs">${[crumb("Folders", 0), ...page.path.slice(0, -1).map((n, i) => crumb(n, i + 1))].join(" / ")}</p>`;
}

function renderFolders(page) {
  setTitle(folderTitle(page));
  if (!page.data && !page.error && !page.status && !page.loading) loadFolders(page);
  const d = page.data;
  let body;
  if (page.error) body = `<div class="empty"><div><h2>Couldn’t load the folders</h2><p>${esc(page.error)}</p></div></div>`;
  else if (!d) {
    const s = page.status;
    body = `<div class="spinner"></div>${s && s.total ? `<p class="page-sub folder-progress">Reading your library… ${fmtNum(s.done)} of ${fmtNum(s.total)} tracks</p>` : ""}`;
  } else if (!d.folders.length && !d.tracks.length) body = `<div class="empty"><p>No tracks stored in folders here.</p></div>`;
  else {
    const folders = d.folders.map((f, i) => `<div class="row" role="button" tabindex="0" data-i="${i}" data-action="folder-open">
      <span class="num">${icon("folder")}</span>
      <span class="row-main"><span class="row-title">${esc(f.name)}</span><span class="row-sub">${fmtNum(f.tracks)} track${f.tracks === 1 ? "" : "s"}</span></span>
      <span class="more" role="button" aria-label="Actions for ${esc(f.name)}" data-action="folder-more" data-i="${i}">${icon("more")}</span>
      <span class="chev">${icon("chevron")}</span></div>`).join("");
    const tracks = d.tracks.map((t, i) => `<div class="row" role="button" tabindex="0" data-i="${i}" data-action="folder-track">
      ${t.image_src ? `<img class="thumb" loading="lazy" src="${esc(thumb(t.image_src, 96))}" alt="">` : `<span class="num"></span>`}
      <span class="row-main"><span class="row-title">${esc(t.title)}</span><span class="row-sub">${esc([t.artist, t.album].filter(Boolean).join(" · "))}</span></span>
      <span class="more" role="button" aria-label="Actions for ${esc(t.title)}" data-action="folder-track-more" data-i="${i}">${icon("more")}</span>
      <span></span></div>`).join("");
    body = `<div class="rows">${folders}${tracks}</div>`;
  }
  const play = d && d.count
    ? `<div class="actions-row"><div class="split"><button data-action="folder-play" data-mode="now">${icon("play")}<span>Play now</span></button><button data-action="folder-play-menu" aria-label="More play options">${icon("down")}</button></div></div>`
    : "";
  view.innerHTML = `<div class="page wide">
    <div class="title-row"><h1 class="page-title">${esc(folderTitle(page))}</h1>
      <button class="fav-toggle refresh-btn${page.refreshing ? " spinning" : ""}" data-action="folder-refresh" aria-label="Refresh the folders" title="${page.refreshing ? "Reading your library…" : `Read the library again${d && d.built_at ? ` (last read ${new Date(d.built_at).toLocaleString()})` : ""}`}" ${page.refreshing ? "disabled" : ""}>${icon("refresh")}</button></div>
    ${folderCrumbsHTML(page)}
    <p class="page-sub">${d ? `${fmtNum(d.count)} track${d.count === 1 ? "" : "s"}` : ""}${page.refreshing ? ` · <span class="folder-progress">Refreshing… ${refreshPercent(d)}</span>` : ""}</p>
    ${play}
    ${body}
  </div>`;
}

async function playFolder(page, mode) {
  if (!S.zoneId) return toast("Pick a zone first");
  setBusy(true);
  try {
    const r = await api("/api/folders/play", { zone_id: S.zoneId, path: page.path, mode });
    toast(`${mode === "queue" ? "Queued" : "Playing"} ${fmtNum(r.played)} track${r.played === 1 ? "" : "s"}${r.total > r.played ? ` (the first ${fmtNum(r.played)} of ${fmtNum(r.total)})` : ""}`, r.undo);
  } catch (e) { toast(e.message); }
  finally { setBusy(false); }
}

function folderMenu(anchor, title, page) {
  actionMenu(anchor, title, [
    { title: "Play Now", run: () => playFolder(page, "now") },
    { title: "Queue", run: () => playFolder(page, "queue") },
  ]);
}

function showFolderTrackActions(page, i, anchor) {
  const t = page.data.tracks[i];
  if (!t) return;
  const later = page.data.tracks.slice(i, i + 60).map((x) => x.key);
  const play = (keys, mode, done) => () => playFavourites({ kind: "tracks", keys, mode }, done);
  actionMenu(anchor, t.title, [
    { title: "Play Now", run: play([t.key], "now", `Playing ${t.title}`) },
    ...(later.length > 1 ? [{ title: "Play From Here", icon: "playlist", run: play(later, "now", `Playing from ${t.title}, ${later.length - 1} more queued`) }] : []),
    { title: "Add Next", run: play([t.key], "next", `Add Next: ${t.title}`) },
    { title: "Queue", run: play([t.key], "queue", `Queued ${t.title}`) },
    toPlaylistEntry({ key: t.key, title: t.title, artist: t.artist, album: t.album }),
  ]);
}

const folderAt = (a) => { const page = cur(); return page && page.data ? { page, f: page.data.folders[Number(a.dataset.i)] } : {}; };
Object.assign(ACTIONS, {
  "folder-refresh": () => { const page = cur(); if (page && page.kind === "folders" && !page.refreshing && !page.loading) { page.refreshing = true; renderFolders(page); loadFolders(page, { refresh: true }); } },
  "folder-open": (a) => { const { page, f } = folderAt(a); if (f) openFolders([...page.path, f.name]); },
  "folder-more": (a) => { const { page, f } = folderAt(a); if (f) folderMenu(a, f.name, { path: [...page.path, f.name] }); },
  "folder-go": (a) => { const page = cur(); if (page) openFolders(page.path.slice(0, Number(a.dataset.up))); },
  "folder-play": (a) => { const page = cur(); if (page) playFolder(page, a.dataset.mode); },
  "folder-play-menu": (a) => { const page = cur(); if (page) folderMenu(a, folderTitle(page), page); },
  "folder-track": (a) => { const page = cur(); if (page && page.data) showFolderTrackActions(page, Number(a.dataset.i), a); },
  "folder-track-more": (a) => { const page = cur(); if (page && page.data) showFolderTrackActions(page, Number(a.dataset.i), a); },
});
