"use strict";
// The player bar's seek bar (Roon's waveform, dragging it, the keys) and the signal path's
// panel, drawn from what the connector says about each zone.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");

const KEY = (c) => c.run("trackKey(zone().now_playing)");
const seekZone = (over = {}) => makeZone({ is_seek_allowed: true, ...over });
const song = (title, over = {}) => ({ ...makeZone().now_playing, seek_position: 0, length: 200, three_line: { line1: title, line2: "Someone", line3: "An Album" }, ...over });

/* ---------- the seek bar ---------- */

// The bar with a size (jsdom has no layout), and what's drawn on it.
async function bootBar(o = {}) {
  const c = await bootClient({ zones: o.zones || [seekZone({ state: "paused", now_playing: song("One", { seek_position: 50 }) })], routes: { "/api/transport/seek": () => ({ ok: true }), ...(o.routes || {}) } });
  const wave = c.$("#wave"), drawn = [];
  Object.defineProperty(wave, "clientWidth", { value: 250 });
  Object.defineProperty(wave, "clientHeight", { value: 40 });
  c.place(wave, { left: 100, top: 0, width: 200, height: 40 });
  wave.setPointerCapture = () => {};
  const ctx = wave.getContext("2d");
  ctx.fillRect = (x, y, w, h) => drawn.push({ x, y, w, h, colour: ctx.fillStyle });
  const pointer = (type, x) => {
    const e = new c.window.MouseEvent(type, { bubbles: true, clientX: x });
    e.pointerId = 1;
    wave.dispatchEvent(e);
  };
  const draw = () => { drawn.length = 0; c.run("readColors(); tick()"); return drawn; };
  return { c, wave, draw, pointer, seeks: () => c.callsTo("/api/transport/seek").map((x) => x.body) };
}

test("a plain line until Roon's waveform for this very track is in; then its bars, the loudest the highest", async (t) => {
  const { c, draw } = await bootBar();
  t.after(c.close);
  assert.deepEqual(draw().map((r) => Math.round(r.w)), [250, 63, 2], "the line, the part played (a quarter), the playhead");
  c.push({ type: "waveform", zone_id: "z1", key: "another track", data: [1, 1] });
  assert.equal(draw().length, 3, "another track's isn't used");
  c.push({ type: "waveform", zone_id: "z1", key: KEY(c), data: [0, 0.5, 1, 0.9] });
  const bars = draw().slice(0, -1);
  assert.equal(bars.length, 83, "as many as fit: 2 px each and 1 between them");
  const at = (n) => bars[Math.floor(bars.length * n)].h;
  assert.equal(at(0.1), 2, "silence still shows");
  assert.ok(at(0.6) > at(0.8) && at(0.8) > at(0.3), "in order of loudness");
  assert.ok(Math.abs(at(0.6) - 40 * 0.94) < 0.01, "the loudest fills the bar");
  // (Roon's scale is like decibels: half of it is much quieter than half as loud)
  assert.ok(at(0.3) < 40 * 0.2);
  c.push({ type: "waveform", zone_id: "z1", key: KEY(c), data: null });
  assert.equal(draw().length, 3);
});

test("with nothing playing the bar is a thin line", async (t) => {
  const { c, draw } = await bootBar({ zones: [makeZone({ state: "stopped", now_playing: null })] });
  t.after(c.close);
  assert.deepEqual(draw().map((r) => [r.w, r.h]), [[250, 2]]);
});

test("dragging shows the time under the pointer and seeks where you let go", async (t) => {
  const { c, wave, pointer, seeks } = await bootBar();
  t.after(c.close);
  pointer("pointerdown", 150);
  assert.equal(c.text("#timeNow"), "0:50");
  pointer("pointermove", 200);
  assert.equal(c.text("#timeNow"), "1:40");
  c.push({ type: "seek", seeks: [{ zone_id: "z1", seek_position: 51 }, { zone_id: "gone", seek_position: 3 }] }); // Roon goes on telling the time
  assert.equal(c.text("#timeNow"), "1:40", "it stays with the pointer");
  assert.equal(wave.getAttribute("aria-valuetext"), "1:40 of 3:20");
  pointer("pointermove", 900);
  assert.equal(c.text("#timeNow"), "3:20", "past the end is the end");
  pointer("pointermove", 250);
  pointer("pointerup", 250);
  await c.until(() => seeks().length);
  assert.deepEqual(seeks(), [{ zone_id: "z1", seconds: 150 }]);
  assert.equal(c.text("#timeNow"), "2:30", "shown at once");
  pointer("pointermove", 120); // not dragging any more
  pointer("pointerup", 120);
  await tick(20);
  assert.equal(seeks().length, 1);
});

test("a drag that's broken off changes nothing", async (t) => {
  const { c, pointer, seeks } = await bootBar();
  t.after(c.close);
  pointer("pointerdown", 250);
  pointer("pointercancel", 250);
  assert.equal(c.text("#timeNow"), "0:50");
  pointer("pointerup", 250);
  await tick(20);
  assert.deepEqual(seeks(), []);
});

test("when the track ends, or the music stops, while you drag: letting go does nothing, and the bar goes on", async (t) => {
  for (const next of [seekZone({ state: "playing", now_playing: song("Two") }), makeZone({ state: "stopped", now_playing: null })]) {
    const { c, pointer, seeks } = await bootBar();
    t.after(c.close);
    pointer("pointerdown", 250);
    c.push({ type: "zones", zones: [next] });
    pointer("pointermove", 260);
    pointer("pointerup", 260);
    await tick(20);
    assert.deepEqual(seeks(), [], "the next track isn't moved");
    assert.equal(c.run("Player.dragging"), null);
    assert.match(c.text("#timeNow"), /^0:0\d$/);
    c.push({ type: "zones", zones: [seekZone({ state: "paused", now_playing: song("Three", { seek_position: 30 }) })] });
    c.push({ type: "seek", seeks: [{ zone_id: "z1", seek_position: 31 }] });
    c.run("tick()");
    assert.equal(c.text("#timeNow"), "0:31");
  }
});

test("a track that can't be sought in (radio) isn't dragged; a seek Roon refuses says why", async (t) => {
  const live = await bootBar({ zones: [makeZone({ is_seek_allowed: false })] });
  t.after(live.c.close);
  live.pointer("pointerdown", 150);
  assert.equal(live.c.run("Player.dragging"), null);
  const { c, pointer } = await bootBar({ routes: { "/api/transport/seek": () => ({ __status: 500, body: { error: "Roon said no" } }) } });
  t.after(c.close);
  pointer("pointerdown", 150);
  pointer("pointerup", 150);
  await c.until(() => c.text("#toast") === "Roon said no");
});

test("the arrow keys on the seek bar: quick presses make one seek; none if the track has changed by then", async (t) => {
  const { c, wave, seeks } = await bootBar();
  t.after(c.close);
  const key = (k, o = {}) => wave.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }));
  key("ArrowRight"); key("ArrowRight"); key("PageUp"); key("ArrowLeft", { altKey: true }); key("x");
  assert.equal(c.text("#timeNow"), "1:30");
  await c.until(() => seeks().length);
  assert.deepEqual(seeks(), [{ zone_id: "z1", seconds: 90 }]);
  key("Home");
  c.push({ type: "zones", zones: [seekZone({ state: "paused", now_playing: song("Two") })] });
  await tick(450);
  assert.equal(seeks().length, 1);
  assert.equal(c.run("Player.keySeek"), false, "Roon's positions count again");
});

/* ---------- the signal path ---------- */

const STEPS = [
  { step: "Source", quality: "lossless", Format: "flac", SampleRate: 96000, BitsPerSample: 24, Channels: 2, ContentSource: "qobuz" },
  { step: "UpgradeBitDepth", quality: "enhanced", FromBits: 24, ToBits: 64 },
  { step: "HeadroomGain", Gain: -3 },
  { step: "VolumeLeveling", GainDb: 1.25 },
  { step: "SampleRateConversion", FromRate: 96000, ToRate: 2822400, Algorithm: "precise" },
  { step: "ParametricEQ", FilterCount: 1 },
  { step: "ProceduralEQ", FilterCount: 2 },
  { step: "DspVolume", Mode: "fixed" },
  { step: "Dither", FromBits: 64, ToBits: 24 },
  { step: "NewThing_fromRoon", SomeValue: 5, quality: "lossless" },
  { step: "Output", OutputType: "ASIO", Model: "A <b>DAC</b>" },
];

test("the signal path's panel lists Roon's stages in plain words; a click on one explains it", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/signal-path/z1": () => null } });
  t.after(c.close);
  c.click(".crystal-btn");
  await c.until(() => c.$("#popover .sp-empty"));
  c.push({ type: "signalpath", zone_id: "z1", path: { key: KEY(c), quality: "enhanced", processing_speed: "12.3x", clipping: true, steps: STEPS } });
  const rows = c.$$("#popover .sp-step").map((li) => [li.querySelector(".sp-title").textContent.trim(), (li.querySelector(".sp-detail") || {}).textContent || ""]);
  assert.deepEqual(rows, [
    ["Source", "FLAC 96kHz 24bit 2ch · Qobuz"],
    ["Bit depth conversion", "24bit to 64bit Float"],
    ["Headroom adjustment", "-3.00dB"],
    ["Volume leveling", "+1.3dB"],
    ["Sample rate conversion", "96kHz to DSD64 (precise)"],
    ["Parametric EQ", "1 band"],
    ["Procedural EQ", "2 filters"],
    ["DSP volume", "fixed"],
    ["Dither", "64bit Float to 24bit"],
    ["New Thing from Roon", "Some Value 5"],
    ["A <b>DAC</b>", "ASIO"],
  ]);
  assert.equal(c.text("#popover .sp-badge"), "FLAC");
  assert.match(c.text("#popover .sp-speed"), /12\.3x · clipping/);
  const info = c.$("#popover .sp-info"), title = c.$("#popover .sp-title");
  assert.equal(info.hidden, true);
  c.click(title);
  assert.equal(info.hidden, false);
  c.click(title);
  assert.equal(info.hidden, true);
  assert.equal(c.$$("#popover .sp-title")[9].disabled, true, "nothing to explain about one it doesn't know");
  c.push({ type: "signalpath", zone_id: "another", path: { key: "x", steps: [] } });
  assert.equal(c.$$("#popover .sp-step").length, 11, "another zone's changes nothing here");
  c.click(".crystal-btn");
  assert.equal(c.$("#popover").hidden, true, "a second click closes it");
});

test("a paused zone's path is the last one seen, and it says so; the next track's isn't known yet", async (t) => {
  let path = null;
  const c = await bootClient({ zones: [makeZone({ state: "paused" })], routes: { "/api/signal-path/z1": () => path } });
  t.after(c.close);
  path = { key: KEY(c), quality: "lossless", steps: STEPS.slice(0, 1) };
  c.click(".crystal-btn");
  await c.until(() => c.$("#popover .sp-note"));
  c.push({ type: "zones", zones: [makeZone({ now_playing: song("The next one") })] });
  assert.equal(c.run("signalPathFor(zone())"), null);
});

test("the kind of device a zone plays on gives it its picture, also in an open zones panel", async (t) => {
  const c = await bootClient({ zones: [makeZone({ display_name: "Upstairs" })] });
  t.after(c.close);
  c.click("#zoneBtn");
  await c.until(() => c.$("#popover").classList.contains("zones"));
  c.push({ type: "devices", devices: { z1: { output_type: "Chromecast", model: "Nest" } } });
  assert.match(c.$("#zoneBtn").title, /Chromecast · Nest/);
  assert.equal(c.run("zoneIcon(zone()) === icon('dev_cast')"), true);
  const picture = c.document.createElement("i");
  picture.innerHTML = c.run("icon('dev_cast')");
  assert.ok(c.$("#popover").innerHTML.includes(picture.innerHTML));
  c.push({ type: "devices" });
  assert.equal(c.run("Object.keys(Player.devices).length"), 0);
});
