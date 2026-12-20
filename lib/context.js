"use strict";
// What every part of the connector shares: settings from the environment, the
// live Roon state (filled in when a Core pairs; the tests plug a fake one in)
// and a way to tell every open tab something.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { readBuild } = require("./build");

const ROOT = path.join(__dirname, "..");
// LYRICS=off, UPDATE_CHECK=no …: is this feature turned off in the environment?
const turnedOff = (name) => /^(off|false|0|no)$/i.test(process.env[name] || "");
const PORT = Number(process.env.PORT) || 3000;
// Where the connector keeps its data files (caches, devices). The tests point
// this at a temporary folder; normally it's the app folder.
const DATA_DIR = process.env.ROONWEB_DATA_DIR || ROOT;

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === "IPv4" && !a.internal) return a.address;
    }
  }
  return "localhost";
}
// Optional HTTPS, which browsers want before they install the page as an app.
const TLS = process.env.TLS_CERT && process.env.TLS_KEY
  ? { cert: fs.readFileSync(process.env.TLS_CERT), key: fs.readFileSync(process.env.TLS_KEY) }
  : null;
const PUBLIC_URL = process.env.PUBLIC_URL || `${TLS ? "https" : "http"}://${lanAddress()}:${PORT}`;
const VERSION = require("../package.json").version;
// Read once, at start: what's running, even if the files change underneath it.
const BUILD = readBuild();

// Read these fields when needed, never copy them: the tests swap in fakes
// (state.browse, state.transport …) after the modules have loaded.
const state = {
  core: null,
  transport: null,
  browse: null,
  image: null,
  zones: new Map(),
  queues: new Map(), // zone_id -> { items, sub, ready, release }
};

// The WebSocket server, once server.js has made it (see lib/live.js).
const hub = { wss: null };
function broadcast(msg) {
  if (!hub.wss) return;
  const s = JSON.stringify(msg);
  for (const c of hub.wss.clients) if (c.readyState === 1) c.send(s);
}
const statusPayload = () => ({ type: "status", paired: !!state.core, core: state.core ? state.core.display_name : null });

// Deep Roon knows zones by their names: name -> zone_id
const zoneIdsByName = () => new Map([...state.zones.values()].map((z) => [z.display_name, z.zone_id]));

module.exports = { turnedOff, zoneIdsByName, ROOT, PORT, DATA_DIR, TLS, PUBLIC_URL, VERSION, BUILD, state, hub, broadcast, statusPayload };
