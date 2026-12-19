"use strict";
// "Add to playlist" in a track's menu: picking a playlist, and the questions
// that can follow (which recording, or it's in there already).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const rows = [{ key: "301", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", album_artist: "Fleetwood Mac" }];
const boot = (add, extra = {}) => bootClient({ zones: [makeZone()], routes: {
  "/api/favourites": () => ({ kind: "tracks", total: 1, offset: 0, rows }),
  "/api/playlists": () => ({ playlists: [{ key: "aa", name: "Evening <b>", tracks: 1 }, { key: "bb", name: "Road Trip", tracks: 1200 }] }),
  "/api/playlists/add": add, ...extra,
} });
const menu = (c) => c.$$("#popover .menu-item > span").map((s) => s.firstChild.textContent);
const pick = async (c, label) => {
  await c.until(() => menu(c).includes(label));
  c.click(c.$$("#popover .menu-item")[menu(c).indexOf(label)]);
};
async function openMenu(c) {
  c.click('[data-action="nav"][data-id="tracks"]');
  await c.until(() => c.$(".frow[data-fav-track]"));
  c.click(".frow[data-fav-track]");
  await pick(c, "Add to playlist");
}
const sent = (c) => c.callsTo("/api/playlists/add").map((r) => r.body);

test("the playlists open in the menu's place; picking one adds the track", async (t) => {
  const c = await boot(() => ({ ok: true, name: "Road Trip" }));
  t.after(c.close);
  await openMenu(c);
  await c.until(() => menu(c).length === 2);
  assert.deepEqual(menu(c), ["Evening <b>", "Road Trip"]);
  assert.deepEqual(c.$$("#popover small").map((s) => s.textContent), ["1 track", "1,200 tracks"]);
  await pick(c, "Road Trip");
  await c.until(() => c.text("#toast") === "Added to Road Trip: Dreams");
  assert.deepEqual(sent(c), [{ playlist: "bb", track: { key: "301", title: "Dreams", artist: "Fleetwood Mac", album: "Rumours" }, again: false }]);
  assert.ok(c.$("#popover").hidden);
});

test("asked which recording, the one picked is added", async (t) => {
  const c = await boot((r) => (r.body.track.key === "9" ? { ok: true } : { ok: false, choices: [{ key: "8", title: "Dreams", album: "Live" }, { key: "9", title: "Dreams", album: "Rumours", length: "4:14" }] }));
  t.after(c.close);
  await openMenu(c);
  await pick(c, "Road Trip");
  await pick(c, "Rumours");
  await c.until(() => /^Added to Road Trip/.test(c.text("#toast")));
  assert.equal(sent(c).at(-1).track.key, "9");
});

test("already in the playlist: added again only if you say so", async (t) => {
  const c = await boot((r) => (r.body.again ? { ok: true } : { ok: false, duplicate: true, key: "301", name: "Road Trip" }));
  t.after(c.close);
  await openMenu(c);
  await pick(c, "Road Trip");
  await pick(c, "Don’t add it");
  assert.equal(sent(c).length, 1);
  c.click(".frow[data-fav-track]");
  await pick(c, "Add to playlist");
  await pick(c, "Road Trip");
  await pick(c, "Add it again");
  await c.until(() => /^Added/.test(c.text("#toast")));
  assert.equal(sent(c).at(-1).again, true);
});

test("without Deep Roon, or with no playlists, it says so and closes", async (t) => {
  let answer = () => ({ __status: 503, body: { error: "Playlists need Deep Roon, which isn’t running" } });
  const c = await boot(() => ({}), { "/api/playlists": () => answer() });
  t.after(c.close);
  await openMenu(c);
  await c.until(() => /need Deep Roon/.test(c.text("#toast")));
  assert.ok(c.$("#popover").hidden);
  answer = () => ({ playlists: [] });
  c.click(".frow[data-fav-track]");
  await pick(c, "Add to playlist");
  await c.until(() => /no Roon playlists yet/.test(c.text("#toast")));
  assert.ok(c.$("#popover").hidden);
});

test("a track from an album's page goes by its own title and album", async (t) => {
  const c = await boot(() => ({}));
  t.after(c.close);
  const got = c.run(`(() => { const item = { title: "2. Dreams", hint: "action_list" };
    return JSON.stringify(listTrack({ isAlbum: true, items: [item], list: { title: "Rumours", subtitle: "Fleetwood Mac" } }, item)); })()`);
  assert.deepEqual(JSON.parse(got), { title: "Dreams", artist: "Fleetwood Mac", album: "Rumours" });
});
