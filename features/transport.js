"use strict";
// Controlling zones: play/pause/seek, volume and mute, shuffle/repeat, the
// queue (play from a queue item, clear it), and MUSE DSP presets.

const express = require("express");
const deep = require("../deeproon");
const { state, broadcast } = require("../lib/context");
const { requireCore, wrap, HttpError, needDeep, zoneOf, outputOf } = require("../lib/http");
const { cb2p } = require("../lib/browse");
const { undoable } = require("./undo");
const { ladderOf } = require("../lib/volume-ladders");

const router = express.Router();

function transportCall(handler) {
  return [requireCore, wrap(async (req, res) => {
    await handler(req.body || {});
    res.json({ ok: true });
  })];
}

router.post("/api/transport/control", ...transportCall((b) =>
  cb2p((cb) => state.transport.control(zoneOf(b.zone_id), b.control, cb))));
// A number from the request, or a 400: a missing or non-numeric value would
// otherwise reach Roon as NaN.
function numberIn(b, field) {
  const v = b[field];
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new HttpError(400, `“${field}” must be a number`);
  return n;
}
const VOLUME_HOW = new Set(["absolute", "relative", "relative_step"]);

router.post("/api/transport/seek", ...transportCall((b) => {
  const zone = zoneOf(b.zone_id);
  const seconds = Math.max(0, Math.round(numberIn(b, "seconds")));
  return cb2p((cb) => state.transport.seek(zone, "absolute", seconds, cb));
}));
router.post("/api/transport/volume", ...transportCall((b) => {
  const output = outputOf(b.output_id);
  const how = b.how || "absolute";
  if (!VOLUME_HOW.has(how)) throw new HttpError(400, "“how” must be absolute, relative or relative_step");
  const value = numberIn(b, "value");
  return cb2p((cb) => state.transport.change_volume(output, how, value, cb));
}));
router.post("/api/transport/mute", ...transportCall((b) =>
  cb2p((cb) => state.transport.mute(outputOf(b.output_id), b.how, cb))));
router.post("/api/transport/settings", ...transportCall((b) =>
  cb2p((cb) => state.transport.change_settings(zoneOf(b.zone_id), b.settings || {}, cb))));
router.post("/api/transport/play_from_here", ...transportCall((b) =>
  cb2p((cb) => state.transport.play_from_here(zoneOf(b.zone_id), b.queue_item_id, cb))));

// Clear what's queued after the playing track. The official API has no way to
// do this; deep-roon's roon_queue_clear keeps the current track by default.
router.post("/api/transport/clear_queue", requireCore, wrap(async (req, res) => {
  const z = zoneOf((req.body || {}).zone_id);
  needDeep("Clearing the queue needs");
  const run = async () => ({ ok: true, result: await deep.call("roon_queue_clear", { zone: z.display_name }) });
  res.json(await undoable(z.zone_id, run, { clear: true }));
}));

// MUSE (Roon's DSP) presets for a zone, through deep-roon (the official API
// has no DSP access). A grouped zone reports each output; Roon applies a
// preset to the zone's first output, so that's the one shown and switched.
// Each part (headroom, crossfeed, an EQ …) comes with its single values; Deep
// Roon doesn't give lists, such as an EQ's bands. It switches a part by its
// name, always the first with that name, so a second one can't be switched.
function dspPartView(p, i, all) {
  const { part, on, oid, filter_choices, ...rest } = p;
  const values = Object.entries(rest).filter(([, v]) => ["string", "number", "boolean"].includes(typeof v) && v !== "");
  return {
    part, on: !!on,
    can_switch: !!part && part !== "?" && all.findIndex((x) => x.part === part) === i,
    values: Object.fromEntries(values.map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 120) : v])),
  };
}
function dspView(zone, r) {
  const rows = (r.zones || []).filter((x) => x.zone === zone.display_name);
  const row = rows[0];
  if (!row || row.dsp === "not available") return { zone_id: zone.zone_id, available: false, reason: "This zone's device has no DSP settings in Roon" };
  return {
    zone_id: zone.zone_id, available: true,
    output: row.output || null, grouped: rows.length > 1,
    on: !!row.dsp_on, preset: row.preset || null, modified: !!row.preset_modified,
    presets: Array.isArray(row.presets) ? row.presets : [],
    parts: (row.parts || []).map(dspPartView),
    ...((ladderOf(zone) || {}).on ? { by_volume: true } : {}), // (volume-presets.js)
  };
}
// Every open tab checks its zone's DSP once a minute (changes made in Roon's
// own app aren't announced). One answer per zone is kept for 30 seconds, so
// however many tabs are open, Deep Roon is asked at most twice a minute; when
// the answer changes, every tab is told at once.
const DSP_TTL = 30000;
function readDsp(zone, afresh = false) {
  if (afresh) deep.cache.delete(`dsp:${zone.zone_id}`);
  return deep.cached(`dsp:${zone.zone_id}`, DSP_TTL, async () => dspView(zone, await deep.call("roon_dsp", { zone: zone.display_name })));
}
const dspSent = new Map(); // zone_id -> the last answer (JSON) tabs were given
function shareDsp(view) {
  const s = JSON.stringify(view);
  const before = dspSent.get(view.zone_id);
  dspSent.set(view.zone_id, s);
  if (before !== undefined && before !== s) broadcast({ type: "dsp", zone_id: view.zone_id, dsp: view });
  return view;
}
// what: { preset } or { enabled, part }. Other tabs showing this zone are told straight away
async function changeDsp(zone, what) {
  const done = await deep.call("roon_dsp_set", { zone: zone.display_name, ...what });
  return { ...await refreshDsp(zone), changed: done.ok !== false, note: done.note || null };
}
const refreshDsp = async (zone) => shareDsp(await readDsp(zone, true));
router.get("/api/dsp", requireCore, wrap(async (req, res) => {
  const zone = zoneOf(req.query.zone_id);
  if (!deep.ready) return res.json({ zone_id: zone.zone_id, available: false, reason: "DSP presets need Deep Roon, which isn’t running" });
  if (!deep.has("roon_dsp_set")) return res.json({ zone_id: zone.zone_id, available: false, reason: "Deep Roon is running read-only; restart Roon Web to switch presets" });
  res.json(shareDsp(await readDsp(zone)));
}));
router.post("/api/dsp", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const zone = zoneOf(b.zone_id);
  needDeep("DSP presets need");
  const args = {};
  if (typeof b.preset === "string" && b.preset.trim()) args.preset = b.preset.trim().slice(0, 200);
  else if (typeof b.enabled === "boolean") {
    args.enabled = b.enabled;
    // One part only. A part that can't be read is refused: without it, Deep Roon would switch the whole engine.
    if (b.part !== undefined) {
      if (typeof b.part !== "string" || !b.part.trim()) return res.status(400).json({ error: "Give the part's name" });
      args.part = b.part.trim().slice(0, 100);
    }
  } else return res.status(400).json({ error: "Give a preset name or enabled: true/false" });
  res.json(await changeDsp(zone, args));
}));

module.exports = { router, dspView, readDsp, refreshDsp, changeDsp };
