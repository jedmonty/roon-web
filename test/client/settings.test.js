"use strict";
// The Settings page: opened from the cog beside the light/dark switch.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const versions = (over = {}) => ({
  roon_web: { version: "1.1.0", build: 68, commit: "0f7217a" },
  deep_roon: { version: "0.5.20", enabled: true, running: true },
  roon_core: { paired: true, name: "Rock", version: "2.60 (build 1600) production" }, ...over,
});
const rows = (c) => c.$$(".set-row").map((r) => [r.querySelector("dt").textContent, r.querySelector("dd").textContent]);

test("the cog opens Settings with the three versions; Back returns", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/versions": () => versions() } });
  t.after(c.close);
  assert.ok(c.$("#themeBtn + #settingsBtn svg"), "beside the light/dark switch");
  c.click("#settingsBtn");
  await c.until(() => c.$(".set-row"));
  assert.equal(c.text(".page-title"), "Settings");
  assert.equal(c.window.location.hash, "#/settings");
  assert.deepEqual(rows(c), [
    ["Roon Web", "Version 1.1.0Build 68 (0f7217a)"],
    ["Deep Roon", "Version 0.5.20"],
    ["Roon Core", "Version 2.60 (build 1600) productionRock"],
  ]);
  const entries = c.window.history.length;
  c.click("#settingsBtn"); // again: no second entry
  await c.until(() => c.callsTo("/api/versions").length === 2);
  assert.equal(c.window.history.length, entries);
  c.window.history.back();
  await c.until(() => c.text("#nav .nav-item.active") === "Home");
});

test("loaded at #/settings with no Core, it still shows, and updates by itself once one is paired", async (t) => {
  let core = { paired: false, name: null, version: null };
  const c = await bootClient({
    url: "http://192.168.5.133:3000/#/settings", status: { type: "status", paired: false, core: null },
    routes: { "/api/versions": () => versions({ roon_web: { version: "1.1.0", build: null, commit: null }, deep_roon: { version: "0.5.20", enabled: false, running: false }, roon_core: core }) },
  });
  t.after(c.close);
  await c.until(() => c.$(".set-row"));
  assert.deepEqual(rows(c), [
    ["Roon Web", "Version 1.1.0Build number unknown"],
    ["Deep Roon", "Version 0.5.20Turned off"],
    ["Roon Core", "Not connectedEnable Roon Web in Roon → Settings → Extensions"],
  ]);
  core = { paired: true, name: "Rock", version: "2.60" };
  c.push({ type: "status", paired: true, core: "Rock" });
  await c.until(() => /Version 2\.60/.test(c.text(".set-list")));
  assert.equal(c.window.location.hash, "#/settings");
});

test("if the versions can't be read, the page says so", async (t) => {
  const c = await bootClient({ routes: { "/api/versions": () => ({ __status: 500, body: { error: "Nope" } }) } });
  t.after(c.close);
  c.click("#settingsBtn");
  await c.until(() => /Couldn’t read the versions: Nope/.test(c.text("#view")));
});

test("under Deep Roon: a newer version with a link to what's new, up to date, or that it couldn't check", async (t) => {
  let deep_roon = { state: "newer", version: "0.5.21", url: "https://github.com/x/releases/tag/v0.5.21" };
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/versions": () => versions(), "/api/updates": () => ({ deep_roon }) } });
  t.after(c.close);
  const shows = async (text) => {
    c.click("#settingsBtn");
    await c.until(() => c.$(".set-row") && rows(c)[1][1] === text);
  };
  await shows("Version 0.5.20Version 0.5.21 is available · What’s new");
  assert.equal(c.$(".set-update a").getAttribute("href"), "https://github.com/x/releases/tag/v0.5.21");
  deep_roon = { state: "newer", version: "0.5.21", url: "javascript:alert(1)" };
  await shows("Version 0.5.20Version 0.5.21 is available");
  deep_roon = { state: "latest" };
  await shows("Version 0.5.20Up to date");
  deep_roon = { state: "unknown" };
  await shows("Version 0.5.20Couldn’t check for a newer version");
  deep_roon = { state: "off" };
  await shows("Version 0.5.20");
});

/* ---------- your choices ---------- */

const openChoices = async (t, o = {}) => {
  const c = await bootClient({ zones: [makeZone(), makeZone({ zone_id: "z2", display_name: "Kitchen" })], ...o, routes: { "/api/versions": () => versions(), ...(o.routes || {}) } });
  t.after(c.close);
  c.click("#settingsBtn");
  await c.until(() => c.$(".set-row"));
  return c;
};
const change = (c, el) => el.dispatchEvent(new c.window.Event("change", { bubbles: true }));
const shown = (c, id) => { const s = c.$(`select[data-choice="${id}"]`); return s ? s.value : c.$(`input[data-choice="${id}"]:checked`).value; };
const pick = (c, id, v) => {
  const s = c.$(`select[data-choice="${id}"]`), el = s || c.$(`input[data-choice="${id}"][value="${v}"]`);
  if (s) s.value = v; else el.checked = true;
  change(c, el);
  assert.equal(shown(c, id), v, id);
};

test("Settings shows each choice as it was saved, or its default", async (t) => {
  const c = await openChoices(t, { storage: { "roonweb.hero.artist": "2", "roonweb.sidecover.album": "left", "roonweb.quiet": "on", "roonweb.fav.tracks": "on",
    "roonweb.sort.albums": '{"by":"released","asc":false}', "roonweb.recentSearches": '["abba","bach"]' } });
  const want = { theme: "auto", albumcolour: "on", wide: "on", genreview: "shelves", "sideways-genre": "off", genrephotos: "bw", zone: "z1", "hero-album": "0", "hero-artist": "2", "side-album": "left", "side-artist": "right", "art-album": "off", "blind-artist": "closed",
    npcover: "0", slideshow: "on", quiet: "on", "fav-albums": "off", "fav-tracks": "on", "sort-albums": "released", "order-albums": "desc", "sort-artists": "name", "order-tracks": "asc" };
  for (const [id, v] of Object.entries(want)) assert.equal(shown(c, id), v, id);
  assert.equal(c.text("#setRecent"), "2 remembered");
  c.click('[data-action="clear-recent"]');
  assert.equal(c.text("#setRecent"), "None remembered");
  assert.equal(c.window.localStorage.getItem("roonweb.recentSearches"), "[]");
});

test("the choices are grouped by what they're about, each once", async (t) => {
  const c = await openChoices(t);
  const ids = (g) => [...new Set([...g.querySelectorAll("[data-choice], .set-btn")].map((e) => e.dataset.choice || e.dataset.action))].join(" ");
  assert.deepEqual(c.$$(".choice-group").map((g) => [g.querySelector("h3").textContent, ids(g)]), [
    ["General", "theme albumcolour wide menu browsebtns queuedock zone clear-recent"],
    ["Albums", "fav-albums wall-albums sideways-albums sort-albums order-albums hero-album side-album turns-album art-album blind-album"],
    ["Artists", "fav-artists wall-artists sideways-artists sort-artists order-artists hero-artist side-artist turns-artist art-artist blind-artist"],
    ["Composers", "fav-composers wall-composers sideways-composers"],
    ["Tracks", "fav-tracks wall-tracks sort-tracks order-tracks"],
    ["Now Playing", "npcover slideshow upnext lyrics quiet"],
    ["Home and Genres", "arrange-home genreview sideways-genre genrephotos"],
  ]);
  assert.deepEqual(c.$$(".choice-group h4").map((e) => e.textContent), ["The list of albums", "An album’s page", "The list of artists", "An artist’s page"]);
  // Names are short because the group says the rest; a screen reader hears both
  const named = (e) => e.getAttribute("aria-labelledby").split(" ").map((id) => c.document.getElementById(id).textContent).join(", ");
  assert.equal(named(c.$('select[data-choice="sort-albums"]')), "Albums, Sort by");
  assert.equal(named(c.$('input[data-choice="fav-tracks"]').closest(".seg")), "Tracks, Show");
});

test("genre photos: black and white until you choose; a choice shows at once and is there before the page is drawn next time", async (t) => {
  const c = await openChoices(t);
  const look = () => c.document.documentElement.dataset.genrePhotos, saved = () => c.window.localStorage.getItem("roonweb.genrephotos");
  assert.deepEqual([...c.$$('select[data-choice="genrephotos"] option')].map((o) => o.textContent), ["Black and white", "Violet", "Warm", "Faded colour", "Full colour"]);
  assert.equal(look(), undefined);
  for (const v of ["violet", "warm", "faded", "colour"]) {
    pick(c, "genrephotos", v);
    assert.deepEqual([look(), saved()], [v, v]);
    const again = await bootClient({ storage: { "roonweb.genrephotos": v } });
    assert.equal(again.document.documentElement.dataset.genrePhotos, v, "after a reload");
    again.close();
  }
  pick(c, "genrephotos", "bw");
  assert.deepEqual([look(), saved()], [undefined, "bw"]);
  const odd = await openChoices(t, { storage: { "roonweb.genrephotos": "plaid" } });
  assert.equal(shown(odd, "genrephotos"), "bw", "something else saved there is ignored");
});

test("a choice changed there is saved where the rest of the app reads it", async (t) => {
  const c = await openChoices(t);
  for (const [id, v] of [["hero-album", "1"], ["side-artist", "off"], ["art-artist", "on"], ["blind-album", "open"], ["npcover", "2"], ["slideshow", "off"], ["quiet", "on"],
    ["fav-composers", "on"], ["sort-tracks", "most_played"], ["order-tracks", "desc"], ["zone", "z2"], ["theme", "dark"]]) pick(c, id, v);
  assert.deepEqual(c.run(`[heroSize("album"), heroSize("artist"), sideCoverState("artist"), sideCoverState("album"), listArtOn("artist"), blindOpen("album"), npCoverSize(),
    NowPlaying.slideshowOn, NowPlaying.quietOn, Library.favOn.composers, JSON.stringify(libSort("tracks")), S.zoneId].join()`),
  '1,0,off,right,true,true,2,false,true,true,{"by":"most_played","asc":false},z2');
  assert.equal(c.document.documentElement.dataset.theme, "dark");
  pick(c, "turns-artist", "off");
  assert.deepEqual(c.run(`[SidePhotos.on.artist, SidePhotos.on.album, localStorage.getItem("roonweb.artistphotos")].join()`), "false,true,off");
  pick(c, "turns-album", "off");
  assert.deepEqual(c.run(`[SidePhotos.on.album, localStorage.getItem("roonweb.albumpictures")].join()`), "false,off");
  pick(c, "theme", "auto");
  assert.equal(c.document.documentElement.dataset.theme, undefined, "follows the device again");
  // Both ways back to where they were
  pick(c, "slideshow", "on"); pick(c, "quiet", "off");
  assert.equal(c.run("NowPlaying.slideshowOn && !NowPlaying.quietOn"), true);
});

test("turning off wide screen layouts greys out where the large picture goes, and keeps it", async (t) => {
  const c = await openChoices(t, { storage: { "roonweb.sidecover.album": "left" } });
  const off = () => ["side-album", "side-artist"].map((id) => c.$$(`input[data-choice="${id}"]`).every((x) => x.disabled));
  assert.deepEqual(off(), [false, false]);
  pick(c, "wide", "off");
  assert.equal(c.window.localStorage.getItem("roonweb.wide"), "off");
  assert.deepEqual(off(), [true, true]);
  assert.equal(shown(c, "side-album"), "left");
  pick(c, "wide", "on");
  assert.deepEqual(off(), [false, false]);
});

test("changes made elsewhere show at once, and the controls aren't redrawn under your hand", async (t) => {
  const c = await openChoices(t);
  const zoneList = c.$('select[data-choice="zone"]'), radio = c.$('input[data-choice="hero-album"][value="0"]');
  c.click("#themeBtn");
  assert.equal(shown(c, "theme"), "dark");
  c.run('setZone("z2")');
  assert.equal(shown(c, "zone"), "z2");
  c.push({ type: "zones", zones: [makeZone(), makeZone({ zone_id: "z2", display_name: "Kitchen" }), makeZone({ zone_id: "z3", display_name: "<b>Den</b>" })] });
  assert.deepEqual([...zoneList.options].map((x) => x.textContent), ["<b>Den</b>", "Kitchen", "Office"]);
  assert.equal(shown(c, "zone"), "z2");
  c.click("#settingsBtn"); // the versions are read again
  await c.until(() => c.callsTo("/api/versions").length === 2);
  assert.equal(c.$('select[data-choice="zone"]'), zoneList);
  assert.equal(c.$('input[data-choice="hero-album"][value="0"]'), radio);
});
