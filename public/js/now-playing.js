"use strict";
// Roon Web: The queue drawer and Now Playing: quiet mode, artist slideshow and level meter.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Queue drawer & now playing
   ====================================================================== */

const NowPlaying = {
  queue: { zoneId: null, items: null }, // the queue of the zone this tab shows (sent when asked for)
  clearArmed: null,  // { zoneId }: Clear was tapped once; a second tap clears
  clearTimer: null,
  artistImgs: {},    // primary artist (lower case) -> photo links (TheAudioDB)
  slideshowOn: lsGet("roonweb.slideshow") !== "off",
};

function queueItemsHTML(items, limit) {
  if (items == null) return `<div class="spinner"></div>`;
  if (!items.length) return `<div class="empty"><p>The queue is empty.</p></div>`;
  return items.slice(0, limit).map((q, idx) =>
    `<button class="qitem${idx === 0 ? " current" : ""}" data-qid="${q.queue_item_id}">
      ${q.image_key ? `<img loading="lazy" src="${esc(img(q.image_key, 96))}" alt="">` : `<span class="ph"></span>`}
      <div><div class="t">${esc(clean((q.two_line || q.one_line).line1))}</div><div class="s">${esc(clean((q.two_line || {}).line2 || ""))}</div></div>
      <span class="d">${q.length ? fmtTime(q.length) : ""}</span>
    </button>`).join("");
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
      <div class="queue-tools"></div><div class="drawer-body"></div>`;
  }
  patch(d.querySelector(".queue-tools"), `
      <span class="queue-count">${items ? (upNext ? `${upNext} up next` : "Nothing up next") : ""}</span>
      <button class="qtool${st.shuffle ? " on" : ""}" data-action="setting" data-ctl="shuffle" aria-pressed="${!!st.shuffle}" title="Shuffle">${icon("shuffle")}<span>Shuffle</span></button>
      <button class="qtool${loop ? " on" : ""}" data-action="setting" data-ctl="loop" aria-pressed="${!!loop}" title="${loop === "loop_one" ? "Repeat one" : loop ? "Repeat all" : "Repeat off"}">${icon(loop === "loop_one" ? "loopone" : "loop")}<span>${loop === "loop_one" ? "Repeat one" : "Repeat"}</span></button>
      <button class="qtool clear${armed ? " armed" : ""}" data-action="clear-queue" ${upNext ? "" : "disabled"} title="Remove everything after the playing track">${icon("close")}<span>${armed ? "Tap again to clear" : "Clear"}</span></button>`);
  patch(d.querySelector(".drawer-body"), queueItemsHTML(items, 300));
}

// Clearing can't be undone, so it takes two taps within a few seconds.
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
    await api("/api/transport/clear_queue", { zone_id: z.zone_id });
    toast("Queue cleared");
  } catch (e) { toast(e.message); }
}
function toggleQueue() {
  const d = $("#queueDrawer");
  d.hidden = !d.hidden;
  if (!d.hidden) { requestQueue(); renderQueue(); }
}

Object.assign(ON_MESSAGE, {
  // The queue of the zone this tab shows (asked for when the drawer or Now Playing opens)
  queue(msg) {
    if (msg.zone_id !== S.zoneId) return;
    NowPlaying.queue = { zoneId: msg.zone_id, items: msg.items };
    renderQueue();
    renderNowPlaying();
  },
  // Photos found for an artist (the Now Playing slideshow)
  artistimages(msg) {
    if (msg.artist) NowPlaying.artistImgs[msg.artist.toLowerCase()] = msg.images || [];
    if (!$("#nowPlaying").hidden) updateSlideshow();
  },
});

Object.assign(ACTIONS, {
  "queue": () => toggleQueue(),
  "close-queue": () => { $("#queueDrawer").hidden = true; },
  "clear-queue": () => clearQueue(),
  "open-nowplaying": () => openNowPlaying(),
  "close-nowplaying": () => closeNowPlaying(),
  "toggle-slideshow": () => toggleSlideshow(),
});

// Now Playing has a browser history entry of its own, so Back closes it.
function openNowPlaying(o = {}) {
  const z = zone();
  if (!z || !z.now_playing) return;
  if (!$("#nowPlaying").hidden) return;
  $("#nowPlaying").hidden = false;
  document.body.classList.add("np-showing"); // the bar's track info repeats what's on screen: hide it
  requestQueue();
  renderNowPlaying();
  startAmbient();
  if (!o.fromHistory) history.pushState({ ...(history.state || {}), np: true, pos: ((history.state && history.state.pos) || 0) + 1 }, "", location.href);
}
// o.fromHistory: Back already left its entry. o.leaving: another page is about
// to open; it takes over Now Playing's entry instead of adding one.
function closeNowPlaying(o = {}) {
  if ($("#nowPlaying").hidden) return;
  $("#nowPlaying").hidden = true;
  document.body.classList.remove("np-showing");
  stopSlideshow(); stopScope(); stopAmbient();
  const onEntry = history.state && history.state.np;
  if (onEntry && o.leaving) S.replaceNext = true;
  else if (onEntry && !o.fromHistory) history.back();
}
// While Now Playing is open, a click on the player bar's blank space (not a
// button, the seek bar or another control) closes it, like the X does.
$("#player").addEventListener("click", (e) => {
  if ($("#nowPlaying").hidden) return;
  if (e.target.closest("button, input, select, a, canvas, [role=slider]")) return;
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
    if (++ambient.idle >= AMBIENT_AFTER) setAmbient(true);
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
// Roon's artist image(s) first, then photos the connector found on TheAudioDB
// (looked up when the track started). A new photo every 5 seconds, cross-faded
// between two layers; each one is loaded before it's shown.
const slide = { key: null, list: [], i: 0, front: 0, timer: null };
const primaryArtistName = (s) => primaryArtist(clean(s)); // the same name the connector looks photos up by
function slideList(z) {
  const np = z.now_playing;
  const roon = (np.artist_image_keys || []).map((k) => img(k, 1600));
  const name = primaryArtistName((np.three_line || np.two_line || {}).line2);
  return [...new Set([...roon, ...(NowPlaying.artistImgs[name.toLowerCase()] || [])])].filter((u) => !deadImgs.has(u));
}
const deadImgs = new Set(); // photo links that failed to load: never offered again this visit
function stopSlideshow() {
  clearInterval(slide.timer);
  slide.timer = null;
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
    const layers = slideLayers();
    if (layers.length < 2) return;
    const back = layers[1 - slide.front];
    back.style.backgroundImage = `url("${url.replace(/"/g, "%22")}")`;
    back.className = "np-bg layer photo on";
    layers[slide.front].classList.remove("on");
    slide.front = 1 - slide.front;
  };
  im.onerror = () => { // a dead link: drop it (for good) and move on
    deadImgs.add(url);
    slide.list = slide.list.filter((u) => u !== url);
    updateSlideCount();
    if (slide.list.length <= 1) { clearInterval(slide.timer); slide.timer = null; }
    if (slide.list.length) showSlide(slide.i % slide.list.length);
  };
  im.src = url;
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
    // Until a photo is ready, show the album cover, blurred.
    const layers = slideLayers();
    if (layers.length === 2) {
      layers[1 - slide.front].className = "np-bg layer";
      layers[slide.front].className = "np-bg layer on";
      layers[slide.front].style.backgroundImage = np.image_key ? `url("${img(np.image_key, 400)}")` : "";
    }
    if (list.length) showSlide(0);
    ensureArtistImgs(z);
  } else if (list.length !== slide.list.length) {
    const fresh = !slide.list.length;
    slide.list = list;
    if (fresh && list.length) showSlide(0);
  }
  // Each photo shows for song length / (photos × 2), so the whole set loops at
  // least twice per song; never under 3 s (the fade takes 1.4 s). Streams
  // without a length use 10 s. Recalculated when photos arrive or the song changes.
  const n = slide.list.length;
  updateSlideCount();
  const ms = np.length ? Math.max(3000, Math.round((np.length * 1000) / (n * 2))) : 10000;
  const run = NowPlaying.slideshowOn && n > 1;
  if (slide.timer && (!run || slide.interval !== ms)) { clearInterval(slide.timer); slide.timer = null; }
  if (run && !slide.timer) {
    slide.interval = ms;
    slide.timer = setInterval(() => {
      if (!slide.list.length) return;
      slide.i = (slide.i + 1) % slide.list.length;
      showSlide(slide.i);
    }, ms);
  }
}

// Slideshow on/off, remembered per browser (on by default).
function slideshowBtnHTML() {
  const label = NowPlaying.slideshowOn ? "Stop the photo slideshow" : "Start the photo slideshow";
  return `<button class="icon-btn np-slides${NowPlaying.slideshowOn ? " on" : ""}" data-action="toggle-slideshow" aria-pressed="${NowPlaying.slideshowOn}" aria-label="${label}" title="${label}">${icon("images")}<span class="np-count" hidden></span></button>`;
}
// The small number on the button: how many photos the slideshow has.
function updateSlideCount() {
  const badge = $("#nowPlaying .np-count");
  if (!badge) return;
  const n = slide.list.length;
  const btn = badge.parentElement;
  const tooFew = n <= 1; // nothing to cycle through: hide the number and disable the button
  badge.hidden = tooFew;
  badge.textContent = n;
  btn.disabled = tooFew;
  const label = tooFew ? "Slideshow needs more than one photo"
    : `${NowPlaying.slideshowOn ? "Stop" : "Start"} the photo slideshow (${n} photos)`;
  btn.setAttribute("aria-label", label);
  btn.title = label;
}
function toggleSlideshow() {
  NowPlaying.slideshowOn = !NowPlaying.slideshowOn;
  lsSet("roonweb.slideshow", NowPlaying.slideshowOn ? "on" : "off");
  const btn = $("#nowPlaying .np-slides");
  if (btn) btn.outerHTML = slideshowBtnHTML();
  updateSlideshow(); // stops or starts the timer (the current photo stays) and refills the count
  toast(NowPlaying.slideshowOn ? "Slideshow on" : "Slideshow off");
}
function ensureArtistImgs(z) {
  const name = primaryArtistName((z.now_playing.three_line || z.now_playing.two_line || {}).line2);
  const k = name.toLowerCase();
  if (!name || NowPlaying.artistImgs[k]) return;
  NowPlaying.artistImgs[k] = []; // asked; don't ask again while waiting
  api(`/api/artist-images?name=${encodeURIComponent(name)}`)
    .then((r) => { NowPlaying.artistImgs[k] = r.images || []; updateSlideshow(); })
    .catch(() => { delete NowPlaying.artistImgs[k]; });
}

function renderNowPlaying() {
  const el = $("#nowPlaying");
  if (el.hidden) return;
  const z = zone(), np = z && z.now_playing;
  if (!np) { closeNowPlaying(); return; }
  const tl = np.three_line || { line1: np.one_line.line1 };
  const key = np.image_key;
  const fmt = formatHTML(z);
  const sig = `${key}|${tl.line1}|${tl.line2}|${tl.line3}|${fmt}`;
  const items = NowPlaying.queue.zoneId === S.zoneId ? NowPlaying.queue.items : null;
  // The backdrop layers are created once and kept, so redrawing the text
  // doesn't restart the slideshow.
  if (!el.querySelector(".np-backdrop")) {
    el.innerHTML = `<div class="np-backdrop"><div class="np-bg layer on"></div><div class="np-bg layer"></div></div><div class="np-content" id="npContent"></div>`;
    slide.front = 0;
    slide.key = null;
  }
  if (el.dataset.sig !== sig) {
    el.dataset.sig = sig;
    $("#npContent").innerHTML = `
      <div class="np-top">
        <button class="icon-btn" data-action="close-nowplaying" aria-label="Close now playing">${icon("close")}</button>
        <span class="np-top-right">
          ${slideshowBtnHTML()}
          <button class="icon-btn" data-action="queue" aria-label="Queue">${icon("queue")}</button>
        </span>
      </div>
      <div class="np-stage">
        <div class="np-left">
          ${key ? `<img class="np-cover" src="${esc(img(key, 1000))}" alt="">` : `<div class="np-cover"></div>`}
          ${fmt ? `<div class="np-format">${fmt}</div>` : ""}
          <h1 class="np-title">${esc(clean(tl.line1))}</h1>
          ${tl.line3 ? `<p class="np-line">On <b>${albumLink(tl.line3, tl.line2)}</b></p>` : ""}
          ${tl.line2 ? `<p class="np-line">Performed by <b>${artistLinks(tl.line2)}</b></p>` : ""}
        </div>
        <aside class="np-side"><h3>Up next</h3><div class="list" id="npQueue"></div></aside>
      </div>
      <canvas class="np-scope" id="npScope" aria-hidden="true" title="Level meter: follows the loudness of the track from Roon's waveform"></canvas>`;
  }
  patch($("#npQueue"), queueItemsHTML(items ? items.slice(1) : null, 40));
  updateSlideshow();
  startScope();
}

/* ---------- Now Playing LED level meter (mono) ---------- */
// The browser never receives the audio (Roon streams it straight to the
// zone), so the meter is driven by Roon's own waveform at the current moment
// of the track: the level is real and in sync; the bounce around it is
// simulated. One combined channel (Roon's waveform is mono). The peak marker
// holds, then falls. Off when paused; runs only while Now Playing is open,
// at about 30 frames a second. Grey for quieter levels, a grey-purple in the
// middle, the accent purple at the top.
const scope = { raf: 0, amp: 0, last: 0, phase: 0, ch: [{ lvl: 0, peak: 0, hold: 0 }] };
const METER_SEGMENTS = 24;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
function startScope() {
  if (!scope.raf && $("#npScope")) scope.raf = requestAnimationFrame(drawScope);
}
function stopScope() {
  cancelAnimationFrame(scope.raf);
  scope.raf = 0;
  scope.amp = 0;
  scope.ch.forEach((c) => { c.lvl = 0; c.peak = 0; c.hold = 0; });
}
// Loudness (0–1) at the current moment, from Roon's waveform for this track,
// on the seek bar's true-loudness scale (waveLoudness, WAVE_DB in player.js):
// the track's loudest moment fills the meter and quiet passages drop low.
function loudnessNow(z) {
  const np = z && z.now_playing;
  if (!np || z.state !== "playing") return 0;
  const data = realWaveform(z);
  if (!data || !np.length) return 0.5; // no waveform from Roon (yet): steady middle level
  const x = Math.min(0.9999, Math.max(0, curPos() / np.length)) * (data.length - 1);
  const i = Math.floor(x), f = x - i;
  const v = (data[i] || 0) * (1 - f) + (data[i + 1] ?? data[i] ?? 0) * f;
  return waveLoudness(v, data);
}
function drawScope(t) {
  scope.raf = 0;
  const c = $("#npScope");
  if (!c || $("#nowPlaying").hidden) return;
  const frameMs = reduceMotion.matches ? 500 : 33;
  if (t - scope.last < frameMs) { scope.raf = requestAnimationFrame(drawScope); return; }
  const dt = Math.min(0.1, scope.last ? (t - scope.last) / 1000 : 0.033);
  scope.last = t;

  // The real level: Roon's waveform at this moment, smoothed like a meter.
  const target = loudnessNow(zone());
  scope.amp += (target - scope.amp) * Math.min(1, dt * (target > scope.amp ? 12 : 4));
  if (!reduceMotion.matches) scope.phase += dt;

  // Bounce around the real level (beat-like wobble), fast attack, slower
  // release, plus peak hold.
  const p = scope.phase;
  const m = scope.ch[0];
  const wobble = reduceMotion.matches ? 1 :
    0.78 + 0.16 * Math.sin(p * 7.1) + 0.1 * Math.sin(p * 17.3 + 1) + 0.06 * Math.sin(p * 31.7 + 4);
  const want = Math.max(0, Math.min(1, scope.amp * wobble));
  m.lvl += (want - m.lvl) * Math.min(1, dt * (want > m.lvl ? 22 : 7));
  if (m.lvl >= m.peak) { m.peak = m.lvl; m.hold = 0.8; }
  else if (m.hold > 0) m.hold -= dt;
  else m.peak = Math.max(m.lvl, m.peak - dt * 0.6);
  const z = zone();
  const idle = (!z || z.state !== "playing") && m.lvl < 0.005 && m.peak < 0.02;

  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  if (!w || !h) { if (idle) scope.last = 0; else scope.raf = requestAnimationFrame(drawScope); return; } // hidden (no size)
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const g = c.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  // Draw one row of LED segments: grey (quieter), grey-purple (middle),
  // accent purple (top). Kept soft: dim unlit LEDs and only a faint glow.
  const gap = 2, padX = 10, padY = 9;
  const rowH = h - padY * 2;
  const segW = (w - padX * 2 - gap * (METER_SEGMENTS - 1)) / METER_SEGMENTS;
  const colour = (i) => (i >= METER_SEGMENTS * 0.85 ? [141, 132, 255] : i >= METER_SEGMENTS * 0.6 ? [146, 141, 196] : [150, 150, 162]);
  const lit = Math.round(m.lvl * METER_SEGMENTS);
  const peakSeg = Math.min(METER_SEGMENTS - 1, Math.round(m.peak * METER_SEGMENTS) - 1);
  for (let i = 0; i < METER_SEGMENTS; i++) {
    const x = padX + i * (segW + gap);
    const [r, gg, b] = colour(i);
    const on = i < lit || (i === peakSeg && m.peak > 0.02);
    g.fillStyle = on ? `rgba(${r},${gg},${b},.62)` : `rgba(${r},${gg},${b},.07)`;
    if (on) { g.shadowColor = `rgba(${r},${gg},${b},.22)`; g.shadowBlur = 3; } else g.shadowBlur = 0;
    g.fillRect(x, padY, segW, rowH);
  }
  g.shadowBlur = 0;

  // Paused or stopped and the meter has fallen to nothing: stop drawing until
  // playback resumes (renderNowPlaying calls startScope on every zone update).
  if (idle) { scope.last = 0; return; }
  scope.raf = requestAnimationFrame(drawScope);
}

document.addEventListener("click", async (e) => {
  const q = e.target.closest("[data-qid]");
  if (!q || !S.zoneId) return;
  try { await api("/api/transport/play_from_here", { zone_id: S.zoneId, queue_item_id: Number(q.dataset.qid) }); }
  catch (er) { toast(er.message); }
});
