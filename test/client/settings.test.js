"use strict";
// The Settings page: opened from the cog beside the light/dark switch.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const versions = (over = {}) => ({
  roon_web: { version: "1.1.0", build: 68, commit: "0f7217a" },
  deep_roon: { version: "0.5.20", enabled: true, running: true },
  roon_core: { paired: true, name: "Rock", version: "2.60 (build 1600) production" }, ...over,
});
const rows = (c) => c.$$(".set-row").map((r) => [r.querySelector("dt").textContent, r.querySelector("dd").textContent]);

test("the cog opens Settings with the three versions; Back returns", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/versions": () => versions() } });
  t.after(c.close);
  assert.ok(c.$("#themeBtn + #settingsBtn svg"), "beside the light/dark switch");
  c.click("#settingsBtn");
  await c.until(() => c.$(".set-row"));
  assert.equal(c.text(".page-title"), "Settings");
  assert.equal(c.window.location.hash, "#/settings");
  assert.deepEqual(rows(c), [
    ["Roon Web", "Version 1.1.0Build 68 (0f7217a)"],
    ["Deep Roon", "Version 0.5.20"],
    ["Roon Core", "Version 2.60 (build 1600) productionRock"],
  ]);
  const entries = c.window.history.length;
  c.click("#settingsBtn"); // again: no second entry
  await c.until(() => c.callsTo("/api/versions").length === 2);
  assert.equal(c.window.history.length, entries);
  c.window.history.back();
  await c.until(() => c.text("#nav .nav-item.active") === "Home");
});

test("loaded at #/settings with no Core, it still shows, and updates by itself once one is paired", async (t) => {
  let core = { paired: false, name: null, version: null };
  const c = await bootClient({
    url: "http://192.168.5.133:3000/#/settings", status: { type: "status", paired: false, core: null },
    routes: { "/api/versions": () => versions({ roon_web: { version: "1.1.0", build: null, commit: null }, deep_roon: { version: "0.5.20", enabled: false, running: false }, roon_core: core }) },
  });
  t.after(c.close);
  await c.until(() => c.$(".set-row"));
  assert.deepEqual(rows(c), [
    ["Roon Web", "Version 1.1.0Build number unknown"],
    ["Deep Roon", "Version 0.5.20Turned off"],
    ["Roon Core", "Not connectedEnable Roon Web in Roon → Settings → Extensions"],
  ]);
  core = { paired: true, name: "Rock", version: "2.60" };
  c.push({ type: "status", paired: true, core: "Rock" });
  await c.until(() => /Version 2\.60/.test(c.text(".set-list")));
  assert.equal(c.window.location.hash, "#/settings");
});

test("if the versions can't be read, the page says so", async (t) => {
  const c = await bootClient({ routes: { "/api/versions": () => ({ __status: 500, body: { error: "Nope" } }) } });
  t.after(c.close);
  c.click("#settingsBtn");
  await c.until(() => /Couldn’t read the versions: Nope/.test(c.text("#view")));
});

test("under Deep Roon: a newer version with a link to what's new, up to date, or that it couldn't check", async (t) => {
  let deep_roon = { state: "newer", version: "0.5.21", url: "https://github.com/x/releases/tag/v0.5.21" };
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/versions": () => versions(), "/api/updates": () => ({ deep_roon }) } });
  t.after(c.close);
  const shows = async (text) => {
    c.click("#settingsBtn");
    await c.until(() => c.$(".set-row") && rows(c)[1][1] === text);
  };
  await shows("Version 0.5.20Version 0.5.21 is available · What’s new");
  assert.equal(c.$(".set-update a").getAttribute("href"), "https://github.com/x/releases/tag/v0.5.21");
  deep_roon = { state: "newer", version: "0.5.21", url: "javascript:alert(1)" };
  await shows("Version 0.5.20Version 0.5.21 is available");
  deep_roon = { state: "latest" };
  await shows("Version 0.5.20Up to date");
  deep_roon = { state: "unknown" };
  await shows("Version 0.5.20Couldn’t check for a newer version");
  deep_roon = { state: "off" };
  await shows("Version 0.5.20");
});
