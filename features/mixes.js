"use strict";
// Home's Daily Mixes (Roon's own, made each day from what you play) and the
// album picked at random. Roon's official API offers neither: both come from Deep Roon.

const express = require("express");
const deep = require("../deeproon");
const { requireCore, wrap, HttpError, NO_DEEP, zoneOf } = require("../lib/http");
const { dimg } = require("../lib/text");
const { undoable } = require("./undo");

const router = express.Router();

const mixesReady = () => deep.ready && deep.has("roon_mixes") && deep.has("roon_play_mix");
// Today's mixes. Kept for ten minutes: they change once a day.
const todays = () => deep.cached("mixes", 10 * 60000, async () => {
  const r = await deep.call("roon_mixes", {});
  return (r.mixes || []).filter((m) => m.key && m.name).map((m) => ({
    key: String(m.key), name: m.name, kind: m.kind === "genre" ? "genre" : "artist",
    with: (m.touchstones || []).filter((x) => typeof x === "string").slice(0, 4),
    image_src: dimg(m.image || (m.images || [])[0]),
  }));
});

router.get("/api/mixes", wrap(async (req, res) => {
  if (!mixesReady()) return res.json({ available: false, mixes: [] });
  res.json({ available: true, mixes: await todays() });
}));

router.post("/api/mixes/play", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const zone = zoneOf(b.zone_id);
  if (!mixesReady()) throw new HttpError(503, "Daily Mixes need Deep Roon, which isn’t running", NO_DEEP);
  const mode = ["now", "next", "queue"].includes(b.mode) ? b.mode : "now";
  const mix = (await todays()).find((m) => m.key === b.key);
  if (!mix) {
    deep.invalidate("mixes"); // a new day: the page asks again
    throw new HttpError(404, "That mix isn’t there any more: Roon makes new ones every day");
  }
  const run = async () => {
    await deep.call("roon_play_mix", { key: mix.key, zone: zone.display_name, mode });
    return { ok: true };
  };
  res.json(await (mode === "now" ? undoable(zone.zone_id, run) : run()));
}));

// Any album in the library, each as likely as the next.
router.get("/api/random-album", wrap(async (req, res) => {
  if (!deep.ready) throw new HttpError(503, "Picking a random album needs Deep Roon, which isn’t running", NO_DEEP);
  const at = (offset) => deep.call("roon_library", { sort: "title", limit: 1, offset });
  const total = await deep.cached("lib:count", 10 * 60000, async () => Number((await at(0)).total) || 0);
  const a = total && ((await at(Math.floor(Math.random() * total))).rows || [])[0];
  if (!a) throw new HttpError(404, "There are no albums in the library");
  res.json({ key: a.key, title: a.title, artist: a.artist || "" });
}));

module.exports = { router };
