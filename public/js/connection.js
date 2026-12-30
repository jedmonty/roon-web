"use strict";
// Roon Web: Talking to the connector: the API, the live WebSocket and its messages.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Server communication
   ====================================================================== */

async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 409 && j.stale) {
    // The list changed in Roon since this page loaded: refresh it, ask to try again.
    setTimeout(refreshStalePage, 0);
    const e = new Error("That list changed in Roon and has been refreshed. Please try again.");
    e.stale = true;
    throw e;
  }
  if (!r.ok) { const e = new Error(j.error || r.statusText); e.status = r.status; throw e; }
  return j;
}
// Puts Roon's browse position back at this list page and gives its items as they are now.
const readAgain = (page, level = page.list.level) => api("/api/action", { ...bbase(page.hierarchy, page), restore_level: level, reload: page.items.length });
// Re-read the current list page's items from Roon (new item keys).
let refreshingStale = false;
async function refreshStalePage() {
  const page = cur();
  if (refreshingStale || !page || page.kind !== "list") return;
  refreshingStale = true;
  try {
    const r = await readAgain(page);
    if (r.lost && page.route) { if (cur() === page) { S.stack.pop(); await openAt(page.route); } }
    else applyFresh(page, r);
  } catch { /* leave the page as it is */ }
  finally { refreshingStale = false; }
}
// Browse requests go to Roon in a session. Pages normally share this tab's
// session; pages reached by a name lookup (an album from Home, a similar
// artist …) carry their own, so a later lookup can't reset the browse position
// that earlier pages' item keys belong to.
const bbase = (hierarchy, page) => ({
  session: (page && page.session) || S.session, zone_id: S.zoneId || undefined, hierarchy,
  // Composers with the heart on: only favourite composers come back
  ...(hierarchy === "composers" && Library.favOn.composers ? { favorites: true } : {}),
});
// Up to 30 lookup sessions, used in turn; one a page in the stack still relies
// on is skipped (reusing it would reset that page's browse position).
const lookupSession = () => {
  const inUse = new Set(S.stack.map((p) => p.session).filter(Boolean));
  for (let n = 0; n < 30; n++) {
    S.jumpN = ((S.jumpN || 0) % 30) + 1;
    const s = `${S.session}:j${S.jumpN}`;
    if (!inUse.has(s)) return s;
  }
  return `${S.session}:j${Date.now()}`; // all 30 in use (a very deep stack): a fresh one
};

let ws;
function connect() {
  const sock = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws = sock;
  setTimeout(() => { if (!S.known) { S.known = true; render(); } }, 6000); // no word at all
  sock.onopen = () => {
    const wasDown = S.connected === false && S.everConnected;
    S.connected = S.everConnected = true;
    if (wasDown) refreshCurrent();
  };
  sock.onmessage = (e) => {
    try { handleMessage(JSON.parse(e.data)); } catch (err) { console.error(err); }
  };
  sock.onclose = () => {
    S.connected = false;
    S.known = true;
    renderStatus();
    if (!S.paired) render();
    setTimeout(connect, 2000);
  };
}
function wsSend(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }

// Each script registers what it does with the messages it cares about (ON_MESSAGE).
function handleMessage(msg) {
  const on = ON_MESSAGE[msg.type];
  if (on) on(msg);
}

Object.assign(ON_MESSAGE, {
  // Paired with a Roon Core (or not any more)
  status(msg) {
    const changed = msg.paired !== S.paired, first = !S.known;
    S.known = true;
    S.paired = msg.paired;
    S.core = msg.core;
    renderStatus();
    if (msg.paired) setTimeout(checkDeep, 8000); // give deep-roon time to start and pair
    if (changed) {
      queueAsked = null;
      Home.statsAsked = false;
      if (first && cur() && cur().kind === "home") loadHome(); // it's on the screen already, as it was last time
      else { Home.stats = null; refreshCurrent(); }
    }
    else if (!S.paired) render();
  },
  // Every zone, whenever any of them changes
  zones(msg) {
    S.zones = new Map(msg.zones.map((z) => [z.zone_id, z]));
    pickZone();
    syncSeek();
    renderPlayer();
    keepQueueComing();
    renderQueue(); // shuffle/repeat state shown in the queue panel
    if (cur() && cur().kind === "home") renderHomeZones();
    showChoices(); // the zones listed on Settings
    volPresetsZones();
    if (S.pop && S.pop.kind === "zones") renderZonesPopover();
    if (S.pop && S.pop.kind === "volume" && !Player.dragging) renderVolumePopover();
  },
  // Playback positions (about once a second while playing)
  seek(msg) {
    for (const s of msg.seeks) {
      const z = S.zones.get(s.zone_id);
      if (z && z.now_playing) z.now_playing.seek_position = s.seek_position;
      if (s.zone_id === S.zoneId) syncSeek();
    }
  },
});

const noteOutputs = (z) => { if (z && z.outputs && z.outputs.length) S.outputs = z.outputs.map((o) => o.output_id); };
function pickZone() {
  if (S.zoneId && S.zones.has(S.zoneId)) return noteOutputs(zone());
  const all = [...S.zones.values()];
  // Grouping and ungrouping can give a zone another id: stay with the one our first device is in now.
  const z = all.find((z) => (z.outputs || []).some((o) => o.output_id === S.outputs[0]))
    || all.find((z) => z.state === "playing") || all[0];
  setZone(z ? z.zone_id : null, true);
}
function setZone(id, silent) {
  if (S.zoneId === id) return;
  S.zoneId = id;
  noteOutputs(zone());
  if (id) lsSet("roonweb.zone", id);
  NowPlaying.queue = { zoneId: null, items: null };
  syncSeek();
  if (!silent) renderPlayer();
  if (queueShowing()) requestQueue();
  if (cur() && cur().kind === "home") renderHomeZones();
}
const queueShowing = () => !$("#queueDrawer").hidden || !$("#nowPlaying").hidden;
// The connector goes on sending the queue of the zone asked for last, until it or the Core restarts.
let queueAsked = null; // { sock, zoneId }
function requestQueue() {
  if (!S.zoneId) return;
  wsSend({ type: "queue", zone_id: S.zoneId });
  queueAsked = { sock: ws, zoneId: S.zoneId };
}
// Ask again if it was before a restart (the docked queue can be open for days).
function keepQueueComing() {
  if (!zone()) queueAsked = null;
  else if (queueShowing() && !(queueAsked && queueAsked.sock === ws && queueAsked.zoneId === S.zoneId)) requestQueue();
}

function syncSeek() {
  if (Player.keySeek) return; // a keyboard seek is on its way (player.js): keep showing where it goes
  const z = zone();
  Player.seek = { pos: z && z.now_playing ? z.now_playing.seek_position || 0 : 0, at: performance.now() };
}
function curPos() {
  const z = zone();
  if (!z || !z.now_playing) return 0;
  let p = Player.seek.pos;
  if (z.state === "playing") p += (performance.now() - Player.seek.at) / 1000;
  const len = z.now_playing.length;
  return len ? Math.min(p, len) : p;
}
