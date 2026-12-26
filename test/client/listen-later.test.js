"use strict";
// Listen Later: the page, the entry in menus, and the bookmark on an album's or artist's page.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const LIST = () => ({ available: true, others: 0,
  artists: [{ key: "91", name: "Ida <b>Marsh", albums: 2, image_src: null }],
  albums: [{ key: "81", title: "Harbour", artist: "Ida Marsh", year: 2001, image_src: "/api/dimage/h" }],
  tracks: [{ key: "71", title: "Slow Letters", artist: "Olin Reyes", album: "Quiet", length: "3:40" }, { key: "72", title: "Hidden Ferry", artist: "Olin Reyes", album: "Quiet", length: "3:41" }] });
const opened = [];
test.afterEach(() => Promise.all(opened.splice(0).map((c) => c.close())));
// A list that changes as the connector's does
async function boot(o = {}) {
  const list = o.list || LIST();
  const c = await bootClient({ zones: [makeZone()], url: "http://192.168.5.133:3000/#/nav/later", ...o, routes: {
    "/api/later": (req) => {
      if (!req.body) return structuredClone(list);
      const { kind, key, on, title } = req.body, rows = list[`${kind}s`];
      if (on) rows.unshift({ key: key || "99", title, name: title, artist: req.body.artist }); else list[`${kind}s`] = rows.filter((r) => r.key !== key);
      return { ok: true, on, key };
    },
    "/api/favourites/play": () => ({ ok: true }), ...o.routes } });
  opened.push(c);
  return c;
}
const menu = (c) => c.$$("#popover .menu-item > span").map((s) => s.firstChild.textContent);
const pick = async (c, label) => { await c.until(() => menu(c).includes(label)); c.click(c.$$("#popover .menu-item")[menu(c).indexOf(label)]); };
const sent = (c) => c.callsTo("/api/later").filter((x) => x.body).map((x) => x.body);
const heads = (c) => c.$$(".ll-sec h2 > span").map((x) => x.textContent);

test("the page lists artists, albums and tracks; what's taken off goes from it", async () => {
  const c = await boot();
  await c.until(() => c.$(".ll-sec"));
  assert.equal(c.text(".nav-item.active"), "Listen Later");
  assert.deepEqual(heads(c), ["Artists", "Albums", "Tracks"]);
  assert.equal(c.text(".page-sub"), "1 artist · 1 album · 2 tracks");
  assert.equal(c.text(".card.round .card-title"), "Ida <b>Marsh");
  c.click('[data-action="later-more"][data-kind="artist"]');
  assert.deepEqual(menu(c), ["Play", "Remove from Listen Later", "Go to Artist"]);
  await pick(c, "Remove from Listen Later");
  await c.until(() => heads(c).join() === "Albums,Tracks");
  assert.deepEqual({ kind: sent(c)[0].kind, key: sent(c)[0].key, on: sent(c)[0].on }, { kind: "artist", key: "91", on: false });
  c.click('[data-action="later-more"][data-kind="album"]');
  assert.deepEqual(menu(c), ["Play Now", "Add Next", "Queue", "Start Radio", "Remove from Listen Later", "Go to Album", "Go to Artist"]);
  await pick(c, "Remove from Listen Later");
  await c.until(() => heads(c).join() === "Tracks");
  c.click(c.$$(".frow[data-fav-track]")[0]);
  assert.deepEqual(menu(c), ["Play Now", "Play From Here", "Add Next", "Queue", "Add to playlist", "Remove from Listen Later", "Go to Album", "Go to Artist"]);
  await pick(c, "Remove from Listen Later");
  await c.until(() => c.$$(".frow[data-fav-track]").length === 1);
});

test("its tracks play one by one or all together, its albums from the cover", async () => {
  const c = await boot(), played = () => c.callsTo("/api/favourites/play").map((x) => x.body);
  await c.until(() => c.$(".ll-sec"));
  c.click('[data-action="track-play"][data-i="1"]');
  await c.until(() => played().length === 1);
  c.click('[data-action="later-play-all"]');
  await c.until(() => played().length === 2);
  c.click('[data-action="later-play"][data-kind="album"]');
  await c.until(() => played().length === 3);
  assert.deepEqual(played().map((b) => b.keys || b.key), [["72"], ["71", "72"], "81"]);
});

test("nothing on it, no Deep Roon, and an error each say so", async () => {
  let c = await boot({ list: { available: true, artists: [], albums: [], tracks: [], others: 2 } });
  await c.until(() => /Nothing to listen to later/.test(c.text("#laterBody")));
  assert.match(c.text("#laterBody"), /2 more, of other kinds/);
  c = await boot({ list: { available: false } });
  await c.until(() => /needs Deep Roon/.test(c.text("#laterBody")));
  c = await boot({ routes: { "/api/later": () => ({ __status: 500, body: { error: "Roon refused" } }) } });
  await c.until(() => /Roon refused/.test(c.text("#laterBody")));
});

test("from a track's menu: added by its key, and the menu then offers to take it off", async () => {
  const c = await boot({ url: undefined, list: { available: true, artists: [], albums: [], tracks: [], others: 0 }, routes: {
    "/api/favourites": () => ({ kind: "tracks", total: 1, offset: 0, rows: [{ key: "301", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours" }] }) } });
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.$(".frow[data-fav-track]"));
  c.click(".frow[data-fav-track]");
  await pick(c, "Add to Listen Later");
  await c.until(() => c.text("#toast") === "Added to Listen Later: Dreams");
  assert.deepEqual(sent(c), [{ kind: "track", on: true, key: "301", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours" }]);
  await c.until(() => c.run("Later.data && Later.data.tracks.length") === 1);
  c.click(".frow[data-fav-track]");
  assert.ok(menu(c).includes("Remove from Listen Later"));
});

test("when several tracks fit, it asks which", async () => {
  const c = await boot({ routes: { "/api/later": (req) => (!req.body ? LIST() : req.body.key ? { ok: true, on: true, key: req.body.key } : { ok: false, choices: [{ key: "8", title: "Dreams", album: "Live" }, { key: "9", title: "Dreams", album: "Rumours" }] }) } });
  await c.until(() => c.$(".ll-sec"));
  c.run('setLater("track", { title: "Dreams", artist: "Fleetwood Mac" }, true, { anchor: document.querySelector(".page-title") })');
  await pick(c, "Rumours");
  await c.until(() => sent(c).length === 2);
  assert.equal(sent(c)[1].key, "9");
});

test("an album's and an artist's page have a bookmark beside the heart", async () => {
  const c = await boot({ routes: { "GET /api/favourite": () => ({ found: true, favorite: false }) } });
  await c.until(() => c.$(".ll-sec"));
  const page = (p) => c.run(`S.stack.push(${JSON.stringify({ kind: "list", items: [], filter: "", ...p })}); render(); cur().isAlbum = ${!!p.isAlbum}; loadPageHeart(cur())`); // (isAlbum: render() goes by the items, and there are none)
  const mark = () => c.$('[data-action="page-later"]');
  await page({ hierarchy: "albums", isAlbum: true, list: { title: "Harbour", subtitle: "Ida Marsh", level: 1 } });
  await c.until(mark);
  assert.equal(mark().getAttribute("aria-pressed"), "true", "it's on the list");
  c.click(mark());
  await c.until(() => sent(c).length);
  assert.deepEqual(sent(c)[0], { kind: "album", on: false, key: "81", title: "Harbour", artist: "Ida Marsh", album: "" });
  await page({ hierarchy: "composers", round: true, list: { title: "Mara Quill", level: 1 } });
  await c.until(mark);
  assert.equal(mark().getAttribute("aria-pressed"), "false");
  c.click(mark());
  await c.until(() => sent(c).length === 2);
  assert.equal(sent(c)[1].kind, "artist", "a composer is an artist to Roon's list");
  await c.until(() => mark().getAttribute("aria-pressed") === "true");
});

test("known by name only, what's taken off is the one on the list; if it can't be read again, the rest stays", async () => {
  const list = LIST();
  let gone = false;
  const c = await boot({ routes: { "/api/later": (req) => {
    if (req.body) { gone = true; return { ok: true, on: false, key: req.body.key }; }
    return gone ? { __status: 500, body: { error: "slow" } } : structuredClone(list);
  } } });
  await c.until(() => c.$(".ll-sec"));
  // A menu whose own way to a key would give another copy's
  c.run('actionMenu(document.querySelector(".page-title"), "x", [laterEntry("album", { title: "Harbour", artist: "Ida Marsh" }, (go) => go({ key: "999", title: "Harbour" }))])');
  await pick(c, "Remove from Listen Later");
  await c.until(() => heads(c).join() === "Artists,Tracks");
  assert.equal(sent(c)[0].key, "81");
  await c.until(() => c.callsTo("/api/later").length === 3 && !c.run("!!Later.asking"));
  assert.deepEqual(heads(c), ["Artists", "Tracks"]);
  assert.ok(!c.$("#laterBody .spinner"));
});
