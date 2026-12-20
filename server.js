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
const hearts = require("./features/hearts");
const folders = require("./features/folders");
const transport = require("./features/transport");
const rooms = require("./features/rooms");
const mixes = require("./features/mixes");
const discover = require("./features/discover");
const lyrics = require("./features/lyrics");
const queue = require("./features/queue");
const queueEarlier = require("./features/queue-earlier");
const undo = require("./features/undo");
const playlists = require("./features/playlists");

const { history, HISTORY_NOTIFY } = historyPages;

// ---------------------------------------------------------------------------
// Roon
// ---------------------------------------------------------------------------

// Each zone update: history records plays, Now Playing looks up formats,
// waveforms and artist photos.
const observeZone = (z) => {
  state.zones.set(z.zone_id, z);
  history.observeZone(z);
  nowPlaying.watchZone(z);
};

const roon = new RoonApi({
  extension_id: "com.roonweb.remote",
  display_name: "Roon Web",
  display_version: VERSION, // from package.json, so Roon's Extensions screen shows which build is running
  publisher: "roon-web",
  email: "n/a",
  website: PUBLIC_URL,
  log_level: process.env.ROON_LOG || "none",

  core_paired(core) {
    state.core = core;
    state.transport = core.services.RoonApiTransport;
    state.browse = core.services.RoonApiBrowse;
    state.image = core.services.RoonApiImage;
    browse.resetStats();
    console.log(`Paired with Roon Core "${core.display_name}"`);
    svcStatus.set_status(`Connector at ${PUBLIC_URL}`, false);
    broadcast(statusPayload());

    state.transport.subscribe_zones((cmd, data) => {
      if (cmd === "Subscribed") {
        state.zones.clear();
        history.missedSome();
        for (const z of data.zones || []) observeZone(z);
        broadcast({ type: "zones", zones: [...state.zones.values()] });
        broadcast({ type: "devices", devices: nowPlaying.devicesByZoneId() });
      } else if (cmd === "Changed") {
        let full = false;
        for (const z of [...(data.zones_added || []), ...(data.zones_changed || [])]) { observeZone(z); full = true; }
        for (const id of data.zones_removed || []) {
          live.dropQueue(id);
          state.zones.delete(id); history.forgetZone(id); full = true;
        }
        if (full) broadcast({ type: "zones", zones: [...state.zones.values()] });
        if (data.zones_seek_changed) {
          for (const s of data.zones_seek_changed) {
            const z = state.zones.get(s.zone_id);
            if (z && z.now_playing) z.now_playing.seek_position = s.seek_position;
            history.observeSeek(s.zone_id, s.seek_position);
          }
          broadcast({ type: "seek", seeks: data.zones_seek_changed });
        }
      }
    });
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
app.use(system.guard);
// Compress text answers (the page's scripts, API lists) for browsers that
// accept it: about a third of the size. Images are already compressed and are
// left as they are.
app.use(compression());
app.use(express.json());
app.use(external.page);
app.use(staticFiles(path.join(ROOT, "public")));
for (const f of [system, external, browse, search, images, historyPages, genres, nowPlaying, outsideImages, albumPictures, deepPages, extras, library, hearts, folders, transport, rooms, queue, queueEarlier, undo, playlists, mixes, discover, lyrics]) {
  app.use(f.router);
}

const server = TLS ? https.createServer(TLS, app) : http.createServer(app);
const wss = live.attach(server);

// Everything that reaches outside the process starts here: Deep Roon, Roon
// discovery, the play-count timer and the web server. Loading this file (as
// the tests do) only builds the app; running it (node server.js) starts it.
function startServer() {
  deep.start();
  deep.checkForOldInstance(); // one left on a local port by an older version: say so
  roon.start_discovery();
  images.pruneThumbs().catch(() => {});
  setTimeout(function tick() { extras.refreshTrackExtras(); setTimeout(tick, 10 * 60000); }, 20000);
  const finish = () => { history.flush(); flushAll(); deep.stop(); };
  for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
    process.on(sig, () => { finish(); process.exit(0); });
  }
  process.on("exit", finish);
  process.on("unhandledRejection", (err) => console.error("Unhandled error:", err && err.message ? err.message : err));
  server.listen(PORT, () => {
    console.log(`Roon Web listening on ${PUBLIC_URL}`);
    console.log("If this is the first run, enable \"Roon Web\" in Roon → Settings → Extensions.");
  });
}
if (require.main === module) startServer();

// For the tests: the app and the state they drive with a fake Roon Core.
module.exports = {
  app, server, wss, state, deep, history, broadcast,
  trackExtras: extras.trackExtras, longFormat: extras.longFormat, addPlays: extras.addPlays, setTail: extras.setTail,
  playStats: extras.playStats, albumYears: extras.albumYears, albumCache: extras.albumCache,
  refreshTrackExtras: extras.refreshTrackExtras, dspView: transport.dspView,
  restoreAndReload, inSession, HISTORY_NOTIFY, genreImages: genres.genreImages, QUEUE: live.QUEUE,
};
