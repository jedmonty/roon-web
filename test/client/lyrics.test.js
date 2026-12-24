"use strict";
// Lyrics in Now Playing (made-up lines): shown when asked for, following the music.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");

const np = (title, pos = 0, over = {}) => makeZone({ state: "paused", now_playing: { seek_position: pos, length: 200, one_line: { line1: title }, two_line: { line1: title, line2: "The Testers" }, three_line: { line1: title, line2: "The Testers", line3: "Night" } }, ...over });
const timed = { found: true, synced: true, lines: [{ t: 5, text: "First made-up line" }, { t: 10, text: "" }, { t: 20, text: "Made-up <b>chorus</b>" }] };
async function open(t, answer = () => timed, o = {}) {
  const c = await bootClient({ zones: [np("Small Hours")], ...o, routes: { "/api/lyrics": answer, ...o.routes } });
  t.after(c.close);
  c.click("#npMini");
  await c.until(() => c.$("#nowPlaying .np-title"));
  return c;
}
const toggle = (c) => c.click('[data-action="toggle-lyrics"]');
const lit = (c) => c.$$("#lyLines .ly.on").map((e) => e.textContent);
const at = (c, pos, title = "Small Hours") => { c.push({ type: "zones", zones: [np(title, pos)] }); c.run("tick()"); };

test("nothing is looked up until the lyrics are asked for; then they show in Up next's place", async (t) => {
  const c = await open(t);
  await tick(20);
  assert.equal(c.callsTo("/api/lyrics").length, 0);
  assert.equal(c.$("#npLyrics").hidden, true);
  toggle(c);
  await c.until(() => c.$$("#lyLines .ly").length === 3);
  assert.deepEqual({ ...c.callsTo("/api/lyrics")[0].query }, { title: "Small Hours", artist: "The Testers", album: "Night", seconds: "200" });
  assert.equal(c.$('[data-action="toggle-lyrics"]').getAttribute("aria-pressed"), "true");
  assert.ok(c.$("#nowPlaying").classList.contains("lyrics-on"));
  assert.equal(c.$("#lyLines b"), null, "lyrics can't add markup");
  assert.equal(c.text("#lyLines .ly-credit"), "Lyrics from LRCLIB");
  assert.match(c.text(".ly-head"), /Small Hours · The Testers/);
  toggle(c);
  assert.equal(c.$("#npLyrics").hidden, true);
  assert.equal(c.window.localStorage.getItem("roonweb.lyrics"), "off");
  toggle(c);
  assert.equal(c.callsTo("/api/lyrics").length, 1, "they're still here");
});

test("with Up next turned off the lyrics still show, and it stays hidden when they go", async (t) => {
  const c = await open(t, () => timed, { storage: { "roonweb.upnext": "off" } });
  const item = (id, title) => ({ queue_item_id: id, length: 200, image_key: null, two_line: { line1: title, line2: "The Testers" } });
  c.push({ type: "queue", zone_id: "z1", items: [item(1, "Small Hours"), item(2, "Daybreak")] });
  assert.equal(c.$("#nowPlaying .np-side").hidden, true);
  toggle(c);
  await c.until(() => c.$$("#lyLines .ly").length === 3);
  assert.equal(c.$("#npLyrics").hidden, false);
  at(c, 6);
  assert.deepEqual(lit(c), ["First made-up line"]);
  toggle(c);
  assert.equal(c.$("#npLyrics").hidden, true);
  assert.equal(c.$("#nowPlaying .np-side").hidden, true);
});

test("the line being sung is lit as the music goes on, and after a seek back", async (t) => {
  const c = await open(t);
  toggle(c);
  await c.until(() => c.$$("#lyLines .ly").length === 3);
  assert.deepEqual(lit(c), [], "before the first line");
  at(c, 6);
  assert.deepEqual(lit(c), ["First made-up line"]);
  assert.equal(c.$("#lyLines .ly.on").getAttribute("aria-current"), "true");
  at(c, 12);
  assert.deepEqual(lit(c), ["♪"]);
  at(c, 100);
  assert.deepEqual(lit(c), ["Made-up <b>chorus</b>"]);
  at(c, 6);
  assert.deepEqual(lit(c), ["First made-up line"]);
});

test("scrolling them by hand stops them moving for a while", async (t) => {
  const c = await open(t);
  toggle(c);
  await c.until(() => c.$$("#lyLines .ly").length === 3);
  let moved = 0;
  c.$("#lyLines").scrollTo = () => { moved++; };
  at(c, 6);
  assert.equal(moved, 1);
  c.$("#lyLines").dispatchEvent(new c.window.Event("wheel", { bubbles: true }));
  at(c, 12);
  assert.equal(moved, 1);
  assert.deepEqual(lit(c), ["♪"], "the line is still lit");
  c.run("Lyrics.handsOff = 0");
  at(c, 25);
  assert.equal(moved, 2);
});

test("the next track's lyrics follow; tracks skipped past aren't looked up", async (t) => {
  const c = await open(t, ({ query }) => ({ found: true, synced: false, lines: [{ text: `Words of ${query.title}` }] }), { storage: { "roonweb.lyrics": "on" } });
  await c.until(() => c.text("#lyLines .ly") === "Words of Small Hours");
  at(c, 0, "Skipped");
  assert.equal(c.$("#lyLines .ly"), null, "the last track's go at once");
  at(c, 0, "Next One");
  await c.until(() => c.text("#lyLines .ly") === "Words of Next One");
  assert.deepEqual(c.callsTo("/api/lyrics").map((x) => x.query.title), ["Small Hours", "Next One"]);
  assert.equal(c.$("#lyLines").classList.contains("synced"), false);
});

test("none found, instrumental, turned off, and a failure each say so; a failure can be tried again", async (t) => {
  let answer = { found: false };
  const c = await open(t, () => answer, { storage: { "roonweb.lyrics": "on" } });
  const again = () => c.run("ACTIONS['retry-lyrics']()");
  await c.until(() => /No lyrics found/.test(c.text("#lyLines")));
  assert.equal(c.$(".ly-credit"), null);
  answer = { found: true, instrumental: true, synced: false, lines: [] }; again();
  await c.until(() => /instrumental/.test(c.text("#lyLines")));
  answer = { found: false, off: true }; again();
  await c.until(() => /LYRICS=off/.test(c.text("#lyLines")));
  answer = { __status: 502, body: { error: "Couldn’t reach the lyrics service (LRCLIB)" } }; again();
  await c.until(() => /Couldn’t reach/.test(c.text("#lyLines")));
  answer = timed;
  c.click('[data-action="retry-lyrics"]');
  await c.until(() => c.$$("#lyLines .ly").length === 3);
});

test("something without an artist (a radio station) isn't looked up", async (t) => {
  const c = await open(t, () => timed, { zones: [makeZone({ now_playing: { one_line: { line1: "Harbour FM" }, two_line: undefined, three_line: undefined } })], storage: { "roonweb.lyrics": "on" } });
  await c.until(() => /No lyrics found/.test(c.text("#lyLines")));
  assert.equal(c.callsTo("/api/lyrics").length, 0);
});

test("Settings has the choice, and says what's sent where", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  c.run("openSettings()");
  await c.until(() => c.$('[data-choice="lyrics"]'));
  assert.equal(c.$('[data-choice="lyrics"]:checked').value, "off", "off unless chosen");
  assert.match(c.text("#set-lyrics + small"), /LRCLIB, which is sent each track’s title, artist, album and length/);
});
