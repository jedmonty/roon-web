"use strict";
// Which DSP preset belongs to which volume, for each zone that has it: { on, steps: [{ from, preset }] },
// the loudest step first, in settings.json by output (a zone's own id changes when it's grouped).

const store = require("./shared-settings");

const MOST = 8; // steps
const ladders = () => store.data.volume_presets || {};
// The device of a zone that has one only: a group's have a volume each, and Roon loads a preset on the first.
const onlyOutput = (z) => (z && (z.outputs || []).length === 1 ? z.outputs[0] : null);
function ladderOf(z) {
  const out = onlyOutput(z);
  return (out && Object.hasOwn(ladders(), out.output_id) && ladders()[out.output_id]) || null;
}
function keepLadder(z, ladder) {
  const all = { ...ladders() }, id = onlyOutput(z).output_id;
  if (ladder.steps.length) all[id] = ladder; else delete all[id];
  store.data.volume_presets = all;
  store.save();
}
// The step a volume is on: the highest it reaches, and below them all the lowest
function stepAt(steps, volume) {
  const used = steps.filter((s) => s.preset);
  return used.find((s) => volume >= s.from) || used[used.length - 1] || null;
}

module.exports = { MOST, ladderOf, keepLadder, onlyOutput, stepAt };
