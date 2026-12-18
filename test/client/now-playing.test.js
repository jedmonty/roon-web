"use strict";
// Now Playing: opens from the bar (which then hides its own track info), the
// artist photo slideshow (count badge, on/off, timing, credits), quiet mode.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { bootClient, makeZone, tick } = require("../helpers/client");

const photos = (n) => ({ "/api/artist-images": () => ({ images: Array.from({ length: n }, (_, i) => `https://img.example/${i}.jpg`) }) });
async function openNP(c) {
  c.click("#npMini");
  await c.until(() => !c.$("#nowPlaying").hidden && c.$("#nowPlaying .np-title"));
}

test("Now Playing opens from the bar, shows the track, and the bar hides its copy", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  assert.equal(c.text(".np-title"), "Dream On");
  assert.match(c.text(".np-left"), /Performed by Aerosmith/);
  assert.ok(c.document.body.classList.contains("np-showing"));
  assert.equal(c.$("#npScope"), null, "no level meter");
  c.click('[data-action="close-nowplaying"]');
  assert.equal(c.$("#nowPlaying").hidden, true);
  assert.equal(c.document.body.classList.contains("np-showing"), false);
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /body\.np-showing \.np-mini \{ visibility: hidden;/);
});

test("Up next hides when nothing follows the playing track, and comes back when something is queued", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  assert.equal(c.$("#nowPlaying .np-side").hidden, false, "shown while the queue loads");
  const q = (id, title) => ({ queue_item_id: id, length: 200, image_key: null, two_line: { line1: title, line2: "Aerosmith" } });
  c.push({ type: "queue", zone_id: "z1", items: [q(1, "Dream On")] });
  assert.equal(c.$("#nowPlaying .np-side").hidden, true);
  c.push({ type: "queue", zone_id: "z1", items: [q(1, "Dream On"), q(2, "Walk This Way")] });
  assert.equal(c.$("#nowPlaying .np-side").hidden, false);
  assert.deepEqual(c.$$("#npQueue .qitem .t").map((x) => x.textContent), ["Walk This Way"]);
  c.push({ type: "queue", zone_id: "z1", items: [] });
  assert.equal(c.$("#nowPlaying .np-side").hidden, true);
});

test("clicking the player bar's blank space closes Now Playing, like the X", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/transport/control": () => ({ ok: true }) } });
  t.after(c.close);
  // (the hidden track info on the left lets clicks through to the bar: pointer-events: none, checked above)
  for (const blank of ["#player", ".player-right", ".transport", "#timeNow"]) {
    await openNP(c);
    c.click(blank);
    assert.equal(c.$("#nowPlaying").hidden, true, `${blank} closes it`);
    assert.equal(c.document.body.classList.contains("np-showing"), false);
  }
});

test("the bar's controls still work while Now Playing is open, and don't close it", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/transport/control": () => ({ ok: true }) } });
  t.after(c.close);
  await openNP(c);
  c.click('#transportButtons [data-ctl="next"]');
  await c.until(() => c.callsTo("/api/transport/control").length === 1);
  c.click(c.$('#transportButtons [data-ctl="playpause"] svg')); // the icon inside a button counts as the button
  c.click("#wave");
  c.click("#volBtn");
  c.click("#zoneBtn");
  assert.equal(c.$("#nowPlaying").hidden, false);
  assert.equal(c.callsTo("/api/transport/control").length, 2);
});

test("with Now Playing closed, a click on the bar's blank space does nothing", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  c.click("#player");
  assert.equal(c.$("#nowPlaying").hidden, true);
  c.click("#npMini"); // the track info still opens it
  await c.until(() => !c.$("#nowPlaying").hidden);
});

test("with one photo or none, the slideshow button is disabled and has no number", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(1) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.$(".np-slides").title === "Slideshow needs more than one photo");
  assert.equal(c.$(".np-slides").disabled, true);
  assert.equal(c.$(".np-count").hidden, true);
});

test("with several photos the button shows how many, and each shows for length ÷ (photos × 2)", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(3) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.text(".np-count") === "3");
  assert.equal(c.$(".np-count").hidden, false);
  assert.equal(c.$(".np-slides").disabled, false);
  assert.equal(c.run("slide.interval"), 40000); // 240 s ÷ (3 × 2)
});

test("with more than 3 photos the set plays through once per song: each shows for length ÷ photos", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(6) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.text(".np-count") === "6");
  assert.equal(c.run("slide.interval"), 40000); // 240 s ÷ 6
});

test("photo timing never drops below 3 s; streams without a length use 10 s", async (t) => {
  const c = await bootClient({ zones: [makeZone({ now_playing: { length: 10 } })], routes: photos(5) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.run("slide.interval") === 3000); // 10 s ÷ 5 = 2 s → 3 s
  c.push({ type: "zones", zones: [makeZone({ now_playing: { length: 0, three_line: { line1: "Radio", line2: "Aerosmith", line3: "" } } })] });
  await c.until(() => c.run("slide.interval") === 10000);
});

test("the slideshow switch turns it off and on, remembered", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(3) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.run("slide.timer"));
  c.click(".np-slides");
  assert.equal(c.window.localStorage.getItem("roonweb.slideshow"), "off");
  assert.equal(c.run("slide.timer"), null);
  assert.equal(c.text("#toast"), "Slideshow off");
  c.click(".np-slides");
  assert.equal(c.window.localStorage.getItem("roonweb.slideshow"), "on");
  assert.ok(c.run("slide.timer"));
});

/* ---------- quiet mode ---------- */
const quiet = (c) => c.$("#nowPlaying").classList.contains("ambient");

test("after 30 s of playback without input, Now Playing goes quiet", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  c.run("NowPlaying.quietOn = true; ambient.idle = 28");
  await tick(1100);
  assert.equal(quiet(c), false, "29 s");
  await c.until(() => quiet(c));
  assert.ok(c.document.body.classList.contains("np-ambient"), "the player bar dims too");
});

test("quiet mode is off by default: Now Playing doesn't dim after 30 s", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  assert.equal(c.run("NowPlaying.quietOn"), false);
  assert.equal(c.$(".np-quiet").getAttribute("aria-pressed"), "false");
  c.run("ambient.idle = 40");
  await tick(1100);
  assert.equal(quiet(c), false);
});

test("the quiet mode button beside the slideshow button turns it on and off, and is remembered", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  c.click('[data-action="toggle-quiet"]');
  assert.equal(c.run("NowPlaying.quietOn"), true);
  assert.equal(c.$(".np-quiet").getAttribute("aria-pressed"), "true");
  assert.equal(c.run('lsGet("roonweb.quiet")'), "on");
  c.run("ambient.idle = 29");
  await c.until(() => quiet(c));
  c.click('[data-action="toggle-quiet"]'); // turning it off wakes it at once
  assert.equal(quiet(c), false);
  assert.equal(c.run('lsGet("roonweb.quiet")'), "off");
});

test("paused time doesn't count towards quiet mode", async (t) => {
  const c = await bootClient({ zones: [makeZone({ state: "paused" })] });
  t.after(c.close);
  await openNP(c);
  c.run("ambient.idle = 29");
  await tick(1300);
  assert.equal(quiet(c), false);
  assert.equal(c.run("ambient.idle"), 29);
});

test("a click, a key or moving the mouse wakes it and restarts the count; jitter and touch-drags don't", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  const sleep = () => { c.run("ambient.idle = 30; setAmbient(true)"); };
  const move = (x, y, pointerType = "mouse") => c.document.dispatchEvent(new c.window.MouseEvent("pointermove", { clientX: x, clientY: y, bubbles: true }));
  sleep(); c.document.body.dispatchEvent(new c.window.MouseEvent("pointerdown", { bubbles: true }));
  assert.equal(quiet(c), false); assert.equal(c.run("ambient.idle"), 0);
  sleep(); c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "a", bubbles: true }));
  assert.equal(quiet(c), false);
  sleep(); move(100, 100);
  assert.equal(quiet(c), false, "first move");
  sleep(); move(102, 101);
  assert.equal(quiet(c), true, "3 px of jitter");
  move(130, 120);
  assert.equal(quiet(c), false, "a real move");
});

test("quiet mode stays on through the next track until there's input", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  c.run("ambient.idle = 30; setAmbient(true)");
  c.push({ type: "zones", zones: [makeZone({ now_playing: { three_line: { line1: "Walk This Way", line2: "Aerosmith", line3: "Toys in the Attic" } } })] });
  await c.until(() => c.text(".np-title") === "Walk This Way");
  assert.equal(quiet(c), true);
});

test("the photo on screen is credited bottom right; the blurred cover isn't", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/artist-images": () => ({
    images: ["https://img.example/commons.jpg", "https://img.example/adb.jpg"],
    credits: { "https://img.example/commons.jpg": "Photo: Jo Lee · CC BY-SA 4.0 · Wikimedia Commons", "https://img.example/adb.jpg": "TheAudioDB" },
    pages: { "https://img.example/commons.jpg": "https://commons.wikimedia.org/wiki/File:Jo.jpg" },
    sizes: { "https://img.example/commons.jpg": 245760, "https://img.example/adb.jpg": 409600 },
  }) } });
  t.after(c.close);
  // The simulated browser loads no images: this stand-in says each one loaded.
  c.run("window.Image = class { set src(v) { this._src = v; setTimeout(() => this.onload && this.onload(), 0); } get src() { return this._src; } get naturalWidth() { return 1600; } get naturalHeight() { return 1067; } }");
  await openNP(c);
  const credit = () => c.$("#npCredit");
  await c.until(() => !credit().hidden);
  assert.equal(credit().textContent, "Photo: Jo Lee · CC BY-SA 4.0 · Wikimedia Commons · 1600×1067 · 240 KB");
  assert.equal(c.text("#npCredit .np-credit-size"), "1600×1067 · 240 KB", "the size is in its own, fainter, span");
  // A click opens the photo's Commons page in a new tab.
  assert.equal(credit().tagName, "A");
  assert.equal(credit().getAttribute("href"), "https://commons.wikimedia.org/wiki/File:Jo.jpg");
  assert.equal(credit().target, "_blank");
  assert.match(credit().rel, /noopener/);
  c.run("showSlide(1)");
  await c.until(() => credit().textContent === "TheAudioDB · 1600×1067 · 400 KB");
  assert.equal(credit().hasAttribute("href"), false, "no page known: not a link");
  c.run("showCredit(null)");
  assert.equal(credit().hidden, true);
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.np-credit \{ position: absolute; right: 14px; bottom: 8px; z-index: 2;/);
  assert.match(css, /\.np-credit\[href\] \{ pointer-events: auto;/);
  assert.match(css, /\.np-credit \.np-credit-size \{ opacity: \.55; \}/);
});

test("Roon's own image is credited but isn't a link; a Roon image under 100 KB is skipped", async (t) => {
  const c = await bootClient({ zones: [makeZone({ now_playing: { artist_image_keys: ["big", "small"] } })] });
  t.after(c.close);
  c.run("window.Image = class { set src(v) { this._src = v; setTimeout(() => this.onload && this.onload(), 0); } get src() { return this._src; } get naturalWidth() { return 1600; } get naturalHeight() { return 900; } }");
  c.run(`performance.getEntriesByName = (u) => [{ encodedBodySize: /small/.test(u) ? 50000 : 300000 }]`);
  await openNP(c);
  const credit = () => c.$("#npCredit");
  await c.until(() => !credit().hidden);
  assert.equal(credit().textContent, "Roon · 1600×900 · 293 KB");
  assert.equal(credit().hasAttribute("href"), false);
  c.run("showSlide(1)");
  await c.until(() => c.run("slide.list.length") === 1);
  assert.equal(credit().textContent, "Roon · 1600×900 · 293 KB", "the small one never showed");
});

test("slideshow photos show whole, on black (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.np-bg\.photo \{[^}]*background-size: contain/);
  assert.match(css, /\.np-backdrop \{[^}]*background: #000/);
});

test("quiet mode fades the cover to 20% and dims the rest (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.nowplaying\.ambient \.np-cover \{ opacity: \.2;/);
  assert.match(css, /body\.np-ambient \.player \{ opacity: \.35;/);
  assert.match(css, /\.nowplaying\.ambient \.np-bg\.photo \{ filter: brightness\(\.85\)/);
});

test("closing Now Playing ends quiet mode", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  c.run("ambient.idle = 30; setAmbient(true)");
  c.click('[data-action="close-nowplaying"]');
  assert.equal(quiet(c), false);
  assert.equal(c.document.body.classList.contains("np-ambient"), false);
  assert.equal(c.run("ambient.timer"), 0);
});
