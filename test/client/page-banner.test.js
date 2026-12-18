"use strict";
// Album and artist pages: the biography / review behind a blind (closed until
// its button is pressed), and the banner's size button (full, 30% smaller,
// 30% smaller again, remembered separately for albums and for artists).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { bootClient, makeZone } = require("../helpers/client");

const artistPage = `S.stack = [{ kind: "home" }, makePage({ list: { title: "X", subtitle: "1 Album", count: 1, level: 3, image_key: "b" }, items: [{ title: "A", hint: "list", item_key: "z", image_key: "p" }] }, { hierarchy: "browse", round: true })]; render();`;
const albumPage = `S.stack = [{ kind: "home" }, makePage({ list: { title: "Rumours", subtitle: "Fleetwood Mac", count: 2, level: 3, image_key: "r" }, items: [
  { title: "1. Dreams", hint: "action_list", item_key: "t1" }, { title: "2. Songbird", hint: "action_list", item_key: "t2" }] }, { hierarchy: "browse" })]; render();`;
const deepArtist = { found: true, name: "X", genres: ["Pop"], from: "London", bio: { text: "A long story.", author: "Ann" }, appearances: [], similar: [] };
const deepAlbum = { found: true, year: 1977, label: "Warner", genres: ["Rock"], review: { text: "A classic.", author: "Bo" } };
const routes = { "/api/deep/artist": () => deepArtist, "/api/deep/album": () => deepAlbum };

test("an artist's biography is behind a closed blind; its button opens and closes it", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(artistPage);
  await c.until(() => c.$("#deepInfo details.blind"));
  const blind = c.$("#deepInfo details.blind");
  assert.equal(blind.open, false, "closed by default");
  assert.equal(c.text("#deepInfo .blind-btn"), "Biography");
  assert.ok(c.$("#deepInfo .chips"), "the genres stay outside the blind");
  assert.ok(blind.querySelector(".lt-body"), "the biography is inside");
  assert.ok(blind.querySelector(".facts"), "so are From / Active since");
  assert.equal(c.$("#deepInfo .lt-more"), null, "no Read more: the blind shows it whole");
  c.click("#deepInfo .blind-btn");
  assert.equal(blind.open, true);
  c.click("#deepInfo .blind-btn");
  assert.equal(blind.open, false);
});

test("an open blind stays open when the page is redrawn; a new page starts closed", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(artistPage);
  await c.until(() => c.$("#deepInfo details.blind"));
  c.$("#deepInfo details.blind").open = true;
  c.$("#deepInfo details.blind").dispatchEvent(new c.window.Event("toggle"));
  c.run("render()");
  await c.until(() => c.$("#deepInfo details.blind"));
  assert.equal(c.$("#deepInfo details.blind").open, true);
  c.run(albumPage);
  await c.until(() => c.$("#deepInfo details.blind"));
  assert.equal(c.$("#deepInfo details.blind").open, false);
});

test("an album's review is behind a blind too; year, label and genres stay visible", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(albumPage);
  await c.until(() => c.$("#deepInfo details.blind"));
  assert.equal(c.text("#deepInfo .blind-btn"), "Review");
  assert.equal(c.$("#deepInfo details.blind").open, false);
  assert.match(c.text("#deepInfo .album-meta"), /1977/);
  assert.ok(c.$("#deepInfo .chips"));
  assert.match(c.text("#deepInfo .blind-body"), /A classic\./);
});

test("no biography: the note shows without a blind", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": () => ({ ...deepArtist, bio: null }) } });
  t.after(c.close);
  c.run(artistPage);
  await c.until(() => c.$("#deepInfo .deep-none"));
  assert.equal(c.$("#deepInfo details.blind"), null);
});

test("the banner's size button cycles full → 30% smaller → smaller again → full, remembered", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(albumPage);
  await c.until(() => c.$(".hero .hero-size"));
  const hero = () => c.$(".hero");
  assert.equal(hero().className, "hero", "full size by default");
  c.click(".hero-size");
  assert.ok(hero().classList.contains("size-1"));
  assert.equal(c.window.localStorage.getItem("roonweb.hero.album"), "1");
  c.click(".hero-size");
  assert.ok(hero().classList.contains("size-2") && !hero().classList.contains("size-1"));
  assert.equal(c.$(".hero-size").title, "Make the banner full size");
  c.click(".hero-size");
  assert.equal(hero().className, "hero");
  assert.equal(c.window.localStorage.getItem("roonweb.hero.album"), "0");
  c.click(".hero-size");
  c.run("render()"); // the next album page opens at the size last chosen
  assert.ok(hero().classList.contains("size-1"));
});

test("albums and artists keep their own banner size", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.window.localStorage.setItem("roonweb.hero.album", "2");
  c.run(artistPage);
  await c.until(() => c.$(".hero .hero-size"));
  assert.equal(c.$(".hero").className, "hero artist", "artists still full size");
  c.click(".hero-size");
  assert.equal(c.window.localStorage.getItem("roonweb.hero.artist"), "1");
  assert.equal(c.window.localStorage.getItem("roonweb.hero.album"), "2");
  c.run(albumPage);
  assert.ok(c.$(".hero").classList.contains("size-2"));
});

test("banner sizes are 100%, 70% and 49% (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.hero \{\s*--hs: 1;/);
  assert.match(css, /\.hero\.size-1 \{ --hs: \.7; \}/);
  assert.match(css, /\.hero\.size-2 \{ --hs: \.49; \}/);
  assert.match(css, /min-height: calc\(340px \* var\(--hs\)\)/);
  assert.match(css, /\.hero-art \{ width: calc\(220px \* var\(--hs\)\); height: calc\(220px \* var\(--hs\)\);/);
});
