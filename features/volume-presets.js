"use strict";
// DSP presets by volume: loads the preset that belongs to a zone's volume, as set up on the Settings page
// (for equal loudness, say: more bass the softer it plays. LOUDNESS.md). Off until someone turns it on.
// Roon pauses for a moment when it loads a preset, so it's done as seldom as possible: once the volume has
// been still for a while, and only when it has come to another step.
// It leaves the DSP alone while something else is chosen there: DSP off, a preset that isn't on any step, or
// changes not saved in the preset. A preset of another step picked by hand stays until the volume comes to another step.

const express = require("express");
const deep = require("../deeproon");
const { state } = require("../lib/context");
const { requireCore, wrap, HttpError, needDeep, zoneOf } = require("../lib/http");
const { MOST, ladderOf, keepLadder, onlyOutput, stepAt } = require("../lib/volume-ladders");
const { readDsp, refreshDsp, changeDsp } = require("./transport");

const router = express.Router();

const WAIT = { still: 1500, again: 15000, tries: 3 }; // ms the volume is still first; ms until trying again, and how often
const watched = new Map(); // zone_id -> { volume, step (its `from`), timer, busy, tries, note }

function whyNot(z) {
  const out = onlyOutput(z);
  if (!out) return "This zone is a group. Presets can follow the volume of one device only.";
  if (!out.volume) return "This zone’s volume is fixed, so there’s nothing for the presets to follow.";
  if (typeof out.volume.value !== "number") return "This device doesn’t say how loud it is, only louder and softer.";
  return null;
}
const volumeOf = (z) => onlyOutput(z).volume.value;

function forgetZone(id) {
  const w = watched.get(id);
  if (w) clearTimeout(w.timer);
  watched.delete(id);
}
function look(id, w, ms) {
  clearTimeout(w.timer);
  w.timer = setTimeout(() => { w.timer = null; settle(id, w); }, ms);
  if (w.timer.unref) w.timer.unref();
}
// With every change of a zone, whatever changed
function observeZone(z) {
  const ladder = ladderOf(z);
  if (!ladder || !ladder.on || whyNot(z)) return forgetZone(z.zone_id);
  let w = watched.get(z.zone_id);
  if (!w) watched.set(z.zone_id, w = { tries: 0 });
  const volume = volumeOf(z), moved = volume !== w.volume, step = stepAt(ladder.steps, volume);
  w.volume = volume;
  if (w.busy) return; // (it looks again when it's done)
  if (!step || step.from === w.step) { clearTimeout(w.timer); w.timer = null; return; }
  if (moved || !w.timer) look(z.zone_id, w, WAIT.still);
}

// Why the DSP is left as it is, or null. asked: someone has just saved the steps, so what's loaded may go
function leftAlone(dsp, ladder, asked) {
  if (!dsp.available) return dsp.reason;
  if (dsp.modified) return `“${dsp.preset}” has changes in Roon that aren’t saved. Save it there, and the presets follow the volume again.`;
  if (asked) return null;
  if (!dsp.on) return "DSP is off for this zone, so it’s left alone.";
  if (!ladder.steps.some((s) => s.preset === dsp.preset)) return `${dsp.preset ? `“${dsp.preset}” is loaded, which isn’t` : "No preset is loaded that’s"} on any step, so it’s left alone.`;
  return null;
}
async function settle(id, w, asked = false) {
  const z = state.zones.get(id), ladder = ladderOf(z);
  if (watched.get(id) !== w || w.busy || !ladder || !ladder.on || whyNot(z)) return;
  const step = stepAt(ladder.steps, volumeOf(z));
  if (!step) return;
  w.busy = true;
  let again = 0;
  try {
    if (!deep.ready || !deep.has("roon_dsp_set")) { w.note = "Waiting for Deep Roon."; again = WAIT.again; }
    else {
      const dsp = await readDsp(z, true);
      if (watched.get(id) !== w) return; // (the steps were changed meanwhile)
      w.note = leftAlone(dsp, ladder, asked);
      if (!w.note) {
        if (dsp.preset !== step.preset || (asked && !dsp.on)) {
          const r = await changeDsp(z, { preset: step.preset });
          if (!r.changed) throw new Error(r.note || "Roon didn’t load the preset");
          console.log(`DSP preset by volume: ${z.display_name} at ${volumeOf(z)}: ${step.preset}`);
        }
        w.step = step.from;
      } else w.step = undefined; // (looked at again with the zone's next change)
      w.tries = 0;
    }
  } catch (e) {
    w.note = e.message;
    if (++w.tries < WAIT.tries) again = WAIT.again;
    else { w.tries = 0; w.step = step.from; } // not again until the volume comes to another step
    console.warn(`DSP preset by volume: ${z.display_name}: ${e.message}`);
  } finally { w.busy = false; }
  if (watched.get(id) !== w) return;
  if (again) return look(id, w, again);
  // It may have moved on while Roon was busy
  const now = state.zones.get(id), at = now && ladderOf(now) && !whyNot(now) && stepAt(ladder.steps, volumeOf(now));
  if (at && at.from !== step.from) look(id, w, WAIT.still);
}

function answer(z, dsp) {
  const why = whyNot(z) || (dsp.available ? null : dsp.reason), ladder = ladderOf(z) || { on: false, steps: [] };
  if (why) return { zone_id: z.zone_id, available: false, reason: why, on: ladder.on };
  const { type, min, max, step, value } = onlyOutput(z).volume, w = watched.get(z.zone_id);
  return { zone_id: z.zone_id, available: true, volume: { type, min, max, step, value }, presets: dsp.presets, on: ladder.on, steps: ladder.steps, most: MOST, note: (w && w.note) || null };
}
const needDsp = () => needDeep("DSP presets need", deep.ready && deep.has("roon_dsp_set"));

router.get("/api/volume-presets", requireCore, wrap(async (req, res) => {
  const z = zoneOf(req.query.zone_id);
  if (whyNot(z)) return res.json(answer(z, {}));
  needDsp();
  res.json(answer(z, await readDsp(z)));
}));

function stepsIn(list) {
  if (!Array.isArray(list) || list.length > MOST) throw new HttpError(400, `Give up to ${MOST} steps`);
  const steps = list.map((s) => {
    const { from, preset } = s || {};
    if (typeof from !== "number" || !Number.isFinite(from)) throw new HttpError(400, "Give each step a volume");
    if (typeof preset !== "string" || preset.length > 200) throw new HttpError(400, "Give each step a preset, or an empty one");
    return { from, preset };
  }).sort((a, b) => b.from - a.from);
  if (new Set(steps.map((s) => s.from)).size < steps.length) throw new HttpError(400, "Two steps have the same volume");
  return steps;
}
router.post("/api/volume-presets", requireCore, wrap(async (req, res) => {
  const b = req.body || {}, z = zoneOf(b.zone_id);
  if (typeof b.on !== "boolean") throw new HttpError(400, "“on” must be true or false");
  const steps = stepsIn(b.steps), why = whyNot(z);
  if (why) throw new HttpError(409, why);
  if (b.on && steps.filter((s) => s.preset).length < 2) throw new HttpError(400, "Pick a preset for at least two steps");
  needDsp();
  keepLadder(z, { on: b.on, steps });
  forgetZone(z.zone_id);
  if (b.on) {
    const w = { tries: 0, volume: volumeOf(z) };
    watched.set(z.zone_id, w);
    await settle(z.zone_id, w, true);
  }
  res.json(answer(z, await refreshDsp(z))); // (every tab hears whether they follow the volume)
}));

module.exports = { router, observeZone, forgetZone, WAIT };
