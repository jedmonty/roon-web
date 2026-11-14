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
  assert.equal(albums.querySelectorAll(".sr-item").length, 6);
  assert.equal(albums.querySelector(".more-btn").textContent, "More (9)");
  assert.equal(c.$$(".sr-section")[0].querySelector(".more-btn"), null);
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
  assert.deepEqual(c.$$("#popover .menu-item span").map((s) => s.textContent), ["Play Now", "Add Next", "Queue", "Start Radio"]);
  c.click(c.$$("#popover .menu-item")[1]);
  await c.until(() => c.callsTo("/api/search-action").length);
  const b = c.callsTo("/api/search-action")[0].body;
  assert.deepEqual({ query: b.query, section: b.section, index: b.index, title: b.title, action: b.action },
    { query: "dreams", section: "Tracks", index: 1, title: "Dreams", action: "Add Next" });
  await c.until(() => c.text("#toast") === "Added next");
});

test("the filter narrows every section; nothing left says so", async (t) => {
  const c = await boot();
  t.after(c.close);
  await search(c, "dreams");
  const f = c.$("#srFilter");
  f.value = "cranberries";
  f.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  assert.deepEqual(c.$$(".sr-section h2").map((h) => h.textContent), ["Artists", "Tracks"]);
  assert.equal(c.$$(".sr-track").length, 1);
  assert.equal(c.$(".sr-top"), null, "the top result is filtered too");
  f.value = "zzz";
  f.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  assert.equal(c.text("#srBody"), "Nothing matches that filter.");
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
