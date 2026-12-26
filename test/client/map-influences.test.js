"use strict";
// Influences on the music map, and the lists of other artists on an artist's page.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const artist = (key, name, x, y) => ({ key, name, image: null, albums: 1, genre: 0, size: 14, x, y });
const map = { status: "ready", at: 5, making: null, genres: [{ name: "Folk", albums: 3 }], albums: [], links: [],
  artists: [artist("1", "Ann", 0, 0), artist("2", "Bob", 200, 0), artist("3", "Cy", 0, 150)] };
async function open(t, influences, answer = () => structuredClone(map)) {
  const asked = [];
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/map": answer, "/api/map/influences": (r) => { asked.push(r.query.have); return influences(asked.length); } } });
  t.after(c.close);
  c.run(`(() => { const was = Element.prototype.getBoundingClientRect; Element.prototype.getBoundingClientRect = function () {
    return this.matches(".mmap, .mmap > canvas") ? { width: 800, height: 500, left: 0, top: 0, right: 800, bottom: 500, x: 0, y: 0 } : was.call(this); }; MapSway.poll = 20; })()`);
  c.click('[data-action="nav"][data-id="map"]');
  await c.until(() => c.$(".mmap canvas") && asked.length);
  return { c, asked };
}
const ALL = { at: 5, version: "b", reading: null, links: [[0, 1], [2, 0]], outside: { 0: [3, 0] } };

test("they come in while being read; the card lists both ways, and leads on", async (t) => {
  const { c, asked } = await open(t, (n) => (n === 1 ? { at: 5, version: "a", reading: { done: 1, total: 3 }, links: [], outside: {} } : ALL));
  await c.until(() => c.run("MapSway.lines.length") === 2);
  assert.equal(asked[1], "a", "it says what it has");
  assert.match(c.text(".page-sub"), /· 2 influences$/);
  assert.ok(!c.$(".mm-lines .influences").hidden);
  c.run("pickMapDot(0)");
  assert.deepEqual(c.$$(".mm-list h3").map((h) => h.textContent), ["Influenced by", "Influenced"]);
  assert.deepEqual(c.$$(".mm-row b").map((h) => h.textContent), ["Cy", "Bob"]);
  assert.match(c.text(".mm-list"), /and 3 not on your map/);
  assert.match(c.text(".mm-card small"), /influenced 1/);
  assert.equal(c.run("MusicMap.beside.size"), 3);
  assert.deepEqual(c.$$('[data-action="map-jump"]').map((b) => b.textContent), ["Influenced by 1", "Influenced 1"]);
  c.click('[data-to="Influenced"]');
  c.click(".mm-row");
  assert.equal(c.text(".mm-card h2"), "Cy");
});

test("the button hides the lines, not the lists, and is remembered; by year there are none", async (t) => {
  const { c, asked } = await open(t, () => ALL);
  await c.until(() => c.run("MapSway.lines.length") === 2);
  c.click(".mm-lines .influences");
  assert.equal(c.$(".mm-lines .influences").getAttribute("aria-pressed"), "false");
  assert.doesNotMatch(c.text(".page-sub"), /influence/);
  assert.equal(c.run('lsGet("roonweb.map.influences")'), "off");
  c.run("pickMapDot(0)");
  assert.equal(c.run("MusicMap.beside.size"), 1);
  assert.equal(c.$$(".mm-row").length, 2);
  c.click(".mm-lines .influences");
  c.run('setMapBy("years")');
  assert.ok(c.$(".mm-lines").hidden);
  assert.equal(asked.length, 1, "nothing left to read: not asked again");
});

test("none read and none coming: no button", async (t) => {
  const { c } = await open(t, () => ({ at: 5, version: "a", reading: null, links: [], outside: {} }));
  assert.ok(c.$(".mm-lines .influences").hidden);
});

const withFred = { ...map, at: 6, artists: [...map.artists, { ...artist("4", "Fred", 0, 30), albums: 0, size: 8, member: true }, { ...artist("5", "Both", 100, 0), albums: 0, size: 8, member: true }],
  links: [[3, 0], [4, 0], [4, 1]].map(([a, b]) => ({ a, b, member: true, album: 0, track: 0, guest: 0, feature: 0, example: null })) };
test("a newer map with band members takes over; in one band only they're there from closer by, chosen or found", async (t) => {
  let n = 0;
  const { c } = await open(t, () => ({ at: n > 1 ? 6 : 5, version: `v${n}`, reading: null, soon: n < 2, links: [], outside: {} }), () => (n++ ? withFred : structuredClone(map)));
  c.run("MapSway.poll = 20");
  n = 2;
  c.run("loadMap(cur())");
  await c.until(() => c.run("MusicMap.data.members") === 2);
  assert.match(c.text(".page-sub"), /^3 artists and 0 albums, with 0 lines .* · 2 band members$/);
  const seen = () => JSON.parse(c.run("JSON.stringify([3, 4].map((i) => Math.round(shownOf(MusicMap.data.dots[i]))))"));
  c.run("MusicMap.z.k = .4");
  assert.deepEqual(seen(), [0, 1], "one in two bands connects them");
  c.run("moveMap({ k: 2, x: 0, y: 0 })");
  assert.deepEqual(seen(), [1, 1]);
  c.run("filterMap('fred'); MusicMap.z.k = .4");
  assert.deepEqual(seen(), [1, 0]);
  c.run("filterMap(''); pickMapDot(0); MusicMap.z.k = .4");
  assert.deepEqual(seen(), [1, 1]);
  assert.deepEqual([c.text(".mm-list h3"), ...c.$$(".mm-row b").map((x) => x.textContent)], ["Members", "Fred", "Both"]);
  assert.match(c.$$(".mm-row small")[0].textContent, /^member of Ann · Folk$/);
  assert.match(c.$$(".mm-row small")[1].textContent, /^member of Ann and 1 more/);
  c.click(c.$$(".mm-row")[1]);
  assert.deepEqual([c.text(".mm-list h3"), ...c.$$(".mm-row b").map((x) => x.textContent)], ["Member of", "Ann", "Bob"]);
});

test("a newer map keeps the view, and the influences with their artists, until its own are here", async (t) => {
  let r = map, later = false;
  const { c } = await open(t, () => (later ? { __status: 500, body: { error: "gone" } } : ALL), () => structuredClone(r));
  await c.until(() => c.run("MapSway.lines.length") === 2);
  c.run("pickMapDot(0); moveMap({ k: 3, x: 5, y: 5 })");
  const z = () => JSON.parse(c.run("JSON.stringify(MusicMap.z)")), was = z();
  later = true;
  r = { ...map, at: 6, artists: [artist("9", "New", 90, 90), ...map.artists] };
  await c.run("loadMap(cur())");
  assert.deepEqual(z(), was);
  assert.deepEqual([c.text(".mm-card h2"), ...c.$$(".mm-row b").map((h) => h.textContent)], ["Ann", "Cy", "Bob"]);
  assert.match(c.text(".mm-list"), /and 3 not on your map/);
  r = { ...r, at: 7, artists: r.artists.map((a) => ({ ...a, x: a.x + 10 })) };
  await c.run("loadMap(cur())");
  assert.deepEqual([z().k, z().x], [was.k, was.x + 10], "along with what's chosen");
});

test("a request that fails while there's more to come is made again, also for a newer map, and the map stays", async (t) => {
  let fails = 0, n = 0;
  const { c } = await open(t, (k) => ((n = k) === 2 ? { __status: 500, body: { error: "slow" } } : n < 4 ? { at: 5, version: "a", reading: { done: 1, total: 3 }, links: [], outside: {} } : { at: 6, version: "b", reading: null, links: [], outside: {} }),
    () => (n < 4 ? structuredClone(map) : fails++ ? { ...map, at: 6 } : { __status: 500, body: { error: "gone" } }));
  await c.until(() => c.run("MusicMap.data.at") === 6);
  assert.ok(fails > 1 && c.$(".mmap canvas"));
});

test("the lines for working together and for band members are hidden each on its own; the cards still list them", async (t) => {
  const data = structuredClone(withFred);
  data.links.push({ a: 0, b: 2, album: 1, track: 0, guest: 0, feature: 0, example: null });
  const { c } = await open(t, () => ({ ...ALL, at: 6, links: [] }), () => data);
  const beside = () => JSON.parse(c.run("JSON.stringify([...MusicMap.beside].sort())")), heads = () => c.$$(".mm-list h3").map((h) => h.textContent);
  c.run("pickMapDot(0)");
  assert.deepEqual(beside(), [0, 2, 3, 4]);
  const all = heads(), text = c.text(".mm-card");
  assert.deepEqual(all, ["Members", "Worked with", "Influenced by"]);
  c.click(".mm-lines .members");
  assert.deepEqual(beside(), [0, 2]);
  c.click(".mm-lines .together");
  assert.deepEqual(beside(), [0]);
  assert.doesNotMatch(c.text(".page-sub"), /worked together/);
  c.run("showMapCard()");
  assert.deepEqual([heads(), c.text(".mm-card")], [all, text]);
  assert.equal(c.run('lsGet("roonweb.map.together") + lsGet("roonweb.map.members")'), "offoff");
  c.click(".mm-lines .members");
  assert.deepEqual(beside(), [0, 3, 4]);
});

test("an artist's page: similar artists, influences and the influenced take turns in one row", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": () => ({ found: true, name: "X", genres: [], bio: null, appearances: [],
    similar: [{ name: "Sim" }], influenced_by: [{ name: "Old <b>" }], influenced: [] }) } });
  t.after(c.close);
  c.run('S.stack = [{ kind: "home" }, makePage({ list: { title: "X", subtitle: "1 Album", count: 1, level: 3, image_key: "b" }, items: [{ title: "A", hint: "list", item_key: "z", image_key: "p" }] }, { hierarchy: "artists", round: true })]; render()');
  await c.until(() => c.$(".near-tabs"));
  assert.deepEqual(c.$$(".near-tabs button").map((b) => [b.textContent, b.getAttribute("aria-pressed")]), [["Similar artists", "true"], ["Influenced by", "false"]]);
  assert.equal(c.text(".sim-name"), "Sim");
  c.click('[data-near="influenced_by"]');
  assert.deepEqual(c.$$(".sim-name").map((x) => x.textContent), ["Old <b>"]);
  assert.equal(c.$('[data-near="influenced_by"]').getAttribute("aria-pressed"), "true");
});
