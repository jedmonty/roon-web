"use strict";
/* Composers' plays, for the Composers page's listening mosaic.
   Roon's play history names who performed a track, not who composed it, so a composer's plays come
   from the tracks Roon credits them with: for each classical composer, Deep Roon's tracks with them as
   composer, most played first, read until the first one never played (one read of 100 is usually all).
   Those tracks' keys are kept, and their plays added up from the play counts (track-extras.js) when
   asked, so more plays of them count at once. The keys are read again after each full count of the
   plays (every 6 hours): a composer's first plays of a piece not played before count from then. */

const deep = require("../deeproon");
const { playStats } = require("./track-extras");
const { same } = require("../lib/text");

const COMPOSERS = { most: 20000, blocks: 50 }; // composers read at most; blocks of 100 tracks per composer at most
// keys: lower-case name -> Set of the keys of their played tracks. at: the full count (playStats.built)
// they're for. error: why they couldn't be read, until they are.
const composerTracks = { keys: new Map(), at: 0, busy: null, error: null };
const low = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();

async function classicalComposers() {
  const names = [];
  for (let offset = 0; offset < COMPOSERS.most; offset += 100) {
    const r = await deep.callLow("roon_artists", { classical: true, composers: true, sort: "name", limit: 100, offset });
    const rows = r.rows || [];
    names.push(...rows.map((x) => x.name).filter(Boolean));
    if (!rows.length || offset + rows.length >= (Number(r.total) || 0)) break;
  }
  return names;
}
// The keys of the tracks Roon credits `name` with as composer that have been played
async function playedKeys(name) {
  const keys = new Set();
  for (let b = 0; b < COMPOSERS.blocks; b++) {
    let r;
    try { r = await deep.callLow("roon_tracks", { composer: name, sort: "most_played", limit: 100, offset: b * 100 }); } catch { break; } // (none by that name)
    if (r.matched && r.matched.composer && !same(r.matched.composer, name)) break; // another composer of a like name
    const rows = r.rows || [];
    let done = rows.length < 100;
    for (const t of rows) {
      const s = playStats.byKey.get(String(t.key));
      if (!s || !(s.plays > 0)) { done = true; break; }
      keys.add(String(t.key));
    }
    if (done) break;
  }
  return keys;
}
// Read them (again) once the plays have been counted afresh; one read at a time
function readComposers() {
  if (composerTracks.busy || !deep.ready || !playStats.built || composerTracks.at === playStats.built) return composerTracks.busy;
  const at = playStats.built, t0 = Date.now();
  composerTracks.busy = (async () => {
    const keys = new Map();
    for (const name of await classicalComposers()) keys.set(low(name), await playedKeys(name));
    Object.assign(composerTracks, { keys, at, error: null });
    console.log(`[composers] ${keys.size} composers' played tracks in ${Math.round((Date.now() - t0) / 1000)} s`);
  })().catch((e) => {
    composerTracks.error = e.message;
    console.warn(`[composers] ${e.message}`);
  }).finally(() => { composerTracks.busy = null; });
  return composerTracks.busy;
}
// { plays, last_played } of a composer by name (0 plays once read, blank before)
function composerPlays(name) {
  const keys = composerTracks.keys.get(low(name));
  if (!composerTracks.at) return { plays: null, last_played: null };
  let plays = 0, last = 0;
  for (const k of keys || []) {
    const s = playStats.byKey.get(k);
    if (s) { plays += s.plays; last = Math.max(last, s.last || 0); }
  }
  return { plays, last_played: last || null };
}
// As countState (track-extras.js), for the composers: counted once their tracks have been read
function composerCountState() {
  if (composerTracks.at) return { counted: true };
  readComposers();
  const error = composerTracks.error || (!playStats.built && playStats.error) || null;
  return { counted: false, counting: !error, ...(error ? { count_error: error } : {}) };
}

module.exports = { composerTracks, composerPlays, composerCountState, readComposers, COMPOSERS };
