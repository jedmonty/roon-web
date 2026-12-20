"use strict";
// Roon Web: Lyrics in Now Playing, in place of Up next (on phones, of the cover).
// The connector looks them up on LRCLIB, and only while they're showing here.
// Plain script sharing one global scope with the others; index.html loads them in order.

const Lyrics = {
  on: lsGet("roonweb.lyrics") === "on" && External.on,
  sig: null,     // the track they're for
  found: null,   // the connector's answer, { error }, or null while it's on its way
  line: -1,      // the line being sung (timed lyrics)
  handsOff: 0,   // until then the reader is scrolling: leave the list where it is
};
const LYRICS_SITE = "https://lrclib.net";

function lyricsBtnHTML() {
  if (!External.on) return ""; // they come from the internet
  const label = Lyrics.on ? "Hide the lyrics" : "Show the lyrics";
  return `<button class="icon-btn np-lyrics-btn${Lyrics.on ? " on" : ""}" data-action="toggle-lyrics" aria-pressed="${Lyrics.on}" aria-label="${label}" title="${label}">${icon("lyrics")}</button>`;
}
function setLyrics(on) {
  Lyrics.on = on;
  lsSet("roonweb.lyrics", on ? "on" : "off");
  if (!$("#nowPlaying").hidden) renderLyrics();
}
ACTIONS["toggle-lyrics"] = () => setLyrics(!Lyrics.on);
ACTIONS["retry-lyrics"] = () => { Lyrics.sig = null; renderLyrics(); };

function lyricsBodyHTML() {
  const f = Lyrics.found;
  const say = (text, more = "") => `<div class="ly-note"><p>${esc(text)}</p>${more}</div>`;
  if (!f) return `<div class="spinner"></div>`;
  if (f.error) return say(f.error, `<button class="more-btn" data-action="retry-lyrics">Try again</button>`);
  if (f.off) return say("Lyrics are turned off on the connector (LYRICS=off).");
  if (!f.found) return say("No lyrics found for this track.");
  if (f.instrumental) return say("This track is instrumental.");
  return f.lines.map((l, i) => `<p class="ly" data-line="${i}">${esc(l.text) || (f.synced ? "♪" : "&nbsp;")}</p>`).join("");
}
// Draw the panel for the playing track; ask for its lyrics if they're not here yet.
function renderLyrics() {
  const el = $("#npLyrics"), np = zone() && zone().now_playing;
  if (!el || !np) return;
  $("#nowPlaying").classList.toggle("lyrics-on", Lyrics.on);
  el.hidden = !Lyrics.on;
  const btn = $("#nowPlaying .np-lyrics-btn");
  if (btn && btn.getAttribute("aria-pressed") !== String(Lyrics.on)) keepFocus(btn.parentElement, () => { btn.outerHTML = lyricsBtnHTML(); });
  if (!Lyrics.on) return;
  const tl = np.three_line || np.two_line || np.one_line;
  const track = { title: clean(tl.line1), artist: clean(tl.line2 || ""), album: clean(tl.line3 || ""), seconds: String(Math.round(np.length || 0)) };
  const sig = JSON.stringify(track);
  if (Lyrics.sig !== sig) loadLyrics(track, sig);
  const f = Lyrics.found, credit = f && f.found ? `<a class="ly-credit" href="${LYRICS_SITE}" target="_blank" rel="noopener noreferrer">Lyrics from LRCLIB</a>` : "";
  // The heading names the track, for phones, where its title makes way for the lyrics
  if (patch(el, `<div class="ly-head"><h3>Lyrics</h3><span>${esc(track.title)}${track.artist ? ` · ${esc(track.artist)}` : ""}</span></div>
    <div class="ly-lines${f && f.synced ? " synced" : ""}" id="lyLines" tabindex="0" role="region" aria-label="Lyrics">${lyricsBodyHTML()}${credit}</div>`)) Lyrics.line = -1;
  followLyrics();
}
async function loadLyrics(track, sig) {
  const another = Lyrics.sig !== null;
  Lyrics.sig = sig;
  Lyrics.found = null;
  Lyrics.handsOff = 0;
  let found;
  // Someone skipping through tracks: only the one they stop at is looked up
  if (another) { await new Promise((r) => setTimeout(r, 500)); if (Lyrics.sig !== sig) return; }
  if (!track.artist) found = { found: false };
  else {
    try { found = await api(`/api/lyrics?${new URLSearchParams(track)}`); }
    catch (e) { found = { error: e.message }; }
  }
  if (Lyrics.sig !== sig) return; // another track by now
  Lyrics.found = found;
  if (!$("#nowPlaying").hidden) renderLyrics();
}

// Timed lyrics follow the music (called by the player's clock, tick()): the line being
// sung is lit and kept in the middle, unless the reader has just scrolled the list.
function followLyrics() {
  const f = Lyrics.found, box = Lyrics.on && f && f.synced && $("#lyLines");
  if (!box || $("#nowPlaying").hidden) return;
  const now = curPos() + 0.3; // the eye is a little ahead of the ear
  let at = -1;
  while (at + 1 < f.lines.length && f.lines[at + 1].t <= now) at++;
  if (at === Lyrics.line) return;
  const first = Lyrics.line === -1;
  Lyrics.line = at;
  const was = box.querySelector(".ly.on"), el = at < 0 ? null : box.querySelector(`[data-line="${at}"]`);
  if (was) { was.classList.remove("on"); was.removeAttribute("aria-current"); }
  if (el) { el.classList.add("on"); el.setAttribute("aria-current", "true"); }
  if (Date.now() < Lyrics.handsOff || !box.scrollTo) return;
  box.scrollTo({ top: el ? el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2 : 0, behavior: first || reduceMotion.matches ? "auto" : "smooth" });
}
for (const type of ["wheel", "touchmove", "pointerdown", "keydown"]) {
  $("#nowPlaying").addEventListener(type, (e) => { if (e.target.closest("#lyLines")) Lyrics.handsOff = Date.now() + 5000; }, { passive: true });
}
