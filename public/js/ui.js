"use strict";
// Roon Web: Everything else on screen: toasts, scrolling, click delegation, keyboard, the theme switch.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Misc UI
   ====================================================================== */

// A short message. With `undo` (the connector's answer to something that
// replaced the queue) it has an Undo button and stays longer; null says there's
// nothing to undo any more.
const UNDO_MS = 10000;
let toastTimer;
let undoOffer = null; // { msg, undo, until }: the Undo on screen, or waiting for a shorter message to go
function toast(msg, undo) {
  if (undo !== undefined) undoOffer = undo && { msg, undo, until: Date.now() + UNDO_MS };
  showToast(msg, undo ? undoOffer : null);
}
function showToast(msg, offer) {
  const t = $("#toast");
  // (Screen readers hear it from #announce, so the text here is hidden from them; the button isn't.)
  t.innerHTML = `<span aria-hidden="true">${esc(msg)}</span>${offer ? '<button data-action="undo">Undo</button>' : ""}`;
  $("#announce").textContent = offer ? `${msg}. Undo is available, also with Control Z` : msg;
  t.hidden = false;
  hideToastIn(offer ? offer.until - Date.now() : 2600);
}
function hideToastIn(ms) {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    const t = $("#toast"), was = !!t.querySelector("button");
    t.hidden = true;
    $("#announce").textContent = ""; // emptied too, so the same message later on is read out again
    if (was) undoOffer = null;
    else if (undoOffer && undoOffer.until - Date.now() > 1500) showToast(undoOffer.msg, undoOffer);
  }, ms);
}
// The Undo waits while the pointer or the keyboard is on it.
for (const on of ["mouseenter", "focusin"]) $("#toast").addEventListener(on, () => { if (undoOffer) clearTimeout(toastTimer); });
for (const off of ["mouseleave", "focusout"]) $("#toast").addEventListener(off, () => { if (!$("#toast").hidden) hideToastIn(3000); });

// Put back the queue that the last Play Now (or Clear) replaced.
async function undoPlay() {
  const offer = undoOffer;
  if (!offer) return;
  undoOffer = null;
  setBusy(true);
  toast("Putting your queue back…");
  try {
    const r = await api("/api/queue/undo", offer.undo);
    if (!r.stopped) toast(r.restored < r.total ? `Put back ${fmtNum(r.restored)} of ${fmtNum(r.total)} tracks` : "Your queue is back");
  } catch (e) {
    // Gone (404, 409), or nothing changed and it can be tried again
    toast(e.message, e.status === 404 || e.status === 409 ? null : offer.undo);
  } finally { setBusy(false); }
}

function openSidebar() { $("#sidebar").classList.add("open"); $("#scrim").classList.add("show"); }
function closeSidebar() { $("#sidebar").classList.remove("open"); $("#scrim").classList.remove("show"); }
// Scroll a sideways strip (shelves, Recent activity) by most of its width.
function scrollStrip(st, dir) { if (st) st.scrollBy({ left: Number(dir) * st.clientWidth * 0.8, behavior: reduceMotion.matches ? "auto" : "smooth" }); }

Object.assign(ACTIONS, {
  "open-sidebar": () => openSidebar(),
  "close-sidebar": () => closeSidebar(),
  "focus-search": () => $("#searchInput").focus(),
  "toggle-theme": () => toggleTheme(),
  undo: () => undoPlay(),
});

function onScroll() {
  $("#topbarTitle").classList.toggle("show", view.scrollTop > 140);
}
view.addEventListener("scroll", onScroll, { passive: true });

// A picture that's only decoration (a genre tile's photo) goes when it fails
// to load, leaving the tile's colour: <img data-optional>. Image errors don't
// bubble, so this listens on the way down. (Not an onerror="…" attribute: the
// page's Content-Security-Policy refuses script written into HTML.)
document.addEventListener("error", (e) => {
  const el = e.target;
  if (el && el.tagName === "IMG" && el.hasAttribute("data-optional")) el.remove();
}, true);

/* ---------- global click delegation ---------- */

document.addEventListener("pointerdown", (e) => {
  if (!S.pop) return;
  if (popEl.contains(e.target)) return;
  const anchor = popAnchor();
  if (anchor && anchor.contains(e.target)) return;
  closePopover();
});

document.addEventListener("click", (e) => {
  if (!popEl.contains(e.target)) lastClick = e.detail > 0 ? { x: e.clientX, target: e.target } : null;
  // Buttons that say what they do (data-action): each script registers its own in ACTIONS.
  const a = e.target.closest("[data-action]");
  const run = a && ACTIONS[a.dataset.action];
  if (run) return run(a, e);
  // Rows, cards and links inside the page, by what they point at.
  if (!view.contains(e.target)) return;
  const page = cur();
  const hm = e.target.closest("[data-hmore]");
  if (hm && page && page.kind === "history") return showHistoryActions(page.items[Number(hm.dataset.hmore)], hm);
  if (page && page.kind === "history") {
    const hs = e.target.closest("[data-h-sort]");
    if (hs) return sortHistory(page, hs.dataset.hSort);
    // A click on the row itself opens its menu where it was clicked, as on Tracks.
    const hr = e.target.closest("[data-hrow]");
    if (hr) return showHistoryActions(page.items[Number(hr.dataset.hrow)], hr);
  }
  if (page && page.kind === "favs") {
    const fs = e.target.closest("[data-fav-sort]");
    if (fs) return sortLibrary(page, fs.dataset.favSort);
    if (!page.items) return;
    const la = e.target.closest("[data-lib-artist]");
    if (la) { const ar = page.items[Number(la.dataset.libArtist)]; return ar && openArtistByName(ar.name); }
    const fp = e.target.closest("[data-fav-play]");
    if (fp) { const al = page.items[Number(fp.dataset.favPlay)]; return al && withKey(page, al, (x) => playFavourites({ kind: "album", key: x.key, mode: "now" }, `Playing ${x.title}`)); }
    const fo = e.target.closest("[data-fav-open]");
    if (fo) { const al = page.items[Number(fo.dataset.favOpen)]; return al && openAlbumByName(al.title, clean(al.artist || "")); }
    const fm = e.target.closest("[data-fav-more]");
    if (fm) return (page.favKind === "albums" ? showFavAlbumActions : showFavTrackActions)(page, Number(fm.dataset.favMore), fm);
    const fr = e.target.closest("[data-fav-track]");
    if (fr) return showFavTrackActions(page, Number(fr.dataset.favTrack), fr);
    return;
  }
  if (page && page.kind === "later") {
    const row = e.target.closest("[data-fav-more], [data-fav-track]"), i = row && Number(row.dataset.favMore ?? row.dataset.favTrack);
    if (row && page.items && page.items[i]) showFavTrackActions(page, i, row, 60, goToEntries(page.items[i]));
    return;
  }
  if (!page || page.kind !== "list") return;
  const ps = e.target.closest("[data-pl-sort]");
  if (ps) return page.tracksInstead ? sortArtistTracks(page, ps.dataset.plSort) : page.isPlaylist && sortPlaylist(page, ps.dataset.plSort);
  const at = (page.tracksInstead || page.topTracks) && e.target.closest("[data-fav-more], [data-fav-track]");
  if (at) return artistTrackMenu(page, Number(at.dataset.favMore ?? at.dataset.favTrack), at);
  const play = e.target.closest("[data-play]");
  if (play) return quickPlay(page.items[Number(play.dataset.play)], page);
  const more = e.target.closest("[data-more]");
  if (more) {
    const item = page.items[Number(more.dataset.more)];
    return item.hint === "list" ? showCoverActions(page, item, more) : showActions(item, more); // a cover, or a track
  }
  const it = e.target.closest("[data-i]");
  if (it) return openItem(page.items[Number(it.dataset.i)], it, { round: it.dataset.round === "1" });
});

// The filter box on Albums, Artists and Tracks (their rows come from the connector, so it waits for a pause)
view.addEventListener("input", (e) => {
  const page = cur();
  if (e.target.id !== "libFilter" || !page || page.kind !== "favs") return;
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => { if (cur() === page) filterLibrary(page, e.target.value); }, 300);
});

view.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".row[data-i], .frow[data-fav-track], .frow[data-i], .hrow[data-hrow]")) { e.preventDefault(); e.target.click(); }
});
view.addEventListener("input", (e) => {
  if (e.target.id !== "filterInput") return;
  const page = cur();
  page.filter = e.target.value;
  // Long lists: redraw once typing pauses, not on every key.
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => { if (cur() === page) renderListBody(page); }, page.items.length > 300 ? 150 : 0);
});
let filterTimer = null;

$("#searchForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("#searchInput").value;
  closeSuggest(); // suggest.js
  rememberSearch(q);
  $("#searchInput").blur();
  openSearch(q);
});

// Roon's own shortcuts, with Ctrl. They come before what the page does with the arrow keys itself (search
// suggestions, the listening mosaic, the queue). typing: also in a text box, where the others have a meaning already.
const ROON_KEYS = {
  ArrowUp: { typing: true, held: true, run: () => stepVolume(1) },
  ArrowDown: { typing: true, held: true, run: () => stepVolume(-1) },
  m: { typing: true, run: () => toggleMute() },
  k: { typing: true, run: () => control("next") },
  j: { typing: true, run: () => control("previous") },
  e: { typing: true, run: () => ($("#nowPlaying").hidden ? openNowPlaying() : closeNowPlaying()) },
  y: { run: () => { closeNowPlaying({ leaving: true }); openNav("history"); } },
  ArrowLeft: { run: () => back() },
  ArrowRight: { run: () => ACTIONS.forward() },
};
document.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key; // (Caps Lock)
  const does = Object.hasOwn(ROON_KEYS, key) && ROON_KEYS[key];
  if (!does || (!does.typing && e.target.closest && e.target.closest("input:not([type=range], [type=radio]), textarea, [contenteditable]"))) return;
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat || does.held) does.run();
}, true);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (S.pop) return closePopover();
    if (Suggest.keep) { closeSuggest(); setSearching(false); return; } // suggest.js
    if (queueOpen() && !queueDocked()) return setQueueOpen(false);
    if (!$("#nowPlaying").hidden) return closeNowPlaying();
    closeSidebar();
    return;
  }
  // Media keys on keyboards that send them to the page
  const media = { MediaPlayPause: "playpause", MediaTrackNext: "next", MediaTrackPrevious: "previous", MediaStop: "stop" }[e.key];
  if (media) { e.preventDefault(); return control(media); }
  // (A volume slider takes the arrow keys; Space and M still work as anywhere else.)
  const typing = e.target.closest("input, textarea, [contenteditable]");
  if (typing && (typing.type !== "range" || /^(Arrow|Backspace)/.test(e.key))) return;
  if (undoOffer && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") { e.preventDefault(); return undoPlay(); }
  const plainShift = e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey;
  if (e.key === " " && !e.target.closest("button, [role=button]")) { e.preventDefault(); control("playpause"); }
  else if (e.key === "/") { e.preventDefault(); $("#searchInput").focus(); }
  else if (e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft")) { e.preventDefault(); back(); }
  else if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); ACTIONS.forward(); }
  else if (plainShift && e.key === "ArrowRight") { e.preventDefault(); control("next"); }
  else if (plainShift && e.key === "ArrowLeft") { e.preventDefault(); control("previous"); }
  else if ((e.key === "m" || e.key === "M") && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); toggleMute(); }
});

window.addEventListener("resize", () => { if (S.pop) positionPopover(S.pop.anchor); tick(); });
const mq = matchMedia("(prefers-color-scheme: dark)");
(mq.addEventListener ? mq.addEventListener.bind(mq, "change") : mq.addListener.bind(mq))(() => { readColors(); tick(); renderThemeBtn(); });

/* ---------- light / dark switch (beside the logo) ---------- */
// Until it's used, the page follows the device's setting. A choice is saved
// per browser and applied in index.html before anything is drawn.
const effectiveTheme = () => document.documentElement.dataset.theme || (mq.matches ? "dark" : "light");
function renderThemeBtn() {
  const btn = $("#themeBtn");
  if (!btn) return;
  const dark = effectiveTheme() === "dark";
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  btn.innerHTML = icon(dark ? "sun" : "moon");
  btn.setAttribute("aria-label", label);
  btn.title = label;
}
const toggleTheme = () => setTheme(effectiveTheme() === "dark" ? "light" : "dark");
// "light", "dark", or "auto" to follow the device again
function setTheme(next) {
  if (next === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = next;
  lsSet("roonweb.theme", next); // (theme.js takes anything but light and dark as "follow the device")
  readColors(); // the seek bar is drawn on a canvas with the theme's colours
  tick();
  renderThemeBtn();
}
