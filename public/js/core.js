"use strict";
// Roon Web: Utilities, icons and the app's shared state.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Utilities
   ====================================================================== */

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Roon embeds links in text as [[id|label]]; keep the label.
const clean = (s) => String(s ?? "").replace(/\[\[\d+\|([^\]]*)\]\]/g, "$1");
// A picture's address inside a style: url('…')
const cssUrl = (src) => `url('${esc(String(src).replace(/'/g, "%27"))}')`;
// Draw a page again (or part of it) without losing your place in it: down the page, and across a strip (sideways.js).
function keepScroll(draw) {
  const top = view.scrollTop, strip = view.querySelector(".hstrip"), left = strip ? strip.scrollLeft : 0;
  draw();
  view.scrollTop = top;
  const now = view.querySelector(".hstrip");
  if (now && left) now.scrollLeft = left;
}
const img = (key, w) => (key ? `/api/image/${encodeURIComponent(key)}?w=${w}` : "");
// Deep Roon covers come full size (often 1000 px, half a megabyte); ask the
// connector for one about twice the size it's shown at (sharp on hi-res screens).
const thumb = (src, w) => (src && src.startsWith("/api/dimage/") ? `${src}?w=${w}` : src || "");
// The same for a srcset, where the browser picks the size (from the picture's `sizes`).
const thumbSet = (src) => [400, 640, 1280].map((w) => `${thumb(src, w)} ${w}w`).join(", ");
const fmtTime = (sec) => {
  if (sec == null || isNaN(sec)) return "0:00";
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};
const initials = (t) => {
  const w = clean(t).replace(/^the\s+/i, "").split(/\s+/).filter(Boolean);
  return ((w[0] || "?")[0] + (w[1] ? w[1][0] : "")).toUpperCase();
};
// The device asks for less motion: no smooth scrolling (CSS stops the rest).
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const fmtNum = (n) => (n == null ? "—" : Number(n).toLocaleString());

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  later: '<path d="M6.5 4h11v16l-5.5-4.2L6.5 20z"/>',
  talk: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7"/>',
  sport: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5l4.2 3-1.6 5H9.4l-1.6-5zM12 7.5V3M16.2 10.5l4.3-1.4M14.6 15.5l2.7 3.7M9.4 15.5l-2.7 3.7M7.8 10.5L3.5 9.1"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  timeline: '<path d="M3.5 20.5h17M6 17v-4M10 17V6M14 17v-7M18 17V9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.8V12l3.4 3.4"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.8 8.2-2.1 5.5-5.5 2.1 2.1-5.5z"/>',
  genres: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 3v4h6V3"/><circle cx="12" cy="14" r="3"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/>',
  album: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 6.5A5.5 5.5 0 0 0 6.5 12"/>',
  artist: '<circle cx="10" cy="8" r="4"/><path d="M3 21c0-4 3-7 7-7 1.6 0 3 .4 4.2 1.2"/><path d="M19 12v6"/><circle cx="17.5" cy="18.5" r="1.8"/>',
  track: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
  composer: '<path d="M4 4v16M8 4v16M12 4l3.5 16"/><circle cx="18" cy="7" r="3"/>',
  playlist: '<path d="M3 6h13M3 12h13M3 18h8"/><path d="M16 15v6l5-3z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4v4.5h-4.5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  grip: '<path d="M5 9h14M5 15h14"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  prev: '<path d="M6 5v14" stroke-width="2.2"/><path d="M19 5v14L8 12z" fill="currentColor" stroke="none"/>',
  next: '<path d="M18 5v14" stroke-width="2.2"/><path d="M5 5v14l11-7z" fill="currentColor" stroke="none"/>',
  queue: '<path d="M3 6h18M11 12h10M11 18h10"/><path d="M3 10v6l5-3z" fill="currentColor"/>',
  addnext: '<path d="M4 6h12M4 12h8M4 18h8"/><path d="M18 12v8M14 16h8"/>',
  shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  loop: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  loopone: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/><path d="M11 10.5l1.5-1V15"/>',
  autoradio: '<circle cx="12" cy="12" r="2.6" fill="currentColor"/><path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4"/>',
  speaker: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="m17 9 5 5M22 9l-5 5"/>',
  zone: '<rect x="2.5" y="10" width="19" height="8" rx="1.2"/><path d="M5.5 18v3M18.5 18v3M6 14h3M14 14h4M10 10V5h7v5M13.5 3v2"/>',
  link: '<path d="M10 13a4.5 4.5 0 0 0 6.4.4l3-3a4.5 4.5 0 0 0-6.4-6.4L11.4 5.6"/><path d="M14 11a4.5 4.5 0 0 0-6.4-.4l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.6-1.6"/>',
  minus: '<path d="M5 12h14"/>',
  up: '<path d="M5 15l7-7 7 7"/>',
  lyrics: '<path d="M4 6h10M4 11h7M4 16h5"/><path d="M17.5 17V7.5l3 1.6"/><circle cx="15.4" cy="17" r="2.1"/>',
  sliders: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="2.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  split: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M12.5 4.5v15"/><path d="M15.5 12.5h2.5M15.5 9h2.5M15.5 16h2.5" opacity=".55"/>',
  resize: '<path d="M14 4h6v6M10 20H4v-6"/><path d="m20 4-6 6M4 20l6-6"/><path d="M15 15h4v4" opacity=".55"/>',
  external: '<path d="M14 4h6v6"/><path d="m20 4-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  history: '<path d="M3 5h14M3 10h9M3 15h6"/><circle cx="16.5" cy="16.5" r="4.5"/><path d="M16.5 14.5v2l1.5 1"/>',
  // Zone device icons
  dev_cast: '<path d="M3 8.5V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-6.5"/><path d="M3 12.2a6.8 6.8 0 0 1 6.8 6.8M3 15.6a3.4 3.4 0 0 1 3.4 3.4"/><circle cx="3.6" cy="18.4" r=".9" fill="currentColor"/>',
  dev_airplay: '<path d="M6.5 17H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-2.5"/><path d="M12 13.5l5 6.5H7z"/>',
  dev_tv: '<rect x="2.5" y="4.5" width="19" height="12.5" rx="1.5"/><path d="M8 21h8M12 17v4"/>',
  dev_clock: '<circle cx="12" cy="11" r="7.5"/><path d="M12 7v4l2.8 1.8M8.5 21h7M10 18.3l-.7 2.7M14 18.3l.7 2.7"/>',
  dev_laptop: '<rect x="5" y="5" width="14" height="10" rx="1"/><path d="M2.5 18.5h19"/>',
  dev_phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
  dev_headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="7" rx="1.5"/><rect x="17" y="14" width="4" height="7" rx="1.5"/>',
  dev_amp: '<rect x="2.5" y="7" width="19" height="10" rx="1.5"/><circle cx="16.5" cy="12" r="2.6"/><path d="M5.5 10.5h6M5.5 13.5h4M5 17v2M19 17v2"/>',
  dev_speaker: '<rect x="6" y="2.5" width="12" height="19" rx="2"/><circle cx="12" cy="14.5" r="3.6"/><circle cx="12" cy="7" r="1.3"/>',
  dev_dac: '<rect x="6.5" y="3" width="11" height="13" rx="1.8"/><circle cx="12" cy="8.5" r="2.4"/><path d="M9.5 13h5M12 16v2.5a2.5 2.5 0 0 0 2.5 2.5H19"/>',
  dev_streamer: '<rect x="3" y="12.5" width="18" height="7" rx="1.5"/><path d="M8.5 8.8a5 5 0 0 1 7 0M6 6.2a8.5 8.5 0 0 1 12 0"/><circle cx="7" cy="16" r=".9" fill="currentColor"/>',
  dev_bluetooth: '<path d="M7 7.5l10 9-5 4.5V3l5 4.5-10 9"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  moon: '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/>',
  dim: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
  images: '<rect x="2.5" y="6.5" width="15" height="13" rx="2"/><path d="M6.5 3.5h12a2.5 2.5 0 0 1 2.5 2.5v10"/><path d="M2.5 16l4.2-4.2 3.8 3.8 2.2-2.2 4.8 4.8"/><circle cx="13.5" cy="10.5" r="1.4"/>',
  treemap: '<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M12 3v18M12 12h9M16.5 12v9"/>',
  wall: '<rect x="3" y="3" width="11" height="11" rx="1.2"/><rect x="17" y="3" width="4" height="4" rx=".8"/><rect x="17" y="10" width="4" height="4" rx=".8"/><rect x="3" y="17" width="4" height="4" rx=".8"/><rect x="10" y="17" width="11" height="4" rx=".8"/>',
  across: '<rect x="3" y="4" width="5" height="7" rx="1"/><rect x="3" y="13" width="5" height="7" rx="1"/><rect x="10" y="4" width="5" height="7" rx="1"/><rect x="10" y="13" width="5" height="7" rx="1"/><polyline points="18 8.5 21 12 18 15.5"/>',
  map: '<circle cx="6" cy="7" r="3"/><circle cx="17.5" cy="10.5" r="3.5"/><circle cx="8" cy="18" r="2.5"/><path d="M8.9 7.9l5.2 1.6M14.9 12.9L10 16.5M6.4 10l1.1 5.5"/>',
  heart: '<path d="M12 20.5s-7.5-4.6-9.2-9.3C1.6 7.9 3.8 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.4 0 5.6 3.4 4.4 6.7-1.7 4.7-9.2 9.3-9.2 9.3z"/>',
  eq: '<path d="M5 4v16M12 4v16M19 4v16"/><rect x="3" y="13" width="4" height="3" rx="1" fill="currentColor"/><rect x="10" y="7" width="4" height="3" rx="1" fill="currentColor"/><rect x="17" y="11" width="4" height="3" rx="1" fill="currentColor"/>',
};
const icon = (n) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ""}</svg>`;

function actionIcon(title) {
  const t = title.toLowerCase();
  if (t.includes("play now") || t === "play") return "play";
  if (t.includes("shuffle")) return "shuffle";
  if (t.includes("next")) return "addnext";
  if (t.includes("queue")) return "queue";
  if (t.includes("radio")) return "autoradio";
  return "chevron";
}

/* ======================================================================
   State
   ====================================================================== */

const NAV = [
  { section: "Browse" },
  { id: "home", title: "Home", icon: "home" },
  { id: "discover", title: "Discover", icon: "compass" },
  { id: "genres", title: "Genres", icon: "genres", hierarchy: "genres" },
  { id: "map", title: "Music map", icon: "map" },
  { id: "radio", title: "Live Radio", icon: "radio", hierarchy: "internet_radio", pageTitle: "Live Radio", unit: "stations" },
  { id: "later", title: "Listen Later", icon: "later" },
  { id: "history", title: "History", icon: "history" },
  { id: "timeline", title: "Timeline", icon: "timeline" },
  { section: "My Library" },
  { id: "albums", title: "Albums", icon: "album", hierarchy: "albums", pageTitle: "Albums", unit: "albums" },
  { id: "artists", title: "Artists", icon: "artist", hierarchy: "artists", pageTitle: "Artists", unit: "artists" },
  { id: "tracks", title: "Tracks", icon: "track", hierarchy: "browse", path: ["Library", "Tracks"], pageTitle: "Tracks", unit: "tracks" },
  { id: "composers", title: "Composers", icon: "composer", hierarchy: "composers", pageTitle: "Composers", unit: "composers" },
  { id: "folders", title: "Folders", icon: "folder" },
  { section: "Playlists" },
  { id: "playlists", title: "Playlists", icon: "playlist", hierarchy: "playlists", pageTitle: "Playlists", unit: "playlists" },
];

function sessionKey() {
  try {
    let k = sessionStorage.getItem("roonweb.session");
    if (!k) { k = "web-" + Math.random().toString(36).slice(2, 10); sessionStorage.setItem("roonweb.session", k); }
    return k;
  } catch { return "web-" + Math.random().toString(36).slice(2, 10); }
}
function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) {
  try { localStorage.setItem(k, v); } catch {}
  if (typeof showChoices === "function") showChoices(); // the Settings page, if it's showing (choices.js)
}

// The app's shared state: the connection, the zones, which one this tab
// controls, and navigation (the page stack). Each feature keeps its own state
// in its own file: Player (player.js), NowPlaying (now-playing.js), Home
// (home.js), Library (library.js).
const S = {
  session: sessionKey(),  // this tab's Roon browse session
  paired: false,          // the connector is paired with a Roon Core
  known: false,           // …or not: the connector has said (or can't be reached)
  core: null,             // …called this
  connected: false,       // the live connection to the connector is up
  everConnected: false,   // …has been up (so a reconnect refreshes the page)
  deepProblem: null,      // why Deep Roon isn't working, if it isn't
  zones: new Map(),       // zone_id -> zone, as Roon describes it
  zoneId: lsGet("roonweb.zone"), // the zone this tab controls
  outputs: [],            // …and its outputs' ids: grouping can give the zone another id (pickZone)
  stack: [],              // the pages, Home (or a sidebar page) first
  navId: "home",          // the sidebar item that's highlighted
  token: 0,               // bumped on every navigation: answers for an older one are dropped
  replaceNext: false,     // the next page opened replaces the current history entry
  pendingRoute: null,     // an address to open once paired (the page was loaded at it)
  jumpN: 0,               // which lookup session was used last (see lookupSession)
  pop: null,              // the open popover, if any
};

// What each script adds for itself:
// - ACTIONS[name](el, event): what a click on an element with data-action="name" does;
// - ON_MESSAGE[type](msg): what a message of that type from the connector does.
const ACTIONS = {};
const ON_MESSAGE = {};

const view = $("#view");
const cur = () => S.stack[S.stack.length - 1];
const zone = () => S.zones.get(S.zoneId);
// Every zone, A to Z. (S.zones has them in Roon's order, where a regrouped zone moves to the end.)
const byZoneName = (a, b) => sortCollator.compare(a.display_name, b.display_name); // (sortCollator: lists.js)
const zonesByName = () => [...S.zones.values()].sort(byZoneName);
// An output (a device) in any zone, by its id.
const outputById = (id) => [...S.zones.values()].flatMap((z) => z.outputs || []).find((o) => o.output_id === id);
