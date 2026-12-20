"use strict";
// Lyrics in Now Playing. They're looked up on LRCLIB (lib/lyrics.js) only while
// someone has them showing, one track at a time, and remembered on disk, so a
// track is asked for once. LYRICS=off turns all of it off.

const path = require("path");
const express = require("express");
const { DATA_DIR } = require("../lib/context");
const { wrap, HttpError } = require("../lib/http");
const { jsonStore } = require("../lib/json-store");
const external = require("../lib/external");
const lyrics = require("../lib/lyrics");

const router = express.Router();

const FOUND_TTL = 180 * 86400000;
const NONE_TTL = 7 * 86400000;  // people add lyrics all the time: look again next week
const KEEP = 1000;              // tracks; those looked up longest ago go first
const store = jsonStore(path.join(DATA_DIR, "lyrics.json"));
const off = () => !external.isOn() || /^(off|false|0|no)$/i.test(process.env.LYRICS || "");

const pending = new Map(); // key -> the lookup on its way
let turn = Promise.resolve();
let waitUntil = 0; // LRCLIB asked for a pause

function remember(key, found) {
  store.data[key] = { at: Date.now(), ...found };
  const keys = Object.keys(store.data);
  if (keys.length > KEEP) for (const k of keys.sort((a, b) => store.data[a].at - store.data[b].at).slice(0, keys.length - KEEP)) delete store.data[k];
  store.save();
}
function lookUp(track) {
  const key = JSON.stringify([track.title, track.artist, track.album, track.seconds]).toLowerCase();
  const hit = store.data[key];
  if (hit && Date.now() - hit.at < (hit.found ? FOUND_TTL : NONE_TTL)) { const { at, ...found } = hit; return Promise.resolve(found); }
  if (pending.has(key)) return pending.get(key);
  const run = async () => {
    if (Date.now() < waitUntil) throw new HttpError(503, "The lyrics service is busy. Try again in a minute.");
    try {
      const found = await lyrics.findLyrics(track);
      remember(key, found);
      return found;
    } catch (e) {
      if (e instanceof lyrics.Busy) { waitUntil = Date.now() + e.retryMs; throw new HttpError(503, e.message); }
      if (e.externalOff) return { found: false, off: true };
      console.warn(`[lyrics] ${e.message}`);
      throw new HttpError(502, "Couldn’t reach the lyrics service (LRCLIB)");
    }
  };
  const p = turn.then(run).finally(() => pending.delete(key));
  turn = p.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 700).unref())); // it allows some 90 a minute
  pending.set(key, p);
  return p;
}

const str = (v) => (typeof v === "string" ? v.trim().slice(0, 300) : "");
router.get("/api/lyrics", wrap(async (req, res) => {
  const q = req.query, seconds = Math.round(Number(q.seconds));
  const track = { title: str(q.title), artist: str(q.artist), album: str(q.album), seconds: seconds > 0 && seconds < 36000 ? seconds : 0 };
  if (!track.title || !track.artist) throw new HttpError(400, "Give a title and an artist");
  if (off()) return res.json({ found: false, off: true });
  res.json(await lookUp(track));
}));

module.exports = { router };
