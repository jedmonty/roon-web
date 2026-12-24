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
  assert.equal(c.$("#npQueue .qitem.current"), null, "what's next isn't marked as playing");
  c.push({ type: "queue", zone_id: "z1", items: [] });
  assert.equal(c.$("#nowPlaying .np-side").hidden, true);
});

test("Up next can be turned off on the Settings page: it stays off with tracks queued and after a reload, and comes back when turned on", async (t) => {
  const q = (id, title) => ({ queue_item_id: id, length: 200, image_key: null, two_line: { line1: title, line2: "Aerosmith" } });
  const queue = (...titles) => ({ type: "queue", zone_id: "z1", items: titles.map((x, i) => q(i + 1, x)) });
  const hidden = (c) => c.$("#nowPlaying .np-side").hidden;
  const settings = async (c) => {
    c.run("openSettings()");
    await c.until(() => c.$('[data-choice="upnext"]:checked'));
  };
  const pick = (c, v) => {
    const el = c.$(`[data-choice="upnext"][value="${v}"]`);
    el.checked = true;
    el.dispatchEvent(new c.window.Event("change", { bubbles: true }));
  };
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  c.push(queue("Dream On", "Walk This Way"));
  assert.equal(hidden(c), false, "on unless turned off");
  await settings(c);
  assert.equal(c.$('[data-choice="upnext"]:checked').value, "on");
  pick(c, "off");
  const saved = c.window.localStorage.getItem("roonweb.upnext");
  assert.equal(saved, "off");

  const again = await bootClient({ zones: [makeZone()], storage: { "roonweb.upnext": saved } });
  t.after(again.close);
  await openNP(again);
  assert.equal(hidden(again), true, "after a reload, also while the queue loads");
  again.push(queue("Dream On", "Walk This Way", "Sweet Emotion"));
  assert.equal(hidden(again), true, "with tracks queued");
  again.push({ type: "zones", zones: [makeZone({ now_playing: { three_line: { line1: "Walk This Way", line2: "Aerosmith", line3: "Toys in the Attic" } } })] });
  await again.until(() => again.text(".np-title") === "Walk This Way");
  again.push(queue("Walk This Way", "Sweet Emotion", "Dream On"));
  assert.equal(hidden(again), true, "on the next track");
  again.click('#nowPlaying [data-action="queue"]');
  assert.equal(again.text(".queue-count"), "2 up next", "the queue itself is as it was");
  assert.equal(again.$$("#queueDrawer .q-list .qitem").length, 3);
  again.click('[data-action="close-queue"]');

  await settings(again);
  assert.equal(again.$('[data-choice="upnext"]:checked').value, "off");
  pick(again, "on");
  if (again.$("#nowPlaying").hidden) await openNP(again);
  assert.equal(hidden(again), false);
  assert.deepEqual(again.$$("#npQueue .qitem .t").map((x) => x.textContent), ["Sweet Emotion", "Dream On"]);
  assert.equal(again.window.localStorage.getItem("roonweb.upnext"), "on");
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

test("there's no slideshow button at the top right any more (the pause button by the credit replaces it)", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(3) });
  t.after(c.close);
  await openNP(c);
  assert.equal(c.$(".np-slides"), null);
  assert.equal(c.$(".np-count"), null);
  assert.ok(c.$(".np-top .np-quiet"), "quiet mode stays");
});

test("with several photos each shows for length ÷ (photos × 2); the pause button says how many", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(3) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.$(".np-photo-pause") && c.$(".np-photo-pause").title === "Pause the photos (3)");
  assert.equal(c.run("slide.interval"), 40000); // 240 s ÷ (3 × 2)
});

test("with more than 3 photos the set plays through once per song: each shows for length ÷ photos", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(6) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.run("slide.list.length") === 6);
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

test("pausing the photos is remembered", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(3) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.run("slide.timer"));
  c.click(".np-photo-pause");
  assert.equal(c.window.localStorage.getItem("roonweb.slideshow"), "off");
  assert.equal(c.run("slide.timer"), null);
  assert.equal(c.text("#toast"), "Photos paused");
  c.click(".np-photo-pause");
  assert.equal(c.window.localStorage.getItem("roonweb.slideshow"), "on");
  assert.ok(c.run("slide.timer"));
});

test("back / next step through the photos, wrapping round; the slideshow moves on 10 s after a step", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(3) });
  t.after(c.close);
  c.run("window.Image = class { set src(v) { this._src = v; setTimeout(() => this.onload && this.onload(), 0); } get src() { return this._src; } }");
  await openNP(c);
  await c.until(() => c.run("slide.timer") && !c.$("#npPhotoNav").hidden);
  const shown = () => c.run("slide.shown");
  await c.until(() => shown() === "https://img.example/0.jpg");
  c.click('[data-action="slide-prev"]'); // from the first back to the last
  await c.until(() => shown() === "https://img.example/2.jpg");
  assert.equal(c.run("slide.timer"), null, "the regular timer waits");
  assert.ok(c.run("slide.resume"), "the 10 s wait is running");
  c.click('[data-action="slide-next"]'); // from the last on to the first
  await c.until(() => shown() === "https://img.example/0.jpg");
  // After the wait, the slideshow moves on by itself and keeps its usual pace.
  c.run("clearTimeout(slide.resume); slide.resume = null; SLIDE_RESUME_MS = 20; stepSlide(1)");
  await c.until(() => shown() === "https://img.example/2.jpg");
  assert.ok(c.run("slide.timer"));
  assert.equal(c.run("slide.resume"), null);
  assert.equal(c.run("slide.interval"), 40000);
});

test("the pause button between them stops the photos, turns into play, and stays paused through the next song", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(3) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => !c.$("#npPhotoNav").hidden);
  const btns = () => c.$$("#npPhotoNav button").map((b) => b.dataset.action);
  assert.deepEqual(btns(), ["slide-prev", "toggle-slideshow", "slide-next"]);
  assert.equal(c.$(".np-photo-pause").title, "Pause the photos (3)");
  c.click(".np-photo-pause");
  assert.equal(c.run("slide.timer"), null);
  assert.equal(c.$(".np-photo-pause").title, "Resume the photos (3)");
  // Stepping while paused doesn't restart it.
  c.click('[data-action="slide-next"]');
  assert.equal(c.run("slide.resume"), null);
  c.push({ type: "zones", zones: [makeZone({ now_playing: { three_line: { line1: "Walk This Way", line2: "Aerosmith", line3: "Toys" } } })] });
  await c.until(() => c.text(".np-title") === "Walk This Way");
  assert.equal(c.run("slide.timer"), null, "still paused on the next song");
  assert.equal(c.$(".np-photo-pause").title, "Resume the photos (3)");
  c.click(".np-photo-pause");
  assert.ok(c.run("slide.timer"));
  assert.equal(c.$(".np-photo-pause").title, "Pause the photos (3)");
});

test("with one photo there are no photo buttons; they're small and dim (CSS)", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: photos(1) });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.run("slide.list.length") === 1);
  assert.equal(c.$("#npPhotoNav").hidden, true);
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.np-photo-nav \{ position: absolute; right: 8px; bottom: 26px;/);
  assert.match(css, /\.np-photo-nav button \{ width: 26px; height: 22px;[^}]*color: rgba\(255,255,255,\.4\)/);
});

test("the cover's size button: full → 35% smaller → moved to the player bar with the track's details; remembered", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  await openNP(c);
  const np = () => c.$("#nowPlaying");
  const btn = () => c.$("#nowPlaying .np-cover-size");
  assert.ok(c.$(".np-cover-wrap .np-cover"), "the cover, with the button in its corner");
  assert.equal(np().className.includes("cover-"), false, "full size at first");
  assert.equal(btn().title, "Make the cover smaller");
  c.click(btn());
  assert.ok(np().classList.contains("cover-1"));
  assert.equal(c.window.localStorage.getItem("roonweb.npcover"), "1");
  assert.equal(btn().title, "Move the cover and track details to the player bar");
  c.click(btn());
  assert.ok(np().classList.contains("cover-2") && !np().classList.contains("cover-1"));
  assert.ok(c.document.body.classList.contains("np-cover-in-bar"), "the bar shows the cover and details");
  assert.equal(c.text("#npMini .t"), "Dream On");
  assert.equal(c.$("#npMini .np-open").getAttribute("aria-label"), "Show the cover and track details in now playing");
  // Closing and reopening keeps them in the bar.
  c.click('[data-action="close-nowplaying"]');
  assert.equal(c.document.body.classList.contains("np-cover-in-bar"), false);
  await openNP(c);
  assert.ok(c.document.body.classList.contains("np-cover-in-bar"));
  assert.ok(np().classList.contains("cover-2"));
});

test("with the cover in the bar, clicking the bar's cover brings it and the details back full size (Now Playing stays open)", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  c.window.localStorage.setItem("roonweb.npcover", "3"); // the old fourth size counts as "in the bar"
  await openNP(c);
  assert.ok(c.document.body.classList.contains("np-cover-in-bar"));
  assert.ok(c.$("#nowPlaying").classList.contains("cover-2"));
  c.click("#npMini .np-open");
  assert.equal(c.$("#nowPlaying").hidden, false, "still open");
  assert.equal(c.$("#nowPlaying").className.includes("cover-"), false, "full size again");
  assert.equal(c.document.body.classList.contains("np-cover-in-bar"), false);
  assert.equal(c.window.localStorage.getItem("roonweb.npcover"), "0");
});

test("cover sizes are 100% and 65%; the third hides the cover and details and shows the whole bar (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.nowplaying\.cover-1 \{ --cs: \.65; \}/);
  assert.match(css, /\.nowplaying\.cover-2 \.np-left \{ visibility: hidden; \}/);
  assert.match(css, /\.np-cover \{ display: block; width: calc\(min\(36vh, 360px, 70vw\) \* var\(--cs\)\);/);
  assert.match(css, /\.np-title \{ font: 600 calc\(clamp\(28px, 4vw, 52px\) \* var\(--cs\)\)/, "the title shrinks with the cover");
  assert.match(css, /\.np-line \{ font-size: max\(12px, calc\(17px \* var\(--cs\)\)\);/, "so do the album and artist lines");
  assert.match(css, /body\.np-showing\.np-cover-in-bar \.np-mini \{ visibility: visible; pointer-events: auto; \}/);
  assert.doesNotMatch(css, /np-cover-in-bar \.np-mini > div/, "the bar's track details show too");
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

test("the quiet mode button at the top right turns it on and off, and is remembered", async (t) => {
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

test("a Roon artist image the connector found a bigger web copy of is left out; the track's keys go with the lookup", async (t) => {
  let asked = "";
  const c = await bootClient({
    zones: [makeZone({ now_playing: { artist_image_keys: ["dup", "own"] } })],
    routes: { "/api/artist-images": (req) => { asked = req.query.keys; return { images: ["https://w/dup-big.jpg"], hideKeys: ["dup"] }; } },
  });
  t.after(c.close);
  await openNP(c);
  await c.until(() => c.run("slide.list").includes("https://w/dup-big.jpg"));
  const list = c.run("slide.list");
  assert.equal(list.length, 2);
  assert.equal(list.some((u) => /dup\b/.test(u) && !/w\/dup-big/.test(u)), false, "Roon's copy is gone");
  assert.ok(list.some((u) => /own/.test(u)) && list.includes("https://w/dup-big.jpg"));
  assert.equal(asked, "dup,own");
});

test("slideshow photos show whole, over a blurred copy that fills the screen (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.np-bg\.photo::before \{[^}]*background: inherit; background-size: cover;[^}]*filter: blur/, "the copy behind");
  assert.match(css, /--w: min\(100cqw, 100cqh \* var\(--ar, 1\)\); --h: min\(100cqh, 100cqw \/ var\(--ar, 1\)\);/, "the photo: as large as fits, in its own shape");
  assert.match(css, /\.np-backdrop \{[^}]*background: #000; container-type: size;/);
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

test("a box set's track shows the disc's cover, number and title, and keeps them on the album's next track", async (t) => {
  const on = (title, album, n) => makeZone({ now_playing: { seek_position: 0, length: 200 + n, image_key: "boxcover",
    one_line: { line1: title }, two_line: { line1: title, line2: "Aerosmith" }, three_line: { line1: title, line2: "Aerosmith", line3: album } } });
  const c = await bootClient({ zones: [on("One", "The Box", 1)] });
  t.after(c.close);
  await openNP(c);
  const covers = () => [c.$(".np-cover"), c.$("#npMini .thumb")].map((x) => x.getAttribute("src").replace(/\?.*/, ""));
  const disc = (over = {}) => ({ type: "formats", formats: { z1: { format: "FLAC", disc: { album: "The Box", number: 2, of: 5, title: "Demos <1>", image_src: "/api/dimage/disc2", ...over } } } });
  assert.deepEqual(covers(), ["/api/image/boxcover", "/api/image/boxcover"]);
  assert.equal(c.$(".np-disc"), null);
  c.push(disc());
  assert.deepEqual(covers(), ["/api/dimage/disc2", "/api/dimage/disc2"]);
  assert.equal(c.text(".np-disc"), "Disc 2 of 5 · Demos <1>");
  c.push({ type: "zones", zones: [on("Two", "The Box", 2)] });
  assert.equal(c.text(".np-title"), "Two");
  assert.deepEqual(covers(), ["/api/dimage/disc2", "/api/dimage/disc2"], "no jump back to the box's cover");
  // A disc without a cover of its own, or one that won't load: the box's
  c.push(disc({ image_src: null, title: null }));
  assert.deepEqual(covers(), ["/api/image/boxcover", "/api/image/boxcover"]);
  assert.equal(c.text(".np-disc"), "Disc 2 of 5");
  c.push(disc());
  c.$(".np-cover").dispatchEvent(new c.window.Event("error"));
  assert.deepEqual(covers(), ["/api/image/boxcover", "/api/image/boxcover"]);
  assert.equal(c.text(".np-disc"), "Disc 2 of 5 · Demos <1>");
  // Another album: the disc goes at once
  c.push({ type: "zones", zones: [on("Three", "Other", 3)] });
  assert.equal(c.$(".np-disc"), null);
});
