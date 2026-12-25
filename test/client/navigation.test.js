"use strict";
// Moving around: the sidebar, Back (which skips pages only passed through),
// the search box and keyboard shortcuts.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer } = require("../helpers/server");

let base, env;
test.before(async () => { env = await startServer({ zones: [makeZone()] }); base = env.base; });
test.after(stopServer);

test("the sidebar lists every page and marks the current one", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()] });
  t.after(c.close);
  const items = c.$$("#nav .nav-item").map((b) => b.textContent.trim());
  assert.deepEqual(items, ["Home", "Discover", "Genres", "Music map", "Live Radio", "Listen Later", "History", "Timeline", "Albums", "Artists", "Tracks", "Composers", "Folders", "Playlists"]);
  assert.equal(c.text("#nav .nav-item.active"), "Home");
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.text("#nav .nav-item.active") === "History");
  assert.deepEqual(c.$$("#nav [aria-current]").map((b) => [b.textContent.trim(), b.getAttribute("aria-current")]), [["History", "page"]]);
});

/* ---------- Back, Forward and page addresses (browser history) ---------- */

const gimg = { "/api/genre-images": () => ({ available: false, images: {} }) };
const hash = (c) => c.window.location.hash;
const title = (c) => (c.$(".hero-title") || c.$(".page-title") || {}).textContent;
async function genresThenRB(c) {
  c.click('[data-action="nav"][data-id="genres"]');
  await c.until(() => c.$$(".genre-grid .tile").length > 1);
  c.click('.genre-grid .tile[data-genre="R&B"]');
  await c.until(() => c.text(".page-title") === "R&B");
}

test("every page opened gets an address and a history entry", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: gimg });
  t.after(c.close);
  assert.equal(hash(c), "#/");
  assert.equal(c.$("#backBtn").hidden, true, "no in-app back button in a browser tab: the browser's Back does it");
  const start = c.window.history.length;
  await genresThenRB(c);
  assert.equal(hash(c), "#/nav/genres/R%26B");
  assert.equal(c.window.history.length, start + 2, "Genres, then R&B");
});

test("the browser's Back and the Backspace key move through the same pages", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: gimg });
  t.after(c.close);
  await genresThenRB(c);
  c.window.history.back(); // the browser's Back
  await c.until(() => title(c) === "Genres" && hash(c) === "#/nav/genres");
  const n = c.window.history.length;
  await genresThenRB(c); // Genres again (we're on it: no second entry), then R&B
  assert.equal(c.window.history.length, n);
  const backspace = () => c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "Backspace", bubbles: true }));
  backspace();
  await c.until(() => title(c) === "Genres" && hash(c) === "#/nav/genres");
  backspace();
  await c.until(() => hash(c) === "#/" && c.run("cur().kind") === "home");
});

test("going back pops Roon's browse position too (no stale item keys afterwards)", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: gimg });
  t.after(c.close);
  await genresThenRB(c);
  c.window.history.back();
  await c.until(() => title(c) === "Genres");
  // Roon is put back to the Genres page's own level (its top level, 0), and the page gets fresh item keys
  await c.until(() => c.callsTo("/api/action").some((x) => x.body.hierarchy === "genres" && x.body.restore_level === 0 && x.body.reload > 0));
  // and the Genres page still works
  c.click('.genre-grid .tile[data-genre="Jazz"]');
  await c.until(() => c.text(".page-title") === "Jazz");
});

test("Forward after Back opens the page again from its address", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: gimg });
  t.after(c.close);
  await genresThenRB(c);
  c.window.history.back();
  await c.until(() => title(c) === "Genres");
  c.window.history.forward();
  await c.until(() => c.text(".page-title") === "R&B" && hash(c) === "#/nav/genres/R%26B");
  // and Back from there returns to Genres again
  c.window.history.back();
  await c.until(() => title(c) === "Genres");
});

test("a page only passed through gets no entry: Back from an album goes straight to its genre", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: gimg });
  t.after(c.close);
  await genresThenRB(c);
  await c.until(() => c.$('#shelf-albums [data-action="genre-open"]'));
  const before = c.window.history.length;
  c.click(c.$$('#shelf-albums [data-action="genre-open"]')[1]); // Greatest Hits by Simply Red
  await c.until(() => c.text(".hero-sub") === "Simply Red");
  assert.equal(c.window.history.length, before + 1, "one entry for the album; none for R&B's Albums list");
  assert.equal(hash(c), "#/nav/genres/R%26B/Albums/Greatest%20Hits~~Simply%20Red", "the twin title carries its artist");
  c.window.history.back();
  await c.until(() => c.text(".page-title") === "R&B");
});

test("loading the page at an address opens that page (reload, bookmark)", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: gimg, url: "http://192.168.5.133:3000/#/nav/genres/R%26B/Albums/Greatest%20Hits~~Simply%20Red" });
  t.after(c.close);
  await c.until(() => c.text(".hero-sub") === "Simply Red");
  assert.equal(c.text(".hero-title"), "Greatest Hits");
  assert.deepEqual(c.$$(".row .row-title").map((r) => r.textContent), ["Holding Back the Years", "Stars"]);
  assert.equal(c.window.history.length, 1, "no extra entries");
});

test("a short address for a sidebar page opens it, and the address bar gets the full one", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: gimg, url: "http://192.168.5.133:3000/#/genres/R%26B" });
  t.after(c.close);
  await c.until(() => c.text(".page-title") === "R&B");
  assert.equal(c.text("#nav .nav-item.active"), "Genres");
  assert.equal(hash(c), "#/nav/genres/R%26B");
  assert.equal(c.$("#toast").hidden, true, "no complaint");
});

test("an address that isn't a page says so, and shows Home", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], url: "http://192.168.5.133:3000/#/nowhere/at-all" });
  t.after(c.close);
  await c.until(() => !c.$("#toast").hidden);
  assert.equal(c.text("#toast"), "There’s no page at “#/nowhere/at-all”, so here’s Home");
  await c.until(() => c.run("cur().kind") === "home");
  assert.equal(c.text("#nav .nav-item.active"), "Home");
});

test("an address for an album or artist opened by name opens it by name", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: { "/api/deep/artist": () => ({ found: false }) }, url: "http://192.168.5.133:3000/#/artist/Kate%20Bush" });
  t.after(c.close);
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Kate Bush"));
});

test("a search has an address too", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: { "/api/search-overview": () => ({ sections: [] }) } });
  t.after(c.close);
  c.$("#searchInput").value = "dreams";
  c.$("#searchForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => hash(c) === "#/search/dreams");
  c.window.history.back();
  await c.until(() => hash(c) === "#/" && c.run("cur().kind") === "home");
});

test("the favourites heart filters the same page: no new entry", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/favourites": () => ({ total: 0, rows: [] }) } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => hash(c) === "#/nav/tracks");
  const n = c.window.history.length;
  c.click(".fav-toggle");
  await c.until(() => c.$(".fav-toggle.on"));
  assert.equal(c.window.history.length, n);
});

test("Now Playing has an entry: the browser's Back closes it; the X goes back too", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  const n = c.window.history.length;
  c.click("#npMini");
  assert.equal(c.$("#nowPlaying").hidden, false);
  assert.equal(c.window.history.length, n + 1);
  c.window.history.back();
  await c.until(() => c.$("#nowPlaying").hidden);
  c.window.history.forward();
  await c.until(() => !c.$("#nowPlaying").hidden);
  c.click('[data-action="close-nowplaying"]');
  await c.until(() => c.$("#nowPlaying").hidden && !(c.window.history.state || {}).np);
  // opening another page while Now Playing is open takes over its entry
  c.click("#npMini");
  const m = c.window.history.length;
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => hash(c) === "#/nav/history");
  assert.equal(c.window.history.length, m, "no extra entry");
  assert.equal(c.$("#nowPlaying").hidden, true);
});

test("the search box opens the search results page", async (t) => {
  const c = await bootClient({
    zones: [makeZone()],
    routes: {
      "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
      "/api/search-overview": () => ({ top: null, sections: [] }),
    },
  });
  t.after(c.close);
  c.$("#searchInput").value = "dreams";
  c.$("#searchForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => c.$(".search-page"));
  assert.equal(c.text(".sr-title"), "Search results for “dreams”");
  assert.equal(c.callsTo("/api/browse").at(-1).body.input, "dreams");
});

test("keyboard: Space plays/pauses, / focuses search, Escape closes the open panel", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/transport/control": () => ({ ok: true }) } });
  t.after(c.close);
  const key = (k) => c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: k, bubbles: true }));
  key(" ");
  await c.until(() => c.callsTo("/api/transport/control").length === 1);
  assert.deepEqual(c.callsTo("/api/transport/control")[0].body, { zone_id: "z1", control: "playpause" });
  key("/");
  assert.equal(c.document.activeElement, c.$("#searchInput"));
  c.$("#searchInput").blur();
  c.click('[data-action="queue"]');
  assert.equal(c.$("#queueDrawer").hidden, false);
  key("Escape");
  assert.equal(c.$("#queueDrawer").hidden, true);
});

/* ---------- Back while a page is still loading; stale lists; live connection ---------- */

test("pressing Back while a page is still loading leaves Roon at the right place", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: gimg });
  t.after(c.close);
  await genresThenRB(c); // Genres → R&B
  await c.until(() => c.$('[data-action="genre-more"][data-kind="albums"]')); // the shelves arrive separately
  // Make opening a list slow, open R&B's Albums, and go Back before it arrives
  const browse = env.browse.browse.bind(env.browse);
  env.browse.browse = (o, cb) => (o.item_key ? setTimeout(() => browse(o, cb), 150) : browse(o, cb));
  t.after(() => { env.browse.browse = browse; });
  c.click('[data-action="genre-more"][data-kind="albums"]');
  await c.tick(20);
  c.window.history.back();
  await c.until(() => title(c) === "Genres");
  await c.tick(400); // the slow Albums list arrives (and is ignored); the restore runs after it
  // Roon must be back at the Genres list: picking another genre works
  c.click('.genre-grid .tile[data-genre="Jazz"]');
  await c.until(() => c.text(".page-title") === "Jazz", 3000);
});

test("a list that changed in Roon is refreshed, with a message to try again (not 'InvalidItemKey')", async (t) => {
  const items = [{ title: "1. Dreams", hint: "action_list", item_key: "old1" }, { title: "2. Songbird", hint: "action_list", item_key: "old2" }];
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": (req) => (req.body.item_key ? { __status: 409, body: { error: "That list has changed in Roon", stale: true } } : { action: "list", list: { title: "Rumours", count: 2, level: 2 }, items }),
    "/api/action": () => ({ list: { title: "Rumours", count: 2, level: 2 }, items: items.map((i, n) => ({ ...i, item_key: "new" + (n + 1) })) }),
  } });
  t.after(c.close);
  await c.run(`(async () => { const r = await api("/api/browse", { ...bbase("browse") }); S.stack = [S.stack[0], makePage(r, { hierarchy: "browse" })]; render(); navigated(cur(), "/album/Rumours/x"); })()`);
  c.click(c.$$(".row")[0]);
  await c.until(() => /changed in Roon and has been refreshed\. Please try again/.test(c.text("#toast")));
  await c.until(() => c.run("cur().items[0].item_key") === "new1");
  assert.equal(c.callsTo("/api/action").at(-1).body.restore_level, 2);
  assert.equal(c.$("#popover").hidden, true);
});

test("a track's menu opens before Roon has answered, and picking an action plays it by name", async (t) => {
  const items = [{ title: "1. Dreams", hint: "action_list", item_key: "k1" }, { title: "2. Songbird", hint: "action_list", item_key: "k2" }];
  let release;
  const slow = new Promise((r) => { release = r; });
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": async (req) => {
      if (!req.body.item_key) return { action: "list", list: { title: "Rumours", count: 2, level: 2 }, items };
      await slow; // Roon's own list is slow to arrive
      return { action: "list", list: { title: "Dreams", count: 4, level: 3 }, items: ["Play Now", "Add Next", "Queue", "Start Radio"].map((title, n) => ({ title, hint: "action", item_key: "a" + n })) };
    },
    "/api/action": () => ({}),
    "/api/quickplay": () => ({ action: "none" }),
  } });
  t.after(c.close);
  await c.run(`(async () => { const r = await api("/api/browse", { ...bbase("browse") }); S.stack = [S.stack[0], makePage(r, { hierarchy: "browse" })]; render(); navigated(cur(), "/album/Rumours/x"); })()`);
  c.click(c.$$(".row")[0]);
  const titles = () => [...c.$$("#popover .menu-item")].map((b) => b.textContent.trim());
  assert.equal(c.$("#popover").hidden, false, "open at once, with Roon still thinking");
  assert.deepEqual(titles(), ["Play Now", "Play From Here", "Add Next", "Queue", "Start Radio", "Add to playlist", "Add to Listen Later"]);
  c.click(c.$$("#popover .menu-item")[2]);
  release();
  await c.until(() => c.callsTo("/api/quickplay").length === 1);
  const q = c.callsTo("/api/quickplay")[0].body;
  assert.equal(q.item_key, "k1");
  assert.equal(q.action, "Add Next");
  assert.equal(q.restore_level, 2);
});

test("name lookups don't reuse a browse session a page further back still relies on", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  const s = c.run("S.session");
  c.run(`S.jumpN = 0; S.stack = [{ kind: "home" }, { kind: "list", session: S.session + ":j1" }, { kind: "list", session: S.session + ":j2" }];`);
  assert.equal(c.run("lookupSession()"), s + ":j3");
  c.run("S.jumpN = 29");
  assert.equal(c.run("lookupSession()"), s + ":j30");
  assert.equal(c.run("lookupSession()"), s + ":j3", "wraps round, skipping j1 and j2 (in use)");
});

test("Back and Forward are in the menu under the logo, always in an app's window, and in a phone's top bar", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  const order = () => [...c.$("#sidebar").children].map((e) => e.id || e.className);
  assert.deepEqual(order().slice(0, 3), ["brand", "browseBtns", "nav"]);
  c.window.matchMedia = (q) => ({ matches: /standalone/.test(q) });
  c.run("updateBackBtn()");
  assert.deepEqual([c.$("#backBtn").hidden, c.$("#backBtn").disabled, c.$("#fwdBtn").disabled], [false, true, true], "nowhere to go yet: greyed, so the menu doesn't move later");
  c.run("phoneScreen.matches = true; placeBackBtns()");
  assert.equal(c.$(".topbar").firstElementChild.id, "browseBtns");
  assert.equal(c.$("#backBtn").hidden, true, "a phone's bar has no room for buttons that do nothing");
  c.run("phoneScreen.matches = false; placeBackBtns()");
  assert.deepEqual(order().slice(0, 3), ["brand", "browseBtns", "nav"]);
  assert.equal(c.$("#backBtn").hidden, false);
});

test("Settings can show Back and Forward in a browser tab, or hide them in the installed app", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  c.click("#settingsBtn");
  await c.until(() => c.$('[data-choice="browsebtns"]'));
  const hidden = () => [c.$("#backBtn").hidden, c.$("#fwdBtn").hidden];
  const pick = (v) => { const r = c.$(`[data-choice="browsebtns"][value="${v}"]`); r.checked = true; r.dispatchEvent(new c.window.Event("change", { bubbles: true })); };
  assert.equal(c.$('[data-choice="browsebtns"]:checked').value, "auto");
  assert.deepEqual(hidden(), [true, true]);
  pick("show");
  assert.deepEqual(hidden(), [false, false], "at once, in a browser tab");
  assert.equal(c.window.localStorage.getItem("roonweb.browsebtns"), "show");
  c.window.matchMedia = (q) => ({ matches: /standalone/.test(q) });
  pick("hide");
  assert.deepEqual(hidden(), [true, true], "in the app");
  pick("auto");
  assert.deepEqual(hidden(), [false, false], "as the app has it by itself");
});

test("an installed app's window gets Back and Forward buttons when there's somewhere to go; a browser tab doesn't", async (t) => {
  const c = await bootClient({ server: base, zones: [makeZone()], routes: gimg });
  t.after(c.close);
  const btn = () => c.$("#backBtn"), fwd = () => c.$("#fwdBtn");
  const active = () => c.text("#nav .nav-item.active");
  assert.equal(btn().hidden, true, "nothing to go back to on Home");
  // In a browser tab (display-mode: browser) the browser's own Back is there: no button
  c.window.matchMedia = (q) => ({ matches: /browser/.test(q) });
  c.click('[data-action="nav"][data-id="history"]');
  await c.until(() => c.text("#nav .nav-item.active") === "History");
  c.run("updateBackBtn()");
  assert.equal(btn().hidden, true, "a browser tab keeps its own Back");
  // Installed: standalone window
  c.window.matchMedia = (q) => ({ matches: /standalone/.test(q) });
  c.run("updateBackBtn()");
  assert.equal(btn().hidden, false);
  assert.ok(btn().querySelector("svg") && fwd().querySelector("svg"), "they have their arrows");
  assert.deepEqual([fwd().hidden, btn().disabled, fwd().disabled], [false, false, true], "nothing to go forward to yet");
  // It goes back like the browser's Back
  c.click("#backBtn");
  await c.until(() => c.text("#nav .nav-item.active") === "Home");
  await c.until(() => btn().disabled);
  assert.deepEqual([btn().hidden, fwd().hidden, fwd().disabled], [false, false, false], "they stay in place: only Forward has somewhere to go");
  c.click("#fwdBtn");
  await c.until(() => active() === "History" && fwd().disabled);
  assert.equal(btn().disabled, false);
  // Alt+→ does the same
  c.click("#backBtn");
  await c.until(() => active() === "Home" && !fwd().disabled);
  c.window.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, bubbles: true, cancelable: true }));
  await c.until(() => active() === "History" && fwd().disabled);
  // A new page after going back: the ones that were ahead are gone
  c.click("#backBtn");
  await c.until(() => active() === "Home" && !fwd().disabled);
  c.run("openSettings()");
  await c.until(() => fwd().disabled && !btn().disabled);
  // Now Playing has a step of its own: closing it leaves it ahead
  c.run("S.zoneId = S.zoneId || 'z1'; openNowPlaying(); updateBackBtn()");
  if (!c.$("#nowPlaying").hidden) {
    assert.equal(fwd().disabled, true);
    c.run("closeNowPlaying()");
    await c.until(() => !fwd().disabled);
  }
});
