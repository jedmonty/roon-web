"use strict";
// Opening an album known only by its title and artist (Recent activity, History, ...):
// found through Roon's search, and never another artist's album of the same name.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

// Roon's search: `results` says which albums ([title, artist]) each input finds. As in Roon, a
// new search makes the keys of the one before it useless.
async function boot(t, results) {
  const searched = [], list = (title, items, subtitle) => ({ action: "list", list: { title, subtitle, count: items.length, level: 1 }, items });
  let found = [];
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": ({ body }) => {
      if (body.pop_all) {
        searched.push(body.input);
        found = results[body.input] || [];
        return list("Search", found.length ? [{ title: "Albums", hint: "list", item_key: `${searched.length}:cat` }] : []);
      }
      const [n, what] = String(body.item_key).split(":");
      assert.equal(Number(n), searched.length, "a key from the latest search");
      if (what === "cat") return list("Albums", found.map(([title, subtitle], i) => ({ title, subtitle, hint: "list", item_key: `${n}:${i}` })));
      const [title, artist] = found[Number(what)];
      return list(title, [{ title: "Play Album", hint: "action_list", item_key: "p" }, { title: "1. Song", subtitle: artist, hint: "action_list", item_key: "s" }], artist);
    },
  } });
  t.after(c.close);
  const open = async (title, artist) => {
    searched.length = 0;
    await c.run(`window.asked = null; openSearch = (q) => { window.asked = q; }; openAlbumByName(${JSON.stringify(title)}, ${JSON.stringify(artist)})`);
    const p = c.run("JSON.stringify(cur().list ? [cur().list.title, cur().list.subtitle] : null)");
    return { page: JSON.parse(p), asked: c.run("window.asked"), searched: [...searched] };
  };
  return { c, open };
}

const HITS = "Greatest Hits";

test("an album is the one by its artist, whichever of that name comes first", async (t) => {
  const { open } = await boot(t, { [HITS]: [[HITS, "Band A"], [HITS, "Band B"]] });
  const r = await open(HITS, "Band B");
  assert.deepEqual(r.page, [HITS, "Band B"]);
  assert.deepEqual(r.searched, [HITS], "one search is enough");
});

test("missing from the search for its title, it's looked for with its artist's name; never another artist's", async (t) => {
  const { open } = await boot(t, { [HITS]: [[HITS, "Band A"]], [`${HITS} Band B`]: [[HITS, "Band A"], [HITS, "Band B"]] });
  assert.deepEqual((await open(HITS, "Band B")).page, [HITS, "Band B"]);
});

test("not found at all: search results for the title and artist, not another artist's album", async (t) => {
  const { open } = await boot(t, { [HITS]: [[HITS, "Band A"]] });
  const r = await open(HITS, "Band B");
  assert.equal(r.page, null, "no page opened");
  assert.equal(r.asked, `${HITS} Band B`);
});

test("the same artists credited another way will do, but the exact credit is preferred", async (t) => {
  const { open, c } = await boot(t, { [HITS]: [[HITS, "Band A"], [HITS, "Band B, Singer C"]], Duets: [["Duets", "Singer C"], ["Duets", "Band B / Singer C"]] });
  assert.deepEqual((await open(HITS, "Band B / Singer C")).page, [HITS, "Band B, Singer C"], "found again after the later searches");
  assert.deepEqual((await open("Duets", "Band B / Singer C")).page, ["Duets", "Band B / Singer C"]);
  const same = (a, b) => c.run(`sameArtists(${JSON.stringify(a)}, ${JSON.stringify(b)})`);
  assert.equal(same("The Band", "Band"), true);
  assert.equal(same("Band B", "Band B / Singer C"), true);
  assert.equal(same("Band A, Singer C", "Band B, Singer C"), false, "one in common isn't enough");
  assert.equal(same("Band A", ""), false);
});

test("a track's artist finds the compilation it's on, only when no other album has the name", async (t) => {
  const { open } = await boot(t, { "Summer Mix": [["Summer Mix", "Various Artists"]], [HITS]: [[HITS, "Various Artists"], [HITS, "Band A"]] });
  assert.deepEqual((await open("Summer Mix", "Band B")).page, ["Summer Mix", "Various Artists"]);
  assert.equal((await open(HITS, "Band B")).page?.[1] === "Band A", false);
});

test("without an artist, the first of that name", async (t) => {
  const { open } = await boot(t, { [HITS]: [[HITS, "Band A"], [HITS, "Band B"]] });
  assert.deepEqual((await open(HITS, "")).page, [HITS, "Band A"]);
});
