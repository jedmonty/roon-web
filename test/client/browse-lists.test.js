"use strict";
// Roon's own lists: ones that come in parts, playlists sorted by a column, items that ask for text;
// and pages that wait for something (an address opened before Roon is paired, many lookups at once).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const song = (n, title) => ({ title, subtitle: `Artist ${n}`, hint: "action_list", item_key: `k${n}` });
// Puts a Roon list on screen as if it had been opened
const show = (c, list) => c.run(`(() => { S.stack = [S.stack[0], makePage(${JSON.stringify(list)}, { hierarchy: "browse" })]; render(); navigated(cur(), "/nav/browse/x"); })()`);
const body = (c) => c.$("#listBody").textContent;
// The order these names show in
const order = (c, ...names) => names.filter((n) => body(c).includes(n)).sort((a, b) => body(c).indexOf(a) - body(c).indexOf(b)).join();

test("the end of a long list brings the next part: added below, or drawn again when it starts a new section", async (t) => {
  const parts = { 2: [song(3, "Three"), song(4, "Four")], 4: [{ title: "Disc 2", hint: "header" }, song(5, "Five")], 7: [] };
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/load": (req) => ({ items: parts[req.body.offset] || [] }) } });
  t.after(c.close);
  show(c, { list: { title: "Some list", count: 9, level: 1 }, items: [song(1, "One"), song(2, "Two")] });
  const first = c.$("#listBody").firstElementChild;
  await c.run("loadMore(cur())");
  assert.equal(order(c, "Four", "Three", "Two", "One"), "One,Two,Three,Four");
  assert.equal(c.$("#listBody").firstElementChild, first, "what was there isn't drawn again");
  await c.run("loadMore(cur())");
  assert.equal(order(c, "Five", "Disc 2", "Four"), "Four,Disc 2,Five");
  await c.run("loadMore(cur())");
  assert.equal(c.run("hasMore(cur())"), false, "Roon had fewer than it said: that's the end");
  assert.deepEqual(c.callsTo("/api/load").map((x) => x.body.offset), [2, 4, 6]);
  // Filtering leaves only what matches, under its own section
  c.run('cur().filter = "five"; renderListBody(cur())');
  assert.equal(order(c, "One", "Four", "Five", "Disc 2"), "Disc 2,Five");
});

test("more of a list that can't be had says why, and can be asked again", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/load": () => ({ __status: 500, body: { error: "Roon is busy" } }) } });
  t.after(c.close);
  show(c, { list: { title: "Some list", count: 7, level: 1 }, items: [song(1, "One")] });
  await c.run("loadMore(cur())");
  assert.equal(c.text("#toast"), "Roon is busy");
  assert.equal(c.run("cur().loading"), false);
});

test("sorting a playlist brings in the tracks not loaded yet, then goes up, down and back to the playlist's order", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/load": (req) => ({ items: req.body.offset === 3 ? [song(3, "Alpha")] : [] }) } });
  t.after(c.close);
  show(c, { list: { title: "Mine", count: 9, level: 1 }, items: [{ title: "Play Playlist", hint: "action_list", item_key: "p" }, song(1, "Mike"), song(2, "Zulu")] });
  assert.equal(c.run("cur().isPlaylist"), true);
  await c.run('sortPlaylist(cur(), "no such column")');
  assert.equal(c.callsTo("/api/load").length, 0);
  const by = c.run("Object.keys(LIB_SORTS.tracks)[0]"); // the track's name
  const sorted = async () => { await c.run(`sortPlaylist(cur(), "${by}")`); return order(c, "Alpha", "Mike", "Zulu"); };
  assert.equal(await sorted(), "Alpha,Mike,Zulu");
  assert.equal(await sorted(), "Zulu,Mike,Alpha");
  assert.equal(await sorted(), "Mike,Zulu,Alpha");
});

test("an item that asks for text gets what's typed; nothing typed, nothing sent; Roon's answer shows", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/browse": () => ({ action: "message", message: "Saved" }) } });
  t.after(c.close);
  show(c, { list: { title: "Settings", count: 1, level: 1 }, items: [{ title: "Name it", hint: "list", item_key: "q1", input_prompt: { prompt: "A name?", value: "Old" } }] });
  const asked = [];
  let typed = null;
  c.window.prompt = (...a) => { asked.push(a); return typed; };
  const before = c.callsTo("/api/browse").length;
  await c.run("openItem(cur().items[0], null)");
  assert.equal(c.callsTo("/api/browse").length, before);
  typed = "New";
  await c.run("openItem(cur().items[0], null)");
  assert.deepEqual(asked, [["A name?", "Old"], ["A name?", "Old"]]);
  assert.equal(c.callsTo("/api/browse").at(-1).body.input, "New");
  assert.equal(c.text("#toast"), "Saved");
  await c.run('openItem({ title: "Disc 1", hint: "header" }, null)');
  assert.equal(c.callsTo("/api/browse").length, before + 1, "a heading isn't something to open");
});

test("a page loaded at an address before Roon is paired opens once it is", async (t) => {
  const c = await bootClient({ status: { type: "status", paired: false }, routes: { "/api/folders": () => ({ status: "ready", path: ["Rock"], count: 0, folders: [], tracks: [] }) } });
  t.after(c.close);
  c.run('S.pendingRoute = "/nav/folders/Rock"; refreshCurrent()');
  assert.equal(c.run("S.pendingRoute"), "/nav/folders/Rock", "kept until then");
  c.push({ type: "status", paired: true, core: "Test Core" });
  await c.until(() => c.text(".page-title") === "Rock");
  assert.equal(c.run("S.pendingRoute"), null);
});

test("with 30 looked-up pages still open, the next one gets a browse session of its own", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  c.run('S.stack = [{ kind: "home" }, ...Array.from({ length: 30 }, (_, i) => ({ kind: "list", session: S.session + ":j" + (i + 1) }))]');
  assert.match(c.run("lookupSession().slice(S.session.length)"), /^:j\d{13}$/);
});

test("on a phone the menu button opens the sidebar and the shade beside it closes it; a shelf's arrows scroll it", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  const open = () => [c.$("#sidebar").classList.contains("open"), c.$("#scrim").classList.contains("show")];
  c.click('[data-action="open-sidebar"]');
  assert.deepEqual(open(), [true, true]);
  c.click("#scrim");
  assert.deepEqual(open(), [false, false]);
  c.run('scrollStrip({ clientWidth: 1000, scrollBy: (o) => { window.scrolled = o; } }, -1); scrollStrip(null, 1)');
  assert.deepEqual([c.window.scrolled.left, c.window.scrolled.behavior], [-800, "smooth"]);
});

test("History: the older plays are added below without drawing the table again; a new play waits for an open menu to close", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/history": (req) => {
    const from = Number(req.query.offset), n = Math.min(Number(req.query.limit), 150 - from);
    return { source: "local", total: 150, items: Array.from({ length: n }, (_, i) => ({ at: Date.now() - (from + i) * 60000, title: `Play ${from + i}`, artist: "Someone", album: "An Album" })) };
  } } });
  t.after(c.close);
  const asked = () => c.callsTo("/api/history").filter((x) => x.query.offset !== undefined && Number(x.query.limit) >= 100);
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.$$(".hrow").length === 100);
  const table = c.$(".htable"), first = c.$(".hrow"), n = asked().length;
  await c.run("loadHistory(cur(), false)");
  assert.equal(c.$$(".hrow").length, 150);
  assert.ok(c.$(".hrow") === first && c.$(".htable") === table);
  assert.equal(asked().at(-1).query.offset, "100");
  c.push({ type: "history" });
  await c.until(() => asked().length === n + 2 && c.$(".hrow") !== first);
  assert.deepEqual(asked().at(-1).query, { offset: "0", limit: "150" }, "as many rows as before");
  c.click(c.$(".hrow"));
  await c.until(() => !c.$("#popover").hidden);
  c.push({ type: "history" });
  await c.tick(30);
  assert.equal(asked().length, n + 2);
  c.run("closePopover()");
  await c.until(() => asked().length === n + 3);
});

test("a search suggestion that's neither artist, album, composer nor track searches for what was typed", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/search-suggest": (req) => ({ query: req.body.query, top: { title: "Jazz", subtitle: "Genre", hint: "list", kind: "Genre" }, sections: [] }),
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => ({ top: null, sections: [] }),
  } });
  t.after(c.close);
  const box = c.$("#searchInput");
  box.focus();
  box.value = "jaz";
  box.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  await c.until(() => c.$("#suggest .sg-opt .sg-name"));
  c.click("#suggest .sg-opt");
  await c.until(() => c.callsTo("/api/search-overview").some((x) => x.body.query === "jaz"));
  assert.equal(c.$("#suggest").hidden, true);
});
