"use strict";
// Big lists: rows far from the screen are swapped for same-height placeholders
// and back (public/js/windowing.js). jsdom lays nothing out, so a stand-in
// IntersectionObserver reports what is near and how tall each row is.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer, stubDeep } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");

let env;
test.before(async () => { env = await startServer({ zones: [makeZone()], deep: libraryTools({ big: 400 }) }); });
test.after(stopServer);

function fakeObserver(w) {
  const watchers = [];
  w.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; this.targets = new Set(); watchers.push(this); }
    observe(el) { this.targets.add(el); }
    unobserve(el) { this.targets.delete(el); }
    disconnect() { this.targets.clear(); }
  };
  // Report these elements as near (or not), 66 px tall.
  const report = (els, near) => {
    for (const o of watchers) {
      const mine = els.filter((e) => o.targets.has(e));
      if (mine.length) o.cb(mine.map((target) => ({ target, isIntersecting: near, boundingClientRect: { height: 66 } })));
    }
  };
  return { report, targets: () => watchers.flatMap((o) => [...o.targets]) };
}

async function openTracks(c) {
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.run("cur().kind") === "favs" && c.run("cur().items"));
}
// 400 tracks load 100 at a time as the list is scrolled: load them all.
async function loadAll(c) {
  while (c.run("cur().items.length") < 400) {
    const n = c.run("cur().items.length");
    c.run("loadFavourites(cur(), false)");
    await c.until(() => c.run("cur().items.length") > n);
  }
}

test("a long list swaps far-off rows for placeholders and puts them back unchanged", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  const io = fakeObserver(c.window);
  await openTracks(c);
  await loadAll(c);
  assert.equal(c.$$(".ftable .frow").length, 400);
  const rows = c.$$(".ftable .frow");
  const before = rows[250].outerHTML, at = c.$$(".ftable > *").indexOf(rows[250]); // (after the header, and the letter's heading)
  io.report(rows.slice(100), false);
  assert.equal(c.$$(".ftable .frow").length, 100);
  assert.equal(c.$$(".ftable .wph").length, 300);
  assert.equal(c.$(".wph").style.height, "66px");
  assert.equal(c.$(".wph").getAttribute("aria-hidden"), "true");
  // Row 250 comes back near: the same row is drawn again, in the same place
  io.report([c.$$(".ftable .wph")[150]], true);
  assert.equal(c.$$(".ftable > *")[at].outerHTML, before);
  assert.equal(c.$$(".ftable .wph").length, 299);
});

test("a row someone is in (focus) is not swapped out", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  const io = fakeObserver(c.window);
  await openTracks(c);
  await loadAll(c);
  const rows = c.$$(".ftable .frow");
  rows[300].focus();
  io.report(rows.slice(100), false);
  assert.equal(c.$$(".ftable .wph").length, 299);
  assert.equal(c.document.activeElement, rows[300]);
});

test("a short list is left alone", async (t) => {
  stubDeep(env.deep, libraryTools());
  t.after(() => stubDeep(env.deep, libraryTools({ big: 400 })));
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  const io = fakeObserver(c.window);
  await openTracks(c);
  assert.ok(c.$$(".ftable .frow").length > 0);
  assert.equal(io.targets().length, 0, "nothing watched");
});
