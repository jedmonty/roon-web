"use strict";
// The WebSocket at /ws: live zone, seek, queue and Now Playing updates.
// Only the connector's own page may connect (see lib/access.js).

const { WebSocketServer } = require("ws");
const { refusal } = require("./access");
const { state, hub, statusPayload } = require("./context");
const nowPlaying = require("../features/now-playing");
const external = require("../features/external");

// Queues: a tab asks for the queue of the zone it shows (queue drawer, Now
// Playing). Roon's queue for a zone is subscribed to once and its updates go
// only to the tabs watching that zone; one nobody has watched for a minute is
// unsubscribed again.
const QUEUE = { releaseMs: 60000 }; // the tests shorten it
const queueWatchers = (zone_id) => [...hub.wss.clients].filter((c) => c.readyState === 1 && c.queueZone === zone_id);
function sendQueue(zone_id, q, to) {
  const s = JSON.stringify({ type: "queue", zone_id, items: q.items });
  for (const c of to || queueWatchers(zone_id)) c.send(s);
}
const unsubscribe = (q) => {
  try { if (q.sub && q.sub.unsubscribe) q.sub.unsubscribe(() => {}); } catch { /* the Core went away */ }
};
function releaseQueueSoon(zone_id) {
  const q = state.queues.get(zone_id);
  if (!q) return;
  clearTimeout(q.release);
  q.release = setTimeout(() => {
    if (queueWatchers(zone_id).length || state.queues.get(zone_id) !== q) return;
    state.queues.delete(zone_id);
    unsubscribe(q);
  }, QUEUE.releaseMs);
  if (q.release.unref) q.release.unref();
}
// A zone Roon has removed: its queue subscription goes too.
function dropQueue(zone_id) {
  const q = state.queues.get(zone_id);
  if (!q) return;
  clearTimeout(q.release);
  unsubscribe(q);
  state.queues.delete(zone_id);
}
function ensureQueue(zone_id, ws) {
  if (!state.transport || !state.zones.has(zone_id)) return;
  const was = ws.queueZone;
  ws.queueZone = zone_id;
  if (was && was !== zone_id) releaseQueueSoon(was);
  const existing = state.queues.get(zone_id);
  if (existing) {
    clearTimeout(existing.release);
    if (existing.ready) sendQueue(zone_id, existing, [ws]); // only the tab that asked
    return;
  }
  if (typeof state.transport.subscribe_queue !== "function") return;
  const q = { items: [], ready: false, sub: null };
  state.queues.set(zone_id, q);
  q.sub = state.transport.subscribe_queue(state.zones.get(zone_id), 300, (cmd, data) => {
    if (cmd === "Subscribed") { q.items = data.items || []; q.ready = true; }
    else if (cmd === "Changed") {
      for (const ch of data.changes || []) {
        if (ch.operation === "remove") q.items.splice(ch.index, ch.count);
        else if (ch.operation === "insert") q.items.splice(ch.index, 0, ...(ch.items || []));
      }
    } else return;
    sendQueue(zone_id, q);
  });
}

function attach(server) {
  const wss = new WebSocketServer({
    server, path: "/ws",
    maxPayload: 16 * 1024, // tabs only send which zone's queue they want
    verifyClient: ({ req }, answer) => answer(!refusal(req), 403),
  });
  hub.wss = wss;
  wss.on("error", () => {}); // the web server's own errors, passed on (the port is taken …): server.js says so
  wss.on("connection", (ws) => {
    // An error thrown out of these handlers (or a socket error nobody listens
    // for) would stop the whole connector, so nothing is taken on trust.
    ws.on("error", () => {}); // a broken frame: ws closes that connection itself
    ws.on("message", (raw) => {
      try {
        let msg;
        try { msg = JSON.parse(raw); } catch { return; }
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "queue" && typeof msg.zone_id === "string" && msg.zone_id) ensureQueue(msg.zone_id, ws);
      } catch (e) { console.warn("[live] ignored a message:", e.message); }
    });
    ws.on("close", () => { if (ws.queueZone) releaseQueueSoon(ws.queueZone); });
    ws.send(JSON.stringify(external.message()));
    ws.send(JSON.stringify(statusPayload()));
    ws.send(JSON.stringify({ type: "zones", zones: [...state.zones.values()] }));
    for (const m of nowPlaying.welcomeMessages()) ws.send(JSON.stringify(m));
  });
  return wss;
}

module.exports = { attach, dropQueue, QUEUE };
