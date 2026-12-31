"use strict";
// The player bar: what's playing (with its format), the transport buttons,
// shuffle / repeat, the signal-path crystal, DSP presets (button, popup and
// the label under the zone), the zone picker and volume.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");

const ok = () => ({ ok: true });
const dspState = { zone_id: "z1", available: true, on: true, preset: "LoungeCasual+4", modified: true, presets: ["ADAM D3V", "LoungeCasual+4", "Nothing"], parts: [] };
const boot = (o = {}) => bootClient({
  zones: o.zones || [makeZone()],
  routes: {
    "/api/transport/control": ok, "/api/transport/settings": ok, "/api/transport/volume": ok, "/api/transport/mute": ok,
    "GET /api/dsp": () => o.dsp || dspState,
    "POST /api/dsp": (req) => ({ ...dspState, ...(req.body.preset ? { preset: req.body.preset, modified: false } : { on: req.body.enabled }), changed: true }),
    "/api/signal-path/z1": () => null,
    ...(o.routes || {}),
  },
});
const btn = (c, ctl) => c.$(`#transportButtons [data-ctl="${ctl}"]`);

test("the bar shows the track, artist and format; the tab title follows", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.push({ type: "formats", formats: { z1: { format: "FLAC 96kHz 24bit", channels: 2, quality: "lossless" } } });
  assert.equal(c.text("#npMini .t"), "Dream On");
  assert.equal(c.text("#npMini .s"), "Aerosmith · Aerosmith"); // artist · album (makeZone's album is named after the band)
  assert.equal(c.text("#npMini .f"), "FLAC 96kHz 24bit 2ch");
  assert.equal(c.document.title, "Dream On · Aerosmith");
});

test("the bar's artist and album are links; the rest of the track opens Now Playing", async (t) => {
  const c = await boot({ zones: [makeZone({ now_playing: { three_line: { line1: "Islands in the Stream", line2: "Kenny Rogers / Dolly Parton", line3: "Eyes That See in the Dark" } } })] });
  t.after(c.close);
  const s = c.$("#npMini .s");
  assert.deepEqual([...s.querySelectorAll('[data-action="open-artist"]')].map((b) => b.dataset.name), ["Kenny Rogers", "Dolly Parton"]);
  assert.equal(s.querySelector('[data-action="open-album"]').dataset.title, "Eyes That See in the Dark");
  c.click(s.querySelector('[data-action="open-artist"]'));
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Kenny Rogers"));
  assert.equal(c.$("#nowPlaying").hidden, true, "an artist link doesn't open Now Playing");
  c.click("#npMini .t");
  await c.until(() => !c.$("#nowPlaying").hidden);
});

test("Now Playing's album and artists are links; one closes Now Playing and opens the page", async (t) => {
  const c = await boot({ zones: [makeZone({ now_playing: { three_line: { line1: "Dream On", line2: "Aerosmith", line3: "Aerosmith (1973)" } } })] });
  t.after(c.close);
  c.click("#npMini .np-open");
  await c.until(() => c.$(".np-line [data-action]"));
  assert.equal(c.$('.np-line [data-action="open-album"]').dataset.title, "Aerosmith (1973)");
  c.click('.np-line [data-action="open-artist"]');
  await c.until(() => c.$("#nowPlaying").hidden);
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Aerosmith"));
});

test("previous, play/pause and next send their command to the zone", async (t) => {
  const c = await boot();
  t.after(c.close);
  assert.equal(btn(c, "playpause").getAttribute("aria-label"), "Pause"); // playing
  for (const ctl of ["previous", "playpause", "next"]) c.click(btn(c, ctl));
  await c.until(() => c.callsTo("/api/transport/control").length === 3);
  assert.deepEqual(c.callsTo("/api/transport/control").map((x) => x.body.control), ["previous", "playpause", "next"]);
  assert.equal(c.callsTo("/api/transport/control")[0].body.zone_id, "z1");
});

test("buttons Roon says aren't allowed are disabled", async (t) => {
  const c = await boot({ zones: [makeZone({ is_next_allowed: false, state: "paused" })] });
  t.after(c.close);
  assert.equal(btn(c, "next").disabled, true);
  assert.equal(btn(c, "playpause").getAttribute("aria-label"), "Play");
});

test("shuffle toggles; repeat cycles off → all → one → off", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.click(btn(c, "shuffle"));
  await c.until(() => c.callsTo("/api/transport/settings").length === 1);
  assert.deepEqual(c.callsTo("/api/transport/settings")[0].body.settings, { shuffle: true });
  const loops = [];
  for (const loop of ["disabled", "loop", "loop_one"]) {
    c.push({ type: "zones", zones: [makeZone({ settings: { shuffle: false, loop } })] });
    c.click(btn(c, "loop"));
    await c.until(() => c.callsTo("/api/transport/settings").length === loops.length + 2);
    loops.push(c.callsTo("/api/transport/settings").at(-1).body.settings.loop);
  }
  assert.deepEqual(loops, ["loop", "loop_one", "disabled"]);
  assert.equal(btn(c, "loop").getAttribute("aria-label"), "Repeat"); // shown at once: the last click turned it off
  assert.equal(btn(c, "loop").getAttribute("aria-pressed"), "false");
  c.push({ type: "zones", zones: [makeZone({ settings: { shuffle: true, loop: "loop_one" } })] });
  await c.until(() => btn(c, "shuffle").getAttribute("aria-pressed") === "true");
  assert.equal(btn(c, "loop").getAttribute("aria-pressed"), "true");
  assert.equal(btn(c, "next").hasAttribute("aria-pressed"), false, "only the buttons that stay on or off");
});

test("tapping Auto radio twice quickly sends on then off, not the same value twice", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.click("#radioBtn");
  c.click("#radioBtn");
  await c.until(() => c.callsTo("/api/transport/settings").length === 2);
  assert.deepEqual(c.callsTo("/api/transport/settings").map((x) => x.body.settings), [{ auto_radio: true }, { auto_radio: false }]);
});

test("the signal-path crystal takes Roon's colour and opens its panel; off when nothing plays", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.push({ type: "formats", formats: { z1: { format: "FLAC", quality: "enhanced" } } });
  const crystal = c.$(".crystal-btn");
  assert.ok(crystal.querySelector("svg.crystal.q-enhanced"));
  assert.match(crystal.getAttribute("aria-label"), /^Signal path: /);
  c.click(crystal);
  await c.until(() => !c.$("#popover").hidden && c.$("#popover").classList.contains("signal"));
  c.push({ type: "zones", zones: [makeZone({ now_playing: null, state: "stopped" })] });
  assert.equal(c.$(".crystal-btn").disabled, true);
});

test("without Deep Roon the signal path panel says so, rather than to start playback", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.run(`S.deepProblem = "Deep Roon is turned off"`);
  c.click(".crystal-btn");
  await c.until(() => /needs Deep Roon/.test(c.text("#popover .sp-empty")));
});

test("the zone button shows the current DSP preset, * when edited in Roon", async (t) => {
  const c = await boot();
  t.after(c.close);
  await c.until(() => c.text("#zoneBtn .zone-dsp") === "LoungeCasual+4*");
  assert.match(c.$("#zoneBtn").title, /Office · .*LoungeCasual\+4\*/);
  assert.ok(c.$('[data-action="dsp"]').classList.contains("on"), "the DSP button shows DSP is on");
});

test("a DSP change made in another tab shows here at once", async (t) => {
  const c = await boot();
  t.after(c.close);
  await c.until(() => c.text("#zoneBtn .zone-dsp") === "LoungeCasual+4*");
  c.push({ type: "dsp", zone_id: "z1", dsp: { ...dspState, preset: "Nothing", modified: false } });
  assert.equal(c.text("#zoneBtn .zone-dsp"), "Nothing");
  // another zone's change doesn't touch this one's label
  c.push({ type: "dsp", zone_id: "z9", dsp: { ...dspState, zone_id: "z9", preset: "ADAM D3V" } });
  assert.equal(c.text("#zoneBtn .zone-dsp"), "Nothing");
});

test("the DSP label says DSP off (greyed) or DSP on, and nothing without DSP", async (t) => {
  for (const [d, label, off] of [[{ ...dspState, on: false }, "DSP off", true], [{ ...dspState, preset: null }, "DSP on", false]]) {
    const c = await boot({ dsp: d });
    await c.until(() => c.text("#zoneBtn .zone-dsp") === label);
    assert.equal(c.$("#zoneBtn .zone-dsp").classList.contains("off"), off);
    c.close();
  }
  const c = await boot({ dsp: { available: false, reason: "No DSP" } });
  t.after(c.close);
  await tick(30);
  assert.equal(c.$("#zoneBtn .zone-dsp"), null);
});

test("the DSP popup lists the presets (active ticked) and loads the one picked", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.click('[data-action="dsp"]');
  await c.until(() => c.$$("#popover [data-dsp-preset]").length === 3);
  assert.equal(c.text("#popover .pop-title"), "DSP · Office");
  assert.equal(c.text("#popover .dsp-pill"), "On");
  assert.equal(c.$("#popover .menu-item.sel").dataset.dspPreset, "LoungeCasual+4");
  assert.equal(c.text("#popover .dsp-mod"), "edited");
  c.click('[data-dsp-preset="ADAM D3V"]');
  await c.until(() => c.callsTo("/api/dsp", "POST").length);
  assert.deepEqual(c.callsTo("/api/dsp", "POST")[0].body, { zone_id: "z1", preset: "ADAM D3V" });
  await c.until(() => c.text("#zoneBtn .zone-dsp") === "ADAM D3V");
  assert.equal(c.text("#toast"), "DSP preset: ADAM D3V");
});

test("the DSP engine switch turns DSP off", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.click('[data-action="dsp"]');
  await c.until(() => c.$("#popover [data-dsp-toggle]"));
  c.click("#popover [data-dsp-toggle]");
  await c.until(() => c.callsTo("/api/dsp", "POST").length);
  assert.deepEqual(c.callsTo("/api/dsp", "POST")[0].body, { zone_id: "z1", enabled: false });
  await c.until(() => c.text("#zoneBtn .zone-dsp") === "DSP off");
});

test("the DSP popup lists each part with its values, and switches one on its own", async (t) => {
  const parts = [
    { part: "headroom", on: true, can_switch: true, values: { Gain: -3, ShowClipping: true } },
    { part: "sample_rate_conversion", on: true, can_switch: true, values: { MaxRate: 192000, FilterType: 2 } },
    { part: "NewThing", on: false, can_switch: true, values: { Label: "<b>x</b>" } },
    { part: "headroom", on: false, can_switch: false, values: {} },
  ];
  const c = await boot({ dsp: { ...dspState, parts }, routes: { "POST /api/dsp": (req) => ({ ...dspState, changed: true, parts: parts.map((p, i) => (i ? p : { ...p, on: req.body.enabled })) }) } });
  t.after(c.close);
  c.click('[data-action="dsp"]');
  await c.until(() => c.$("#popover [data-dsp-part]"));
  assert.deepEqual(c.$$("#popover .dsp-part").map((x) => x.textContent), ["Headroom managementGain: -3.0dB · Show Clipping: yes", "Sample rate conversionMax Rate: 192kHz", "New ThingLabel: <b>x</b>", "Headroom management"]);
  assert.equal(c.$$("#popover [data-dsp-part]").length, 3, "the second of two alike has no switch");
  assert.deepEqual([...c.$("#popover .dsp-cols").children].map((b) => [...b.querySelectorAll(".pop-title")].map((x) => x.textContent)), [["Presets"], ["Parts"]], "two blocks, which a wide window puts side by side");
  c.click('#popover [data-dsp-part="headroom"]');
  await c.until(() => c.callsTo("/api/dsp", "POST").length);
  assert.deepEqual(c.callsTo("/api/dsp", "POST")[0].body, { zone_id: "z1", part: "headroom", enabled: false });
  await c.until(() => c.$('#popover [data-dsp-part="headroom"]').getAttribute("aria-checked") === "false");
  assert.equal(c.text("#toast"), "Headroom management off");
});

test("the DSP popup shows parts from a connector that can't switch them, without switches", async (t) => {
  const c = await boot({ dsp: { ...dspState, on: false, parts: [{ part: "crossfeed", on: true }] } });
  t.after(c.close);
  c.click('[data-action="dsp"]');
  await c.until(() => c.$("#popover .dsp-part"));
  assert.equal(c.$("#popover [data-dsp-part]"), null);
  assert.match(c.text("#popover"), /none of these are in use/);
});

test("the DSP popup explains when a zone has no DSP", async (t) => {
  const c = await boot({ dsp: { available: false, reason: "This zone's device has no DSP settings in Roon" } });
  t.after(c.close);
  c.click('[data-action="dsp"]');
  await c.until(() => /no DSP settings/.test(c.text("#popover")));
  assert.equal(c.$("#popover [data-dsp-preset]"), null);
});

test("the zone picker lists zones, ticks the current one and switches", async (t) => {
  const c = await boot({ zones: [makeZone(), makeZone({ zone_id: "z2", display_name: "Lounge", state: "paused" })] });
  t.after(c.close);
  c.click("#zoneBtn");
  await c.until(() => c.$$("#popover .zitem").length === 2);
  assert.equal(c.$("#popover .zitem.sel").dataset.zone, "z1");
  c.click('#popover [data-zone="z2"]');
  assert.equal(c.run("S.zoneId"), "z2");
  assert.match(c.text("#zoneBtn"), /Lounge/);
  assert.equal(c.$("#popover").hidden, true);
});

test("volume: the slider sets the level, the speaker mutes", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.click("#volBtn");
  await c.until(() => c.$("#popover input[data-vol]"));
  const r = c.$("#popover input[data-vol]");
  r.value = "55";
  r.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  assert.equal(c.text('[data-vol-label="o1"]'), "55");
  await c.until(() => c.callsTo("/api/transport/volume").length);
  assert.deepEqual(c.callsTo("/api/transport/volume")[0].body, { output_id: "o1", how: "absolute", value: 55 });
  c.click("#popover [data-vol-mute]");
  await c.until(() => c.callsTo("/api/transport/mute").length);
  assert.deepEqual(c.callsTo("/api/transport/mute")[0].body, { output_id: "o1", how: "mute" });
});

test("volume on step-only devices uses − and + buttons", async (t) => {
  const z = makeZone({ outputs: [{ output_id: "o9", display_name: "Amp", volume: { type: "incremental", is_muted: false } }] });
  const c = await boot({ zones: [z] });
  t.after(c.close);
  c.click("#volBtn");
  await c.until(() => c.$("#popover [data-vol-step]"));
  c.click('#popover [data-vol-step="1"]');
  await c.until(() => c.callsTo("/api/transport/volume").length);
  assert.deepEqual(c.callsTo("/api/transport/volume")[0].body, { output_id: "o9", how: "relative_step", value: 1 });
});

test("zones get a device icon from their name", async (t) => {
  const c = await boot({ zones: [makeZone({ display_name: "Living Room TV" })] });
  t.after(c.close);
  assert.equal(c.run("deviceKind(zone())"), "tv");
  assert.equal(c.run(`deviceKind({ zone_id: "x", display_name: "Kitchen CCA", outputs: [] })`), "cast");
  assert.equal(c.run(`deviceKind({ zone_id: "x", display_name: "Mystery", outputs: [] })`), null);
});

/* ---------- keyboard ---------- */

const keyOn = (c, el) => (k, o = {}) => el.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }));

test("the seek bar works from the keyboard: quick presses add up to one seek, and it says where it is", async (t) => {
  const c = await boot({ zones: [makeZone({ state: "paused", is_seek_allowed: true })], routes: { "/api/transport/seek": ok } });
  t.after(c.close);
  const wave = c.$("#wave");
  assert.equal(wave.getAttribute("tabindex"), "0", "reachable with Tab");
  await c.until(() => wave.getAttribute("aria-valuetext") === "0:30 of 4:00");
  const key = keyOn(c, wave);
  key("ArrowRight"); key("ArrowRight"); key("PageUp");
  assert.equal(wave.getAttribute("aria-valuetext"), "1:10 of 4:00", "shown at once");
  assert.equal(c.text("#timeNow"), "1:10");
  await c.until(() => c.callsTo("/api/transport/seek").length);
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual(c.callsTo("/api/transport/seek").map((x) => x.body), [{ zone_id: "z1", seconds: 70 }], "one seek for the three presses");
  key("Home");
  await c.until(() => c.callsTo("/api/transport/seek").length === 2);
  assert.equal(c.callsTo("/api/transport/seek")[1].body.seconds, 0);
  key("ArrowRight", { shiftKey: true }); // that's "next track", not a seek
  await c.until(() => c.callsTo("/api/transport/control").length === 1);
  assert.equal(c.callsTo("/api/transport/seek").length, 2);
});

test("a zone that can't seek ignores the seek keys", async (t) => {
  const c = await boot({ zones: [makeZone({ is_seek_allowed: false })], routes: { "/api/transport/seek": ok } });
  t.after(c.close);
  keyOn(c, c.$("#wave"))("ArrowRight");
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(c.callsTo("/api/transport/seek").length, 0);
});

test("shortcuts: Shift+→ / Shift+← next and previous, Ctrl+↑ / Ctrl+↓ volume, M mute, media keys", async (t) => {
  const c = await boot();
  t.after(c.close);
  const key = keyOn(c, c.document.body);
  key("ArrowRight", { shiftKey: true });
  key("ArrowLeft", { shiftKey: true });
  key("MediaPlayPause");
  await c.until(() => c.callsTo("/api/transport/control").length === 3);
  assert.deepEqual(c.callsTo("/api/transport/control").map((x) => x.body.control), ["next", "previous", "playpause"]);

  key("ArrowUp", { ctrlKey: true });
  assert.equal(c.text("#toast"), "Volume 42");
  key("ArrowUp", { ctrlKey: true });
  assert.equal(c.text("#toast"), "Volume 44", "quick presses add up");
  key("ArrowDown", { ctrlKey: true });
  await c.until(() => c.callsTo("/api/transport/volume").length === 3);
  assert.deepEqual(c.callsTo("/api/transport/volume").map((x) => x.body), [
    { output_id: "o1", how: "relative_step", value: 2 },
    { output_id: "o1", how: "relative_step", value: 2 },
    { output_id: "o1", how: "relative_step", value: -2 },
  ]);

  key("m");
  await c.until(() => c.callsTo("/api/transport/mute").length === 1);
  assert.deepEqual(c.callsTo("/api/transport/mute")[0].body, { output_id: "o1", how: "mute" });
  assert.equal(c.text("#toast"), "Muted");

  // Plain arrows, and keys typed into the search box, do nothing here
  key("ArrowRight");
  keyOn(c, c.$("#searchInput"))("m");
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(c.callsTo("/api/transport/control").length, 3);
  assert.equal(c.callsTo("/api/transport/mute").length, 1);
});

test("volume keys on a fixed-volume zone say so", async (t) => {
  const c = await boot({ zones: [makeZone({ outputs: [{ output_id: "o2", display_name: "DAC", volume: null }] })] });
  t.after(c.close);
  keyOn(c, c.document.body)("ArrowUp", { ctrlKey: true });
  assert.equal(c.text("#toast"), "This zone’s volume is fixed");
  assert.equal(c.callsTo("/api/transport/volume").length, 0);
});

test("at 125% scaling the whole progress bar is wiped before it's drawn again, so the playhead leaves no trail", async (t) => {
  const c = await bootClient({ zones: [makeZone({ now_playing: { seek_position: 10, length: 200, one_line: { line1: "Song" } } })] });
  t.after(c.close);
  const wiped = c.run(`(() => {
    Object.defineProperty(window, "devicePixelRatio", { value: 1.25, configurable: true });
    Object.defineProperty(wave, "clientWidth", { value: 422, configurable: true });
    Object.defineProperty(wave, "clientHeight", { value: 26, configurable: true });
    let area = null;
    wctx.clearRect = (x, y, w, h) => { area = [w * 1.25, h * 1.25]; };
    drawWave();
    return JSON.stringify({ area, size: [wave.width, wave.height] });
  })()`);
  const { area, size } = JSON.parse(wiped);
  assert.deepEqual(size, [528, 33]);
  assert.ok(area[0] >= size[0] && area[1] >= size[1], `wiped ${area} of ${size}`);
});

test("Roon's own shortcuts with Ctrl; the browser keeps its others", async (t) => {
  const c = await boot();
  t.after(c.close);
  const press = (el, key, over = {}) => { const e = new c.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ctrlKey: true, ...over }); el.dispatchEvent(e); return e.defaultPrevented; };
  const body = c.document.body, search = c.$("#searchInput"), did = () => c.callsTo("/api/transport/control").map((x) => x.body.control);
  const volumes = () => c.callsTo("/api/transport/volume").length;
  for (const k of ["k", "J", "ArrowUp", "ArrowDown", "m"]) assert.equal(press(body, k), true, k);
  await c.until(() => did().length === 2 && volumes() === 2 && c.callsTo("/api/transport/mute").length === 1);
  assert.deepEqual(did(), ["next", "previous"]);
  press(body, "k", { repeat: true }); press(body, "ArrowUp", { repeat: true });
  assert.equal(did().length, 2, "held down, it doesn't skip on");
  assert.equal(volumes(), 3, "but the volume goes on");
  press(body, "e");
  assert.equal(c.$("#nowPlaying").hidden, false);
  press(body, "e");
  await c.until(() => c.$("#nowPlaying").hidden);
  press(body, "y");
  await c.until(() => c.run("cur().kind") === "history");
  c.run("window.went = []; back = () => went.push('back'); ACTIONS.forward = () => went.push('forward');");
  press(body, "ArrowLeft"); press(body, "ArrowRight");
  assert.deepEqual([...c.run("went")], ["back", "forward"]);
  // Typing: the volume still, but not what moves by word or does again
  assert.equal(press(search, "ArrowUp"), true);
  assert.equal(volumes(), 4);
  for (const k of ["ArrowLeft", "ArrowRight", "y"]) assert.equal(press(search, k), false, k);
  // Not taken: page zoom, find, and the same keys with Shift, Alt or Cmd as well
  for (const k of ["+", "=", "-", "0", "f", "t"]) assert.equal(press(body, k), false, k);
  for (const over of [{ shiftKey: true }, { altKey: true }, { metaKey: true }]) assert.equal(press(body, "k", over), false);
  assert.equal(volumes(), 4); assert.equal(did().length, 2);
});
