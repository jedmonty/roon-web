"use strict";
// The connector's data files: kept in memory, and written a little after something changes.
// Every write is whole (to a temporary file, then swapped in), so a crash halfway never
// leaves half a file. Writes of one file never overlap, and a change during one is written
// by the next. At most one write per `delay`, however often things change: changes that
// keep coming can't put it off.

const fs = require("fs");
const path = require("path");

async function writeWhole(file, text) {
  const tmp = `${file}.tmp`;
  await fs.promises.writeFile(tmp, text);
  await fs.promises.rename(tmp, file);
}

const savers = new Set();

// text(): the file's contents as they should be now. delay: ms, or a function giving it.
function fileSaver(file, text, delay) {
  let changed = false, timer = null, writing = false, current = 0;
  const wait = () => (typeof delay === "function" ? delay() : delay);
  const failed = (e) => console.warn(`Could not save ${path.basename(file)}: ${e.message}`);
  async function write() {
    timer = null;
    changed = false;
    writing = true;
    const mine = ++current, tmp = `${file}.tmp`;
    let error = null;
    try {
      await fs.promises.writeFile(tmp, text());
      if (mine === current) await fs.promises.rename(tmp, file); // (else flush() has written something newer)
    } catch (e) { error = e; failed(e); }
    writing = false;
    if (changed) start();
    else if (error && mine === current) changed = true; // with the next change, or at exit
  }
  function start() {
    timer = setTimeout(write, wait());
    if (timer.unref) timer.unref(); // never keeps the process alive: flush() covers exit
  }
  const saver = {
    save() {
      changed = true;
      if (!timer && !writing) start();
    },
    // Write now (the connector is stopping) what isn't in the file yet.
    flush() {
      if (!changed && !writing) return;
      clearTimeout(timer);
      timer = null;
      changed = false;
      current++;
      const tmp = `${file}.last.tmp`; // a write under way has the other one
      try { fs.writeFileSync(tmp, text()); fs.renameSync(tmp, file); } catch (e) { failed(e); }
    },
  };
  savers.add(saver);
  return saver;
}
const flushAll = () => { for (const s of savers) s.flush(); };

// A JSON file of things by name. `data` is always the same object, and one without
// JavaScript's own names in it: an artist called "Constructor" is just another artist.
function jsonStore(file, { delay = 2000, pretty = false } = {}) {
  const data = Object.create(null);
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    if (saved && typeof saved === "object" && !Array.isArray(saved)) Object.assign(data, saved);
  } catch { /* first run, or a damaged file: start afresh */ }
  return {
    data,
    ...fileSaver(file, () => JSON.stringify(data, null, pretty ? 2 : 0), delay),
    // For entries with the time they were looked up (`at`): only the newest n stay.
    keepNewest(n) {
      const names = Object.keys(data);
      if (names.length <= n) return;
      for (const k of names.sort((a, b) => (data[a].at || 0) - (data[b].at || 0)).slice(0, names.length - n)) delete data[k];
    },
  };
}

module.exports = { jsonStore, fileSaver, writeWhole, flushAll };
