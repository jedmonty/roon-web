"use strict";
// The part of a zone's queue before the playing track: what was played, and
// what was skipped. The official API starts at the playing track, so it comes
// from Deep Roon (with Roon Web's own addition, lib/deep-roon-patch.js). Roon's
// queue doesn't say which tracks were skipped; that is worked out from Roon
// Web's log of what played in the zone (history.js).

const express = require("express");
const deep = require("../deeproon");
const { state } = require("../lib/context");
const { requireCore, wrap, zoneOf } = require("../lib/http");
const { dimg, norm } = require("../lib/text");
const { sameTitle } = require("./queue");
const { history } = require("./history");

const router = express.Router();
const EARLIER = { max: 100, tries: 4, waitMs: 400 }; // the tests shorten the wait

// Where a play is in the queue: the nearest track before `from` with its title, or
// else one at or after it (you went back). The very same title counts first.
function rowOf(names, title, from) {
  const order = [];
  for (let i = from - 1; i >= 0; i--) order.push(i);
  for (let i = from; i < names.length; i++) order.push(i);
  const exact = order.find((i) => names[i] && names[i] === title);
  return exact ?? order.find((i) => sameTitle(names[i], title)) ?? -1;
}

/**
 * How much of each earlier track was heard, as a percentage: 0 for one that was
 * passed over, null when the log can't say.
 * @param {string[]} titles  the queue in order, the playing track last
 * @param {Array} plays      the zone's plays, newest first: { title, percent, missed }
 */
function heardOf(titles, plays) {
  const names = titles.map(norm);
  const heard = names.map(() => null);
  let at = null, sure = false; // the play after this one: its place, and whether nothing was missed between them
  for (const p of plays) {
    const i = rowOf(names, norm(p.title), at ?? names.length);
    if (i < 0) break; // from before this queue
    if (sure) for (let k = i + 1; k < at; k++) heard[k] = heard[k] ?? 0;
    heard[i] = Math.max(heard[i] ?? 0, p.percent ?? 100); // no length known: it did play
    at = i;
    sure = p.missed === false;
  }
  return heard.slice(0, -1);
}

const playingTitle = (zoneId) => {
  const np = (state.zones.get(zoneId) || {}).now_playing;
  return np ? norm(((np.three_line || np.two_line || np.one_line) || {}).line1) : "";
};

router.get("/api/queue/earlier", requireCore, wrap(async (req, res) => {
  const zone = zoneOf(req.query.zone_id);
  if (!deep.ready) return res.json({ available: false });
  let r;
  // When a track has only just started, Deep Roon can still be on the one before it.
  for (let attempt = 1; ; attempt++) {
    r = await deep.call("roon_queue", { zone: zone.display_name, earlier: EARLIER.max });
    if (!Array.isArray(r.earlier)) return res.json({ available: false }); // a Deep Roon the addition doesn't fit
    const ours = playingTitle(zone.zone_id), theirs = norm((r.now || {}).title);
    if (!ours || !theirs || sameTitle(ours, theirs) || attempt >= EARLIER.tries) break;
    await new Promise((done) => setTimeout(done, EARLIER.waitMs));
  }
  const heard = heardOf([...r.earlier, r.now || {}].map((t) => t.title), history.playsIn(zone.zone_id));
  res.json({
    available: true,
    total: Math.max(Number(r.earlier_total) || 0, r.earlier.length),
    items: r.earlier.map((t, i) => ({
      title: t.title || "Unknown track", artist: t.artist || "", album: t.album || "", length: t.length || "",
      track_key: t.key || null, image_src: dimg(t.image), heard: heard[i],
    })),
  });
}));

module.exports = { router, heardOf, EARLIER };
