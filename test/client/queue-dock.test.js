"use strict";
// The queue docked beside the page in a wide window (now-playing.js); as a drawer: queue-theme.test.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { bootClient, makeZone, tick } = require("../helpers/client");

async function boot(t, o = {}) {
  const screen = { wide: true };
  const c = await bootClient({ zones: [makeZone()], media: (q) => screen.wide && q === "(min-width: 1800px)", ...o });
  t.after(c.close);
  const button = () => c.$('#transportButtons [data-action="queue"]');
  return Object.assign(c, {
    resize(wide) { screen.wide = wide; c.mediaChanged(); },
    button, saved: () => c.window.localStorage.getItem("roonweb.queuedock"),
    // docked, a drawer over the page, or closed
    queue: () => (c.$("#queueDrawer").hidden ? "closed" : c.document.body.classList.contains("queue-docked") ? "docked" : "drawer"),
    asked: () => c.ws().sent.filter((m) => m.type === "queue").length,
  });
}

test("in a wide window the queue is beside the page from the start; the button hides it, and that's remembered", async (t) => {
  const c = await boot(t);
  assert.equal(c.queue(), "docked");
  assert.deepEqual(c.ws().sent.at(-1), { type: "queue", zone_id: "z1" }, "and asked for");
  assert.equal(c.button().getAttribute("aria-pressed"), "true");
  c.document.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(c.queue(), "docked", "Escape is for what's over the page");
  c.button().click();
  assert.equal(c.queue(), "closed");
  assert.equal(c.saved(), "off");
  assert.equal(c.button().getAttribute("aria-pressed"), "false");
  c.button().click();
  assert.equal(c.queue(), "docked");
  c.click('[data-action="close-queue"]');
  assert.equal(c.saved(), "off");
  const again = await boot(t, { storage: { "roonweb.queuedock": "off" } });
  assert.equal(again.queue(), "closed");
});

test("in a narrower window it's a drawer, closed until asked for, and that changes nothing for a wide one", async (t) => {
  const c = await boot(t);
  c.resize(false);
  assert.equal(c.queue(), "closed");
  c.button().click();
  assert.equal(c.queue(), "drawer");
  c.click('[data-action="close-queue"]');
  assert.equal(c.saved(), null);
  c.resize(true);
  assert.equal(c.queue(), "docked");
});

test("Now Playing covers it: there the button opens the drawer, and closing Now Playing brings the docked one back", async (t) => {
  const c = await boot(t);
  c.click('[data-action="open-nowplaying"]');
  assert.equal(c.queue(), "closed");
  c.button().click();
  assert.equal(c.queue(), "drawer");
  c.button().click();
  assert.equal(c.queue(), "closed");
  assert.equal(c.saved(), null, "not a choice about the docked one");
  c.click('[data-action="close-nowplaying"]');
  assert.equal(c.queue(), "docked");
});

test("it's asked for again after the connector or the Core restarts, and not with every zone message", async (t) => {
  const c = await boot(t);
  const zones = () => c.push({ type: "zones", zones: [makeZone()] });
  const n = c.asked();
  zones();
  zones();
  assert.equal(c.asked(), n);
  c.push({ type: "status", paired: false, core: null });
  c.push({ type: "zones", zones: [] });
  c.push({ type: "status", paired: true, core: "Rock" });
  zones();
  assert.ok(c.asked() > n, "the Core");
  const old = c.ws();
  old.readyState = 3;
  old.onclose();
  await c.until(() => c.ws() !== old && c.ws().readyState === 1, 4000);
  zones();
  assert.equal(c.asked(), 1, "the connector: a new connection");
});

test("with no zone it says so instead of loading for ever", async (t) => {
  const c = await boot(t, { zones: [] });
  await tick();
  assert.equal(c.text("#queueDrawer .q-list"), "No zone selected.");
});

test("Settings turns it on and off, in a wide window", async (t) => {
  const c = await boot(t);
  c.click("#settingsBtn");
  await c.until(() => c.$('[data-choice="queuedock"]'));
  const [on, off] = c.$$('[data-choice="queuedock"]');
  assert.ok(on.checked && !on.disabled);
  off.click();
  assert.equal(c.queue(), "closed");
  c.button().click();
  assert.ok(on.checked, "the button changes the choice shown");
  c.resize(false);
  assert.ok(on.disabled);
});

test("the page and its title make room for it (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\nbody\.queue-docked \{ --dock-w: 340px; \}\nmain \{ margin-right: var\(--dock-w\); \}/, "the page, not everything of class main: the play button is too");
  assert.match(css, /\.queue-docked \.drawer \{ width: var\(--dock-w\); z-index: 4;/, "under popovers, the player bar and Now Playing");
});
