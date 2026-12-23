"use strict";
// More pictures of an album, for the mosaic its large cover takes turns with
// (lib/album-pictures.js finds them). Only asked for while a browser shows the
// large cover. Finding them takes some seconds, so the links are kept on disk.
// ALBUM_IMAGES=off stops it.

const path = require("path");
const express = require("express");
const { DATA_DIR, turnedOff } = require("../lib/context");
const { wrap, HttpError } = require("../lib/http");
const { jsonStore } = require("../lib/json-store");
const { Lookups, Dropped } = require("../lib/lookups");
const external = require("../lib/external");
const { findAlbumPictures } = require("../lib/album-pictures");
const { sameImage } = require("../lib/photo-compare");
const { roonPrint } = require("../lib/roon-prints");
const { address, addLinks } = require("./outside-images");
const { norm, primaryArtist } = require("../lib/text");

const router = express.Router();

const DAY = 86400000;
const TTL = 90 * DAY;       // editions and scans are rarely added
const NONE_TTL = 14 * DAY;  // nothing found
const PARTIAL_TTL = DAY / 24; // a service couldn't be asked (MusicBrainz is often busy for a while)
const VERSION = 1;
const MOST_ALBUMS = 2000;   // the ones looked up longest ago go first

const store = jsonStore(path.join(DATA_DIR, "album-pictures.json"));
const albums = store.data;
addLinks(() => Object.values(albums).flatMap((a) => (a.pictures || []).map((p) => p.url)));
const lookups = new Lookups({ pause: 500, most: 4 });

// `known`: only what's kept already, or null: nothing is looked up.
async function picturesOf(title, artist, { known = false } = {}) {
  if (!external.isOn()) return []; // not even the ones found before
  const key = `${norm(primaryArtist(artist))}|${norm(title)}`;
  const hit = albums[key];
  const ttl = hit && (hit.partial ? PARTIAL_TTL : hit.pictures.length ? TTL : NONE_TTL);
  if (hit && hit.v === VERSION && Date.now() - hit.at < ttl) return hit.pictures;
  if (known) return null;
  if (turnedOff("ALBUM_IMAGES")) return [];
  return lookups.ask(key, async () => {
    const asOf = external.changes();
    const { pictures, failed } = await findAlbumPictures(title, artist);
    if (external.changes() !== asOf) return []; // turned off meanwhile: cut short, so not kept
    if (failed.length) console.warn(`[album pictures] ${failed.join("; ")}`);
    // What was found before is better than what's left when a service can't be asked.
    const keep = failed.length && hit && hit.pictures.length > pictures.length ? hit.pictures : pictures;
    albums[key] = { v: VERSION, at: Date.now(), pictures: keep, ...(failed.length ? { partial: true } : {}) };
    store.keepNewest(MOST_ALBUMS);
    store.save();
    return keep;
  }, { first: true });
}

// Without Roon's own cover (`key`) and other copies of it.
router.get("/api/album-images", wrap(async (req, res) => {
  const [title, artist, key] = ["title", "artist", "key"].map((k) => String(req.query[k] || "").slice(0, 300).trim());
  if (!title || !artist) return res.json({ photos: [] });
  const cover = key ? roonPrint(key) : null; // ready by the time the others are found
  let found;
  try { found = await picturesOf(title, artist, { known: !!req.query.known }); }
  catch (e) { throw e instanceof Dropped ? new HttpError(503, e.message) : e; }
  if (!found) return res.json({ photos: null });
  const own = await cover;
  res.json({ photos: found.filter((p) => !sameImage(p, own)).map(({ hash, ...p }) => ({ ...p, url: address(p.url) })) });
}));

module.exports = { router, picturesOf };
