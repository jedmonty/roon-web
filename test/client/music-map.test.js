"use strict";
// The music map's page: waiting for the map, pointing, choosing, zooming, and opening what's chosen.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const artist = (key, name, x, y, over = {}) => ({ key, name, image: null, albums: 1, genre: 0, size: 14, x, y, ...over });
const album = (key, title, by, x, y, over = {}) => ({ key, title, artist: "Ann", year: 1980, image: null, genre: 0, sub: null, by, size: 8, x, y, ...over });
const ready = (over = {}) => ({
  status: "ready", at: 5, making: null, genres: [{ name: "Folk", albums: 2 }, { name: "Jazz", albums: 1 }],
  artists: [artist("1", "Ann <b>", 0, 0, { albums: 2, image: "abc" }), artist("2", "Bob", 200, 0, { genre: 1 }), artist("3", "Cy", 0, 150, { albums: 0 })],
  albums: [album("a", "First", [0], 40, 0, { year: 1990 }), album("b", "Second", [0], -40, 0), album("c", "Third", [1], 240, 0, { artist: "Bob" })],
  links: [
    { a: 0, b: 1, album: 0, track: 2, guest: 0, feature: 0, example: { kind: "track", title: "Song", album: "First" } },
    { a: 0, b: 2, album: 0, track: 0, guest: 0, feature: 1, example: { kind: "feature", title: "Tune", album: "First" } },
  ], ...over,
});
async function open(t, answer, routes = {}) {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/map": answer, ...routes } });
  t.after(c.close);
  c.run(`(() => { const was = Element.prototype.getBoundingClientRect; Element.prototype.getBoundingClientRect = function () {
    return this.matches(".mmap, .mmap > canvas") ? { width: 800, height: 500, left: 0, top: 0, right: 800, bottom: 500, x: 0, y: 0 } : was.call(this); }; })()`);
  c.click('[data-action="nav"][data-id="map"]');
  return c;
}
const M = (c, e) => JSON.parse(c.run(`JSON.stringify(${e})`));
const at = (c, i) => M(c, `[mapX(MusicMap.data.dots[${i}].x), mapY(MusicMap.data.dots[${i}].y)]`);
const send = (c, type, [x, y], more = "") => c.run(`mapCanvas().dispatchEvent(Object.assign(new MouseEvent("${type}", { bubbles: true, cancelable: true, button: 0, clientX: ${x}, clientY: ${y}${more} }), { pointerId: 1, pointerType: "mouse" }))`);
const key = (c, k) => c.run(`mapCanvas().dispatchEvent(new KeyboardEvent("keydown", { key: "${k}", bubbles: true, cancelable: true }))`);

test("while the connector makes it, it says how far that is; then the map, all of it in the window", async (t) => {
  let n = 0;
  const c = await open(t, () => (n++ ? ready() : { status: "building", step: "tracks", done: 200, total: 27904 }));
  c.run("MAP.poll = 20");
  await c.until(() => c.$(".mmap canvas"));
  assert.match(c.text(".page-sub"), /3 artists and 3 albums, with 2 lines/);
  assert.match(c.text(".mm-legend"), /Folk\s*Jazz/);
  for (let i = 0; i < 6; i++) { const [x, y] = at(c, i); assert.ok(x > 0 && x < 800 && y > 0 && y < 500); }
  assert.equal(c.window.location.hash, "#/nav/map");
});

test("a failure says why, and can be tried again", async (t) => {
  const asked = [];
  const c = await open(t, ({ query }) => { asked.push(query.again); return query.again ? ready() : { status: "error", error: "Deep Roon <gave> up" }; });
  await c.until(() => c.$('[data-action="map-again"]'));
  assert.match(c.text(".mmap"), /Deep Roon <gave> up/);
  c.click('[data-action="map-again"]');
  await c.until(() => c.$(".mmap canvas"));
  assert.deepEqual(asked, [undefined, "1"]);
});

test("pointing names it; a click chooses it and lists its partners and albums; those lead on", async (t) => {
  const c = await open(t, () => ready());
  await c.until(() => c.$(".mmap canvas"));
  send(c, "pointermove", at(c, 0));
  assert.match(c.text(".mm-tip"), /Ann <b>.*2 albums · worked with 2 · Folk/s);
  send(c, "click", at(c, 0));
  assert.equal(c.text(".mm-card h2"), "Ann <b>");
  assert.deepEqual(c.$$(".mm-row b").map((e) => e.textContent), ["Bob", "Cy", "Second", "First"], "closest partner first; albums by year");
  assert.match(c.$$(".mm-row small")[0].textContent, /2 tracks together: such as Song/);
  assert.match(c.$$(".mm-row small")[1].textContent, /guest on 1 track: Tune/);
  c.click(".mm-row");
  assert.equal(c.text(".mm-card h2"), "Bob");
  c.click('[data-action="map-close"]');
  assert.ok(c.$(".mm-card").hidden);
  send(c, "click", at(c, 0));
  c.run("moveMap(mapViewOf(MusicMap.data.box))");
  send(c, "click", [5, 5]);
  assert.ok(c.$(".mm-card").hidden, "a click beside everything lets go");
});

test("what's chosen opens or plays, and is still chosen on coming back", async (t) => {
  const played = [];
  const c = await open(t, () => ready(), { "/api/favourites/play": ({ body }) => { played.push(body); return { ok: true }; } });
  await c.until(() => c.$(".mmap canvas"));
  c.run("var opened = []; openAlbumByName = (...a) => opened.push(a); openArtistByName = (...a) => opened.push(a); pickMapDot(3)");
  c.click('[data-action="map-play"]');
  await c.until(() => played.length);
  assert.equal(played[0].key, "a");
  c.click('[data-action="map-open"]');
  send(c, "dblclick", at(c, 1));
  assert.deepEqual(M(c, "opened"), [["First", "Ann"], ["Bob"]]);
  c.click('[data-action="nav"][data-id="home"]');
  c.click('[data-action="nav"][data-id="map"]');
  assert.equal(c.text(".mm-card h2"), "First");
});

test("the wheel zooms around the pointer, dragging moves it and chooses nothing, and the keys do both", async (t) => {
  const c = await open(t, () => ready());
  await c.until(() => c.$(".mmap canvas"));
  const k = () => M(c, "MusicMap.z.k"), spot = at(c, 1), first = k();
  c.run(`mapCanvas().dispatchEvent(new WheelEvent("wheel", { deltaY: -200, clientX: ${spot[0]}, clientY: ${spot[1]}, bubbles: true, cancelable: true }))`);
  assert.ok(k() > first);
  assert.ok(Math.hypot(at(c, 1)[0] - spot[0], at(c, 1)[1] - spot[1]) < .01, "what's under the pointer stays there");
  send(c, "pointerdown", spot); send(c, "pointermove", [spot[0] - 60, spot[1] + 20]); send(c, "pointerup", [spot[0] - 60, spot[1] + 20]); send(c, "click", [spot[0] - 60, spot[1] + 20]);
  assert.ok(Math.hypot(at(c, 1)[0] - spot[0] + 60, at(c, 1)[1] - spot[1] - 20) < .01);
  assert.ok(c.$(".mm-card").hidden);
  const x = M(c, "MusicMap.z.x");
  key(c, "ArrowLeft");
  assert.ok(M(c, "MusicMap.z.x") < x);
  key(c, "0");
  await c.until(() => Math.abs(k() - first) < 1e-6);
  key(c, "Enter");
  assert.ok(!c.$(".mm-card").hidden);
  key(c, "Escape");
  assert.ok(c.$(".mm-card").hidden);
  c.run("moveMap({ k: 1e6, x: 1e6, y: 0 })");
  assert.deepEqual(M(c, "[MusicMap.z.k, MusicMap.z.x]"), [14, 248], "not beyond the map, nor in for ever");
});

test("a newer map takes the old one's place, with what was chosen still chosen", async (t) => {
  let r = ready();
  const c = await open(t, () => r);
  await c.until(() => c.$(".mmap canvas"));
  c.run("pickMapDot(1)");
  r = ready({ at: 6, artists: [artist("9", "New", -50, 9), ...ready().artists], albums: [], links: [] });
  c.click('[data-action="nav"][data-id="map"]');
  await c.until(() => /4 artists/.test(c.text(".page-sub")));
  assert.equal(c.text(".mm-card h2"), "Bob");
});
