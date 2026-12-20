"use strict";
// A–Z on Composers: Roon's own list, all of it on the page and sorted by surname (features/browse.js),
// so picking a letter scrolls to its first composer (library.js jumpInList), down or across, covers or
// image wall. jsdom lays nothing out: where things are is given where a test needs it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const { startServer, stopServer } = require("../helpers/server");
const { libraryTools } = require("../helpers/library");

let env;
test.before(async () => { env = await startServer({ zones: [makeZone()], deep: libraryTools() }); });
test.after(stopServer);

// Invented composers, three for each letter but Q, by surname: Anton Aarven, Clara Aarven, Emil Aarven, Anton Barven…
const FIRST = ["Anton", "Clara", "Emil"];
const people = [..."ABCDEFGHIJKLMNOPRSTUVWXYZ"].flatMap((L) => FIRST.map((f) => `${f} ${L}arven`))
  .map((title, i) => ({ title, subtitle: "2 Compositions", hint: "list", item_key: `k${i}`, ...(i % 4 === 3 ? {} : { image_key: `i${i}` }) }));
const routes = (items = people) => ({ "/api/browse": () => ({ action: "list", list: { title: "Composers", count: items.length, level: 0 }, items }) });
const at = (L) => people.findIndex((x) => x.title.split(" ")[1][0] >= L);

const boot = async (t, o = {}) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()], routes: routes(o.items), storage: o.storage });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="composers"]');
  await c.until(() => c.run("cur().kind === 'list' && cur().items.length > 0") && c.$("#listBody .card, #listBody .wt"));
  return c;
};
const pick = (c, L) => {
  c.click(".toolbar .az-btn");
  c.click(`#popover [data-letter="${L}"]`);
};
// Covers 40 px apart down the page, or across its strip, scrolled as far as scrollTop / scrollLeft say
function layOut(t, c) {
  const pos = { top: 0, left: 0 };
  for (const [el, k] of [[c.$("#view"), "top"], [c.$("#listBody"), "left"]]) {
    Object.defineProperty(el, k === "top" ? "scrollTop" : "scrollLeft", { get: () => pos[k], set: (v) => { pos[k] = v; }, configurable: true });
  }
  const proto = c.window.HTMLElement.prototype, rect = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function () {
    if (this.id === "view" || this.id === "listBody") return { top: 0, left: 0, bottom: 800, right: 1000, height: 800, width: 1000 };
    const k = c.$$("#listBody .grid > *").indexOf(this);
    if (k < 0) return rect.call(this);
    const across = c.$("#listBody").classList.contains("hstrip"), x = across ? k * 40 - pos.left : 0, y = across ? 0 : k * 40 - pos.top;
    return { top: y, bottom: y + 40, left: x, right: x + 40, height: 40, width: 40 };
  };
  t.after(() => { proto.getBoundingClientRect = rect; });
  return pos;
}

test("Composers has an A–Z button beside its filter box once there are more than 40; Roon's lists in sections don't", async (t) => {
  const c = await boot(t);
  const btn = c.$(".toolbar .az-btn");
  assert.ok(btn);
  assert.equal(btn.previousElementSibling.className, "filter", "after the filter box");
  assert.equal(btn.getAttribute("aria-haspopup"), "true");
  c.click(btn);
  assert.equal(c.$$("#popover [data-letter]").length, 27);
  const few = await boot(t, { items: people.slice(0, 40) });
  assert.equal(few.$(".az-btn"), null, "40: a screenful or so, no need");
  const parts = await boot(t, { items: [{ title: "Baroque", hint: "header" }, ...people.slice(0, 30), { title: "Romantic", hint: "header" }, ...people.slice(30)] });
  assert.equal(parts.$(".az-btn"), null);
});

test("a letter brings its first composer, by surname, to the top; a letter with none, the next; past the end, the last", async (t) => {
  const c = await boot(t);
  const pos = layOut(t, c);
  pick(c, "M");
  assert.equal(c.$("#popover").hidden, true);
  assert.equal(pos.top, at("M") * 40);
  assert.equal(people[at("M")].title, "Anton Marven");
  pick(c, "Q");
  assert.equal(pos.top, at("R") * 40, "no Q: the R's");
  pick(c, "#");
  assert.equal(pos.top, 0);
  pick(c, "Z");
  assert.equal(pos.top, at("Z") * 40);
  // With the filter box: among the composers it shows
  c.run(`cur().filter = "emil"; renderListBody(cur())`);
  pick(c, "C");
  assert.equal(pos.top, 2 * 40, "Emil Aarven, Emil Barven, then Emil Carven");
});

test("scrolling across, the letter's first composer comes to the start of the strip", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sideways.composers": "on" } });
  assert.ok(c.$("#listBody.hstrip"));
  const pos = layOut(t, c);
  pick(c, "K");
  assert.equal(pos.left, at("K") * 40);
  assert.equal(pos.top, 0, "the page stays put");
});

test("on the image wall, the letter's own tile comes to the top (the first under it may have no picture)", async (t) => {
  const c = await boot(t, { storage: { "roonweb.wall.composers": "on" } });
  assert.ok(c.$(".wall .wl"));
  let top = 0;
  Object.defineProperty(c.$("#view"), "scrollTop", { get: () => top, set: (v) => { top = v; }, configurable: true });
  c.$(".wall").getBoundingClientRect = () => ({ top: -top, bottom: 5000 - top, left: 0, right: 1000, width: 1000, height: 5000 }); // it moves as the page scrolls
  const tileAt = (L) => c.run(`(() => { const w = cur().wall; let row = 0;
    for (const b of w.blocks) { const t = b.tiles.find((x) => x.letter === "${L}"); if (t) return (row + t.r) * (w.side + w.gap); row += b.rows; } })()`);
  assert.equal(people[at("B")].image_key, undefined, "Anton Barven has no picture");
  for (const L of ["B", "M", "Z"]) {
    pick(c, L);
    assert.equal(top, tileAt(L), L);
  }
  assert.ok(tileAt("M") > 0);
  pick(c, "Q");
  assert.equal(top, tileAt("R"), "no Q: the R tile");
});
