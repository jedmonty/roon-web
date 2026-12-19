"use strict";
// What the zones panel does beyond play and volume: moving the music to another
// zone and grouping zones so they play in sync (both through Roon's own API),
// and the sleep timer (through Deep Roon; the official API has none).

const express = require("express");
const deep = require("../deeproon");
const { state } = require("../lib/context");
const { requireCore, wrap, HttpError, NO_DEEP, zoneOf, outputOf } = require("../lib/http");
const { cb2p } = require("../lib/browse");
const { parseRoonTime } = require("../lib/text");

const router = express.Router();

// What plays in one zone, with its queue and position, to another. Roon replaces what's queued there.
router.post("/api/transport/transfer", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const from = zoneOf(b.from), to = zoneOf(b.to);
  if (from === to) throw new HttpError(400, "The music is already in that zone");
  await cb2p((cb) => state.transport.transfer_zone(from, to, cb));
  res.json({ ok: true });
}));

// The outputs that should play with this zone, its own first one (whose music carries on)
// always among them: the others join, and those left out leave. Just its own ungroups it.
router.post("/api/transport/group", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const own = zoneOf(b.zone_id).outputs || [];
  const main = own[0];
  if (!main || !Array.isArray(b.output_ids)) throw new HttpError(400, "Give the outputs to group");
  const others = [...new Set(b.output_ids.map(String))].filter((id) => id !== main.output_id).map(outputOf);
  const isOwn = (o) => own.some((x) => x.output_id === o.output_id);
  const can = new Set(main.can_group_with_output_ids || []);
  const odd = others.find((o) => !isOwn(o) && !can.has(o.output_id));
  if (odd) throw new HttpError(400, `${odd.display_name} can’t be grouped with ${main.display_name}: Roon groups only devices of the same kind`);
  const leaving = own.filter((o) => o !== main && !others.some((x) => x.output_id === o.output_id));
  if (leaving.length) await cb2p((cb) => state.transport.ungroup_outputs(leaving, cb));
  if (others.some((o) => !isOwn(o))) await cb2p((cb) => state.transport.group_outputs([main, ...others], cb));
  res.json({ ok: true });
}));

const NO_SLEEP = "The sleep timer needs Deep Roon, which isn’t running";
const sleepReady = () => deep.ready && deep.has("roon_sleep");

// Which zones have a timer running, and when each stops (read when the panel opens).
router.get("/api/sleep", requireCore, wrap(async (req, res) => {
  if (!sleepReady()) return res.json({ available: false, reason: NO_SLEEP, zones: {} });
  const r = await deep.call("roon_now_playing", {});
  const byName = new Map([...state.zones.values()].map((z) => [z.display_name, z.zone_id]));
  const zones = {};
  for (const row of r.zones || []) {
    const id = byName.get(row.zone), until = row.sleep_timer && parseRoonTime(row.sleep_timer.until);
    if (id && until) zones[id] = { until };
  }
  res.json({ available: true, zones });
}));

// Stop the music in so many minutes; 0 turns the timer off.
const SLEEP_MAX = 600;
router.post("/api/transport/sleep", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const zone = zoneOf(b.zone_id);
  const minutes = b.minutes;
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > SLEEP_MAX) throw new HttpError(400, `“minutes” must be a whole number from 0 (off) to ${SLEEP_MAX}`);
  if (!sleepReady()) throw new HttpError(503, NO_SLEEP, NO_DEEP);
  await deep.call("roon_sleep", { zone: zone.display_name, ...(minutes ? { minutes } : { off: true }) });
  res.json({ ok: true, until: minutes ? Date.now() + minutes * 60000 : null });
}));

module.exports = { router };
