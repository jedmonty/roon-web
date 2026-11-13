"use strict";
// Now Playing: opens from the bar (which then hides its own track info), the
// artist photo slideshow (count badge, on/off, timing), quiet mode, the meter.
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
  assert.ok(c.$("#npScope"), "the level meter is there");
  c.click('[data-action="close-nowplaying"]');
  assert.equal(c.$("#nowPlaying").hidden, true);
  assert.equal(c.document.body.classList.contains("np-showing"), false);
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /body\.np-showing \.np-mini \{ visibility: hidden;/);
});

test("the level meter reads Roon's waveform on the seek bar's true-loudness scale", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await c.until(() => c.run("zone() && zone().now_playing"));
  // A waveform that's at its loudest for the first half, then 0.5 on Roon's scale
  const levels = c.run(`(() => {
    const z = zone(), len = z.now_playing.length;
    const data = Array.from({ length: 100 }, (_, i) => (i < 50 ? 0.9 : 0.4));
    Player.waveforms[z.zone_id] = { key: trackKey(z.now_playing), data };
    const at = (pos) => { Player.seek.pos = pos; Player.seek.at = performance.now(); return loudnessNow(z); };
    return { loud: at(len * 0.1), quiet: at(len * 0.9), bar: barsFor(data, 2) };
  })()`);
  assert.ok(Math.abs(levels.loud - 1) < 0.01, "the track's loudest moment fills the meter");
  const quiet = Math.pow(10, (-0.5 * 40) / 20); // 0.5 below the peak, 40 dB for the whole range: 20 dB down
  assert.ok(Math.abs(levels.quiet - quiet) < 0.01, `quiet passage at ${levels.quiet}, not Roon's raw 0.4`);
  assert.ok(Math.abs(levels.quiet - levels.bar[1]) < 0.01, "the same height as the seek bar's bar there");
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

test("photo timing never drops below 3 s; streams without a length use 10 s", async (t) => {
  const c = await bootClient({ zones: [makeZone({ now_playing: { length: 20 } })], routes: photos(5) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.run("slide.interval") === 3000); // 20 s ÷ 10 = 2 s → 3 s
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
  c.run("ambient.idle = 28");
  await tick(1100);
  assert.equal(quiet(c), false, "29 s");
  await c.until(() => quiet(c), 1500);
  assert.ok(c.document.body.classList.contains("np-ambient"), "the player bar dims too");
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

test("quiet mode fades the cover to 20% and dims the rest (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.nowplaying\.ambient \.np-cover \{ opacity: \.2;/);
  assert.match(css, /body\.np-ambient \.player \{ opacity: \.35;/);
  assert.match(css, /\.nowplaying\.ambient \.np-bg\.photo \{ filter: brightness\(\.85\)/);
});

test("the level meter stops drawing once paused and fallen to nothing, and starts again on play", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.run("scope.raf"));
  c.push({ type: "zones", zones: [makeZone({ state: "paused" })] });
  await c.until(() => c.run("scope.raf") === 0, 3000);
  c.push({ type: "zones", zones: [makeZone({ state: "playing" })] });
  await c.until(() => c.run("scope.raf"));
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
