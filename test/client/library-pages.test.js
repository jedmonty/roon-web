"use strict";
// My Albums, My Artists and My Tracks: Deep Roon lists that can be sorted by
// their columns, filtered to favourites (albums, tracks), and played from.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");
const { startServer, stopServer } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");

let env;
test.before(async () => { env = await startServer({ zones: [makeZone()], deep: libraryTools() }); });
test.after(stopServer);

// 250 tracks instead of the small library (to test paging), and back again
const { stubDeep } = require("../helpers/server");
function stubDeepBig(on = true) { stubDeep(env.deep, libraryTools(on ? { big: 250 } : {})); }

const open = async (c, id) => { c.click(`[data-action="nav"][data-id="${id}"]`); await c.until(() => c.run("cur().kind") === "favs" && c.run("cur().items")); };
const titles = (c, sel) => c.$$(sel).map((e) => e.textContent.trim());
const lastDeep = (tool) => env.deep.calls.filter((x) => x.tool === tool).at(-1).args;

/* ---------- My Albums ---------- */

test("My Albums is a grid sorted by album title, A to Z, by default", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "albums");
  assert.equal(c.text(".page-title"), "Albums");
  assert.equal(c.text(".page-sub"), "3 albums");
  assert.deepEqual(titles(c, ".grid .card-title"), ["Abbey Road", "Hounds of Love", "Rumours"]);
  assert.deepEqual(titles(c, ".fsortbar .fsort"), ["Album▲", "Artist", "Year", "Recently added", "Most played"]);
  assert.deepEqual(lastDeep("roon_library"), { sort: "title", ascending: true, limit: 100, offset: 0 });
});

test("Albums, Artists, Composers and Tracks go from edge to edge, also while loading; Playlists keep their limit", async (t) => {
  let answer;
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: { "/api/browse": async () => {
    await new Promise((done) => { answer = done; });
    return { action: "list", list: { title: "L", count: 1, level: 0 }, items: [{ title: "Bach", hint: "list", item_key: "1" }] };
  } } });
  t.after(c.close);
  const full = () => c.$(".page").classList.contains("full");
  for (const [id, want] of [["albums", true], ["artists", true], ["tracks", true]]) { await open(c, id); assert.equal(full(), want, id); }
  for (const [id, want] of [["composers", true], ["playlists", false]]) {
    c.click(`[data-action="nav"][data-id="${id}"]`);
    await c.until(() => answer);
    assert.deepEqual([!!c.$(".page .spinner"), full()], [true, want], `${id}, still loading: its heading doesn't move when the list comes`);
    answer(); answer = null;
    await c.until(() => c.$(".grid .card"));
    assert.equal(full(), want, id);
  }
  // Without Deep Roon, Albums and Artists are Roon's own lists
  for (const id of ["albums", "artists"]) {
    c.run(`openNav("${id}", { browse: true }); 0`);
    await c.until(() => answer);
    answer(); answer = null;
    await c.until(() => c.run("cur().kind") === "list");
    assert.equal(full(), true, `${id}, from Roon`);
  }
});

test("My Albums sorts by Year; a second click reverses; the order is remembered", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "albums");
  c.click('[data-fav-sort="released"]');
  await c.until(() => c.text(".grid .card-title") === "Abbey Road" && c.text(".fsort.on") === "Year▲");
  assert.deepEqual(titles(c, ".grid .card-title"), ["Abbey Road", "Rumours", "Hounds of Love"]);
  c.click('[data-fav-sort="released"]');
  await c.until(() => c.text(".fsort.on") === "Year▼" && c.text(".grid .card-title") === "Hounds of Love");
  assert.deepEqual(JSON.parse(c.window.localStorage.getItem("roonweb.sort.albums")), { by: "released", asc: false });
  assert.equal(c.$(".fsort.on").getAttribute("aria-sort"), "descending");
});

test("the heart shows only favourite albums, and only on My Albums", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], storage: { "roonweb.sort.albums": JSON.stringify({ by: "title", asc: true }) } });
  t.after(c.close);
  await open(c, "albums");
  assert.equal(c.$(".fav-toggle").getAttribute("aria-pressed"), "false");
  c.click(".fav-toggle");
  await c.until(() => c.text(".page-sub") === "2 favourite albums");
  assert.deepEqual(titles(c, ".grid .card-title"), ["Hounds of Love", "Rumours"]);
  assert.equal(c.$(".fav-toggle").getAttribute("aria-pressed"), "true");
  assert.equal(lastDeep("roon_library").favorites, true);
  assert.equal(c.window.localStorage.getItem("roonweb.fav.albums"), "on");
  // Tracks remembers its own choice: still showing everything
  await open(c, "tracks");
  assert.equal(c.$(".fav-toggle").getAttribute("aria-pressed"), "false");
  assert.equal(c.window.localStorage.getItem("roonweb.fav.tracks"), null);
});

test("an album card opens the album page; its play button plays it on the zone", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "albums");
  c.click(c.$$(".grid [data-fav-play]")[2]); // Rumours
  await c.until(() => env.deep.calls.some((x) => x.tool === "roon_play"));
  assert.deepEqual(lastDeep("roon_play"), { key: "101", zone: "Office", mode: "now" });
  await c.until(() => /Playing Rumours/.test(c.text("#toast")));
  c.click(c.$$(".grid [data-fav-open]")[0]);
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Abbey Road"));
});

test("the … on an album's cover offers Play Now, Add Next, Queue and Start Radio", async (t) => {
  const found = [];
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: {
    "/api/browse": ({ body: b }) => {
      found.push(b.input || b.item_key);
      if (b.pop_all) return { action: "list", list: { title: "Search", level: 0 }, items: [{ title: "Albums", subtitle: "2 Results", hint: "list", item_key: "cat" }] };
      if (b.item_key === "cat") return { action: "list", list: { title: "Albums", level: 1 }, items: [
        { title: "Rumours", subtitle: "A Tribute Band", hint: "list", item_key: "other" }, { title: "Rumours", subtitle: "Fleetwood Mac", hint: "list", item_key: "rum" }] };
      return { action: "list", list: { title: "Rumours", level: 2 }, items: [
        { title: "Play Album", hint: "action_list", item_key: "play" }, { title: "1. Second Hand News", hint: "action_list", item_key: "t1" }] };
    },
    "/api/quickplay": () => ({ action: "message" }),
  } });
  t.after(c.close);
  await open(c, "albums");
  const menu = () => c.click(c.$$(".grid .cover-more")[2]); // Rumours
  const pick = (title) => c.click(c.$$("#popover .menu-item").find((b) => b.textContent.trim() === title));
  menu();
  assert.equal(c.text("#popover .pop-title"), "Rumours");
  assert.deepEqual(titles(c, "#popover .menu-item"), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to Listen Later"]);
  for (const [title, mode, said] of [["Add Next", "next", "Add Next: Rumours"], ["Queue", "queue", "Queued Rumours"], ["Play Now", "now", "Playing Rumours"]]) {
    const before = env.deep.calls.filter((x) => x.tool === "roon_play").length;
    if (c.$("#popover").hidden) menu();
    pick(title);
    await c.until(() => env.deep.calls.filter((x) => x.tool === "roon_play").length === before + 1);
    assert.deepEqual(lastDeep("roon_play"), { key: "101", zone: "Office", mode });
    await c.until(() => c.text("#toast").startsWith(said)); // its answer is in: a late one would replace the next message
  }
  // Deep Roon has no radio for an album: that goes through Roon's own list, for the same artist's album
  menu(); pick("Start Radio");
  await c.until(() => c.callsTo("/api/quickplay").length);
  assert.deepEqual(found, ["Rumours", "cat", "rum"]);
  const { item_key, action } = c.callsTo("/api/quickplay")[0].body;
  assert.deepEqual({ item_key, action }, { item_key: "play", action: "Start Radio" });
  await c.until(() => c.text("#toast") === "Start Radio: Rumours");
});

test("Start Radio never plays someone else's album of the same name", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: {
    "/api/browse": ({ body: b }) => b.pop_all
      ? { action: "list", list: { title: "Search", level: 0 }, items: [{ title: "Albums", subtitle: "1 Result", hint: "list", item_key: "cat" }] }
      : { action: "list", list: { title: "Albums", level: 1 }, items: [{ title: "Rumours", subtitle: "A Tribute Band", hint: "list", item_key: "other" }] },
  } });
  t.after(c.close);
  await open(c, "albums");
  c.click(c.$$(".grid .cover-more")[2]);
  c.click(c.$$("#popover .menu-item").find((b) => b.textContent.trim() === "Start Radio"));
  await c.until(() => /Couldn’t find “Rumours” in Roon to start its radio/.test(c.text("#toast")));
  assert.equal(c.callsTo("/api/quickplay").length, 0);
});

/* ---------- My Artists ---------- */

test("My Artists sorts by Name or Albums and has round photos", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "artists");
  assert.equal(c.text(".page-sub"), "3 artists");
  assert.ok(c.$(".grid .card.round"));
  assert.deepEqual(titles(c, ".fsortbar .fsort"), ["Name▲", "Albums"]);
  assert.deepEqual(titles(c, ".grid .card-title"), ["Fleetwood Mac", "Kate Bush", "The Beatles"]);
  assert.deepEqual(titles(c, ".grid .card-sub"), ["7 albums", "3 albums", "12 albums"]);
  c.click('[data-fav-sort="albums"]'); c.click('[data-fav-sort="albums"]');
  await c.until(() => c.text(".fsort.on") === "Albums▼" && c.text(".grid .card-title") === "The Beatles");
  assert.deepEqual(titles(c, ".grid .card-title"), ["The Beatles", "Fleetwood Mac", "Kate Bush"]);
});

test("the heart on My Artists shows only favourite artists", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "artists");
  assert.equal(c.$(".fav-toggle").getAttribute("aria-pressed"), "false");
  c.click(".fav-toggle");
  await c.until(() => c.text(".page-sub") === "1 favourite artist");
  assert.deepEqual(titles(c, ".grid .card-title"), ["Fleetwood Mac"]);
  assert.equal(lastDeep("roon_artists").favorites, true);
  assert.equal(c.window.localStorage.getItem("roonweb.fav.artists"), "on");
  assert.ok(c.callsTo("/api/favourites").at(-1).query.refresh === "1", "the click reads the list afresh");
});

test("clicking an artist opens their page by name", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "artists");
  c.click(c.$$(".art[data-lib-artist]")[1]);
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Kate Bush"));
});

test("an artist Roon can't find by name falls back to search results, with a note", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "artists");
  c.click(c.$$(".art[data-lib-artist]")[0]); // the fake Core's search finds no artists
  await c.until(() => /Couldn’t open “Fleetwood Mac” directly; showing search results/.test(c.text("#toast")));
  await c.until(() => c.callsTo("/api/search-overview").some((x) => x.body.query === "Fleetwood Mac"));
});

/* ---------- My Tracks ---------- */

test("My Tracks is a table: Track name, Artist, Album sort; Length doesn't", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "tracks");
  assert.equal(c.text(".page-sub"), "4 tracks · counting your plays…");
  const head = c.$(".ftable .fhead");
  assert.deepEqual([...head.querySelectorAll("[data-fav-sort]")].map((b) => b.dataset.favSort),
    ["title", "artist", "album", "released", "most_played", "last_played"]);
  assert.equal(head.querySelector(".f-len-head").textContent, "Length");
  assert.equal(head.querySelector(".f-len-head [data-fav-sort]"), null);
  assert.equal(head.querySelector(".f-format [data-fav-sort]"), null, "Format isn't sortable");
  assert.deepEqual(titles(c, ".frow .f-name"), ["Come Together", "Dreams", "Hey Jude", "Running Up That Hill"]);
  // the track's own artist, not the compilation's "Various Artists"
  assert.equal(c.$$(".frow")[2].querySelector(".f-artist").textContent, "The Beatles");
});

test("a track's artist and album open their own pages (not the track's menu)", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "tracks");
  const heyJude = c.$$(".frow")[2];
  const artist = heyJude.querySelector('.f-artist [data-action="open-artist"]');
  assert.equal(artist.dataset.name, "The Beatles");
  const album = heyJude.querySelector('.f-album [data-action="open-album"]');
  // A compilation: looked up as Various Artists' album "1", not The Beatles'
  assert.deepEqual([album.dataset.title, album.dataset.artist], ["1", "Various Artists"]);
  c.click(artist);
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "The Beatles"));
  assert.equal(c.$("#popover").hidden, true, "the row's menu didn't open");
  // An album by one artist is looked up with that artist
  await open(c, "tracks");
  const dreams = c.$$(".frow")[1].querySelector('.f-album [data-action="open-album"]');
  assert.deepEqual([dreams.dataset.title, dreams.dataset.artist], ["Rumours", "Fleetwood Mac"]);
});

test("My Tracks columns come in the order Year, Plays, Last played, Format, Size (before Length)", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "tracks");
  const cls = [...c.$(".frow").children].map((e) => e.className.split(" ").pop());
  assert.deepEqual(cls, ["f-art", "f-title", "f-artist", "f-album", "f-year", "f-plays", "f-last", "f-format", "f-size", "f-len", "h-more", "f-play"]);
  assert.ok(c.$(".ftable.sized"), "with room for the size");
  const headCls = [...c.$(".fhead").children].map((e) => (e.className.split(" ").pop() || e.tagName));
  assert.deepEqual(headCls.slice(4, 10), ["f-year", "f-plays", "f-last", "f-format", "f-size", "f-len-head"]);
  assert.equal(c.run("[75282854, 300, null, undefined].map(fmtKB).join()"), "73,518 KB,1 KB,,");
});

test("sorting My Tracks by Artist asks Roon for that order and remembers it", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "tracks");
  c.click('[data-fav-sort="artist"]');
  await c.until(() => c.text(".fsort.on") === "Artist▲" && c.text(".frow .f-name") === "Dreams");
  assert.deepEqual(lastDeep("roon_tracks"), { sort: "artist", ascending: true, limit: 100, offset: 0 });
  assert.deepEqual(JSON.parse(c.window.localStorage.getItem("roonweb.sort.tracks")), { by: "artist", asc: true });
  c.click('[data-fav-sort="artist"]');
  await c.until(() => c.text(".fsort.on") === "Artist▼" && lastDeep("roon_tracks").ascending === false);
  // Z to A: The Beatles (×2), Kate Bush, Fleetwood Mac
  await c.until(() => c.$$(".frow .f-artist").map((e) => e.textContent).join() === "The Beatles,The Beatles,Kate Bush,Fleetwood Mac");
});

test("the heart on My Tracks shows only favourite tracks", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "tracks");
  c.click(".fav-toggle");
  await c.until(() => c.text(".page-sub") === "2 favourite tracks · counting your plays…");
  assert.deepEqual(titles(c, ".frow .f-name"), ["Dreams", "Running Up That Hill"]);
  assert.equal(c.window.localStorage.getItem("roonweb.fav.tracks"), "on");
});

test("a track's menu plays it, plays from it (the next 60), or queues it", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "tracks");
  c.click(c.$$(".frow")[1]); // Dreams
  await c.until(() => !c.$("#popover").hidden);
  assert.deepEqual(titles(c, "#popover .menu-item span"), ["Play Now", "Play From Here", "Add Next", "Queue", "Add to playlist", "Add to Listen Later"]);
  c.click(c.$$("#popover .menu-item")[1]);
  await c.until(() => env.deep.calls.some((x) => x.tool === "roon_play_tracks"));
  assert.deepEqual(lastDeep("roon_play_tracks"), { keys: ["301", "304", "303"], zone: "Office", mode: "now" });
  c.click(c.$$(".frow")[3].querySelector("[data-fav-more]")); // last row
  await c.until(() => !c.$("#popover").hidden);
  assert.deepEqual(titles(c, "#popover .menu-item span"), ["Play Now", "Add Next", "Queue", "Add to playlist", "Add to Listen Later"]);
  c.click(c.$$("#popover .menu-item")[2]);
  await c.until(() => lastDeep("roon_play_tracks").mode === "queue");
  assert.deepEqual(lastDeep("roon_play_tracks").keys, ["303"]);
});

test("scrolling to the end adds the next page to the table without redrawing it", async (t) => {
  stubDeepBig();
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(async () => { await c.close(); stubDeepBig(false); });
  await open(c, "tracks");
  assert.equal(c.$$(".frow").length, 100);
  const first = c.$(".frow");
  await c.run("loadFavourites(cur(), false)");
  assert.equal(c.$$(".frow").length, 200);
  assert.equal(c.$(".frow"), first, "the rows already shown stay as they are");
  assert.equal(c.$$(".frow")[150].dataset.favTrack, "150");
  assert.ok(c.$("#fSentinel"), "more to come");
  await c.run("loadFavourites(cur(), false)");
  assert.equal(c.$$(".frow").length, 250);
  assert.equal(c.$("#fSentinel"), null, "the end: no more loading");
  assert.equal(c.$("#view .spinner"), null);
});

test("list covers ask the connector for a small version", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await open(c, "tracks");
  assert.equal(c.$(".frow img").getAttribute("src"), "/api/dimage/imga?w=128");
  await open(c, "albums");
  assert.match(c.$(".grid img").getAttribute("src"), /^\/api\/dimage\/\w+\?w=400$/);
  // Roon's own (official API) images are already sized: left alone
  assert.equal(c.run(`thumb("https://x.example/a.jpg", 128)`), "https://x.example/a.jpg");
});

test("long lists let the browser skip off-screen rows (CSS)", () => {
  const css = require("fs").readFileSync(require("path").join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.frow, \.hrow \{ content-visibility: auto; contain-intrinsic-size: auto 50px; \}/);
});

test("the table header is pinned while scrolling (sticky)", () => {
  const css = require("fs").readFileSync(require("path").join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.ftable \.fhead \{[^}]*position: sticky;[^}]*top: 0/);
  assert.match(css, /\.fsortbar \{[^}]*position: sticky;[^}]*top: 0/);
});

test("without Deep Roon, Composers with the heart on says why it's empty, and the heart still turns off", async (t) => {
  const list = (body) => (body.favorites ? { list: { title: "Composers", count: 0, level: 0, note: "Favourites need Deep Roon." }, items: [] }
    : { list: { title: "Composers", count: 1, level: 0 }, items: [{ title: "Bach", hint: "list", item_key: "1" }] });
  const c = await bootClient({ zones: [makeZone()], storage: { "roonweb.fav.composers": "on" }, routes: { "/api/browse": (r) => ({ action: "list", ...list(r.body) }) } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="composers"]');
  await c.until(() => c.text("#listBody .empty") === "Favourites need Deep Roon.");
  c.click('[data-action="fav-toggle"]');
  await c.until(() => /Bach/.test(c.text("#listBody")));
});

test("without Deep Roon, My Tracks falls back to Roon's own list", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: { "GET /api/favourites": () => ({ __status: 503, body: { error: "Deep Roon isn’t running" } }) } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.run("cur().kind") === "list");
  assert.equal(c.text(".page-title"), "Tracks");
  assert.equal(c.$(".ftable"), null);
});
