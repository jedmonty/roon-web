"use strict";
// Undo for what replaces a zone's queue: Play Now and the like, and Clear.
// Roon can't undo these, so the queue is read from Deep Roon just before; Undo
// plays those tracks again, from the same place in the first one. The last
// replaced queue of each zone is kept, for a couple of minutes.

const express = require("express");
const { randomUUID } = require("crypto");
const deep = require("../deeproon");
const { state } = require("../lib/context");
const { requireCore, wrap, HttpError, NO_DEEP, zoneOf } = require("../lib/http");
const { cb2p } = require("../lib/browse");
const { norm } = require("../lib/text");
const { sameTitle, DEEP_MAX } = require("./queue");

const router = express.Router();
const NEEDS = ["roon_queue", "roon_queue_clear", "roon_play_tracks"];
const AT_ONCE = 60; // keys per roon_play_tracks call (its most)
// The longest to hold Play Now up for reading the queue, how long an Undo stays
// good, and how long to wait for the first track to start. The tests shorten them.
const UNDO = { readMs: 2000, keepMs: 2 * 60000, startMs: 6000, pollMs: 100 };

const kept = new Map();      // zone_id -> the queue that was replaced last
const restoring = new Map(); // zone_id -> the Undo under way (gone when something else is played)

// Which of Roon's actions replace the queue: "Play Now", "Shuffle", "Start
// Radio" … but not "Add Next" or "Queue". No name given means Play Now.
const replaces = (action) => action === undefined || action === null || /^(play(?! next)|shuffle|start radio)/i.test(action);

const isPlaying = (zone, title) => {
  const np = zone.now_playing;
  return !!np && sameTitle(norm(((np.three_line || np.two_line || np.one_line) || {}).line1), norm(title));
};

// The zone's queue as it is now, or null when there's nothing to bring back
// (no tracks waiting, or Deep Roon can't say in time: playing comes first).
async function readQueue(zone) {
  if (!deep.ready || !NEEDS.every((t) => deep.has(t)) || zone.queue_items_remaining === 0) return null;
  let timer;
  const r = await Promise.race([
    deep.call("roon_queue", { zone: zone.display_name, limit: DEEP_MAX }).catch(() => null),
    new Promise((resolve) => { timer = setTimeout(resolve, UNDO.readMs, null); }),
  ]);
  clearTimeout(timer);
  const rows = (r && r.rows) || [];
  if (rows.length < 2) return null;
  const now = state.zones.get(zone.zone_id) || zone;
  return {
    rows,
    total: Math.max(Number(r.left) || 0, rows.length),
    seconds: isPlaying(now, rows[0].title) ? now.now_playing.seek_position || 0 : 0,
    paused: now.state !== "playing" && now.state !== "loading",
  };
}

/**
 * Run something that replaces a zone's queue, and keep the queue it replaces.
 * The answer gets `undo`: what POST /api/queue/undo needs, or null when there
 * is nothing to bring back. `clear`: the playing track stays, only the rest goes.
 */
async function undoable(zone_id, run, { clear = false } = {}) {
  const zone = state.zones.get(zone_id);
  if (!zone) return run();
  restoring.delete(zone_id); // an Undo still adding tracks stops there
  const was = await readQueue(zone);
  const r = await run();
  if (!r || r.is_error) return r;
  kept.delete(zone_id);
  if (!was) return { ...r, undo: null };
  // Live radio has no key, so it can't be played again this way
  const keys = was.rows.slice(clear ? 1 : 0).map((x) => x.key);
  const tracks = keys.filter((k) => /^[1-9]\d*$/.test(k));
  if (!tracks.length) return { ...r, undo: null };
  const id = randomUUID();
  kept.set(zone_id, {
    id, until: Date.now() + UNDO.keepMs, clear, tracks, total: was.total - (clear ? 1 : 0), paused: was.paused,
    first: tracks[0] === keys[0] ? { title: was.rows[0].title, seconds: was.seconds } : null,
  });
  return { ...r, undo: { zone_id, id } };
}

// Play these tracks; answers how many. Deep Roon refuses a whole list when Roon
// no longer knows one of them, and names those: the others are played without.
async function play(zone, keys, mode) {
  const ask = (list) => deep.call("roon_play_tracks", { keys: list, zone: zone.display_name, mode });
  try { await ask(keys); return keys.length; } catch (e) {
    const m = /doesn't know .*\(keys ([\d, ]+)\)/.exec(e.message);
    const gone = new Set(m ? m[1].split(/,\s*/) : []);
    const known = keys.filter((k) => !gone.has(k));
    if (known.length === keys.length) throw e;
    if (known.length) await ask(known);
    return known.length;
  }
}

// Once the first track has started: back to where it was, and paused if it was.
async function backToPlace(zone_id, was, first) {
  const zone = () => state.zones.get(zone_id);
  const end = Date.now() + UNDO.startMs;
  let started = false;
  while (zone() && !started && Date.now() < end) {
    started = zone().state === "playing" && (!first || isPlaying(zone(), first.title));
    if (!started) await new Promise((r) => setTimeout(r, UNDO.pollMs));
  }
  if (!zone()) return;
  if (started && first && first.seconds > 0) await cb2p((cb) => state.transport.seek(zone(), "absolute", Math.round(first.seconds), cb)).catch(() => {});
  if (was.paused) await cb2p((cb) => state.transport.control(zone(), "pause", cb)).catch(() => {});
}

async function restore(zone, was) {
  const mine = {};
  restoring.set(zone.zone_id, mine);
  const stopped = () => restoring.get(zone.zone_id) !== mine;
  // What the new music queued goes first, so none of it is left between the old tracks
  if (!was.clear) await deep.call("roon_queue_clear", { zone: zone.display_name });
  let done = 0;
  // The first track alone, so it's back in its place before the rest is added
  for (let i = 0, n = was.clear ? AT_ONCE : 1; i < was.tracks.length && !stopped(); i += n, n = AT_ONCE) {
    const starts = !was.clear && !done;
    try { done += await play(zone, was.tracks.slice(i, i + n), starts ? "now" : "queue"); } catch (e) {
      if (!done) throw e;
      break; // part of it is back: the answer says how much
    }
    if (starts && done && !stopped()) await backToPlace(zone.zone_id, was, i === 0 ? was.first : null);
  }
  if (stopped()) return { ok: true, stopped: true };
  restoring.delete(zone.zone_id);
  if (!done) throw new HttpError(404, "Roon doesn’t have those tracks any more");
  return { ok: true, restored: done, total: was.total };
}

router.post("/api/queue/undo", requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const zone = zoneOf(b.zone_id);
  const was = kept.get(zone.zone_id);
  if (!was || was.id !== b.id || Date.now() > was.until) throw new HttpError(409, "That can’t be undone any more");
  if (!deep.ready) throw new HttpError(503, "Undo needs Deep Roon, which isn’t running", NO_DEEP);
  kept.delete(zone.zone_id);
  try { res.json(await restore(zone, was)); } catch (e) {
    // Nothing came back: it can be tried again
    if (!(e instanceof HttpError) && !kept.has(zone.zone_id)) kept.set(zone.zone_id, was);
    throw e;
  }
}));

module.exports = { router, undoable, replaces, UNDO };
