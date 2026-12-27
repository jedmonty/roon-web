"use strict";
// Track lists on playlist and album pages: a playlist shows its tracks as a
// table like My Tracks (full width, album, length, plays …); an album's
// tracks get Length, and Plays / Last played as the page gets wider.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const actions = () => ({ action: "list", list: { title: "Track", count: 4, level: 2, hint: "action_list" }, items: ["Play Now", "Add Next", "Queue", "Start Radio"].map((t, k) => ({ title: t, hint: "action", item_key: `act${k}` })) });

function playlistRoutes(extra = {}) {
  return {
    "/api/browse": (req) => {
      const b = req.body;
      if (b.pop_all) return { action: "list", list: { title: "Playlists", count: 1, level: 0 }, items: [{ title: "Road Trip", subtitle: "3 Tracks", hint: "list", item_key: "pl" }] };
      if (b.item_key === "pl") return { action: "list", list: { title: "Road Trip", subtitle: "3 Tracks", count: 4, level: 1 }, items: [
        { title: "Play Playlist", hint: "action_list", item_key: "play" },
        { title: "Dreams", subtitle: "Fleetwood Mac", hint: "action_list", item_key: "r1", image_key: "imgr" },
        { title: "Hey Jude", subtitle: "The Beatles, Paul McCartney", hint: "action_list", item_key: "r2" },
        { title: "867-5309 (Jenny)", subtitle: "Tommy Tutone", hint: "action_list", item_key: "r3" },
      ] };
      return actions();
    },
    "/api/action": () => ({}),
    "/api/deep/playlist": () => ({ found: true, total: 3, rows: [
      { title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", album_artist: "Fleetwood Mac", length: "4:14", year: 1977, plays: 12, last_played: Date.now() - 3 * 86400000, format: "FLAC 96kHz 24bit" },
      { title: "Hey Jude", artist: "The Beatles", album: "1", album_artist: "Various Artists", length: "7:11", year: 2000, plays: 0, last_played: null, format: null },
    ] }),
    ...extra,
  };
}
async function openPlaylist(c) {
  c.click('[data-action="nav"][data-id="playlists"]');
  await c.until(() => c.$(".card .art[data-i]"));
  c.click(".card .art[data-i]");
  await c.until(() => c.$$(".ftable .frow").length === 3);
}

test("a playlist shows its tracks as a table like My Tracks, using the full width", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: playlistRoutes() });
  t.after(c.close);
  await openPlaylist(c);
  assert.ok(c.$(".page.wide"), "full width");
  assert.deepEqual([...c.$(".ftable .fhead").children].map((e) => e.textContent), ["", "Track name", "Artist", "Album", "Year", "Plays", "Last played", "Format", "Length", ""]);
  // Deep Roon's details fill in: album (a link), length, year, plays, last played
  await c.until(() => c.text(".frow .f-len") === "4:14");
  const [dreams, jude, other] = c.$$(".ftable .frow");
  assert.equal(dreams.querySelector('.f-album [data-action="open-album"]').dataset.title, "Rumours");
  assert.deepEqual([...dreams.querySelectorAll(".f-year, .f-plays, .f-last")].map((e) => e.textContent), ["1977", "12", "3 days ago"]);
  assert.deepEqual([...jude.querySelectorAll('.f-artist [data-action="open-artist"]')].map((b) => b.dataset.name), ["The Beatles"], "the performer, not every credit");
  assert.equal(jude.querySelector('.f-album [data-action="open-album"]').dataset.artist, "Various Artists");
  // A track Deep Roon didn't give still shows Roon's title and artist
  assert.equal(other.querySelector(".f-name").textContent, "867-5309 (Jenny)", "a number-like title doesn't make it an album");
  assert.equal(other.querySelector(".f-artist").textContent, "Tommy Tutone");
  assert.equal(other.querySelector(".f-len").textContent, "");
});

test("a playlist row opens Roon's menu for the track, with Play From Here", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: playlistRoutes() });
  t.after(c.close);
  await openPlaylist(c);
  c.click(c.$$(".ftable .frow")[0]);
  await c.until(() => !c.$("#popover").hidden);
  assert.deepEqual(c.$$("#popover .menu-item span").map((s) => s.textContent), ["Play Now", "Play From Here", "Add Next", "Queue", "Start Radio", "Add to playlist", "Add to Listen Later"]);
  assert.equal(c.callsTo("/api/browse").at(-1).body.item_key, "r1");
});

const names = (c) => c.$$(".ftable .frow .f-name").map((e) => e.textContent);

test("a playlist's columns sort like My Tracks: ▲, then ▼, then back to the playlist's own order", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: playlistRoutes() });
  t.after(c.close);
  await openPlaylist(c);
  await c.until(() => c.text(".frow .f-len") === "4:14");
  assert.deepEqual(names(c), ["Dreams", "Hey Jude", "867-5309 (Jenny)"], "the playlist's order to begin with");
  assert.deepEqual(c.$$(".fhead .fsort").map((b) => b.getAttribute("aria-sort")), Array(6).fill("none"));
  c.click('[data-pl-sort="title"]');
  assert.deepEqual(names(c), ["867-5309 (Jenny)", "Dreams", "Hey Jude"]);
  assert.equal(c.$('[data-pl-sort="title"]').getAttribute("aria-sort"), "ascending");
  assert.equal(c.text('[data-pl-sort="title"] .fsort-arrow'), "▲");
  c.click('[data-pl-sort="title"]');
  assert.deepEqual(names(c), ["Hey Jude", "Dreams", "867-5309 (Jenny)"]);
  assert.equal(c.text('[data-pl-sort="title"] .fsort-arrow'), "▼");
  c.click('[data-pl-sort="title"]');
  assert.deepEqual(names(c), ["Dreams", "Hey Jude", "867-5309 (Jenny)"], "a third click: the playlist's own order");
  assert.equal(c.$('[data-pl-sort="title"]').getAttribute("aria-sort"), "none");
});

test("sorting by plays uses Deep Roon's counts; a track without one stays last either way", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: playlistRoutes() });
  t.after(c.close);
  await openPlaylist(c);
  await c.until(() => c.text(".frow .f-len") === "4:14");
  c.click('[data-pl-sort="most_played"]');
  assert.deepEqual(names(c), ["Hey Jude", "Dreams", "867-5309 (Jenny)"]);
  c.click('[data-pl-sort="most_played"]');
  assert.deepEqual(names(c), ["Dreams", "Hey Jude", "867-5309 (Jenny)"]);
  c.click('[data-pl-sort="artist"]');
  assert.deepEqual(names(c), ["Dreams", "Hey Jude", "867-5309 (Jenny)"], "Fleetwood Mac, The Beatles, Tommy Tutone");
});

test("Play From Here on a sorted playlist plays on in the order shown", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: playlistRoutes({ "/api/play-from-here": () => ({ action: "message", message: "ok", items: [] }) }) });
  t.after(c.close);
  await openPlaylist(c);
  // In the playlist's own order the last track has nothing after it: no Play From Here
  c.click(c.$$(".ftable .frow")[2]);
  await c.until(() => !c.$("#popover").hidden);
  assert.ok(!c.$$("#popover .menu-item span").some((s) => s.textContent === "Play From Here"));
  c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await c.until(() => c.$("#popover").hidden);
  c.click('[data-pl-sort="title"]'); // Jenny, Dreams, Hey Jude
  c.click(c.$$(".ftable .frow")[0]);
  await c.until(() => !c.$("#popover").hidden);
  c.click(c.$$("#popover .menu-item").find((b) => b.textContent.trim() === "Play From Here"));
  await c.until(() => c.callsTo("/api/play-from-here").length === 1);
  const body = c.callsTo("/api/play-from-here")[0].body;
  assert.equal(body.title, "867-5309 (Jenny)");
  assert.deepEqual(body.after, [{ index: 1, title: "Dreams" }, { index: 2, title: "Hey Jude" }]);
});

test("without Deep Roon a playlist still shows its tracks (title and artist)", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: playlistRoutes({ "/api/deep/playlist": () => ({ found: false }) }) });
  t.after(c.close);
  await openPlaylist(c);
  await c.tick(20);
  assert.deepEqual(c.$$(".frow .f-name").map((e) => e.textContent), ["Dreams", "Hey Jude", "867-5309 (Jenny)"]);
  assert.equal(c.$$(".frow .f-len").map((e) => e.textContent).join(""), "");
});

function albumRoutes(items, tracks) {
  return {
    "/api/browse": (req) => {
      const b = req.body;
      if (b.pop_all) return { action: "list", list: { title: "Albums", count: 1, level: 0 }, items: [{ title: "Rumours", subtitle: "Fleetwood Mac", hint: "list", item_key: "al", image_key: "imgr" }] };
      if (b.item_key === "al") return { action: "list", list: { title: "Rumours", subtitle: "Fleetwood Mac", count: items.length + 1, level: 1, image_key: "imgr" }, items: [{ title: "Play Album", hint: "action_list", item_key: "play" }, ...items] };
      return actions();
    },
    "/api/deep/album": () => ({ found: true, title: "Rumours", artist: "Fleetwood Mac", genres: [], tracks }),
  };
}
async function openAlbum(c) {
  c.run('openNav("albums", { browse: true })');
  await c.until(() => c.$(".card .art[data-i]"));
  c.click(".card .art[data-i]");
  await c.until(() => c.$(".rows.album .row"));
}

test("an album's tracks show Length, plus Plays and Last played (as the page gets wider)", async (t) => {
  const items = [
    { title: "1. Second Hand News", subtitle: "Fleetwood Mac", hint: "action_list", item_key: "t1" },
    { title: "2. Dreams", subtitle: "Fleetwood Mac", hint: "action_list", item_key: "t2" },
  ];
  const tracks = [{ n: 1, title: "Second Hand News", length: "2:43", plays: 0, last_played: null }, { n: 2, title: "Dreams", length: "4:14", plays: 7, last_played: Date.now() - 3600000 }];
  const c = await bootClient({ zones: [makeZone()], routes: albumRoutes(items, tracks) });
  t.after(c.close);
  await openAlbum(c);
  assert.deepEqual([...c.$(".rows.album .rhead").children].map((e) => e.textContent), ["", "", "Plays", "Last played", "Length", ""]);
  await c.until(() => c.$$(".rows.album .row .r-len").map((e) => e.textContent).join() === "2:43,4:14");
  assert.deepEqual(c.$$(".rows.album .row .r-plays").map((e) => e.textContent), ["0", "7"]);
  assert.deepEqual(c.$$(".rows.album .row .r-last").map((e) => e.textContent), ["", "1 hour ago"]);
  assert.equal(c.$$(".row").length, 2, "the header isn't a track");
});

test("on a multi-disc album each track gets its own disc's details", async (t) => {
  const items = [
    { title: "1-1 Intro", subtitle: "X", hint: "action_list", item_key: "t1" },
    { title: "2-1 Intro", subtitle: "X", hint: "action_list", item_key: "t2" },
  ];
  const tracks = [{ disc: 1, n: 1, title: "Intro", length: "1:00", plays: 1 }, { disc: 2, n: 1, title: "Intro", length: "2:00", plays: 2 }];
  const c = await bootClient({ zones: [makeZone()], routes: albumRoutes(items, tracks) });
  t.after(c.close);
  await openAlbum(c);
  await c.until(() => c.$$(".rows.album .row .r-len").map((e) => e.textContent).join() === "1:00,2:00");
});

test("a track is removed from a playlist of yours, from its menu, and its row goes", async (t) => {
  let gone = false;
  const base = playlistRoutes(), menu = (c) => c.$$("#popover .menu-item span").map((s) => s.textContent);
  const c = await bootClient({ zones: [makeZone()], routes: { ...base,
    "/api/browse": (req) => {
      const list = () => base["/api/browse"]({ body: { item_key: "pl" } });
      if (!req.body.refresh_list) return base["/api/browse"](req);
      const r = list();
      return { ...r, list: { ...r.list, subtitle: "2 Tracks", count: 3 }, items: r.items.filter((i) => !gone || i.title !== "Hey Jude").map((i) => ({ ...i, item_key: `new-${i.item_key}` })) };
    },
    "/api/deep/playlist": () => ({ ...base["/api/deep/playlist"](), own_key: "0a1b" }),
    "/api/playlists/remove": () => { gone = true; return { ok: true, name: "Road Trip", total: 2 }; },
  } });
  t.after(c.close);
  await openPlaylist(c);
  await c.until(() => c.text(".frow .f-len") === "4:14");
  c.click('[data-pl-sort="title"]'); // the place in the playlist counts, not that on the page
  c.click(c.$$(".ftable .frow").find((r) => r.querySelector(".f-name").textContent === "Hey Jude"));
  await c.until(() => menu(c).includes("Remove from this playlist"));
  assert.equal(menu(c).at(-1), "Remove from this playlist");
  c.click(c.$$("#popover .menu-item").at(-1));
  await c.until(() => c.text("#toast") === "Removed from Road Trip: Hey Jude");
  const { playlist, at, track } = c.callsTo("/api/playlists/remove")[0].body;
  assert.deepEqual([playlist, at, track.title, track.album], ["0a1b", 1, "Hey Jude", "1"]);
  await c.until(() => /2 Tracks/.test(c.text(".page")));
  assert.deepEqual(c.$$(".ftable .frow .f-name").map((e) => e.textContent), ["867-5309 (Jenny)", "Dreams"]);
  assert.deepEqual(c.$$(".ftable .frow .f-len").map((e) => e.textContent), ["", "4:14"], "the others keep their details");
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(cur().items.map((i) => i.item_key))")), ["new-play", "new-r1", "new-r3"], "Roon's new keys");
});

test("a long playlist's later tracks get their details too, as they're loaded", async (t) => {
  const N = 350, name = (n) => `Song ${n}`;
  const all = [{ title: "Play Playlist", hint: "action_list", item_key: "play" }, ...Array.from({ length: N }, (_, n) => ({ title: name(n), subtitle: "X", hint: "action_list", item_key: `s${n}` }))];
  const base = playlistRoutes();
  const c = await bootClient({ zones: [makeZone()], routes: { ...base,
    "/api/browse": (req) => (req.body.item_key === "pl" ? { action: "list", list: { title: "Road Trip", count: all.length, level: 1 }, items: all.slice(0, 200) } : base["/api/browse"](req)),
    "/api/load": (req) => ({ offset: req.body.offset, items: all.slice(req.body.offset, req.body.offset + 100) }),
    // Four in a row that Deep Roon calls something else don't put the rest out of step
    "/api/deep/playlist": () => ({ found: true, total: N, rows: Array.from({ length: N }, (_, n) => ({ title: n >= 50 && n < 54 ? "Other" : name(n), artist: "X", album: `Album ${n}` })) }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="playlists"]');
  await c.until(() => c.$(".card .art[data-i]"));
  c.click(".card .art[data-i]");
  await c.until(() => c.run("!!cur().trackInfo && cur().items.length >= 200"));
  while (c.run("hasMore(cur())")) await c.run("loadMore(cur())");
  const album = (n) => c.run(`(cur().trackInfo.get(${n + 1}) || {}).album`);
  assert.deepEqual([0, 49, 51, 54, 199, 250, N - 1].map(album), ["Album 0", "Album 49", undefined, "Album 54", "Album 199", "Album 250", `Album ${N - 1}`]);
  assert.equal(c.$(`.frow[data-i="${N}"] .f-album`).textContent, `Album ${N - 1}`);
});
