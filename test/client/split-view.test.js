"use strict";
// The split view of an album or artist (split-view.js): the button beside the title, and the bar that sets the picture's width.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const page = (round) => `S.stack = [{ kind: "home" }, makePage({ list: { title: "Page", subtitle: "Someone", image_key: "k", count: 1, level: 3 },
  items: [{ title: "1. One", hint: "${round ? "list" : "action_list"}", item_key: "a" }] }, { hierarchy: "browse", round: ${round} })]; render();`;
async function boot(t, o = {}) {
  const c = await bootClient({ zones: [makeZone()], ...o });
  t.after(c.close);
  c.run(page(false));
  // jsdom has no layout: a page 1048 wide (1000 less its padding), its picture as wide as last set, or 500
  c.run(`splitWidths = (el) => ({ all: 1000, picture: 1000 * (parseFloat(el.style.getPropertyValue("--split")) || 0.5) }); requestAnimationFrame = (f) => { f(); return 0; };`);
  const send = (type, x, on = c.$(".splitter")) => { const e = new c.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x }); Object.defineProperty(e, "pointerId", { value: 1 }); on.dispatchEvent(e); };
  return Object.assign(c, {
    send, drag(from, to) { send("pointerdown", from); send("pointermove", to); send("pointerup", to); },
    key: (key, o2) => { const e = new c.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...o2 }); c.$(".splitter").dispatchEvent(e); },
    share: () => c.$(".page").style.getPropertyValue("--split"), store: (k) => c.window.localStorage.getItem(k),
    on: () => c.$(".page").classList.contains("side-cover-on"),
  });
}

test("the button beside the title turns the split view off and on, whichever way it was turned off", async (t) => {
  const c = await boot(t), btn = { get el() { return c.$(".hero-titlerow > #splitBtn"); }, getAttribute(a) { return this.el.getAttribute(a); }, get title() { return this.el.title; }, click() { this.el.click(); } };
  assert.ok(c.on());
  assert.deepEqual([btn.getAttribute("aria-pressed"), btn.title], ["true", "Turn off the split view"]);
  btn.click();
  assert.ok(!c.on());
  assert.equal(c.$(".side-cover, .side-cover-btn"), null);
  assert.equal(c.store("roonweb.wide"), "off");
  assert.deepEqual([btn.getAttribute("aria-pressed"), btn.title], ["false", "Split the view: a large cover beside the list"]);
  c.run(page(true));
  assert.ok(!c.on(), "artists too");
  assert.match(btn.title, /photo/);
  btn.click();
  assert.ok(c.on());
  assert.ok(c.$(".side-cover-box .side-cover-btn") && c.$(".hero-art-wrap .side-cover-btn") && c.$(".splitter"));
  c.click(".side-cover-box .side-cover-btn"); c.click(".side-cover-box .side-cover-btn"); // left, off
  assert.ok(!c.on());
  assert.equal(btn.getAttribute("aria-pressed"), "false");
  btn.click();
  assert.ok(c.on());
  assert.equal(c.store("roonweb.sidecover.artist"), "right");
});

test("dragging the bar gives the picture a share of the page, kept within limits and remembered for each kind", async (t) => {
  const c = await boot(t);
  assert.ok(!c.$(".page").classList.contains("split-set"), "fitted to the window at first");
  c.drag(500, 501);
  assert.equal(c.store("roonweb.split.album"), null, "a click moves nothing");
  c.drag(500, 600);
  assert.equal(c.share(), "0.4000", "to the right: narrower");
  assert.equal(c.store("roonweb.split.album"), "0.4000");
  assert.equal(c.$(".splitter").getAttribute("aria-valuenow"), "40");
  assert.ok(!c.document.body.classList.contains("splitting"));
  c.drag(600, 0);
  assert.equal(c.share(), "0.5680", "the list keeps 400");
  c.drag(0, 5000);
  assert.equal(c.share(), "0.2400", "the picture keeps 240");
  c.run(page(true));
  assert.equal(c.share(), "", "artists keep their own");
  c.run(page(false));
  assert.equal(c.share(), "0.2400");
  c.send("dblclick", 0);
  assert.equal(c.share(), "");
  assert.ok(!c.$(".page").classList.contains("split-set"), "fitted again");
});

test("with the picture at the left the bar goes the other way; the arrow keys move it, Enter resets it", async (t) => {
  const c = await boot(t, { storage: { "roonweb.sidecover.album": "left" } });
  c.drag(500, 540);
  assert.equal(c.share(), "0.5400");
  c.key("ArrowRight");
  assert.equal(c.share(), "0.5640");
  c.key("ArrowLeft"); c.key("ArrowLeft");
  assert.equal(c.share(), "0.5160");
  c.key("ArrowLeft", { shiftKey: true });
  assert.equal(c.share(), "0.5160", "Previous track, not the bar");
  c.key("Home");
  assert.equal(c.share(), "0.2400");
  c.key("Enter");
  assert.equal(c.share(), "");
});

test("the bar stays when the picture changes to a mosaic and back", async (t) => {
  const c = await boot(t);
  c.run('showPhoto(document.querySelector(".side-cover-stack"), document.createElement("img"), 1)');
  assert.ok(!c.$(".splitter").classList.contains("off"));
  assert.ok(c.$(".side-cover-box.off"));
});
