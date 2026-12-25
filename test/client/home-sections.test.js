"use strict";
// Arranging Home, its Daily Mixes, the play buttons on Recent activity and the random album.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");

const ok = () => ({ ok: true });
const mixes = { available: true, mixes: [{ key: "m1", name: "The Lanterns Mix", kind: "artist", with: ["Mara Quill", "Ida Marsh"], image_src: "/api/dimage/a" }, { key: "m2", name: "Folk <b>Mix</b>", kind: "genre", with: [], image_src: null }] };
const shelves = { available: true, played: [{ key: "101", title: "Rumours", artist: "Fleetwood Mac", at: Date.now() - 3600000 }, { key: null, title: "Streamed Once", artist: "Someone", at: Date.now() }], added: [] };
const gfy = { available: true, days: 90, genres: [{ name: "Jazz", plays: 3, artist: "X", path: ["Jazz"] }] };
async function home(t, o = {}) {
  const c = await bootClient({ zones: [makeZone()], ...o, routes: { "/api/mixes": () => mixes, "/api/shelves": () => shelves, "/api/genres-for-you": () => gfy, "/api/mixes/play": ok, "/api/favourites/play": ok, ...o.routes } });
  t.after(c.close);
  await c.until(() => c.$(".page.home"));
  return c;
}
// Home's sections as they come down the page
const NAMES = { stats: "stats", activitySec: "activity", listeningSec: "listening", mixesSec: "mixes", gfy: "genres" };
const down = (c) => [...c.$(".page.home").children].slice(1).map((e) => NAMES[e.id] || NAMES[e.className] || (e.classList.contains("later") ? "start" : "zones"));
const usual = ["stats", "activity", "listening", "mixes", "zones", "genres", "start"];
const saved = (c) => c.window.localStorage.getItem("roonweb.home");
const move = (c, id, by) => { const b = c.$(`#popover [data-home-id="${id}"][data-home-move="${by}"]`); b.focus(); c.click(b); };
const show = (c, id, on) => { const b = c.$(`#popover [data-home-show="${id}"]`); b.checked = on; b.dispatchEvent(new c.window.Event("change", { bubbles: true })); };

test("sections say how many they hold, so few covers or zones still fill the row", async (t) => {
  const zones = ["Office", "Kitchen", "Bedroom"].map((display_name, i) => makeZone({ zone_id: `z${i}`, display_name }));
  const c = await home(t, { zones });
  await c.until(() => c.$("#mixStrip .strip-card") && c.$("#activityStrip .strip-card") && c.$$("#homeZones .zone-card").length === 3);
  const of = (sel, name) => c.$(sel).style.getPropertyValue(name);
  assert.equal(of("#mixesSec", "--count"), String(mixes.mixes.length));
  assert.equal(of("#activityStrip", "--count"), String(shelves.played.length));
  assert.deepEqual([of("#zonesSec", "--count"), of("#zonesSec", "--half")], ["3", "2"], "one row of three, or two and one");
});

test("Home starts in its usual order; sections can be moved and hidden, and it's remembered", async (t) => {
  const c = await home(t);
  assert.deepEqual(down(c), usual);
  c.click('[data-action="arrange-home"]');
  assert.equal(c.$$("#popover .arr-row").length, 7);
  for (let i = 0; i < 4; i++) move(c, "zones", -1);
  assert.deepEqual(down(c), ["zones", "stats", "activity", "listening", "mixes", "genres", "start"], "seen at once behind the panel");
  assert.ok(c.document.activeElement.matches('#popover [data-home-id="zones"][data-home-move="1"]'), "up is off at the top: the keyboard moves to down");
  show(c, "start", false);
  show(c, "stats", false);
  assert.deepEqual(down(c), ["zones", "activity", "listening", "mixes", "genres"]);
  assert.deepEqual(JSON.parse(saved(c)), { order: ["zones", "stats", "activity", "listening", "mixes", "genres", "start"], hidden: ["stats", "start"] });
  const d = await home(t, { storage: { "roonweb.home": saved(c) } });
  assert.deepEqual(down(d), ["zones", "activity", "listening", "mixes", "genres"]);
});

test("hidden sections aren't loaded; they are when they're shown again", async (t) => {
  const c = await home(t, { storage: { "roonweb.home": JSON.stringify({ order: usual, hidden: ["stats", "activity", "listening", "mixes", "genres"] }) } });
  await tick(20);
  for (const p of ["/api/stats", "/api/shelves", "/api/listening", "/api/mixes", "/api/genres-for-you"]) assert.equal(c.callsTo(p).length, 0, p);
  c.push({ type: "history" }); // something was played
  await tick(20);
  assert.equal(c.callsTo("/api/shelves").length + c.callsTo("/api/listening").length, 0);
  c.click('[data-action="arrange-home"]');
  show(c, "mixes", true);
  await c.until(() => c.$("#mixesSec .strip-card"));
});

test("everything hidden says how to get it back; one button puts the usual order back", async (t) => {
  const c = await home(t, { storage: { "roonweb.home": JSON.stringify({ order: [...usual].reverse(), hidden: usual }) } });
  assert.match(c.text(".page.home .empty"), /Every section of Home is hidden/);
  c.click('[data-action="arrange-home"]');
  c.click("#popover [data-home-reset]");
  assert.deepEqual(down(c), usual);
  assert.equal(saved(c), "");
  assert.equal(c.$("#popover [data-home-reset]").disabled, true);
});

test("a saved order that's damaged or from another version still shows every section once", async (t) => {
  for (const [stored, want] of [["not json", usual], ["null", usual], ['{"order":"zones","hidden":5}', usual],
    ['{"order":["start","gone","start","zones"],"hidden":["gone"]}', ["stats", "activity", "mixes", "start", "zones", "genres"]]]) {
    const c = await home(t, { storage: { "roonweb.home": stored } });
    assert.deepEqual(down(c).sort(), [...usual].sort(), stored);
    assert.equal(down(c).length, usual.length);
    if (want === usual) assert.deepEqual(down(c), usual, stored);
    else assert.ok(down(c).indexOf("start") < down(c).indexOf("zones"), "what was arranged keeps its order");
  }
});

test("Home can be arranged from Settings too, where it doesn't redraw the page", async (t) => {
  const c = await home(t);
  c.run("openSettings()");
  await c.until(() => c.$('.set-btn[data-action="arrange-home"]'));
  c.click('.set-btn[data-action="arrange-home"]');
  show(c, "genres", false);
  assert.ok(c.$('.set-btn[data-action="arrange-home"]'), "still on Settings");
  c.run('openNav("home")');
  await c.until(() => c.$(".page.home"));
  assert.ok(!down(c).includes("genres"));
});

test("Daily Mixes: the cover's button plays one, the card offers Play Now, Add Next and Queue", async (t) => {
  const c = await home(t);
  await c.until(() => c.$$("#mixStrip .strip-card").length === 2);
  assert.equal(c.$("#mixesSec").hidden, false);
  assert.equal(c.text("#mixStrip .card-sub"), "With Mara Quill, Ida Marsh");
  assert.equal(c.$("#mixStrip b"), null, "a name can't add markup");
  c.click('#mixStrip [data-action="play-mix"]');
  await c.until(() => c.text("#toast") === "Playing The Lanterns Mix");
  assert.deepEqual(c.callsTo("/api/mixes/play")[0].body, { zone_id: "z1", key: "m1", mode: "now" });
  c.click('#mixStrip [data-action="mix-menu"]');
  assert.deepEqual(c.$$("#popover .menu-item").map((b) => b.textContent.trim()), ["Play Now", "Add Next", "Queue"]);
  c.click(c.$$("#popover .menu-item")[2]);
  await c.until(() => c.callsTo("/api/mixes/play").length === 2);
  assert.equal(c.callsTo("/api/mixes/play")[1].body.mode, "queue");
});

test("no mixes, no section; one that's gone says so and today's are read again", async (t) => {
  const none = await home(t, { routes: { "/api/mixes": () => ({ available: false, mixes: [] }) } });
  await none.until(() => none.callsTo("/api/mixes").length);
  await tick(10);
  assert.equal(none.$("#mixesSec").hidden, true);
  const c = await home(t, { routes: { "/api/mixes/play": () => ({ __status: 404, body: { error: "That mix isn’t there any more" } }) } });
  await c.until(() => c.$("#mixStrip .strip-card"));
  c.click('#mixStrip [data-action="play-mix"]');
  await c.until(() => c.text("#toast") === "That mix isn’t there any more" && c.callsTo("/api/mixes").length === 2);
});

test("Recent activity: a play button on albums Roon can play by their key; the cover gives a menu", async (t) => {
  const c = await home(t);
  await c.until(() => c.$$("#activityStrip .strip-card").length === 2);
  assert.equal(c.$$("#activityStrip .strip-play").length, 1);
  assert.equal(c.$("#activityStrip .strip-play").getAttribute("aria-label"), "Play Rumours");
  c.click("#activityStrip .strip-play");
  await c.until(() => c.text("#toast") === "Playing Rumours");
  assert.deepEqual(c.callsTo("/api/favourites/play")[0].body, { zone_id: "z1", kind: "album", key: "101", mode: "now" });
  assert.equal(c.callsTo("/api/browse").length, 0, "it didn't open the album as well");
});

test("Random album opens one, and plays nothing", async (t) => {
  const c = await home(t, { routes: { "/api/random-album": () => ({ key: "7", title: "Slow Tide", artist: "Ida Marsh" }) } });
  c.click('[data-action="random-album"]');
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Slow Tide"));
  assert.equal(c.callsTo("/api/favourites/play").length, 0);
  const d = await home(t, { routes: { "/api/random-album": () => ({ __status: 503, body: { error: "Picking a random album needs Deep Roon, which isn’t running" } }) } });
  d.click('[data-action="random-album"]');
  await d.until(() => /needs Deep Roon/.test(d.text("#toast")));
  assert.equal(d.$('[data-action="random-album"]').disabled, false);
});

test("Recent activity: an album's menu plays it, or goes to it or its artist; one Deep Roon has no key for plays by its name", async (t) => {
  const c = await home(t);
  await c.until(() => c.$$("#activityStrip .strip-card").length === 2);
  c.run("window.went = []; for (const f of ['openAlbumByName', 'openArtistByName', 'playAlbumByName']) window[f] = (...a) => went.push([f, ...a]);");
  const items = () => c.$$("#popover .menu-item"), pick = async (n, title) => {
    c.click(c.$$("#activityStrip .strip-card")[n]);
    await c.until(() => items().length);
    const names = items().map((b) => b.querySelector("span").firstChild.textContent);
    c.click(items()[names.indexOf(title)]);
    return names;
  };
  assert.deepEqual(await pick(0, "Queue"), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to Listen Later", "Go to Album", "Go to Artist"]);
  await c.until(() => c.callsTo("/api/favourites/play").length === 1);
  assert.deepEqual(c.callsTo("/api/favourites/play")[0].body, { zone_id: "z1", kind: "album", key: "101", mode: "queue" });
  await pick(0, "Go to Album");
  await pick(0, "Go to Artist");
  assert.deepEqual(await pick(1, "Play Now"), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to Listen Later", "Go to Album", "Go to Artist"]);
  c.click(c.$$("#activityStrip .strip-links .artist-link")[1]);
  c.click(c.$$("#activityStrip .title-link")[1]);
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(went)")), [["openAlbumByName", "Rumours", "Fleetwood Mac"], ["openArtistByName", "Fleetwood Mac"],
    ["playAlbumByName", "Streamed Once", "Someone", "Play Now"], ["openArtistByName", "Someone"], ["openAlbumByName", "Streamed Once", "Someone", null]]);
  assert.equal(c.callsTo("/api/favourites/play").length, 1, "never without a key");
});

const listening = (over = {}) => ({ available: true, seconds: 69300, about: false, weeks: [
  { from: "2026-11-30", seconds: 4740, days: [0, 1580, 1580, 1580, 0, 0, 0] }, { from: "2026-12-07", seconds: 10200, days: [2040, 2040, 2040, 2040, 2040, 0, 0] },
  { from: "2026-12-14", seconds: 13860, days: [0, 0, 0, 0, 4620, 4620, 4620] }, { from: "2026-12-21", seconds: 40500, days: [0, 4500, 4500, 31500, 0, null, null] }], ...over });

test("Recent listening: the time in all, a bar for each week and a dot for each day so far; it follows what's played", async (t) => {
  let now = listening();
  const c = await home(t, { routes: { "/api/listening": () => now } });
  await c.until(() => c.$("#listening .ls-all"));
  assert.equal(c.$("#listeningSec").hidden, false);
  assert.equal(c.text(".ls-all b"), "19h 15m");
  const rows = c.$$(".ls-weeks tbody tr");
  assert.deepEqual(rows.map((r) => r.querySelector("th .ls-week span").textContent), ["1h 19m", "2h 50m", "3h 51m", "11h 15m"]);
  assert.equal(rows[3].querySelector("th i").getAttribute("style"), "--f:1.0000");
  assert.deepEqual(rows.map((r) => r.querySelectorAll(".ls-day").length), [7, 7, 7, 5], "none for days still to come");
  assert.equal(rows[0].querySelectorAll(".ls-day.none").length, 4);
  assert.match(rows[3].querySelectorAll(".ls-day")[3].getAttribute("aria-label"), /24.*8h 45m$|8h 45m$/);
  assert.match(rows[0].querySelector(".ls-day").dataset.tip, /nothing$/);
  now = listening({ seconds: 69600, about: true });
  c.run("ON_MESSAGE.history({ type: 'history' })");
  await c.until(() => c.text(".ls-all b") === "19h 20m");
  assert.match(c.$(".ls-week").dataset.tip, /About 1h 19m$/);
});

test("Recent listening isn't there without music, or without Deep Roon", async (t) => {
  for (const answer of [listening({ seconds: 0 }), { available: false }]) {
    const c = await home(t, { routes: { "/api/listening": () => answer } });
    await c.until(() => c.run("!!Home.listening"));
    assert.equal(c.$("#listeningSec").hidden, true);
  }
});
