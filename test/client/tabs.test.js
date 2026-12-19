"use strict";
// The phone's tabs along the bottom (Home, Library, Search, Queue) and the Library page.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const boot = (o = {}) => bootClient({ zones: [makeZone()], ...o });
const on = (c) => c.text(".tab.on");
const tab = (c, id) => c.click(`.tab[data-tab="${id}"]`);

test("four tabs; the one for the page on screen is marked", async (t) => {
  const c = await boot();
  t.after(c.close);
  assert.deepEqual(c.$$(".tab").map((b) => b.textContent), ["Home", "Library", "Search", "Queue"]);
  assert.equal(on(c), "Home");
  assert.equal(c.$(".tab.on").getAttribute("aria-current"), "true");
  c.run('openNav("history")');
  assert.equal(on(c), "Library", "a page from the sidebar belongs to Library");
  tab(c, "home");
  assert.equal(on(c), "Home");
  assert.equal(c.$$(".tab.on").length, 1);
  c.run("openSettings()");
  assert.equal(c.$(".tab.on"), null);
});

test("Library lists every page in the sidebar with its count, and opens them", async (t) => {
  const c = await boot();
  t.after(c.close);
  await c.until(() => c.run("Home.stats && Home.stats.artists") === 10);
  tab(c, "library");
  assert.equal(c.text(".page-title"), "Library");
  assert.equal(c.window.location.hash, "#/library");
  const inSidebar = c.run("JSON.stringify(NAV.filter((n) => n.id && n.id !== 'home').map((n) => n.title))");
  const rows = c.$$(".lib-row .lib-name").map((e) => e.textContent);
  assert.deepEqual([...rows].sort(), [...JSON.parse(inSidebar), "Settings"].sort());
  assert.equal(rows[0], "Albums", "the library itself first");
  assert.equal(c.$('.lib-row[data-id="albums"] .lib-count').textContent, "20");
  assert.equal(c.$('.lib-row[data-id="folders"] .lib-count'), null);
  c.click('.lib-row[data-id="history"]');
  assert.match(c.text(".page-title"), /History/);
});

test("Library: reloading its address opens it, and the counts arrive when it's the first page", async (t) => {
  const c = await boot({ url: "http://192.168.5.133:3000/#/library" });
  t.after(c.close);
  await c.until(() => c.text(".page-title") === "Library" && c.$(".lib-count"));
  assert.equal(c.$('.lib-row[data-id="tracks"] .lib-count').textContent, "300");
  c.run("refreshCurrent()"); // the connection came back
  assert.equal(c.text(".page-title"), "Library");
});

test("Search puts the cursor in the box and is marked while it's in use", async (t) => {
  const c = await boot();
  t.after(c.close);
  tab(c, "search");
  assert.equal(c.document.activeElement.id, "searchInput");
  assert.equal(on(c), "Search");
  c.click("#searchCancel");
  assert.equal(on(c), "Home");
});

test("Queue opens and closes the queue; another tab closes it and goes there", async (t) => {
  const c = await boot();
  t.after(c.close);
  tab(c, "queue");
  assert.equal(c.$("#queueDrawer").hidden, false);
  assert.equal(on(c), "Queue");
  tab(c, "queue");
  assert.equal(c.$("#queueDrawer").hidden, true);
  assert.equal(on(c), "Home");
  tab(c, "queue");
  tab(c, "library");
  assert.equal(c.$("#queueDrawer").hidden, true, "the queue fills a phone's screen: it makes way");
  assert.equal(on(c), "Library");
  c.run("setQueueOpen(true)");
  c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(on(c), "Library", "Escape closes the queue and the mark follows");
});

test("Queue without a zone says what to do instead of loading for ever", async (t) => {
  const c = await bootClient({ zones: [] });
  t.after(c.close);
  tab(c, "queue");
  assert.equal(c.$("#queueDrawer").hidden, true);
  assert.equal(c.text("#toast"), "Pick a zone first");
});

test("the player bar knows how far the track has played (the slim bar's line)", async (t) => {
  const c = await boot({ zones: [makeZone({ state: "paused", now_playing: { seek_position: 60, length: 240 } })] });
  t.after(c.close);
  await c.until(() => c.$("#player").style.getPropertyValue("--played") === "0.2500");
});

test("on a phone a near miss between Now Playing's buttons doesn't close it; on a wide screen a click on the bar's blank space does", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.run("openNowPlaying(); phoneScreen.matches = true");
  c.click("#player");
  assert.equal(c.$("#nowPlaying").hidden, false);
  c.run("phoneScreen.matches = false");
  c.click("#player");
  assert.equal(c.$("#nowPlaying").hidden, true);
});
