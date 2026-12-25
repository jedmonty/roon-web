"use strict";
// Influences on the music map, and the lists of other artists on an artist's page.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const artist = (key, name, x, y) => ({ key, name, image: null, albums: 1, genre: 0, size: 14, x, y });
const map = { status: "ready", at: 5, making: null, genres: [{ name: "Folk", albums: 3 }], albums: [], links: [],
  artists: [artist("1", "Ann", 0, 0), artist("2", "Bob", 200, 0), artist("3", "Cy", 0, 150)] };
async function open(t, influences) {
  const asked = [];
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/map": () => structuredClone(map), "/api/map/influences": (r) => { asked.push(r.query.have); return influences(asked.length); } } });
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
  assert.ok(!c.$(".mm-sway").hidden && !c.$(".mm-key-sway").hidden);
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
  c.click(".mm-sway");
  assert.equal(c.$(".mm-sway").getAttribute("aria-pressed"), "false");
  assert.ok(c.$(".mm-key-sway").hidden);
  assert.doesNotMatch(c.text(".page-sub"), /influence/);
  assert.equal(c.run('lsGet("roonweb.map.influences")'), "off");
  c.run("pickMapDot(0)");
  assert.equal(c.run("MusicMap.beside.size"), 1);
  assert.equal(c.$$(".mm-row").length, 2);
  c.click(".mm-sway");
  c.run('setMapBy("years")');
  assert.ok(c.$(".mm-sway").hidden);
  assert.equal(asked.length, 1, "nothing left to read: not asked again");
});

test("none read and none coming: no button", async (t) => {
  const { c } = await open(t, () => ({ at: 5, version: "a", reading: null, links: [], outside: {} }));
  assert.ok(c.$(".mm-sway").hidden);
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
