"use strict";
// When cached answers go stale. The caches (deeproon.cache, see deeproon.js
// cached()) all have a time limit as a backstop, but what is known to have
// changed is forgotten at once, by name, from here, so no caller needs to know
// which cache keys an event touches:
// - libraryChanged: a heart was written, or a page asked to read the lists
//   afresh (the heart filter doubling as a refresh). Forgets every list read
//   from the library: the sortable Albums / Artists / Tracks lists and the
//   classical-composer names behind the Composers page (keys "lib:…").
// - historyChanged: Roon logged a new play. Forgets the history pages and
//   Home's recently-played / added shelves and time listened.
// (The Folders tree is not here: it is kept until its own Refresh button.)

const deep = require("../deeproon");

const libraryChanged = () => deep.invalidate("lib:");
const historyChanged = () => { deep.invalidate("hist:"); deep.invalidate("shelves"); deep.invalidate("listening"); };

module.exports = { libraryChanged, historyChanged };
