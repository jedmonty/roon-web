"use strict";
// Who influenced whom, and who is in which band, as Roon's artist pages say it, for the music map
// (features/music-map.js; the members' places: map-members.js). Deep Roon gives it
// for one artist at a time, so it's read in the background, one after another with a pause between, for the artists
// with albums here; the ones with the most albums first. What's read is kept in DATA_DIR/influences.json, and read
// again after some months. Nothing changes in Roon.

const fs = require("fs");
const path = require("path");
const deep = require("../deeproon");
const { DATA_DIR } = require("./context");
const { fileSaver } = require("./json-store");
const { norm } = require("./text");
const { wait } = require("./timing");

const SAVED = path.join(DATA_DIR, "influences.json");
const FORM = 1; // of the file
const KEEP_MS = 120 * 86400000;
const UNKNOWN_MS = 7 * 86400000; // …and an artist Roon said it doesn't know: it says that too when it was slow
const RETRY_MS = 10 * 60000; // after it had to stop, no sooner than this
const state = { artists: new Map(), version: 0, loading: null, reading: null, done: 0, total: 0, failedAt: 0, pause: 300, made: null };

const saver = fileSaver(SAVED, () => JSON.stringify({ form: FORM, artists: Object.fromEntries(state.artists) }), 20000);
// The ones kept from before, read once
const load = () => state.loading || (state.loading = (async () => {
  try {
    const { form, artists } = JSON.parse(await fs.promises.readFile(SAVED, "utf8"));
    if (form === FORM) for (const [k, x] of Object.entries(artists)) state.artists.set(k, x);
    state.version++;
  } catch { /* none yet */ }
})());

const people = (list) => (list || []).filter((p) => p.name).map((p) => [String(p.key || ""), p.name]);
const pictured = (list) => (list || []).filter((p) => p.name).map((p) => [String(p.key || ""), p.name, p.image || ""]);
const NONE = { by: [], to: [], m: [], of: [] };
// Read those of `artists` (the map's) that aren't here yet, unless it's being done. busy(): what to wait for meanwhile, if anything.
function read(artists, busy = () => null) {
  if (state.reading || !deep.ready || Date.now() - state.failedAt < RETRY_MS) return;
  const all = artists.filter((a) => a.albums), old = Date.now() - KEEP_MS;
  const known = (x) => x && x.at > old && x.m; // (not those from before members were read)
  const todo = all.filter((a) => !known(state.artists.get(a.key))).sort((a, b) => b.albums - a.albums);
  if (!todo.length) return;
  Object.assign(state, { done: all.length - todo.length, total: all.length });
  state.reading = (async () => {
    let failed = 0, inRow = 0;
    for (const a of todo) {
      await busy();
      try {
        const r = await deep.callLow("roon_bio", { key: a.key, influences: true, max_chars: 200 });
        // Without Roon Web's additions the answer is a biography, with only some of them: not to be kept as all there is
        if (r.texts || ![r.influenced_by, r.influenced, r.members, r.member_of].every(Array.isArray)) {
          throw Object.assign(new Error("Deep Roon didn’t give them. Roon Web’s additions may not fit this version of it"), { unfit: true });
        }
        state.artists.set(a.key, { at: Date.now(), by: people(r.influenced_by), to: people(r.influenced), m: pictured(r.members), of: people(r.member_of) });
        inRow = 0;
      } catch (e) {
        if (/no artist with key|key is a number/i.test(e.message)) state.artists.set(a.key, { at: old + UNKNOWN_MS, ...NONE });
        else {
          failed++;
          if (e.unfit || ++inRow >= 5 || !deep.ready) throw e;
          continue; // asked again another time
        }
      }
      state.done++;
      state.version++;
      saver.save();
      await wait(state.pause);
    }
    if (failed) state.failedAt = Date.now();
    console.log(`[map] influences and members of ${state.done} artists read${failed ? `, ${failed} to try again` : ""}`);
  })().catch((e) => {
    state.failedAt = Date.now();
    console.warn(`[map] influences: ${e.message}`);
  }).finally(() => { state.reading = null; });
}

// Finds [key, name] among a map's artists: by the key, else by a name only one of them has; -1 for none. Another key
// with the same name is somebody else, unless Roon turns out to use other keys here than for the library: when more
// of `everyone` (all that will be looked for) are found by name only than by key.
function finder(artists, everyone) {
  const byKey = new Map(), byName = new Map();
  artists.forEach((a, i) => {
    byKey.set(a.key, i);
    const n = norm(a.name);
    byName.set(n, byName.has(n) ? -1 : i); // (two of the same name: neither)
  });
  const named = (name) => byName.get(norm(name)) ?? -1;
  let same = 0, other = 0;
  for (const [key, name] of new Map(everyone.map((p) => [p[0], p[1]]))) if (key) { if (byKey.has(key)) same++; else if (named(name) >= 0) other++; }
  return ([key, name]) => byKey.get(key) ?? (key && same >= other ? -1 : named(name));
}

// For a map's artists: links, [who, whom they influenced] by their places in it, each once; and `outside`: place ->
// how many more influenced them, and how many more they did, that aren't on the map
function influences(artists) {
  if (state.made && state.made.artists === artists && state.made.version === state.version) return state.made;
  const place = finder(artists, artists.flatMap((a) => { const x = state.artists.get(a.key); return x ? [...x.by, ...x.to] : []; }));
  const seen = new Set(), links = [], outside = {};
  const add = (a, b) => { const k = `${a} ${b}`; if (a !== b && !seen.has(k)) { seen.add(k); links.push([a, b]); } };
  let read = 0, some = 0;
  artists.forEach((a, i) => {
    const x = state.artists.get(a.key);
    if (!x) return;
    read++;
    if (x.by.length || x.to.length) some++;
    const by = x.by.map(place), to = x.to.map(place), not = (list) => list.filter((n) => n < 0).length;
    for (const n of by) if (n >= 0) add(n, i);
    for (const n of to) if (n >= 0) add(i, n);
    if (not(by) || not(to)) outside[i] = [not(by), not(to)];
  });
  return state.made = { artists, version: state.version, links, outside, read, some };
}

module.exports = { load, read, influences, finder, state };
