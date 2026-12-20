"use strict";
// "Enable external sources" on the Settings page, and what the page does without them.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

async function settings(t, o = {}) {
  const c = await bootClient({ zones: [makeZone()], ...o, routes: { "/api/versions": () => ({}), "/api/updates": () => ({}), "/api/external": (r) => ({ on: r.body.on }), ...o.routes } });
  t.after(c.close);
  c.run("External.reload = () => { External.reloads = (External.reloads || 0) + 1; }");
  c.run("openSettings()");
  await c.until(() => c.$('[data-choice="external"]'));
  return c;
}
const shown = (c) => c.$$('input[data-choice="external"]').find((x) => x.checked).value;
const pick = (c, v) => { const el = c.$(`input[data-choice="external"][value="${v}"]`); el.checked = true; el.dispatchEvent(new c.window.Event("change", { bubbles: true })); };
const greyed = (c) => ["turns-album", "turns-artist", "lyrics"].map((id) => c.$$(`input[data-choice="${id}"]`).every((x) => x.disabled));

test("on at first; turning it off tells the connector, loads the page again and greys out what needs it", async (t) => {
  const c = await settings(t, { storage: { "roonweb.lyrics": "on" } });
  assert.equal(shown(c), "on");
  assert.deepEqual(greyed(c), [false, false, false]);
  pick(c, "off");
  assert.equal(shown(c), "off", "at once");
  await c.until(() => c.run("External.reloads") === 1);
  assert.deepEqual(c.callsTo("/api/external").map((x) => x.body), [{ on: false }]);
  assert.deepEqual(greyed(c), [true, true, true]);
  assert.equal(c.$$('input[data-choice="lyrics"]').find((x) => x.checked).value, "on", "your choice is kept");
  c.push({ type: "external", on: false }); // the connector tells every tab, this one too
  assert.equal(c.run("External.reloads"), 1);
});

test("another browser's change loads the page again; not over and over when an old copy keeps coming back", async (t) => {
  const c = await settings(t);
  c.push({ type: "external", on: true });
  assert.equal(c.run("External.reloads"), undefined, "nothing changed");
  c.push({ type: "external", on: false });
  assert.equal(c.run("External.reloads"), 1);
  assert.equal(shown(c), "off");
  c.run("External.on = true"); // as if served the old way again
  c.push({ type: "external", on: false });
  assert.equal(c.run("External.reloads"), 1);
});

test("if the connector can't be told, it stays as it was", async (t) => {
  const c = await settings(t, { routes: { "/api/external": () => ({ __status: 500, body: { error: "Nope" } }) } });
  pick(c, "off");
  await c.until(() => shown(c) === "on");
  assert.match(c.text("#toast"), /Nope/);
  assert.equal(c.run("External.reloads"), undefined);
});

test("off, the page asks for no photos and Now Playing has no lyrics button", async (t) => {
  const c = await settings(t, { storage: { "roonweb.lyrics": "on" } });
  c.run("External.on = false; Lyrics.on = false;");
  c.run("openNowPlaying()");
  await c.until(() => !c.$("#nowPlaying").hidden && c.$("#nowPlaying").children.length);
  await c.tick(50);
  assert.equal(c.$(".np-lyrics-btn"), null);
  assert.deepEqual(["/api/artist-images", "/api/lyrics"].map((p) => c.callsTo(p).length), [0, 0]);
});
