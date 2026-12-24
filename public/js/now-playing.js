"use strict";
// Roon Web: The queue drawer and Now Playing: quiet mode and artist slideshow.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Queue drawer & now playing
   ====================================================================== */

const NowPlaying = {
  queue: { zoneId: null, items: null }, // the queue of the zone this tab shows (sent when asked for)
  clearArmed: null,  // { zoneId }: Clear was tapped once; a second tap clears
  clearTimer: null,
  heart: null,       // the playing track's: { sig, id, found, favorite } (found once Roon knows it as one of yours)
  artistImgs: {},    // primary artist (lower case) -> photo links (TheAudioDB, Wikimedia Commons, Deezer)
  artistCredits: {}, // photo link -> its credit line ("Photo: … · CC BY-SA 4.0 · Wikimedia Commons")
  artistPages: {},   // photo link -> where it came from (Commons file page, artist page on TheAudioDB / Deezer)
  slideshowOn: lsGet("roonweb.slideshow") !== "off",
  upNextOn: lsGet("roonweb.upnext") !== "off", // the list of what's next, beside the cover: on unless turned off
  quietOn: lsGet("roonweb.quiet") === "on", // quiet mode (the dimming after 30 s): off unless chosen
};

// drawer: the queue panel's list, which starts with the playing track (marked), and has
// a handle and a ✕ on each row after it (queue-edit.js). Now Playing's has only what's next.
function queueItemsHTML(items, limit, drawer = false) {
  if (items == null) return S.zoneId ? `<div class="spinner"></div>` : `<div class="empty"><p>No zone selected.</p></div>`;
  if (!items.length) return `<div class="empty"><p>The queue is empty.</p></div>`;
  return items.slice(0, limit).map((q, idx) => {
    const row = `<button class="qitem${drawer && idx === 0 ? " current" : ""}" data-qid="${esc(q.queue_item_id)}">
      ${q.image_key ? `<img loading="lazy" src="${esc(img(q.image_key, 96))}" alt="">` : `<span class="ph"></span>`}
      <div><div class="t">${esc(clean((q.two_line || q.one_line).line1))}</div><div class="s">${esc(clean((q.two_line || {}).line2 || ""))}</div></div>
      <span class="d">${q.length ? fmtTime(q.length) : ""}</span>
    </button>`;
    return drawer ? queueEditRowHTML(q, idx, row) : row;
  }).join("");
}
function renderQueue() {
  const d = $("#queueDrawer");
  if (d.hidden) return;
  const z = zone();
  const items = NowPlaying.queue.zoneId === S.zoneId ? NowPlaying.queue.items : null;
  const st = (z && z.settings) || {};
  const loop = st.loop && st.loop !== "disabled" ? st.loop : null;
  const upNext = items ? Math.max(0, items.length - 1) : 0;
  const armed = NowPlaying.clearArmed && NowPlaying.clearArmed.zoneId === S.zoneId;
  // The drawer's frame is made once; its tools and its list (up to 300 rows)
  // are redrawn only when they change (zone updates arrive often).
  if (!d.querySelector(".drawer-body")) {
    d.innerHTML = `<div class="drawer-head"><h2>Queue</h2><button class="icon-btn" data-action="close-queue" aria-label="Close queue">${icon("close")}</button></div>
      <div class="queue-tools"></div><div class="drawer-body"><div class="q-earlier"></div><div class="q-list"></div></div>`;
  }
  patch(d.querySelector(".queue-tools"), `
      <span class="queue-count">${items ? (upNext ? `${upNext} up next` : st.auto_radio ? "Auto playing" : "Nothing up next") : ""}</span>
      <button class="qtool${st.shuffle ? " on" : ""}" data-action="setting" data-ctl="shuffle" aria-pressed="${!!st.shuffle}" title="Shuffle">${icon("shuffle")}<span>Shuffle</span></button>
      <button class="qtool${loop ? " on" : ""}" data-action="setting" data-ctl="loop" aria-pressed="${!!loop}" title="${loop === "loop_one" ? "Repeat one" : loop ? "Repeat all" : "Repeat off"}">${icon(loop === "loop_one" ? "loopone" : "loop")}<span>${loop === "loop_one" ? "Repeat one" : "Repeat"}</span></button>
      <button class="qtool clear${armed ? " armed" : ""}" data-action="clear-queue" ${upNext ? "" : "disabled"} title="Remove everything after the playing track">${icon("close")}<span>${armed ? "Tap again to clear" : "Clear"}</span></button>`);
  if (!QueueEdit.drag) {
    patchInPlace(d.querySelector(".q-earlier"), earlierHTML()); // queue-earlier.js
    patch(d.querySelector(".q-list"), queueItemsHTML(items, 300, true));
  }
  askEarlier();
}

// Clearing takes two taps within a few seconds; the message that follows has an Undo.
async function clearQueue() {
  const z = zone();
  if (!z) return;
  if (!(NowPlaying.clearArmed && NowPlaying.clearArmed.zoneId === z.zone_id)) {
    NowPlaying.clearArmed = { zoneId: z.zone_id };
    clearTimeout(NowPlaying.clearTimer);
    NowPlaying.clearTimer = setTimeout(() => { NowPlaying.clearArmed = null; renderQueue(); }, 4000);
    renderQueue();
    return;
  }
  NowPlaying.clearArmed = null;
  clearTimeout(NowPlaying.clearTimer);
  renderQueue();
  try {
    const r = await api("/api/transport/clear_queue", { zone_id: z.zone_id });
    toast("Queue cleared", r.undo);
  } catch (e) { toast(e.message); }
}
/* In a wide window (a computer's, maximised, or larger) the queue is docked: a column of its own beside the page,
   until it's closed, which is remembered. Elsewhere, and over Now Playing (which has its own list of what's
   next), it's a drawer over the page that opens when asked for. */
const QueueDock = { on: lsGet("roonweb.queuedock") !== "off", wide: matchMedia("(min-width: 1800px)") }; // (app.css's rules for .queue-docked count on that width)
const canDockQueue = () => QueueDock.wide.matches && !document.body.classList.contains("np-showing");
const queueDocked = () => document.body.classList.contains("queue-docked");
function setQueueOpen(open) {
  if (canDockQueue() && QueueDock.on !== open) { QueueDock.on = open; lsSet("roonweb.queuedock", open ? "on" : "off"); }
  showQueue(open);
}
// The window got wide enough or too narrow, or Now Playing opened or closed over the page.
function syncQueueDock() {
  if (canDockQueue()) showQueue(QueueDock.on);
  else if (queueDocked()) showQueue(false);
  showChoices(); // Settings has it too, greyed out in a narrow window
}
QueueDock.wide.addEventListener("change", syncQueueDock);
function showQueue(open) {
  const dock = open && canDockQueue(), was = queueDocked();
  if (QueueEdit.drag) endQueueDrag(false);
  $("#queueDrawer").hidden = !open;
  document.body.classList.toggle("queue-docked", dock);
  if (dock !== was) {
    renderPlayer(); // its queue button is lit while it's docked
    window.dispatchEvent(new Event("resize")); // the page has another width now
  }
  if (open) { QueueEarlier.askedFor = null; requestQueue(); renderQueue(); }
  renderTabs(); // phones: the Queue tab (tabs.js)
}
function toggleQueue() {
  if (!queueOpen() && !S.zoneId) return toast("Pick a zone first");
  setQueueOpen(!queueOpen());
}

Object.assign(ON_MESSAGE, {
  // The queue of the zone this tab shows (asked for when the drawer or Now Playing opens)
  queue(msg) {
    if (msg.zone_id !== S.zoneId || holdQueue(msg)) return;
    NowPlaying.queue = { zoneId: msg.zone_id, items: msg.items };
    renderQueue();
    renderNowPlaying();
  },
  // Photos found for an artist (the Now Playing slideshow)
  artistimages(msg) {
    if (msg.artist) NowPlaying.artistImgs[msg.artist.toLowerCase()] = msg.images || [];
    notePhotoSources(msg);
    if (!$("#nowPlaying").hidden) { updateSlideshow(); showCredit(slide.shown); }
  },
});

Object.assign(ACTIONS, {
  "queue": () => toggleQueue(),
  "close-queue": () => setQueueOpen(false),
  "clear-queue": () => clearQueue(),
  // The bar's cover opens Now Playing; with Now Playing open and its cover
  // moved to the bar, it brings the cover back, full size.
  "open-nowplaying": () => ($("#nowPlaying").hidden || npCoverSize() !== NP_COVER_IN_BAR ? openNowPlaying() : setNpCoverSize(0)),
  "np-cover-size": () => setNpCoverSize(npCoverSize() + 1),
  "close-nowplaying": () => closeNowPlaying(),
  "toggle-slideshow": () => toggleSlideshow(),
  "slide-prev": () => stepSlide(-1),
  "slide-next": () => stepSlide(1),
  "toggle-quiet": () => toggleQuiet(),
});

// Now Playing has a browser history entry of its own, so Back closes it.
function openNowPlaying(o = {}) {
  const z = zone();
  if (!z || !z.now_playing) return;
  if (!$("#nowPlaying").hidden) return;
  $("#nowPlaying").hidden = false;
  if (NowPlaying.heart && !NowPlaying.heart.busy) NowPlaying.heart = null; // it may have changed in a Roon app
  document.body.classList.add("np-showing"); // the bar's track info repeats what's on screen: hide it
  syncQueueDock();
  readColors(); // the bar is dark now, and its seek bar is drawn with the bar's colours
  requestQueue();
  renderNowPlaying();
  applyNpCoverSize();
  startAmbient();
  tick(); // on phones the seek bar only shows now
  if (!o.fromHistory) {
    history.pushState({ ...(history.state || {}), np: true, pos: ((history.state && history.state.pos) || 0) + 1 }, "", location.href);
    noteNewest(history.state.pos);
  }
}
// o.fromHistory: Back already left its entry. o.leaving: another page is about
// to open; it takes over Now Playing's entry instead of adding one.
function closeNowPlaying(o = {}) {
  if ($("#nowPlaying").hidden) return;
  $("#nowPlaying").hidden = true;
  document.body.classList.remove("np-showing", "np-cover-in-bar");
  syncQueueDock();
  readColors();
  tick();
  stopSlideshow(); stopAmbient();
  const onEntry = history.state && history.state.np;
  if (onEntry && o.leaving) S.replaceNext = true;
  else if (onEntry && !o.fromHistory) history.back();
}
// The cover in Now Playing, remembered per browser: full size, 35% smaller,
// or moved to the player bar with the track's details (the main area then
// shows neither; the bar shows its cover, title and artist as it does when
// Now Playing is closed, and a click on its cover brings them back, full
// size). The button in the cover's corner steps through them.
const NP_COVER_SIZES = 3, NP_COVER_IN_BAR = 2;
function npCoverSize() {
  const n = Number(lsGet("roonweb.npcover"));
  if (n === 3) return NP_COVER_IN_BAR; // (it was the fourth of four)
  return Number.isInteger(n) && n >= 0 && n < NP_COVER_SIZES ? n : 0;
}
const NP_COVER_LABELS = ["Make the cover smaller", "Move the cover and track details to the player bar"];
function npCoverBtnHTML() {
  const label = NP_COVER_LABELS[npCoverSize()] || NP_COVER_LABELS[0];
  return `<button class="np-cover-size" data-action="np-cover-size" aria-label="${label}" title="${label}">${icon("resize")}</button>`;
}
function applyNpCoverSize() {
  const el = $("#nowPlaying");
  const n = npCoverSize();
  for (let i = 1; i < NP_COVER_SIZES; i++) el.classList.toggle(`cover-${i}`, i === n);
  document.body.classList.toggle("np-cover-in-bar", n === NP_COVER_IN_BAR && !el.hidden);
  const btn = el.querySelector(".np-cover-size");
  if (btn) btn.outerHTML = npCoverBtnHTML();
  const open = $("#npMini .np-open");
  if (open) open.setAttribute("aria-label", n === NP_COVER_IN_BAR && !el.hidden ? "Show the cover and track details in now playing" : "Open now playing");
}
function setNpCoverSize(n) {
  lsSet("roonweb.npcover", String(((n % NP_COVER_SIZES) + NP_COVER_SIZES) % NP_COVER_SIZES));
  applyNpCoverSize();
}

// While Now Playing is open, a click on the player bar's blank space (not a
// button, the seek bar or another control) closes it, like the X does. Not on
// phones: the bar holds all the controls then, and a near miss would close it.
$("#player").addEventListener("click", (e) => {
  if ($("#nowPlaying").hidden || phoneScreen.matches) return;
  if (e.target.closest("button, input, select, a, canvas, [role=slider], .bar-vol")) return;
  closeNowPlaying();
});

/* ---------- Now Playing quiet mode ---------- */
// After 30 seconds of playback with no click or key press, the cover fades
// almost away and everything else goes dull so the artist photos take over.
// It stays like that through later tracks until the user clicks or presses a
// key; then the count starts again. Paused time doesn't count.
const AMBIENT_AFTER = 30;
const ambient = { timer: 0, idle: 0 };
function setAmbient(on) {
  $("#nowPlaying").classList.toggle("ambient", on);
  document.body.classList.toggle("np-ambient", on);
}
function startAmbient() {
  stopAmbient();
  ambient.timer = setInterval(() => {
    const z = zone();
    if (!z || z.state !== "playing") return;
    if (++ambient.idle >= AMBIENT_AFTER && NowPlaying.quietOn) setAmbient(true);
  }, 1000);
}
function stopAmbient() { clearInterval(ambient.timer); ambient.timer = 0; ambient.idle = 0; setAmbient(false); }
function wakeAmbient() {
  if (!ambient.timer) return;
  ambient.idle = 0;
  setAmbient(false);
}
document.addEventListener("pointerdown", wakeAmbient, true);
document.addEventListener("keydown", wakeAmbient, true);
// Moving the mouse counts too; a few pixels of jitter (a nudged desk) doesn't.
let lastMove = null;
document.addEventListener("pointermove", (e) => {
  if (!ambient.timer || e.pointerType === "touch") return;
  if (lastMove && Math.abs(e.clientX - lastMove.x) + Math.abs(e.clientY - lastMove.y) < 6) return;
  lastMove = { x: e.clientX, y: e.clientY };
  wakeAmbient();
}, { passive: true });

/* ---------- Now Playing backdrop slideshow ---------- */
// Roon's artist image(s) first, then photos the connector found on TheAudioDB,
// Wikimedia Commons and Deezer
// (looked up when the track started). A new photo every 5 seconds, cross-faded
// between two layers; each one is loaded before it's shown.
const slide = { key: null, list: [], i: 0, front: 0, timer: null, resume: null, shown: null };
const primaryArtistName = (s) => primaryArtist(clean(s)); // the same name the connector looks photos up by
function slideList(z) {
  const np = z.now_playing;
  const roon = (np.artist_image_keys || []).filter((k) => !hiddenRoonKeys.has(k)).map((k) => img(k, 1600));
  roon.forEach((u) => roonImgs.add(u));
  const name = primaryArtistName((np.three_line || np.two_line || {}).line2);
  return [...new Set([...roon, ...(NowPlaying.artistImgs[name.toLowerCase()] || [])])].filter((u) => !deadImgs.has(u));
}
const deadImgs = new Set(); // photo links that failed to load: never offered again this visit
const roonImgs = new Set();  // links to Roon's own artist images
const hiddenRoonKeys = new Set(); // Roon artist images the connector found a bigger copy of on the web
const photoInfo = {}; // url -> { w, h, bytes }: each photo's size
const MIN_PHOTO_BYTES = 100 * 1024; // smaller photos are skipped (the connector leaves out the ones it finds)
// Credits, source pages and file sizes the connector sent with an artist's photos.
function notePhotoSources(r) {
  Object.assign(NowPlaying.artistCredits, r.credits || {});
  Object.assign(NowPlaying.artistPages, r.pages || {});
  for (const [url, bytes] of Object.entries(r.sizes || {})) (photoInfo[url] || (photoInfo[url] = {})).bytes = bytes;
  for (const k of r.hideKeys || []) hiddenRoonKeys.add(k);
}
// The credit for the photo on screen, bottom right: where it's from and, for
// Wikimedia Commons, who took it and its licence; then, fainter, its size in
// pixels and KB. A click opens the page it came from in a new tab (not for
// Roon's own images). Nothing for the blurred cover.
function photoSizeText(url) {
  const p = photoInfo[url];
  if (!p || !p.w) return "";
  return `${p.w}×${p.h}${p.bytes ? ` · ${Math.max(1, Math.round(p.bytes / 1024))} KB` : ""}`;
}
function showCredit(url) {
  const el = $("#npCredit");
  if (!el) return;
  const credit = !url ? "" : NowPlaying.artistCredits[url] || (roonImgs.has(url) ? "Roon" : "");
  const size = url ? photoSizeText(url) : "";
  const link = url && !roonImgs.has(url) ? NowPlaying.artistPages[url] : null;
  const page = /^https:\/\//.test(link || "") ? link : null;
  el.innerHTML = [credit && `<span>${esc(credit)}</span>`, size && `<span class="np-credit-size">${esc(size)}</span>`].filter(Boolean).join(" · ");
  if (page) { el.href = page; el.title = `${credit} — open the original`; }
  else { el.removeAttribute("href"); el.title = [credit, size].filter(Boolean).join(" · "); }
  el.hidden = !(credit || size);
}
function stopSlideshow() {
  clearInterval(slide.timer);
  slide.timer = null;
  clearTimeout(slide.resume);
  slide.resume = null;
  slide.key = null;
}
function slideLayers() { return document.querySelectorAll("#nowPlaying .np-bg.layer"); }
function showSlide(i) {
  const url = slide.list[i];
  const forKey = slide.key;
  if (!url) return;
  const im = new Image();
  im.onload = () => {
    if (slide.key !== forKey) return; // track changed meanwhile
    notePhotoSize(url, im);
    if (photoInfo[url].bytes && photoInfo[url].bytes < MIN_PHOTO_BYTES) return dropPhoto(url); // too small to look good
    const layers = slideLayers();
    if (layers.length < 2) return;
    const back = layers[1 - slide.front];
    back.style.backgroundImage = `url("${url.replace(/"/g, "%22")}")`;
    if (im.naturalHeight) back.style.setProperty("--ar", im.naturalWidth / im.naturalHeight); // its edges fade into the blurred copy around it (app.css)
    back.className = "np-bg layer photo on";
    layers[slide.front].classList.remove("on");
    slide.front = 1 - slide.front;
    slide.shown = url;
    showCredit(url);
  };
  im.onerror = () => dropPhoto(url);
  im.src = url;
}
// A dead link, or a photo too small: drop it (for good) and move on.
function dropPhoto(url) {
  deadImgs.add(url);
  slide.list = slide.list.filter((u) => u !== url);
  updatePhotoNav();
  if (slide.list.length <= 1) { clearInterval(slide.timer); slide.timer = null; }
  if (slide.list.length) showSlide(slide.i % slide.list.length);
}
// Pixels come from the loaded image. Bytes come from the connector (it asks
// the host when it finds the photo), or for Roon's own images from the
// browser's resource timing.
function notePhotoSize(url, im) {
  const p = photoInfo[url] || (photoInfo[url] = {});
  if (im.naturalWidth) { p.w = im.naturalWidth; p.h = im.naturalHeight; }
  if (p.bytes) return;
  const t = (performance.getEntriesByName ? performance.getEntriesByName(url) : []).find((e) => e.encodedBodySize > 0);
  if (t) p.bytes = t.encodedBodySize;
}
function updateSlideshow() {
  const el = $("#nowPlaying");
  const z = zone(), np = z && z.now_playing;
  if (el.hidden || !np) return stopSlideshow();
  const key = trackKey(np);
  const list = slideList(z);
  if (slide.key !== key) {
    slide.key = key;
    slide.list = list;
    slide.i = 0;
    clearInterval(slide.timer);
    slide.timer = null;
    clearTimeout(slide.resume); // a new song starts its own pace
    slide.resume = null;
    // Until a photo is ready, show the album cover, blurred.
    const layers = slideLayers();
    if (layers.length === 2) {
      layers[1 - slide.front].className = "np-bg layer";
      layers[slide.front].className = "np-bg layer on";
      layers[slide.front].style.backgroundImage = coverSrc(z, 400) ? `url("${coverSrc(z, 400)}")` : "";
    }
    slide.shown = null;
    showCredit(null);
    if (list.length) showSlide(0);
    ensureArtistImgs(z);
  } else if (list.join("\n") !== slide.list.join("\n")) {
    // Photos arrived, or one went (a repeat of another): a photo on screen
    // that left the list gives way to the next one.
    const fresh = !slide.list.length;
    const gone = slide.shown && !list.includes(slide.shown);
    slide.list = list;
    if ((fresh || gone) && list.length) showSlide(fresh ? 0 : Math.min(slide.i, list.length - 1));
  }
  // The set plays through twice per song when there are only a few photos (up
  // to 3: song length / (photos × 2) each), once when there are more (song
  // length / photos each); never under 3 s (the fade takes 1.4 s). Streams
  // without a length use 10 s. Recalculated when photos arrive or the song changes.
  const n = slide.list.length;
  updatePhotoNav();
  const rounds = n > 3 ? 1 : 2;
  const ms = np.length ? Math.max(3000, Math.round((np.length * 1000) / (n * rounds))) : 10000;
  const run = NowPlaying.slideshowOn && n > 1;
  if (!run) { clearTimeout(slide.resume); slide.resume = null; }
  if (slide.timer && (!run || slide.interval !== ms)) { clearInterval(slide.timer); slide.timer = null; }
  if (run && !slide.timer && !slide.resume) { // (after a manual step, the 10 s wait comes first)
    slide.interval = ms;
    slide.timer = setInterval(advanceSlide, ms);
  }
}
// The next photo, back to the first after the last.
function advanceSlide() {
  if (!slide.list.length) return;
  slide.i = (slide.i + 1) % slide.list.length;
  showSlide(slide.i);
}
// Back / next below the photo: step through by hand (wrapping round). The
// slideshow, unless paused, moves on by itself 10 s later, then keeps its pace.
let SLIDE_RESUME_MS = 10000; // (let: tests shorten it)
function stepSlide(d) {
  const n = slide.list.length;
  if (n < 2) return;
  slide.i = (slide.i + d + n) % n;
  showSlide(slide.i);
  clearInterval(slide.timer);
  slide.timer = null;
  clearTimeout(slide.resume);
  slide.resume = null;
  if (!NowPlaying.slideshowOn) return;
  slide.resume = setTimeout(() => {
    slide.resume = null;
    advanceSlide();
    updateSlideshow(); // restarts the regular timer
  }, SLIDE_RESUME_MS);
}
// The small back / pause-play / next buttons above the credit: only when
// there's more than one photo. Pause turns the slideshow off, remembered per
// browser, so it stays paused through song changes.
function updatePhotoNav() {
  const nav = $("#npPhotoNav");
  if (!nav) return;
  const n = slide.list.length;
  nav.hidden = n <= 1;
  const on = NowPlaying.slideshowOn;
  const label = `${on ? "Pause" : "Resume"} the photos (${n})`;
  patch(nav, `<button data-action="slide-prev" aria-label="Previous photo" title="Previous photo">${icon("back")}</button>`
    + `<button data-action="toggle-slideshow" class="np-photo-pause" aria-pressed="${!on}" aria-label="${label}" title="${label}">${icon(on ? "pause" : "play")}</button>`
    + `<button data-action="slide-next" aria-label="Next photo" title="Next photo">${icon("chevron")}</button>`);
}

// Slideshow paused / playing (the pause button), remembered per browser (playing by default).
function toggleSlideshow() {
  NowPlaying.slideshowOn = !NowPlaying.slideshowOn;
  lsSet("roonweb.slideshow", NowPlaying.slideshowOn ? "on" : "off");
  updatePhotoNav();
  updateSlideshow(); // stops or starts the timer (the current photo stays)
  toast(NowPlaying.slideshowOn ? "Photos resumed" : "Photos paused");
}
// Quiet mode on/off, remembered per browser (off by default).
function quietBtnHTML() {
  const label = NowPlaying.quietOn ? "Turn off quiet mode (dimming after 30 seconds)" : "Turn on quiet mode (dim everything after 30 seconds so the photos stand out)";
  return `<button class="icon-btn np-quiet${NowPlaying.quietOn ? " on" : ""}" data-action="toggle-quiet" aria-pressed="${NowPlaying.quietOn}" aria-label="${label}" title="${label}">${icon("dim")}</button>`;
}
function toggleQuiet() {
  NowPlaying.quietOn = !NowPlaying.quietOn;
  lsSet("roonweb.quiet", NowPlaying.quietOn ? "on" : "off");
  const btn = $("#nowPlaying .np-quiet");
  if (btn) btn.outerHTML = quietBtnHTML();
  if (!NowPlaying.quietOn) { ambient.idle = 0; setAmbient(false); } // wake it now
  toast(NowPlaying.quietOn ? "Quiet mode on" : "Quiet mode off");
}
function ensureArtistImgs(z) {
  const name = primaryArtistName((z.now_playing.three_line || z.now_playing.two_line || {}).line2);
  const k = name.toLowerCase();
  if (!External.on || !name || NowPlaying.artistImgs[k]) return;
  NowPlaying.artistImgs[k] = []; // asked; don't ask again while waiting
  const keys = (z.now_playing.artist_image_keys || []).join(",");
  api(`/api/artist-images?name=${encodeURIComponent(name)}${keys ? `&keys=${encodeURIComponent(keys)}` : ""}`)
    .then((r) => { NowPlaying.artistImgs[k] = r.images || []; notePhotoSources(r); updateSlideshow(); showCredit(slide.shown); })
    .catch(() => { delete NowPlaying.artistImgs[k]; });
}

function renderNowPlaying() {
  const el = $("#nowPlaying");
  if (el.hidden) return;
  const z = zone(), np = z && z.now_playing;
  if (!np) { closeNowPlaying(); return; }
  const tl = np.three_line || { line1: np.one_line.line1 };
  const cover = coverSrc(z, 1000); // a box set's disc has its own (player.js)
  const disc = discText(z);
  const fmt = formatHTML(z);
  const sig = `${cover}|${disc}|${tl.line1}|${tl.line2}|${tl.line3}|${fmt}`;
  const items = NowPlaying.queue.zoneId === S.zoneId ? NowPlaying.queue.items : null;
  // The backdrop layers are created once and kept, so redrawing the text
  // doesn't restart the slideshow.
  if (!el.querySelector(".np-backdrop")) {
    el.innerHTML = `<div class="np-backdrop"><div class="np-bg layer on"></div><div class="np-bg layer"></div></div><div class="np-content" id="npContent"></div><div class="np-photo-nav" id="npPhotoNav" hidden></div><a class="np-credit" id="npCredit" target="_blank" rel="noopener noreferrer" hidden></a>`;
    slide.front = 0;
    slide.key = null;
  }
  if (el.dataset.sig !== sig) {
    el.dataset.sig = sig;
    $("#npContent").innerHTML = `
      <div class="np-top">
        <button class="icon-btn" data-action="close-nowplaying" aria-label="Close now playing">${icon("close")}</button>
        <span class="np-top-right">
          <span class="np-heart"></span>
          ${lyricsBtnHTML()}
          ${quietBtnHTML()}
          <button class="icon-btn" data-action="queue" aria-label="Queue">${icon("queue")}</button>
        </span>
      </div>
      <div class="np-stage">
        <div class="np-left">
          <div class="np-cover-wrap">${cover ? `<img class="np-cover" src="${esc(cover)}" alt="">` : `<div class="np-cover"></div>`}${npCoverBtnHTML()}</div>
          ${fmt ? `<div class="np-format">${fmt}</div>` : ""}
          <div class="np-title-row"><h1 class="np-title">${esc(clean(tl.line1))}</h1><span class="np-heart"></span></div>
          ${tl.line3 ? `<p class="np-line">On <b>${albumLink(tl.line3, tl.line2)}</b></p>` : ""}
          ${disc ? `<p class="np-line np-disc">${esc(disc)}</p>` : ""}
          ${tl.line2 ? `<p class="np-line">Performed by <b>${artistLinks(tl.line2)}</b></p>` : ""}
        </div>
        <aside class="np-side"><h3>Up next</h3><div class="list" id="npQueue"></div></aside>
        <section class="np-lyrics" id="npLyrics" aria-label="Lyrics" hidden></section>
      </div>`;
    showNpHeart();
  }
  loadNpHeart(tl);
  renderLyrics(); // lyrics.js
  patch($("#npQueue"), queueItemsHTML(items ? items.slice(1) : null, 40));
  // Turned off, or nothing after the playing track: hide Up next rather than show an
  // empty box (it stays while the queue is still loading).
  el.querySelector(".np-side").hidden = !NowPlaying.upNextOn || (!!items && items.length <= 1);
  updateSlideshow();
}
function setUpNext(on) {
  NowPlaying.upNextOn = on;
  lsSet("roonweb.upnext", on ? "on" : "off");
  renderNowPlaying();
}

// The playing track's heart: beside its title (and at the top, for when the title is in the
// player bar). It's there once the connector has found the track in your library.
function showNpHeart() {
  const h = NowPlaying.heart;
  for (const slot of $("#nowPlaying").querySelectorAll(".np-heart")) patchInPlace(slot, h && h.found ? heartHTML(h, "np-heart") : "");
}
async function loadNpHeart(tl) {
  const id = { kind: "track", title: clean(tl.line1), artist: clean(tl.line2 || ""), album: clean(tl.line3 || "") };
  const sig = JSON.stringify(id);
  if (NowPlaying.heart && NowPlaying.heart.sig === sig) return;
  const h = NowPlaying.heart = { sig, id, found: false };
  showNpHeart(); // the last track's goes at once
  try { Object.assign(h, await api(`/api/favourite?${new URLSearchParams(id)}`)); } catch { return; }
  if (NowPlaying.heart === h) showNpHeart();
}
ACTIONS["np-heart"] = () => NowPlaying.heart && toggleHeart(NowPlaying.heart.id, NowPlaying.heart, showNpHeart);

document.addEventListener("click", async (e) => {
  const q = e.target.closest("[data-qid]");
  if (!q || !S.zoneId) return;
  try { await api("/api/transport/play_from_here", { zone_id: S.zoneId, queue_item_id: Number(q.dataset.qid) }); }
  catch (er) { toast(er.message); }
});
