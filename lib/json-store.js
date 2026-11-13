"use strict";
// A JSON file kept in memory: read once at start-up, written a little after
// each change (several changes make one write), atomically (.tmp + rename) so
// a crash mid-write never leaves half a file. `data` is always the same object.

const fs = require("fs");

const stores = new Set();

function jsonStore(file, { delay = 2000, pretty = false } = {}) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* first run */ }
  let timer = null;
  const text = () => JSON.stringify(data, null, pretty ? 2 : 0);
  const store = {
    data,
    save() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const tmp = `${file}.tmp`;
        fs.writeFile(tmp, text(), (e) => { if (!e) fs.rename(tmp, file, () => {}); });
      }, delay);
      if (timer.unref) timer.unref(); // never keeps the process alive; flush() covers exit
    },
    // Write now (on exit) if a save is waiting.
    flush() {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      try { fs.writeFileSync(`${file}.tmp`, text()); fs.renameSync(`${file}.tmp`, file); } catch { /* folder gone */ }
    },
  };
  stores.add(store);
  return store;
}
const flushAll = () => { for (const s of stores) s.flush(); };

module.exports = { jsonStore, flushAll };
