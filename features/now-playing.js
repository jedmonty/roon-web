"use strict";
// What Now Playing and the player bar show beyond the official API: each
// zone's file format and quality, Roon's signal path, the kind of device a
// zone plays on, the seek-bar waveform, and artist photos for the slideshow
// (TheAudioDB). All of it is pushed to the tabs over the WebSocket.

const path = require("path");
const express = require("express");
const deep = require("../deeproon");
const History = require("../history");
const { state, DATA_DIR, broadcast } = require("../lib/context");
const { requireCore, wrap } = require("../lib/http");
const { primaryArtist } = require("../lib/text");
const { jsonStore } = require("../lib/json-store");

const router = express.Router();

/* ---------- artist photos for the Now Playing slideshow (TheAudioDB) ---------- */

// TheAudioDB's free API (shared key "123", ~30 requests a minute) has up to
// four backdrops plus a wide and a square photo for most artists. Looked up
// when a track starts, so they're ready when Now Playing opens; cached on disk.
// ARTIST_IMAGES=off turns this off.
const ARTIST_IMG_TTL = 30 * 86400000;       // found photos: refresh monthly
const ARTIST_IMG_NONE_TTL = 86400000;       // artist not found: ask again tomorrow
const AUDIODB_FIELDS = ["strArtistFanart", "strArtistFanart2", "strArtistFanart3", "strArtistFanart4", "strArtistWideThumb", "strArtistThumb"];
const artistStore = jsonStore(path.join(DATA_DIR, "artist-images.json"));
const artistImages = artistStore.data;
let audiodbQueue = Promise.resolve();
const artistImgPending = new Map();

function fetchArtistImages(name) {
  const key = name.toLowerCase();
  const hit = artistImages[key];
  if (hit && Date.now() - hit.at < (hit.images.length ? ARTIST_IMG_TTL : ARTIST_IMG_NONE_TTL)) return Promise.resolve(hit.images);
  if (/^(off|false|0|no)$/i.test(process.env.ARTIST_IMAGES || "")) return Promise.resolve([]);
  if (artistImgPending.has(key)) return artistImgPending.get(key);
  const lookup = async () => {
    const r = await fetch(`https://www.theaudiodb.com/api/v1/json/123/search.php?s=${encodeURIComponent(name)}`, {
      headers: { "User-Agent": "RoonWeb/1.0" }, signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`TheAudioDB HTTP ${r.status}`);
    const j = await r.json();
    const list = Array.isArray(j.artists) ? j.artists : [];
    const a = list.find((x) => String(x.strArtist || "").toLowerCase() === key) || list[0];
    const urls = a ? AUDIODB_FIELDS.map((f) => a[f]).filter((u) => typeof u === "string" && /^https:\/\//.test(u)) : [];
    return [...new Set(urls)];
  };
  const p = audiodbQueue.then(lookup, lookup).then((images) => {
    artistImages[key] = { at: Date.now(), images };
    artistStore.save();
    return images;
  }).catch((e) => {
    console.warn(`[artist images] ${name}: ${e.message}`);
    return hit ? hit.images : []; // never remember a failure
  }).finally(() => artistImgPending.delete(key));
  audiodbQueue = p.then(() => new Promise((res) => setTimeout(res, 2100))); // stay under 30 a minute
  artistImgPending.set(key, p);
  return p;
}

// When a zone starts a new track, look its artist up in the background.
const artistSeen = new Map(); // zone_id -> track key already handled
function prefetchArtistImages(z) {
  const np = z && z.now_playing;
  const key = History.trackKey(np);
  if (!key || artistSeen.get(z.zone_id) === key) return;
  artistSeen.set(z.zone_id, key);
  const name = primaryArtist((np.three_line || np.two_line || {}).line2);
  if (!name) return;
  fetchArtistImages(name).then((images) => broadcast({ type: "artistimages", artist: name, images }));
}

router.get("/api/artist-images", wrap(async (req, res) => {
  const name = primaryArtist(req.query.name);
  if (!name) return res.json({ artist: null, images: [] });
  res.json({ artist: name, images: await fetchArtistImages(name) });
}));

/* ---------- technical details of what's playing ---------- */

// The official API has no format info. deep-roon's now-playing gives every
// zone's file format in one call ("FLAC 88.2kHz 24bit"); its signal path adds
// Roon's quality rating and channel count for zones that are playing.
// These lookups run on every track change in any zone, so they go in Deep
// Roon's background lane: a page someone is waiting for goes first.
const formats = {}; // zone_id -> { format, channels, quality }
const formatSig = new Map();
let formatTimer = null;

// Every zone update from Roon comes through here.
function watchZone(z) {
  prefetchArtistImages(z);
  const sig = `${History.trackKey(z.now_playing)}|${z.state}`;
  if (formatSig.get(z.zone_id) === sig) return;
  formatSig.set(z.zone_id, sig);
  clearTimeout(formatTimer);
  formatTimer = setTimeout(refreshFormats, 1500); // let Roon settle on the new track first
}

const channelsOf = (steps) => {
  for (const s of steps || []) {
    for (const [k, v] of Object.entries(s)) {
      if (/^(channels|channelcount|numchannels|channel_count)$/i.test(k) && Number(v) > 0) return Number(v);
    }
  }
  return null;
};

async function refreshFormats() {
  if (!deep.ready) { clearTimeout(formatTimer); formatTimer = setTimeout(refreshFormats, 5000); return; }
  try {
    const np = await deep.callLow("roon_now_playing", {});
    const byName = new Map([...state.zones.values()].map((z) => [z.display_name, z.zone_id]));
    const next = {};
    for (const row of np.zones || []) {
      const id = byName.get(row.zone);
      if (id && row.format) next[id] = { format: row.format };
    }
    if ((np.zones || []).some((r) => r.state === "playing")) {
      try {
        const sp = await deep.callLow("roon_signal_path", {});
        for (const z of sp.zones || []) {
          const id = byName.get(z.zone);
          if (!id || !next[id]) continue;
          if (z.quality && z.quality !== "inactive" && z.quality !== "none") next[id].quality = z.quality;
          const ch = channelsOf(z.steps);
          if (ch) next[id].channels = ch;
          storeSignalPath(id, z);
        }
      } catch { /* format alone is fine */ }
    }
    // Keep the last known quality/channels for paused zones on the same track.
    for (const [id, f] of Object.entries(next)) {
      const prev = formats[id];
      if (prev && prev.format === f.format) { f.quality = f.quality || prev.quality; f.channels = f.channels || prev.channels; }
    }
    for (const k of Object.keys(formats)) delete formats[k];
    Object.assign(formats, next);
    broadcast({ type: "formats", formats });
  } catch (e) {
    console.warn("[formats]", e.message);
  }
  refreshWaveforms().catch((e) => console.warn("[waveform]", e.message));
}

// Roon's signal path per zone: each stage between the file and the speaker,
// with its own quality rating. Roon only reports it while audio flows, so the
// last one seen is kept for as long as the zone stays on that track.
const signalPaths = {}; // zone_id -> { key, quality, processing_speed, clipping, steps, at }
function storeSignalPath(id, z) {
  if (!z || !Array.isArray(z.steps) || !z.steps.length) return false;
  const zone = state.zones.get(id);
  signalPaths[id] = {
    key: History.trackKey(zone && zone.now_playing),
    quality: z.quality, processing_speed: z.processing_speed || null, clipping: !!z.clipping,
    steps: z.steps, at: Date.now(),
  };
  broadcast({ type: "signalpath", zone_id: id, path: signalPaths[id] });
  noteZoneDevice(zone, z.steps);
  return true;
}

// What kind of device each zone plays on, for its icon. Only the signal path's
// output stage says (Chromecast, AirPlay, ASIO … plus sometimes a model), and
// only while the zone plays, so it's remembered on disk by zone name.
const deviceStore = jsonStore(path.join(DATA_DIR, "zone-devices.json"), { delay: 500, pretty: true });
const zoneDevices = deviceStore.data;
function noteZoneDevice(zone, steps) {
  if (!zone) return;
  const out = [...steps].reverse().find((s) => s.step === "Output");
  if (!out || !out.OutputType) return;
  const d = { output_type: String(out.OutputType), model: out.Model ? String(out.Model) : null };
  const prev = zoneDevices[zone.display_name];
  if (prev && prev.output_type === d.output_type && prev.model === d.model) return;
  zoneDevices[zone.display_name] = { ...d, at: Date.now() };
  deviceStore.save();
  broadcast({ type: "devices", devices: devicesByZoneId() });
}
function devicesByZoneId() {
  const out = {};
  for (const z of state.zones.values()) if (zoneDevices[z.display_name]) out[z.zone_id] = zoneDevices[z.display_name];
  return out;
}

// Fresh signal path for one zone, when someone opens the panel.
router.get("/api/signal-path/:zone_id", requireCore, wrap(async (req, res) => {
  const id = req.params.zone_id;
  const zone = state.zones.get(id);
  if (!zone) return res.status(404).json({ error: "Unknown zone" });
  if (deep.ready && zone.state === "playing") {
    try {
      const sp = await deep.call("roon_signal_path", { zone: zone.display_name });
      storeSignalPath(id, (sp.zones || []).find((z) => z.zone === zone.display_name));
    } catch { /* fall back to the last one seen */ }
  }
  const p = signalPaths[id];
  res.json(p && p.key === History.trackKey(zone.now_playing) ? p : null);
}));

// Roon's own seek-bar waveform for the track each zone is on (deep-roon).
// Null until Roon has analysed the track: local files once analysed, streams
// the first time they play, so a missing one is retried while it plays.
const waveforms = {}; // zone_id -> { key, data: number[] | null }
let waveRetry = null;
async function refreshWaveforms() {
  if (!deep.ready) return;
  let missingWhilePlaying = false;
  for (const z of state.zones.values()) {
    const key = History.trackKey(z.now_playing);
    if (!key) { delete waveforms[z.zone_id]; continue; }
    const have = waveforms[z.zone_id];
    if (have && have.key === key && (have.data || z.state !== "playing" || have.tries >= 4)) continue;
    let data = null;
    try {
      const r = await deep.callLow("roon_waveform", { zone: z.display_name, points: 300 });
      if (Array.isArray(r.waveform) && r.waveform.length) data = r.waveform;
    } catch { /* not available for this track */ }
    // The zone may have moved on while we asked; only keep it if it still matches.
    const now = state.zones.get(z.zone_id);
    if (!now || History.trackKey(now.now_playing) !== key) continue;
    const tries = have && have.key === key ? (have.tries || 0) + 1 : 1;
    waveforms[z.zone_id] = { key, data, tries };
    broadcast({ type: "waveform", zone_id: z.zone_id, key, data });
    if (!data && now.state === "playing") missingWhilePlaying = true;
  }
  clearTimeout(waveRetry);
  if (missingWhilePlaying) waveRetry = setTimeout(() => refreshWaveforms().catch(() => {}), 20000);
}

// What a tab that has just connected needs to catch up.
function welcomeMessages() {
  return [
    { type: "formats", formats },
    ...Object.entries(waveforms).map(([zone_id, w]) => ({ type: "waveform", zone_id, key: w.key, data: w.data })),
    ...Object.entries(signalPaths).map(([zone_id, p]) => ({ type: "signalpath", zone_id, path: p })),
    { type: "devices", devices: devicesByZoneId() },
  ];
}
// Counts for /api/diagnostics
const known = () => ({
  formats_known: Object.keys(formats).length,
  waveforms_known: Object.values(waveforms).filter((w) => w.data).length,
  signal_paths_known: Object.keys(signalPaths).length,
});

module.exports = { router, watchZone, devicesByZoneId, welcomeMessages, known };
