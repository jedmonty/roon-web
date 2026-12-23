"use strict";
// The menu on the left folded away to a strip of icons (home.js; its look is in app.css).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

async function boot(t, o = {}) {
  const c = await bootClient({ zones: [makeZone()], ...o });
  t.after(c.close);
  return c;
}
const folded = (c) => c.document.documentElement.dataset.menu === "folded";

test("the button folds the menu to its icons and back; names stay for the pointer and screen readers; it's remembered", async (t) => {
  const c = await boot(t);
  const btn = c.$("#foldBtn");
  assert.ok(!folded(c));
  assert.deepEqual([btn.getAttribute("aria-expanded"), btn.title], ["true", "Fold the menu away"]);
  assert.ok(!c.$("#nav .nav-item").title);
  c.run('var resized = 0; window.addEventListener("resize", () => { resized++; })');
  btn.click();
  assert.ok(folded(c));
  assert.equal(c.run("resized"), 1, "what's drawn to the page's width is drawn again");
  assert.deepEqual([btn.getAttribute("aria-expanded"), btn.title], ["false", "Unfold the menu"]);
  assert.equal(c.window.localStorage.getItem("roonweb.menu"), "folded");
  for (const b of c.$$("#nav .nav-item")) assert.equal(b.title, b.textContent.trim());
  c.click('[data-action="nav"][data-id="albums"]');
  assert.equal(c.$("#nav .active").title, "Albums", "it works as ever");
  assert.match(c.$("#coreStatus").title, /^Connected to /);
  btn.click();
  assert.ok(!folded(c));
  assert.equal(c.window.localStorage.getItem("roonweb.menu"), "full");
});

test("it's on the Settings page too", async (t) => {
  const c = await boot(t);
  c.click("#settingsBtn");
  await c.until(() => c.$('[data-choice="menu"]'));
  c.run(`(() => { const r = document.querySelector('[data-choice="menu"][value="folded"]'); r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  assert.ok(folded(c));
});
