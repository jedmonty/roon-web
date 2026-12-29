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
  c.run("var draws = 0; { const was = queueMap; window.queueMap = () => { draws++; was(); }; }");
  send(c, "pointermove", at(c, 1));
  assert.match(c.text(".mm-tip"), /Bob/);
  assert.equal(c.run("draws"), 0, "the map stays as it is while pointing");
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

test("dragged past its edge it comes back at once, and a zoom while it's held stays", async (t) => {
  const c = await open(t, () => ready());
  await c.until(() => c.$(".mmap canvas"));
  const z = () => JSON.parse(c.run("JSON.stringify(MusicMap.z)"));
  c.run("moveMap({ k: 4, x: 0, y: 0 })");
  send(c, "pointerdown", [300, 300]); send(c, "pointermove", [300, 5000]);
  const top = z().y;
  assert.equal(top, M(c, "MusicMap.data.box.y0"));
  send(c, "pointermove", [300, 4980]);
  assert.ok(Math.abs(z().y - top - 5) < 1e-6, "20 pixels back is 20 pixels on the map");
  c.run(`mapCanvas().dispatchEvent(new WheelEvent("wheel", { deltaY: -200, clientX: 300, clientY: 300, bubbles: true, cancelable: true }))`);
  const { k } = z();
  assert.ok(k > 4);
  send(c, "pointermove", [300, 4978]);
  assert.equal(z().k, k);
  send(c, "pointerup", [300, 4978]);
});

test("two fingers on a trackpad move it, their pinch and a mouse's wheel zoom", async (t) => {
  const c = await open(t, () => ready());
  await c.until(() => c.$(".mmap canvas"));
  const z = () => JSON.parse(c.run("JSON.stringify(MusicMap.z)"));
  const wheel = (o, ticks, at) => c.run(`(() => { const e = new WheelEvent("wheel", { clientX: 300, clientY: 300, bubbles: true, cancelable: true, ...${JSON.stringify(o)} });
    Object.defineProperties(e, { wheelDeltaY: { value: ${ticks} }, timeStamp: { value: ${at} } }); mapCanvas().dispatchEvent(e); })()`);
  c.run("moveMap({ k: 4, x: 0, y: 0 })");
  wheel({ deltaY: 12 }, -36, 1000);
  assert.deepEqual(z(), { k: 4, x: 0, y: 3 });
  wheel({ deltaY: -40 }, 120, 1016);
  assert.deepEqual(z(), { k: 4, x: 0, y: -7 }, "still the trackpad, though it's as far as a wheel's step");
  wheel({ deltaY: -10, ctrlKey: true }, 30, 1032);
  const { k } = z();
  assert.ok(k > 4);
  wheel({ deltaY: -100 }, 120, 3000);
  assert.ok(z().k > k);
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

/* ---------- by genre ---------- */
const genred = () => {
  const r = ready(), put = (d, gx, gy, i) => Object.assign(d, { gx, gy, in: i });
  put(r.artists[0], 0, 0, 1); put(r.artists[2], -60, 40, 2); put(r.albums[0], 30, 0, 1); put(r.albums[1], -30, 0, 1);
  put(r.artists[1], 400, 0, 3); put(r.albums[2], 430, 0, 3);
  return { ...r, circles: [
    { genre: 0, name: "Folk", sub: false, x: 0, y: 0, r: 200, artists: 2, albums: 2 },
    { genre: 0, name: "Freak <i>", sub: true, x: 0, y: 0, r: 60, artists: 1, albums: 2 },
    { genre: 0, name: "Other Folk", sub: true, x: -100, y: 90, r: 50, artists: 1, albums: 0 },
    { genre: 1, name: "Jazz", sub: false, x: 400, y: 0, r: 100, artists: 1, albums: 1 }] };
};
const spot = (c, i) => M(c, `[mapX(MusicMap.data.circles[${i}].x), mapY(MusicMap.data.circles[${i}].y)]`);
async function openGenres(t) {
  const c = await open(t, genred, { "/api/genre-images": { available: true, images: { Folk: { image_src: "/api/dimage/f", artist: "Ann" }, Jazz: null } } });
  await c.until(() => c.$(".mmap canvas"));
  c.run("window.matchMedia = () => ({ matches: true, addEventListener() {} })"); // (no canvas here draws the frames in between)
  c.click('input[name="mapBy"][value="genres"]');
  return c;
}
const settle = (c) => c.run("openCircles()");

test("by genre: closed circles hide what's in them; a click opens one, then an artist in it", async (t) => {
  const c = await openGenres(t);
  assert.match(c.text(".page-sub"), /in 2 genres/);
  assert.ok(c.$(".mm-legend").hidden && c.$(".mm-crumb").hidden);
  settle(c);
  send(c, "pointermove", spot(c, 0));
  assert.match(c.text(".mm-tip"), /Folk.*2 artists, 2 albums/s, "the genre, not the artist under the pointer");
  send(c, "click", spot(c, 0));
  assert.ok(c.$(".mm-tip").hidden);
  assert.match(c.text(".mm-crumb"), /All genres\s*Folk 2 artists, 2 albums\s*Open genre/);
  settle(c);
  await c.until(() => M(c, "MusicMap.z.k") === M(c, "mapViewOf({ x0: -200, y0: -200, x1: 200, y1: 200 }).k"));
  assert.equal(c.run("MusicMap.shown[3]"), 0, "the others stay closed");
  const [x, y] = spot(c, 2);
  send(c, "pointermove", [x, y + 40]);
  assert.match(c.text(".mm-tip"), /Other Folk/);
  send(c, "click", at(c, 0));
  assert.equal(c.text(".mm-card h2"), "Ann <b>");
  c.$$(".mm-row")[0].click();
  assert.equal(c.text(".mm-card h2"), "Bob");
  assert.match(c.text(".mm-crumb"), /Jazz/, "a partner in another genre opens that");
  key(c, "Escape");
  assert.ok(c.$(".mm-card").hidden);
  key(c, "Escape");
  assert.ok(c.$(".mm-crumb").hidden, "then back to all genres");
});

test("each way keeps its place, what's chosen stays chosen, and the way is remembered", async (t) => {
  const c = await openGenres(t);
  settle(c);
  assert.equal(c.run('localStorage.getItem("roonweb.map")'), "genres");
  c.click('input[name="mapBy"][value="artists"]');
  assert.deepEqual(M(c, "[MusicMap.data.dots[1].x, MusicMap.data.box.x1 > 240]"), [200, true]);
  assert.ok(!c.$(".mm-legend").hidden);
  c.run("pickMapDot(1)");
  c.click('input[name="mapBy"][value="genres"]');
  assert.equal(c.text(".mm-card h2"), "Bob");
  assert.match(c.text(".mm-crumb"), /Jazz/);
  assert.equal(M(c, "MusicMap.data.dots[1].x"), 400);
  c.click('[data-action="nav"][data-id="home"]');
  c.click('[data-action="nav"][data-id="map"]');
  assert.ok(c.$('input[name="mapBy"][value="genres"]').checked);
  c.click('[data-action="map-genres"]');
  assert.ok(c.$(".mm-crumb").hidden && c.$(".mm-card").hidden);
});

/* ---------- by year ---------- */
// Ann has albums in 1980 and 1990, Bob in 1980, Cy none
const yeared = () => ({ ...genred(), years: {
  circles: [{ year: 1980, name: "1980", x: 0, y: 0, r: 100, artists: 2, albums: 2 }, { year: 1990, name: "1990", x: 0, y: 300, r: 80, artists: 1, albums: 1 }],
  albums: [[0, 280, 1], [-40, -20, 0], [40, -20, 0]], artists: [[0, 0, 300, 1, 12], [0, -40, 0, 0, 12], [1, 40, 0, 0, 12]] } });
async function openYears(t) {
  const c = await open(t, yeared, { "/api/genre-images": { available: false } });
  await c.until(() => c.$(".mmap canvas"));
  c.run('window.matchMedia = () => ({ matches: true, addEventListener() {} })');
  c.click('input[name="mapBy"][value="years"]');
  settle(c);
  return c;
}

test("by year: a year opens to its albums and artists, and leads to the ones beside it", async (t) => {
  const c = await openYears(t);
  assert.match(c.text(".page-sub"), /3 albums from 2 years/);
  send(c, "pointermove", spot(c, 0));
  assert.match(c.text(".mm-tip"), /1980.*2 artists, 2 albums/s);
  send(c, "click", spot(c, 0));
  settle(c);
  assert.match(c.text(".mm-crumb"), /All years\s*1980 2 artists, 2 albums/);
  assert.equal(c.$$('.mm-crumb [data-action="map-circle"]').length, 1, "nothing before the first");
  c.click('.mm-crumb [aria-label="After: 1990"]');
  settle(c);
  assert.match(c.text(".mm-crumb"), /1990/);
  assert.deepEqual(M(c, "[MusicMap.open, MusicMap.shown[1]]"), [1, 1]);
  key(c, "Escape");
  assert.ok(c.$(".mm-crumb").hidden);
});

test("by year: an artist is one and the same in every year, which all light up with their own covers", async (t) => {
  const c = await openYears(t);
  send(c, "click", spot(c, 0));
  settle(c);
  send(c, "click", at(c, 7)); // Ann's place in 1980
  assert.equal(c.text(".mm-card h2"), "Ann <b>");
  assert.equal(M(c, "MusicMap.sel"), 0);
  assert.deepEqual(M(c, "[...yearsChosen()]").sort(), [[0, [4]], [1, [3]]]);
  key(c, "0");
  settle(c);
  assert.ok(c.$(".mm-crumb").hidden && !c.$(".mm-card").hidden, "all years, with the artist still chosen");
  send(c, "click", spot(c, 1));
  assert.equal(c.text(".mm-card h2"), "Ann <b>", "also in one of their years");
  c.$$(".mm-row")[0].click(); // Bob, who is in one year only
  assert.equal(c.text(".mm-card h2"), "Bob");
  assert.match(c.text(".mm-crumb"), /1980/);
  c.run("openCircle(1)");
  assert.ok(c.$(".mm-card").hidden, "let go of in a year without them");
  c.run("pickMapDot(2, true)"); // Cy, who is in none
  assert.equal(c.run("yearsChosen()"), null);
  c.run("drawMap()");
  c.click('input[name="mapBy"][value="artists"]');
  assert.equal(c.text(".mm-card h2"), "Cy");
  assert.equal(M(c, "mapDotAt(mapX(0), mapY(300))"), -1, "their places by year aren't there in the other ways");
});

/* ---------- the filter ---------- */
async function type(c, text) {
  c.run(`(() => { const el = document.querySelector("#mapFilter"); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await c.until(() => c.run("MusicMap.text") === text);
}
const press = (c, k) => c.run(`document.querySelector("#mapFilter").dispatchEvent(new KeyboardEvent("keydown", { key: "${k}", bubbles: true, cancelable: true }))`);
const found = (c) => M(c, "MusicMap.match && [...MusicMap.match].map((i) => MusicMap.data.dots[i].name)");

test("the filter finds artists with their albums, albums with their artists, years and whole genres, however it's written", async (t) => {
  const r = ready();
  r.artists[1].name = "AC/DC"; r.albums[2].artist = "AC/DC"; r.artists[2].name = "Björk";
  const c = await open(t, () => r);
  await c.until(() => c.$(".mmap canvas"));
  c.run("MAP.typed = 0");
  const finds = async (text, names) => { await type(c, text); assert.deepEqual((found(c) || ["-"]).sort(), names, text); };
  await finds("ann", ["Ann <b>", "First", "Second"]);
  assert.match(c.text(".page-sub"), /^1 artist and 2 albums for “ann”$/);
  await finds("second", ["Ann <b>", "Second"]);
  await finds("acdc", ["AC/DC", "Third"]);
  await finds("ac/dc third", ["AC/DC", "Third"]);
  await finds("BJORK", ["Björk"]);
  await finds("1990", ["Ann <b>", "First"]);
  await finds("1980s", ["AC/DC", "Ann <b>", "Second", "Third"]);
  assert.equal(M(c, "MusicMap.best"), -1, "a year is nobody in particular");
  await finds("jazz", ["AC/DC"]);
  await finds("nn", []);
  assert.match(c.text(".page-sub"), /Nothing on the map for “nn”/);
  await finds("a", ["-"]);
  assert.match(c.text(".page-sub"), /with 2 lines/, "one letter is no filter yet");
});

test("what doesn't match can't be picked; Enter goes to the likeliest one, whose partners are there again", async (t) => {
  const c = await open(t, () => ready());
  await c.until(() => c.$(".mmap canvas"));
  c.run('MAP.typed = 0; window.matchMedia = () => ({ matches: true, addEventListener() {} })');
  await type(c, "ann");
  send(c, "click", at(c, 1));
  assert.ok(c.$(".mm-card").hidden);
  press(c, "Enter");
  assert.equal(c.text(".mm-card h2"), "Ann <b>");
  assert.equal(M(c, "shownOf(MusicMap.data.dots[1])"), 1);
  key(c, "Escape");
  assert.equal(M(c, "shownOf(MusicMap.data.dots[1])"), 0);
  key(c, "Escape");
  assert.equal(M(c, "MusicMap.match"), null, "then lets go of the filter");
  assert.equal(c.$("#mapFilter").value, "");
  await type(c, "bob");
  c.click('[data-action="nav"][data-id="home"]');
  c.click('[data-action="nav"][data-id="map"]');
  assert.equal(c.$("#mapFilter").value, "bob");
  assert.match(c.text(".page-sub"), /for “bob”/, "still there on coming back");
  press(c, "Escape");
  assert.match(c.text(".page-sub"), /with 2 lines/);
});

test("in circles the filter opens the only one with something in it, and the others step back", async (t) => {
  const c = await openYears(t);
  c.run("MAP.typed = 0");
  await type(c, "ann");
  assert.ok(c.$(".mm-crumb").hidden, "in two years: all of them");
  assert.deepEqual(M(c, "[...MusicMap.lit]").sort(), [[0, [4]], [1, [3]]]);
  await type(c, "first");
  assert.match(c.text(".mm-crumb"), /1990 1 artist, 1 album found/);
  assert.equal(c.$$('.mm-crumb [data-action="map-circle"]').length, 0, "nothing found in the year before");
  c.run("openCircle(-1); openCircles()");
  assert.equal(M(c, `circleToOpen(...${JSON.stringify(spot(c, 0))})`), -1);
  await type(c, "cy");
  assert.match(c.text(".page-sub"), /Nothing in this view for “cy”/);
  c.click('input[name="mapBy"][value="genres"]');
  assert.match(c.text(".page-sub"), /1 artist for “cy”/);
  assert.match(c.text(".mm-crumb"), /Folk 1 artist, 0 albums found/);
});

test("typed while the map is being made, it filters once it's there", async (t) => {
  let n = 0;
  const c = await open(t, () => (n++ ? ready() : { status: "building", step: "tracks", done: 1, total: 2 }));
  c.run("MAP.poll = 60; MAP.typed = 0");
  await type(c, "bob");
  await c.until(() => c.$(".mmap canvas"));
  assert.deepEqual(found(c), ["Bob", "Third"]);
  assert.match(c.text(".page-sub"), /1 artist and 1 album for “bob”/);
});

test("back and forward go along what's been chosen; choosing something else starts a new way on", async (t) => {
  let now = ready();
  const c = await open(t, () => now);
  await c.until(() => c.$(".mmap canvas"));
  const step = (by) => c.$(`[data-action="map-trail"][data-by="${by}"]`), title = () => c.text(".mm-card h2"), off = () => [-1, 1].map((by) => step(by).getAttribute("aria-disabled"));
  assert.ok(c.$(".mm-trail").hidden, "nothing chosen yet");
  c.run("pickMapDot(0)");
  assert.ok(!c.$(".mm-trail").hidden);
  assert.deepEqual(off(), ["true", "true"]);
  c.run("pickMapDot(1); pickMapDot(1); pickMapDot(3)"); // (the same again is no step)
  assert.equal(step(-1).title, "Back to Bob");
  c.click(step(-1));
  assert.equal(title(), "Bob");
  assert.equal(step(1).title, "Forward to First");
  c.click(step(-1));
  assert.equal(title(), "Ann <b>");
  assert.deepEqual(off(), ["true", "false"]);
  c.click(step(-1));
  assert.equal(title(), "Ann <b>", "no further back");
  c.click(step(1));
  c.click('[data-action="map-close"]');
  assert.equal(step(-1).title, "Back to Bob", "closed: back to it");
  c.click(step(-1));
  assert.equal(title(), "Bob");
  c.run("pickMapDot(2)");
  assert.deepEqual(off(), ["false", "true"], "another way on");
  // A newer map, without Bob and with everyone elsewhere in the list: still the same ones
  now = ready({ at: 6, artists: [artist("3", "Cy", 0, 150, { albums: 0 }), artist("1", "Ann <b>", 0, 0)], albums: [], links: [] });
  await c.run("loadMap(cur())");
  assert.equal(title(), "Cy");
  assert.equal(step(-1).title, "Back to Ann <b>");
  c.click(step(-1));
  assert.equal(title(), "Ann <b>");
});
