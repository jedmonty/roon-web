"use strict";
// Results as you type under the search box: what's asked for and when, the
// list and its keyboard, picking an artist, album or track, and recent searches.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const suggestion = (query) => ({
  query,
  top: { title: "Go Your Own Way", subtitle: "Fleetwood Mac", hint: "action_list" },
  sections: [
    { title: "Artists", total: 2, items: [{ title: "Fleetwood Mac", subtitle: "7 Albums", hint: "list", image_key: "fm" }, { title: "Mick Fleetwood", subtitle: "1 Album", hint: "list" }] },
    { title: "Albums", total: 1, items: [{ title: "Rumours", subtitle: "Fleetwood Mac", hint: "list", image_key: "ru" }] },
    { title: "Tracks", total: 9, items: [{ title: "Dreams", subtitle: "Fleetwood Mac, Stevie Nicks", hint: "action_list" }] },
  ],
});

function boot(o = {}) {
  return bootClient({
    zones: [makeZone()], storage: o.storage,
    routes: {
      "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
      "/api/search-overview": () => ({ top: null, sections: [] }),
      "/api/search-suggest": o.suggest || ((req) => suggestion(req.body.query)),
      "/api/search-action": () => ({ action: "message", message: "Added next" }),
      "/api/deep/artist": () => ({ found: false }),
    },
  });
}
const type = (c, text) => {
  const i = c.$("#searchInput");
  i.focus();
  i.value = text;
  i.dispatchEvent(new c.window.Event("input", { bubbles: true }));
};
const key = (c, k) => c.$("#searchInput").dispatchEvent(new c.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
const names = (c) => c.$$("#suggest .sg-opt .sg-name").map((e) => e.textContent);

test("after a pause in typing, the list shows the top result, artists, albums and tracks, then All results", async (t) => {
  const c = await boot();
  t.after(c.close);
  type(c, "f");
  type(c, "fl");
  type(c, "flee");
  await c.until(() => c.callsTo("/api/search-suggest").length);
  await sleep(50);
  assert.deepEqual(c.callsTo("/api/search-suggest").map((x) => x.body.query), ["flee"], "one request, for the words typed last");
  await c.until(() => names(c).length > 1);
  assert.equal(c.$("#suggest").hidden, false);
  assert.equal(c.$("#searchInput").getAttribute("aria-expanded"), "true");
  assert.deepEqual(c.$$("#suggest .sg-head span:first-child").map((e) => e.textContent), ["Top result", "Artists", "Albums", "Tracks"]);
  assert.deepEqual(names(c), ["Go Your Own Way", "Fleetwood Mac", "Mick Fleetwood", "Rumours", "Dreams", "All results for “flee”"]);
  assert.ok(c.$("#suggest .sg-opt .sg-art.round"), "artists are round");
});

test("while an answer is on its way, typing more waits for it, then asks for the newest words; older ones show dimmed", async (t) => {
  const waiting = [];
  const c = await boot({ suggest: (req) => new Promise((r) => waiting.push(() => r(suggestion(req.body.query)))) });
  t.after(c.close);
  type(c, "fle");
  await c.until(() => waiting.length === 1);
  type(c, "fleetwood");
  await sleep(320);
  assert.equal(waiting.length, 1, "not asked again while the first is on its way");
  waiting.shift()();
  await c.until(() => waiting.length === 1);
  assert.deepEqual(c.callsTo("/api/search-suggest").map((x) => x.body.query), ["fle", "fleetwood"]);
  assert.ok(c.$("#suggest").classList.contains("stale"), "the answer for “fle” shows, dimmed");
  waiting.shift()();
  await c.until(() => !c.$("#suggest").classList.contains("stale"));
  assert.equal(names(c).at(-1), "All results for “fleetwood”");
});

test("↓ / ↑ move through the list; Enter opens the artist picked; Esc closes only the list", async (t) => {
  const c = await boot();
  t.after(c.close);
  type(c, "flee");
  await c.until(() => names(c).length > 1);
  key(c, "ArrowDown");
  key(c, "ArrowDown");
  assert.equal(c.$("#suggest .sg-opt.active .sg-name").textContent, "Fleetwood Mac");
  assert.equal(c.$("#searchInput").getAttribute("aria-activedescendant"), c.$("#suggest .sg-opt.active").id);
  key(c, "ArrowUp");
  key(c, "ArrowUp");
  assert.equal(c.$("#suggest .sg-opt.active .sg-name").textContent, "All results for “flee”", "up from the top wraps to the end");
  key(c, "ArrowDown");
  key(c, "ArrowDown");
  key(c, "Enter");
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Fleetwood Mac"));
  assert.equal(c.$("#suggest").hidden, true);
  assert.equal(c.callsTo("/api/search-overview").length, 0, "the artist, not a search");

  type(c, "flee");
  await c.until(() => !c.$("#suggest").hidden);
  key(c, "Escape");
  assert.equal(c.$("#suggest").hidden, true);
});

test("Enter with nothing picked searches as before", async (t) => {
  const c = await boot();
  t.after(c.close);
  type(c, "flee");
  await c.until(() => names(c).length > 1);
  key(c, "Enter"); // nothing picked: the form's own submit follows in a browser
  c.$("#searchForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => c.callsTo("/api/search-overview").length);
  assert.equal(c.callsTo("/api/search-overview")[0].body.query, "flee");
  assert.equal(c.$("#suggest").hidden, true);
});

test("an album opens its page; a track opens its play menu", async (t) => {
  const c = await boot();
  t.after(c.close);
  type(c, "flee");
  await c.until(() => names(c).includes("Rumours"));
  const opt = (name) => c.$$("#suggest .sg-opt").find((o) => o.querySelector(".sg-name").textContent === name);
  c.click(opt("Rumours"));
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Rumours"));

  type(c, "flee");
  await c.until(() => names(c).includes("Dreams"));
  c.click(opt("Dreams"));
  await c.until(() => !c.$("#popover").hidden);
  assert.deepEqual(c.$$("#popover .menu-item span").map((s) => s.textContent), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to playlist", "Add to Listen Later"]);
  c.click(c.$$("#popover .menu-item")[1]);
  await c.until(() => c.callsTo("/api/search-action").length);
  const b = c.callsTo("/api/search-action")[0].body;
  assert.deepEqual({ query: b.query, section: b.section, index: b.index, title: b.title, action: b.action },
    { query: "flee", section: "Tracks", index: 0, title: "Dreams", action: "Add Next" });
});

test("a track's menu leaves the list open, with the track marked; more can be picked; Esc or a click elsewhere closes it", async (t) => {
  const c = await boot();
  t.after(c.close);
  type(c, "flee");
  await c.until(() => names(c).includes("Dreams"));
  const opt = (name) => c.$$("#suggest .sg-opt").find((o) => o.querySelector(".sg-name").textContent === name);
  const listOpen = () => !c.$("#suggest").hidden, menuOpen = () => !c.$("#popover").hidden;
  const down = (el) => el.dispatchEvent(new c.window.Event("pointerdown", { bubbles: true }));
  const esc = () => c.document.activeElement.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  const pick = (name) => { down(opt(name)); c.click(opt(name)); };

  pick("Dreams");
  assert.ok(menuOpen());
  await sleep(200); // longer than the box takes to close its list once it loses focus
  assert.ok(listOpen(), "still there beside the menu");
  assert.equal(c.$("#suggest .sg-opt.active .sg-name").textContent, "Dreams");
  c.click(c.$$("#popover .menu-item")[2]);
  await c.until(() => c.callsTo("/api/search-action").length === 1);
  assert.equal(menuOpen(), false);
  assert.ok(listOpen(), "and after picking Queue");

  // Another track: the top result, which has no place in the sections
  pick("Go Your Own Way");
  assert.ok(menuOpen());
  c.click(c.$$("#popover .menu-item")[2]);
  await c.until(() => c.callsTo("/api/search-action").length === 2);
  const { top, title, section, action } = c.callsTo("/api/search-action")[1].body;
  assert.deepEqual({ top, title, section, action }, { top: true, title: "Go Your Own Way", section: undefined, action: "Queue" });
  assert.equal(c.callsTo("/api/search-overview").length, 0, "no results page");

  // Esc: first the menu, then the list
  pick("Dreams");
  esc();
  assert.equal(menuOpen(), false);
  assert.ok(listOpen());
  assert.equal(c.document.activeElement, c.$("#searchInput"), "back in the box, for the arrow keys");
  esc();
  assert.equal(listOpen(), false);

  // A click elsewhere closes both
  type(c, "flee");
  pick("Dreams");
  down(c.$("#view"));
  assert.equal(menuOpen(), false);
  assert.equal(listOpen(), false);

  // An artist or album still leaves the list
  type(c, "flee");
  pick("Dreams");
  pick("Rumours");
  assert.equal(menuOpen(), false);
  assert.equal(listOpen(), false);
});

test("the menu sits beside the list, not over it; on a narrow screen just below the row", async (t) => {
  const c = await boot();
  t.after(c.close);
  const at = (w, box, row) => {
    for (const [k, value] of [["innerWidth", w], ["innerHeight", 800]]) Object.defineProperty(c.window, k, { value, configurable: true });
    return JSON.parse(c.run(`JSON.stringify(positionBeside(${JSON.stringify(box)}, ${JSON.stringify(row)}, 240, 220))`));
  };
  assert.deepEqual(at(1280, { left: 840, right: 1260 }, { top: 300, bottom: 350 }), { left: 592, top: 300 });
  assert.deepEqual(at(1280, { left: 20, right: 440 }, { top: 700, bottom: 750 }), { left: 448, top: 568 }, "right side; kept on screen");
  assert.deepEqual(at(375, { left: 8, right: 367 }, { top: 300, bottom: 350 }), { left: 123, top: 354 });
  assert.deepEqual(at(375, { left: 8, right: 367 }, { top: 600, bottom: 650 }), { left: 123, top: 376 }, "no room below: above");
});

test("recent searches show in the empty box, newest first, and can be cleared", async (t) => {
  const c = await boot({ storage: { "roonweb.recentSearches": JSON.stringify(["kate bush"]) } });
  t.after(c.close);
  type(c, "rumours");
  c.$("#searchForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => c.callsTo("/api/search-overview").length);
  type(c, "");
  await c.until(() => !c.$("#suggest").hidden);
  assert.equal(c.text("#suggest .sg-head span"), "Recent searches");
  assert.deepEqual(names(c), ["rumours", "kate bush"]);
  assert.equal(c.callsTo("/api/search-suggest").filter((x) => !x.body.query.startsWith("rum")).length, 0, "nothing asked for an empty box");
  c.click(c.$("#suggest [data-sg-clear]"));
  assert.equal(c.$("#suggest").hidden, true);
  assert.equal(c.window.localStorage.getItem("roonweb.recentSearches"), "[]");
});

test("an older connector without suggestions: just All results, and it isn't asked again", async (t) => {
  const c = await boot({ suggest: () => ({ __status: 404, body: {} }) });
  t.after(c.close);
  type(c, "flee");
  await c.until(() => c.callsTo("/api/search-suggest").length === 1);
  await c.until(() => !c.$("#suggest .sg-note"));
  assert.deepEqual(names(c), ["All results for “flee”"], "no endless “Searching…”");
  type(c, "fleetwood");
  await sleep(350);
  assert.equal(c.callsTo("/api/search-suggest").length, 1);
  assert.deepEqual(names(c), ["All results for “fleetwood”"]);
  assert.equal(c.$("#toast").hidden, true, "no error shown");
});

test("phones: the box takes the whole top bar while in use; Cancel clears it and puts the bar back", async (t) => {
  const c = await boot();
  t.after(c.close);
  const i = c.$("#searchInput");
  assert.equal(i.getAttribute("enterkeyhint"), "search", "the phone keyboard's key says Search");
  assert.equal(i.getAttribute("autocapitalize"), "off");
  assert.equal(i.getAttribute("autocorrect"), "off", "band names aren't 'corrected'");
  assert.equal(c.$(".topbar").classList.contains("searching"), false);
  type(c, "flee");
  assert.equal(c.$(".topbar").classList.contains("searching"), true);
  await c.until(() => !c.$("#suggest").hidden);
  c.click("#searchCancel");
  assert.equal(i.value, "");
  assert.equal(c.$("#suggest").hidden, true);
  assert.equal(c.$(".topbar").classList.contains("searching"), false);
  assert.equal(c.callsTo("/api/search-overview").length, 0, "nothing searched");

  type(c, "rumours");
  i.blur();
  await c.until(() => !c.$(".topbar").classList.contains("searching"));
  assert.equal(i.value, "rumours", "leaving the box keeps what's typed");
});

// Roon's search as openByName walks it: the search, its Composers section, the composer.
const composerBrowse = (req) => {
  const b = req.body;
  if (b.input) return { action: "list", list: { title: "Search", level: 0, count: 2 }, items: [
    { title: "Artists", subtitle: "3 Results", hint: "list", item_key: "artists" },
    { title: "Composers", subtitle: "1 Result", hint: "list", item_key: "composers" },
  ] };
  if (b.item_key === "composers") return { action: "list", list: { title: "Composers", level: 1, count: 1 }, items: [
    { title: "Johann Sebastian Bach", subtitle: "59 Compositions", hint: "list", item_key: "bach" },
  ] };
  if (b.item_key === "bach") return { action: "list", list: { title: "Johann Sebastian Bach", subtitle: "59 Compositions", level: 2, count: 1 }, items: [
    { title: "Mass in B minor, BWV 232", hint: "list", item_key: "mass" },
  ] };
  return { action: "list", list: { title: "Search", level: 0, count: 0 }, items: [] };
};

test("a composer suggestion opens the composer's page, not a search", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": composerBrowse,
    "/api/search-overview": () => ({ top: null, sections: [] }),
    "/api/search-suggest": (req) => ({ query: req.body.query, top: { title: "Johann Sebastian Bach", subtitle: "59 Compositions", hint: "list", kind: "Composer" }, sections: [] }),
    "/api/deep/artist": () => ({ found: false }),
  } });
  t.after(c.close);
  type(c, "bach");
  await c.until(() => names(c).includes("Johann Sebastian Bach"));
  assert.match(c.$("#suggest .sg-opt .sg-sub").textContent, /^Composer/);
  c.click(c.$("#suggest .sg-opt"));
  await c.until(() => c.window.location.hash === "#/composer/Johann%20Sebastian%20Bach");
  assert.equal(c.run("cur().round"), true, "a person's page, as from the Composers section");
  assert.match(c.text("#view"), /Mass in B minor/);
  assert.equal(c.callsTo("/api/search-overview").length, 0, "no search");
});

test("a composer's address opens the composer's page again (reload, bookmark)", async (t) => {
  const c = await bootClient({ zones: [makeZone()], url: "http://192.168.5.133:3000/#/composer/Johann%20Sebastian%20Bach", routes: {
    "/api/browse": composerBrowse,
    "/api/deep/artist": () => ({ found: false }),
  } });
  t.after(c.close);
  await c.until(() => /Mass in B minor/.test(c.text("#view")));
  assert.equal(c.window.location.hash, "#/composer/Johann%20Sebastian%20Bach");
  assert.ok(c.callsTo("/api/browse").some((x) => x.body.input === "Johann Sebastian Bach"));
});

test("a recent search runs again when picked", async (t) => {
  const c = await boot({ storage: { "roonweb.recentSearches": JSON.stringify(["kate bush"]) } });
  t.after(c.close);
  type(c, "");
  await c.until(() => names(c).length);
  c.click(c.$("#suggest .sg-opt"));
  await c.until(() => c.callsTo("/api/search-overview").length);
  assert.equal(c.callsTo("/api/search-overview")[0].body.query, "kate bush");
  assert.equal(c.$("#searchInput").value, "kate bush");
});
