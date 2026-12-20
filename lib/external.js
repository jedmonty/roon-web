"use strict";
// The one way out to the internet. Everything Roon Web asks of a service
// outside your network (artist photos, pictures of albums, lyrics, the check
// for a newer Deep Roon) goes through outside(), so turning external sources
// off stops all of it at once, also what's under way. Roon's own Core is on
// your network and isn't affected. (features/external.js keeps the setting.)

class ExternalOff extends Error {
  constructor() { super("External sources are turned off"); this.externalOff = true; }
}

let on = true;
let changes = 0; // how often it changed: an answer begun before a change isn't kept or shown
let stop = new AbortController();

function set(value) {
  if (value === on) return false;
  on = value;
  changes++;
  if (on) stop = new AbortController(); else stop.abort(new ExternalOff());
  return true;
}

// fetch(), for addresses outside your network
async function outside(url, opts = {}) {
  if (!on) throw new ExternalOff();
  return fetch(url, { ...opts, signal: opts.signal ? AbortSignal.any([opts.signal, stop.signal]) : stop.signal });
}

module.exports = { outside, set, isOn: () => on, changes: () => changes, ExternalOff };
