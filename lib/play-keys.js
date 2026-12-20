"use strict";
// Plays a running order of tracks by their Deep Roon keys, however long:
// roon_play_tracks takes 60 at a time, so a longer one goes in batches.

const deep = require("../deeproon");

const AT_ONCE = 60;    // keys per roon_play_tracks call (its most)
const PLAY_MAX = 1000; // the most one click plays or queues

// How: now, next or queue (anything else is now).
const modeOf = (asked) => (["next", "queue"].includes(asked) ? asked : "now");

// Play them in one of those ways. The first batch plays and the rest are queued after it;
// for "next" the last batch goes first, as each is put straight after the playing track.
async function playKeys(keys, zoneName, mode) {
  const batches = [];
  for (let i = 0; i < Math.min(keys.length, PLAY_MAX); i += AT_ONCE) batches.push(keys.slice(i, Math.min(i + AT_ONCE, PLAY_MAX)));
  if (mode === "next") batches.reverse();
  let first = null;
  for (const b of batches) {
    const r = await deep.call("roon_play_tracks", { keys: b, zone: zoneName, mode: first && mode === "now" ? "queue" : mode });
    first = first || r || {};
  }
  return first;
}

module.exports = { playKeys, modeOf, PLAY_MAX, AT_ONCE };
