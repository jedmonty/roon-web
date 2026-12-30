"use strict";
// Roon Web's connector: pairs with the Roon Core, serves the website in
// public/ and the API it uses, and pushes live updates over a WebSocket.
//
//   lib/        shared pieces: settings and Roon state (context), browse
//               helpers, errors, who may use it (access), JSON files,
//               the WebSocket (live)
//   features/   the API, one area per file (browse, search, genres, history,
//               library, track extras, Now Playing, transport, images …)

const http = require("http");
const https = require("https");
const path = require("path");
const express = require("express");
const compression = require("compression");

const RoonApi = require("node-roon-api");
const RoonApiStatus = require("node-roon-api-status");
const RoonApiTransport = require("node-roon-api-transport");
const RoonApiBrowse = require("node-roon-api-browse");
const RoonApiImage = require("node-roon-api-image");
const deep = require("./deeproon");

const { ROOT, PORT, TLS, PUBLIC_URL, VERSION, state, broadcast, statusPayload } = require("./lib/context");
const { flushAll } = require("./lib/json-store");
const live = require("./lib/live");
const { findCore } = require("./lib/roon-host");
const { staticFiles } = require("./lib/static-files");
const { inSession, restoreAndReload } = require("./lib/browse");

const system = require("./features/system");
const external = require("./features/external");
const browse = require("./features/browse");
const search = require("./features/search");
const images = require("./features/images");
const historyPages = require("./features/history");
const genres = require("./features/genres");
const nowPlaying = require("./features/now-playing");
const outsideImages = require("./features/outside-images");
const albumPictures = require("./features/album-pictures");
const deepPages = require("./features/deep-pages");
const extras = require("./features/track-extras");
const library = require("./features/library");
const composerPlays = require("./features/composer-plays");
const hearts = require("./features/hearts");
const folders = require("./features/folders");
const transport = require("./features/transport");
const volumePresets = require("./features/volume-presets");
const rooms = require("./features/rooms");
const mixes = require("./features/mixes");
const listening = require("./features/listening");
const timeline = require("./features/timeline");
const radio = require("./features/radio");
const later = require("./features/later");
const discover = require("./features/discover");
const lyrics = require("./features/lyrics");
const queue = require("./features/queue");
const queueEarlier = require("./features/queue-earlier");
const undo = require("./features/undo");
const playlists = require("./features/playlists");
const musicMap = require("./features/music-map");

const { history, HISTORY_NOTIFY } = historyPages;

// ---------------------------------------------------------------------------
// Roon
// ---------------------------------------------------------------------------

// Each zone update: history records plays, Now Playing looks up formats,
// waveforms and artist photos, and the DSP preset can follow the volume.
const observeZone = (z) => {
  state.zones.set(z.zone_id, z);
  history.observeZone(z);
  nowPlaying.watchZone(z);
  volumePresets.observeZone(z);
};
// Roon's word about the zones: all of them once paired, then what changes.
function zonesChanged(cmd, data) {
  const tellZones = () => broadcast({ type: "zones", zones: [...state.zones.values()] });
  if (cmd === "Subscribed") {
    state.zones.clear();
    history.missedSome();
    for (const z of data.zones || []) observeZone(z);
    tellZones();
    broadcast({ type: "devices", devices: nowPlaying.devicesByZoneId() });
  } else if (cmd === "Changed") {
    const changed = [...(data.zones_added || []), ...(data.zones_changed || [])], removed = data.zones_removed || [];
    changed.forEach(observeZone);
    for (const id of removed) {
      live.dropQueue(id);
      state.zones.delete(id);
      history.forgetZone(id);
      volumePresets.forgetZone(id);
    }
    if (changed.length || removed.length) tellZones();
    if (data.zones_seek_changed) {
      for (const s of data.zones_seek_changed) {
        const z = state.zones.get(s.zone_id);
        if (z && z.now_playing) z.now_playing.seek_position = s.seek_position;
        history.observeSeek(s.zone_id, s.seek_position);
      }
      broadcast({ type: "seek", seeks: data.zones_seek_changed });
    }
  }
}

const pairing = {
  core_paired(core) {
    state.core = core;
    state.transport = core.services.RoonApiTransport;
    state.browse = core.services.RoonApiBrowse;
    state.image = core.services.RoonApiImage;
    browse.resetStats();
    console.log(`Paired with Roon Core "${core.display_name}"`);
    svcStatus.set_status(`Connector at ${PUBLIC_URL}`, false);
    broadcast(statusPayload());
    state.transport.subscribe_zones(zonesChanged);
  },

  core_unpaired(core) {
    console.log(`Unpaired from Roon Core "${core.display_name}"`);
    state.core = state.transport = state.browse = state.image = null;
    state.zones.clear();
    state.queues.clear();
    svcStatus.set_status("Waiting to be enabled in Roon Settings → Extensions", false);
    broadcast(statusPayload());
    broadcast({ type: "zones", zones: [] });
  },
};

const roon = new RoonApi({
  extension_id: "com.roonweb.remote",
  display_name: "Roon Web",
  display_version: VERSION, // from package.json, so Roon's Extensions screen shows which build is running
  publisher: "roon-web",
  email: "n/a",
  website: PUBLIC_URL,
  log_level: process.env.ROON_LOG || "none",
  ...pairing,
});

const svcStatus = new RoonApiStatus(roon);
roon.init_services({
  required_services: [RoonApiTransport, RoonApiBrowse, RoonApiImage],
  provided_services: [svcStatus],
});
svcStatus.set_status("Starting…", false);

// ---------------------------------------------------------------------------
// HTTP API and WebSocket
// ---------------------------------------------------------------------------

const app = express();
app.disable("x-powered-by");
app.use(system.headers);
app.use(system.guard);
// Compress text answers (the page's scripts, API lists) for browsers that
// accept it: about a third of the size. Images are already compressed and are
// left as they are.
app.use(compression());
app.use(express.json({ limit: "1mb" })); // (Play From Here in a long playlist, sorted by a column, sends every later track)
app.use(external.page);
app.use(staticFiles(path.join(ROOT, "public")));
for (const f of [system, external, browse, search, images, historyPages, genres, nowPlaying, outsideImages, albumPictures, deepPages, extras, library, hearts, folders, transport, volumePresets, rooms, queue, queueEarlier, undo, playlists, mixes, listening, timeline, radio, later, discover, lyrics, musicMap]) {
  app.use(f.router);
}
app.use("/api", (req, res) => res.status(404).json({ error: "The connector has nothing at this address" }));
app.use(system.failed);

const server = TLS ? https.createServer(TLS, app) : http.createServer(app);
const wss = live.attach(server);

// Everything that reaches outside the process starts here: the web server, then
// Deep Roon, Roon discovery and the play-count timer. Loading this file (as
// the tests do) only builds the app; running it (node server.js) starts it.
// Roon is only looked for once the port is ours: a second copy, started while
// one is running, would otherwise take over its place in Roon before failing.
function startServer() {
  const finish = () => { flushAll(); deep.stop(); };
  for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
    process.on(sig, () => { finish(); process.exit(0); });
  }
  process.on("exit", finish);
  process.on("unhandledRejection", (err) => console.error("Unhandled error:", err && err.message ? err.message : err));
  server.once("error", (e) => {
    console.error(e.code === "EADDRINUSE"
      ? `Port ${PORT} is already in use: Roon Web is probably running already. (To run on another port, set PORT.)`
      : `Can't listen on port ${PORT}: ${e.message}`);
    process.exit(1);
  });
  server.listen(PORT, () => {
    deep.start();
    deep.checkForOldInstance(); // one left on a local port by an older version: say so
    findCore(roon);
    images.pruneThumbs().catch(() => {});
    // Every 10 minutes; until Roon's history has been read once (Deep Roon still starting, say), every 30 s
    // (and the composers' plays, once the plays have been counted afresh)
    setTimeout(function tick() { Promise.resolve(extras.refreshTrackExtras()).then(composerPlays.readComposers, () => {}); setTimeout(tick, extras.playStats.read ? 10 * 60000 : 30000).unref(); }, 20000).unref();
    // Where each genre sits in Roon's browser, before someone picks one (then once a day)
    setTimeout(function tick() { if (state.browse) genres.getGenreTree().catch(() => {}); setTimeout(tick, 10 * 60000).unref(); }, 15000).unref();
    console.log(`Roon Web listening on ${PUBLIC_URL}`);
    console.log("If this is the first run, enable \"Roon Web\" in Roon → Settings → Extensions.");
  });
}
if (require.main === module) startServer();

// For the tests: the app and the state they drive with a fake Roon Core.
module.exports = {
  app, server, wss, state, deep, history, broadcast, roon, pairing, startServer,
  trackExtras: extras.trackExtras, longFormat: extras.longFormat, addPlays: extras.addPlays, setTail: extras.setTail,
  playStats: extras.playStats, countsFile: extras.countsFile, loadCounts: extras.loadCounts, albumYears: extras.albumYears, albumCache: extras.albumCache, artistsOf: extras.artistsOf, PLAY_MAPS: extras.PLAY_MAPS,
  refreshTrackExtras: extras.refreshTrackExtras, composerTracks: composerPlays.composerTracks, readComposers: composerPlays.readComposers, dspView: transport.dspView,
  restoreAndReload, inSession, HISTORY_NOTIFY, genreImages: genres.genreImages, QUEUE: live.QUEUE,
};
