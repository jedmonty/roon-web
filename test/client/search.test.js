"use strict";
// Search results: the top result, a section per kind (up to 6 each, "More"),
// tracks with album / artist / length and their own menu, and the filter box.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const overview = {
  top: { title: "Dreams", subtitle: "Fleetwood Mac", hint: "action_list", image_key: "t1" },
  sections: [
    { title: "Artists", total: 2, items: [{ title: "Fleetwood Mac", subtitle: "7 Albums", hint: "list" }, { title: "The Cranberries", subtitle: "3 Albums", hint: "list" }] },
    { title: "Albums", total: 9, items: Array.from({ length: 9 }, (_, i) => ({ title: `Album ${i + 1}`, subtitle: "Someone", hint: "list", image_key: `a${i}` })) },
    { title: "Tracks", total: 2, items: [
      { title: "Dreams", subtitle: "Fleetwood Mac", hint: "action_list", album: "Rumours", length: "4:14" },
      { title: "Dreams", subtitle: "The Cranberries", hint: "action_list", album: "Everybody Else", length: "4:31" },
    ] },
  ],
};

async function search(c, q) {
  c.$("#searchInput").value = q;
  c.$("#searchForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => c.$(".sr-section"));
}
const boot = () => bootClient({ zones: [makeZone()], routes: {
  "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
  "/api/search-overview": () => overview,
  "/api/search-action": () => ({ action: "message", message: "Added next" }),
} });

test("search shows the top result and a section per kind", async (t) => {
  const c = await boot();
  t.after(c.close);
  await search(c, "dreams");
  assert.equal(c.text(".sr-top-name"), "Dreams");
  assert.equal(c.text(".sr-kind"), "Track");
  assert.equal(c.text(".sr-top-sub"), "Fleetwood Mac");
  assert.deepEqual(c.$$(".sr-section h2").map((h) => h.textContent), ["Artists", "Albums", "Tracks"]);
  assert.ok(c.$(".sr-item.round"), "artists are round");
});

test("each section shows up to 6, with More (and the total) when there are more", async (t) => {
  const c = await boot();
  t.after(c.close);
  await search(c, "dreams");
  const albums = c.$$(".sr-section")[1];
  assert.equal(albums.querySelectorAll(".sr-item:not([hidden])").length, 6);
  assert.equal(albums.querySelector(".more-btn").textContent, "More (9)");
  assert.equal(c.$$(".sr-section")[0].querySelector(".more-btn").hidden, true);
});

test("the results fill the page: more of each in whole rows, and short sections share a line", async (t) => {
  const c = await boot();
  t.after(c.close);
  const lay = (cols, top, ...sections) => JSON.parse(c.run(`JSON.stringify(srLayout(${cols}, ${top}, ${JSON.stringify(sections)}).map((p) => [p.at, p.span, p.show]))`));
  const s = (have, total = have, rows = 2) => ({ have, total, rows });
  assert.deepEqual([350, 900, 1322, 1962, 2302].map((w) => c.run(`srColumns(${w})`)), [1, 3, 4, 6, 7]);
  // Beside the top result, then two rows of albums and three of tracks across the page
  assert.deepEqual(lay(6, true, s(24, 90), s(24, 90), s(24, 90, 3)), [[3, 4, 8], [1, 6, 12], [1, 6, 18]]);
  assert.deepEqual(lay(7, true, s(1), s(24, 90)), [[3, 1, 1], [4, 4, 8]], "one artist leaves its line to the albums");
  assert.deepEqual(lay(6, true, s(3), s(10)), [[3, 3, 3], [1, 6, 10]], "no room for ten in one column; all of them, the last row not full");
  assert.deepEqual(lay(6, false, s(2), s(1), s(2)), [[1, 2, 2], [3, 1, 1], [4, 2, 2]]);
  assert.deepEqual(lay(4, true, s(8, 9)), [[3, 2, 4]], "whole rows only when there's more");
  assert.deepEqual(lay(5, false, s(3), s(24, 90)), [[1, 3, 3], [1, 5, 10]], "but not squeezed into two columns further down");
  // Narrow: as it was, six of each
  assert.deepEqual(lay(1, true, s(24, 90), s(2)), [[1, 1, 6], [1, 1, 2]]);
  assert.deepEqual(lay(3, true, s(24, 90)), [[1, 3, 6]]);
  // Nothing overlaps or sticks out, whatever there is
  for (let cols = 4; cols <= 12; cols++) for (let a = 1; a <= 24; a += 3) for (let b = 1; b <= 24; b += 4) {
    let free = 3;
    for (const [at, span, show] of lay(cols, true, s(a), s(b, 99), s(b))) {
      assert.ok(span >= 1 && show >= 1 && at + span - 1 <= cols && (at === free || at === 1), `${cols}: ${a}, ${b}`);
      free = at + span;
    }
  }
});

test("tracks show their album, artist and length, and have a menu", async (t) => {
  const c = await boot();
  t.after(c.close);
  await search(c, "dreams");
  const tr = c.$$(".sr-track")[1];
  assert.equal(tr.querySelector(".sr-track-title").textContent, "Dreams");
  assert.equal(tr.querySelector(".sr-len").textContent, "4:31");
  assert.match(tr.querySelector(".sr-track-lines").textContent, /on Everybody Else[\s\S]*by The Cranberries/);
  c.click(tr.querySelector(".row-more"));
  await c.until(() => !c.$("#popover").hidden);
  assert.deepEqual(c.$$("#popover .menu-item span").map((s) => s.textContent), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to playlist", "Add to Listen Later"]);
  c.click(c.$$("#popover .menu-item")[1]);
  await c.until(() => c.callsTo("/api/search-action").length);
  const b = c.callsTo("/api/search-action")[0].body;
  assert.deepEqual({ query: b.query, section: b.section, index: b.index, title: b.title, action: b.action },
    { query: "dreams", section: "Tracks", index: 1, title: "Dreams", action: "Add Next" });
  await c.until(() => c.text("#toast") === "Added next");
});

test("there's no Filter box (it only filtered the few results shown); no results says so", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => ({ top: null, sections: [] }),
  } });
  t.after(c.close);
  c.$("#searchInput").value = "zzqxv";
  c.$("#searchForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => c.text("#srBody") === "No results.");
  assert.equal(c.$("#srFilter"), null);
});

test("the top result is labelled by the connector's kind (Bach is a composer), or a good guess", async (t) => {
  const tops = [
    [{ title: "Johann Sebastian Bach", subtitle: "59 Compositions", hint: "list", kind: "Composer" }, "Composer", true],
    [{ title: "Johann Sebastian Bach", subtitle: "59 Compositions", hint: "list" }, "Composer", true], // an older connector: guessed
    [{ title: "Kind of Blue", subtitle: "Miles Davis", hint: "list", kind: "Album" }, "Album", false],
    [{ title: "John Lennon", subtitle: "2 Albums", hint: "list" }, "Artist", true],
  ];
  for (const [top, kind, round] of tops) {
    const c = await bootClient({ zones: [makeZone()], routes: {
      "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
      "/api/search-overview": () => ({ top, sections: [] }),
    } });
    try {
      c.$("#searchInput").value = "x";
      c.$("#searchForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
      await c.until(() => c.$(".sr-kind"));
      assert.equal(c.text(".sr-kind"), kind, top.title);
      assert.equal(c.$(".sr-top-art").classList.contains("round"), round, `${top.title}: round`);
    } finally { c.close(); }
  }
});

test("play buttons: on each album and artist result, and Play now (with its menu) on the top result", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => JSON.parse(JSON.stringify(overview)),
    "/api/search-action": () => ({ action: "message", message: "Playing" }),
  } });
  t.after(c.close);
  await search(c, "dreams");
  const sections = c.$$(".sr-section");
  assert.equal(sections[0].querySelectorAll(".sr-play").length, 2, "each artist");
  assert.equal(sections[1].querySelectorAll(".sr-item:not([hidden]) .sr-play").length, 6, "each album shown");
  assert.equal(c.$$(".sr-item")[0].tagName, "DIV", "a card of buttons, not a button holding buttons");

  c.click(sections[1].querySelectorAll(".sr-play")[2]);
  await c.until(() => c.callsTo("/api/search-action").length === 1);
  const a = c.callsTo("/api/search-action")[0].body;
  assert.deepEqual({ section: a.section, index: a.index, title: a.title, action: a.action, query: a.query },
    { section: "Albums", index: 2, title: "Album 3", action: undefined, query: "dreams" }, "no action: Play Now, or the first way to play there is");
  await c.until(() => c.text("#toast") === "Playing");

  c.click('[data-action="sr-top-play"]');
  await c.until(() => c.callsTo("/api/search-action").length === 2);
  assert.deepEqual(c.callsTo("/api/search-action")[1].body.top, true);
  assert.equal(c.callsTo("/api/search-action")[1].body.title, "Dreams");

  c.click('[data-action="sr-top-menu"]');
  await c.until(() => !c.$("#popover").hidden);
  assert.deepEqual(c.$$("#popover .menu-item span").map((s) => s.textContent), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to playlist", "Add to Listen Later"]);
  c.click(c.$$("#popover .menu-item")[2]);
  await c.until(() => c.callsTo("/api/search-action").length === 3);
  const q = c.callsTo("/api/search-action")[2].body;
  assert.deepEqual({ top: q.top, title: q.title, action: q.action }, { top: true, title: "Dreams", action: "Queue" });
});

test("a composer as the top result opens the composer's page, as from the Composers section", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": (req) => (req.body.item_key === "bach"
      ? { action: "list", list: { title: "Johann Sebastian Bach", subtitle: "59 Compositions", level: 1, count: 1 }, items: [{ title: "Mass in B minor, BWV 232", hint: "list", item_key: "mass" }] }
      : { action: "list", list: { title: "Search", level: 0, count: 2 }, items: [
        { title: "Johann Sebastian Bach", subtitle: "59 Compositions", hint: "list", item_key: "bach" },
        { title: "Composers", subtitle: "1 Result", hint: "list", item_key: "composers" },
      ] }),
    "/api/search-overview": () => ({ top: { title: "Johann Sebastian Bach", subtitle: "59 Compositions", hint: "list", kind: "Composer" }, sections: [] }),
    "/api/deep/artist": () => ({ found: false }),
  } });
  t.after(c.close);
  c.$("#searchInput").value = "bach";
  c.$("#searchForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => c.$(".sr-top-name"));
  c.click(".sr-top-name");
  await c.until(() => /Mass in B minor/.test(c.text("#view")));
  assert.equal(c.run("cur().round"), true, "the person's page (photo, biography), not a bare list");
  assert.equal(c.window.location.hash, "#/search/bach/@Johann%20Sebastian%20Bach");
});

test("without a zone picked, a play button says so instead of playing", async (t) => {
  const c = await bootClient({ zones: [], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => JSON.parse(JSON.stringify(overview)),
  } });
  t.after(c.close);
  await search(c, "dreams");
  c.click(c.$(".sr-play"));
  await c.until(() => !c.$("#toast").hidden);
  assert.equal(c.text("#toast"), "Pick a zone first");
  assert.equal(c.callsTo("/api/search-action").length, 0);
});

test("a track's artists and album, and an album's artists, are links to their pages", async (t) => {
  const linked = {
    top: null,
    sections: [
      { title: "Albums", total: 2, items: [
        { title: "Rumours", subtitle: "Fleetwood Mac", hint: "list", image_key: "a1" },
        { title: "Hi-Res Masters", subtitle: "Various Artists", hint: "list" },
      ] },
      { title: "Tracks", total: 1, items: [
        { title: "Hallelujah", subtitle: "Jeff Buckley, Leonard Cohen", hint: "action_list", album: "VA - Hi-Res Masters, 1990s", album_artist: "Various Artists", length: "6:53" },
      ] },
    ],
  };
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => JSON.parse(JSON.stringify(linked)),
    "/api/deep/artist": () => ({ found: false }),
  } });
  t.after(c.close);
  await search(c, "hallelujah");

  // Tracks: each credited name, and the album (with whose album it is)
  const tr = c.$(".sr-track");
  assert.deepEqual([...tr.querySelectorAll('[data-action="open-artist"]')].map((b) => b.dataset.name), ["Jeff Buckley", "Leonard Cohen"]);
  const al = tr.querySelector('[data-action="open-album"]');
  assert.deepEqual({ title: al.dataset.title, artist: al.dataset.artist }, { title: "VA - Hi-Res Masters, 1990s", artist: "Various Artists" });

  // Albums: the cover and name open the album; the artist opens the artist
  const [rumours, va] = c.$$(".sr-section")[0].querySelectorAll(".sr-item");
  assert.equal(rumours.tagName, "DIV", "a card of buttons, not a button holding links");
  assert.deepEqual([...rumours.querySelectorAll('[data-action="sr-open"]')].map((b) => b.dataset.title), ["Rumours", "Rumours"]);
  assert.equal(rumours.querySelector('.sr-sub [data-action="open-artist"]').dataset.name, "Fleetwood Mac");
  assert.equal(va.querySelector('[data-action="open-artist"]'), null, "Various Artists isn't an artist page");
  assert.equal(va.querySelector(".sr-sub").textContent, "Various Artists");

  // Clicking an artist opens their page (looked up by name)
  c.click(rumours.querySelector('[data-action="open-artist"]'));
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Fleetwood Mac"));
  assert.equal(c.callsTo("/api/search-action").length, 0, "no play action");
});

test("results show at once; each track's album and length fill in when they arrive", async (t) => {
  const plain = {
    top: null,
    sections: [{ title: "Tracks", total: 2, items: [
      { title: "Hallelujah", subtitle: "Jeff Buckley, Leonard Cohen", hint: "action_list" },
      { title: "Hallelujah", subtitle: "Jeff Buckley, Leonard Cohen", hint: "action_list" },
    ] }],
  };
  let release;
  const details = new Promise((r) => { release = r; });
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => JSON.parse(JSON.stringify(plain)),
    "/api/search-track-details": () => details,
  } });
  t.after(c.close);
  await search(c, "hallelujah");
  assert.equal(c.callsTo("/api/search-overview")[0].body.details, false, "Roon's results alone, without waiting for Deep Roon");
  assert.equal(c.$$(".sr-track").length, 2, "shown straight away");
  assert.equal(c.$(".sr-len"), null, "no lengths yet");
  await c.until(() => c.callsTo("/api/search-track-details").length);
  assert.deepEqual(c.callsTo("/api/search-track-details")[0].body,
    { query: "hallelujah", tracks: plain.sections[0].items.map(({ title, subtitle }) => ({ title, subtitle })) });
  release({ tracks: [{ album: "Grace", length: "6:53" }, { album: "Hi-Res Masters", length: "6:53" }] });
  await c.until(() => c.$$(".sr-len").length === 2);
  assert.match(c.$$(".sr-track")[0].textContent, /on Grace/);
  assert.match(c.$$(".sr-track")[1].textContent, /on Hi-Res Masters/);
});

test("without the details (an older connector, or no Deep Roon) tracks still show", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => ({ top: null, sections: [{ title: "Tracks", total: 1, items: [{ title: "Dreams", subtitle: "Fleetwood Mac", hint: "action_list" }] }] }),
    "/api/search-track-details": () => ({ __status: 404, body: { error: "Cannot POST" } }),
  } });
  t.after(c.close);
  await search(c, "dreams");
  await c.until(() => c.callsTo("/api/search-track-details").length);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(c.$$(".sr-track").length, 1);
  assert.equal(c.$("#toast").hidden, true, "no error shown for it");
});

test("a track as the top result: its artists are links, and its best version's album is shown", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => ({ ...overview, top: { ...overview.top, subtitle: "Fleetwood Mac, Stevie Nicks" } }),
    "/api/search-best-version": () => ({ best: { album: "Rumours", album_artist: "Fleetwood Mac", format: "FLAC 96kHz 24bit", key: "301", image_src: "/api/dimage/best1", versions: 3 } }),
    "/api/favourites/play": () => ({ ok: true }), "/api/search-action": () => ({ action: "message", message: "Radio" }),
  } });
  t.after(c.close);
  await search(c, "dreams");
  assert.deepEqual(c.$$('.sr-top [data-action="open-artist"]').map((b) => b.dataset.name), ["Fleetwood Mac", "Stevie Nicks"]);
  await c.until(() => c.$(".sr-top-best"));
  assert.equal(c.text(".sr-top-best"), "Best quality on RumoursFLAC 96kHz 24bit");
  assert.equal(c.$('.sr-top-best [data-action="open-album"]').textContent, "Rumours");
  assert.deepEqual({ ...c.callsTo("/api/search-best-version")[0].body }, { title: "Dreams", subtitle: "Fleetwood Mac, Stevie Nicks" });
  // Its cover, and playing it: by Roon's key for it; Start Radio is still Roon's
  assert.equal(c.$(".sr-top-art img").getAttribute("src"), "/api/dimage/best1?w=500");
  const played = () => c.callsTo("/api/favourites/play").map((r) => [r.body.keys, r.body.mode]);
  c.click('[data-action="sr-top-play"]');
  await c.until(() => played().length === 1);
  await c.until(() => c.text("#toast") === "Playing: Dreams");
  for (const [n, from] of [[2, '[data-action="sr-top-menu"]'], [1, ".sr-top-name"], [3, ".sr-top-name"]]) {
    c.click(from);
    await c.until(() => !c.$("#popover").hidden && c.$$("#popover .menu-item").length === 6);
    c.click(c.$$("#popover .menu-item")[n]);
    await c.until(() => c.$("#popover").hidden);
  }
  await c.until(() => c.callsTo("/api/search-action").length === 1);
  assert.deepEqual(JSON.parse(JSON.stringify(played())), [[["301"], "now"], [["301"], "queue"], [["301"], "next"]]);
  assert.equal(c.callsTo("/api/search-action")[0].body.action, "Start Radio");
});

test("Play now waits a moment for the best version, and does without when there's none", async (t) => {
  let answer;
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => JSON.parse(JSON.stringify(overview)),
    "/api/search-best-version": () => new Promise((r) => { answer = r; }),
    "/api/favourites/play": () => ({ ok: true }), "/api/search-action": () => ({ action: "message", message: "Playing" }),
  } });
  t.after(c.close);
  await search(c, "dreams");
  await c.until(() => answer);
  c.click('[data-action="sr-top-play"]');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(c.callsTo("/api/search-action").length, 0);
  answer({ best: { album: "Rumours", key: "301", versions: 1 } });
  await c.until(() => c.callsTo("/api/favourites/play").length === 1);
  answer = null;
  await search(c, "dreams again");
  await c.until(() => answer);
  c.click('[data-action="sr-top-play"]');
  answer({ best: null });
  await c.until(() => c.callsTo("/api/search-action").length === 1);
});
