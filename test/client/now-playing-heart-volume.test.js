"use strict";
// The playing track's heart in Now Playing, and the volume slider in the player bar.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { bootClient, makeZone, tick } = require("../helpers/client");

const ok = () => ({ ok: true });
const track = (title, album = "Aerosmith") => ({ one_line: { line1: title }, two_line: { line1: title, line2: "Aerosmith" }, three_line: { line1: title, line2: "Aerosmith", line3: album }, length: 200, seek_position: 5 });
const playing = (title, over = {}) => makeZone({ now_playing: track(title), ...over });
const heart = (c) => c.$(".np-title-row .np-heart button");
async function open(t, routes, opts = {}) {
  const c = await bootClient({ zones: [playing("Dream On")], routes, ...opts });
  t.after(c.close);
  c.click("#npMini");
  await c.until(() => c.$("#nowPlaying .np-title"));
  return c;
}

test("the playing track has a heart once Roon knows it as one of yours; a click hearts it", async (t) => {
  const c = await open(t, { "GET /api/favourite": () => ({ found: true, favorite: false }), "POST /api/favourite": (r) => ({ ok: true, favorite: r.body.on }) });
  await c.until(() => heart(c));
  assert.deepEqual({ ...c.callsTo("/api/favourite", "GET")[0].query }, { kind: "track", title: "Dream On", artist: "Aerosmith", album: "Aerosmith" });
  assert.equal(heart(c).getAttribute("aria-pressed"), "false");
  heart(c).focus();
  c.click(heart(c));
  assert.equal(heart(c).getAttribute("aria-pressed"), "true", "at once");
  assert.equal(c.document.activeElement, heart(c), "the keyboard stays on it");
  await c.until(() => c.text("#toast") === "Added to favourites: Dream On");
  assert.deepEqual(c.callsTo("/api/favourite", "POST")[0].body, { kind: "track", title: "Dream On", artist: "Aerosmith", album: "Aerosmith", on: true });
});

test("the next track gets its own heart; the last one's answer coming in late doesn't show", async (t) => {
  let answer;
  const c = await open(t, { "GET /api/favourite": ({ query }) => (query.title === "Dream On" ? new Promise((r) => { answer = r; }) : { found: true, favorite: true }) });
  await c.until(() => answer);
  c.push({ type: "zones", zones: [playing("Walk This Way")] });
  await c.until(() => heart(c));
  assert.equal(heart(c).getAttribute("aria-pressed"), "true");
  answer({ found: true, favorite: false });
  await tick(20);
  assert.equal(heart(c).getAttribute("aria-pressed"), "true");
  assert.equal(c.callsTo("/api/favourite").length, 2, "zone updates for the same track don't ask again");
  c.push({ type: "zones", zones: [playing("Walk This Way", { state: "paused" })] });
  await tick(20);
  assert.equal(c.callsTo("/api/favourite").length, 2);
});

test("a track that isn't in the library has no heart; one Roon refuses is put back", async (t) => {
  const c = await open(t, { "GET /api/favourite": () => ({ found: false }) });
  await c.until(() => c.callsTo("/api/favourite").length === 1);
  await tick(20);
  assert.equal(heart(c), null);
  const d = await open(t, { "GET /api/favourite": () => ({ found: true, favorite: false }), "POST /api/favourite": () => ({ __status: 500, body: { error: "Roon refused the heart" } }) });
  await d.until(() => heart(d));
  d.click(heart(d));
  await d.until(() => d.text("#toast") === "Roon refused the heart");
  assert.equal(heart(d).getAttribute("aria-pressed"), "false");
});

/* ---------- the volume in the player bar ---------- */

const bar = (c) => c.$("#barVol input[data-vol]");
const vol = (value, over = {}) => ({ type: "number", min: 0, max: 100, step: 1, value, is_muted: false, ...over });
const one = (value, over) => makeZone({ outputs: [{ output_id: "o1", display_name: "Office", volume: vol(value, over) }] });
const volRoutes = { "/api/transport/volume": ok, "/api/transport/mute": ok, "/api/transport/control": ok };

test("a zone of one device has its volume in the bar: slider, number and mute", async (t) => {
  const c = await bootClient({ zones: [one(40)], routes: volRoutes });
  t.after(c.close);
  assert.equal(bar(c).value, "40");
  assert.equal(bar(c).getAttribute("aria-label"), "Volume for Office");
  bar(c).value = "47";
  bar(c).dispatchEvent(new c.window.Event("input", { bubbles: true }));
  assert.equal(c.text("#barVol .vol-value"), "47");
  await c.until(() => c.callsTo("/api/transport/volume").length);
  assert.deepEqual(c.callsTo("/api/transport/volume")[0].body, { output_id: "o1", how: "absolute", value: 47 });
  c.click("#barVol [data-vol-mute]");
  await c.until(() => c.callsTo("/api/transport/mute").length);
  assert.deepEqual(c.callsTo("/api/transport/mute")[0].body, { output_id: "o1", how: "mute" });
});

test("Roon's updates move the slider, but not while it's being dragged", async (t) => {
  const c = await bootClient({ zones: [one(40)], routes: volRoutes });
  t.after(c.close);
  c.push({ type: "zones", zones: [one(52, { is_muted: true })] });
  assert.equal(bar(c).value, "52");
  assert.equal(c.$("#barVol [data-vol-mute]").getAttribute("aria-pressed"), "true");
  const r = bar(c);
  r.value = "60";
  r.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  c.push({ type: "zones", zones: [one(55)] });
  assert.equal(bar(c), r);
  assert.equal(r.value, "60");
});

test("a group, or a device with a fixed volume, keeps the button instead", async (t) => {
  const group = makeZone({ outputs: [{ output_id: "o1", display_name: "A", volume: vol(1) }, { output_id: "o2", display_name: "B", volume: vol(2) }] });
  const c = await bootClient({ zones: [group] });
  t.after(c.close);
  assert.equal(c.$("#barVol").innerHTML, "");
  c.push({ type: "zones", zones: [makeZone({ outputs: [{ output_id: "o1", display_name: "A" }] })] });
  assert.equal(c.$("#barVol").innerHTML, "");
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.bar-vol:not\(:empty\) \+ #volBtn \{ display: none; \}/);
  assert.match(css, /\n\.bar-vol \{ display: none; \}/, "narrower screens have only the button");
});

test("with the slider in use, Space still plays and pauses and the arrow keys are the slider's", async (t) => {
  const c = await bootClient({ zones: [one(40)], routes: volRoutes });
  t.after(c.close);
  const key = (k, over = {}) => bar(c).dispatchEvent(new c.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...over }));
  key(" ");
  await c.until(() => c.callsTo("/api/transport/control").length === 1);
  assert.equal(c.callsTo("/api/transport/control")[0].body.control, "playpause");
  key("ArrowRight", { shiftKey: true });
  await tick(20);
  assert.equal(c.callsTo("/api/transport/control").length, 1, "Shift+Right on a slider isn't Next");
});

test("a near miss beside the slider doesn't close Now Playing", async (t) => {
  const c = await open(t, {}, { zones: [one(40)] });
  c.click("#barVol .vol-value");
  assert.equal(c.$("#nowPlaying").hidden, false);
});
