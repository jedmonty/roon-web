"use strict";
// "DSP presets by volume" on the Settings page.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const PRESETS = ["Loudness 0", "Loudness 1", "Loudness 2", "Headphones"];
const zoneAt = (value, over = {}) => makeZone({ zone_id: "z1", display_name: "Office", outputs: [{ output_id: "o1", display_name: "Office", volume: { type: "db", min: -80, max: 0, step: 1, value } }], ...over });
const info = (over = {}) => ({ zone_id: "z1", available: true, volume: { type: "db", min: -80, max: 0, step: 1, value: -20 }, presets: PRESETS, on: false, steps: [], most: 8, note: null, ...over });
const steps = (c) => c.$$(".vol-step").map((el) => [el.querySelector("[data-step-from]").value, el.querySelector("select").value]);
async function open(t, answer = info(), routes = {}) {
  const c = await bootClient({ zones: [zoneAt(-20)], routes: { "GET /api/volume-presets": () => answer, "/api/versions": () => ({}), ...routes } });
  t.after(c.close);
  c.click("#settingsBtn");
  await c.until(() => c.$("#volPresets select[data-vol-zone] ~ *, #volPresets .vol-ladder, #volPresets p"));
  return c;
}
const type = (c, i, value) => { const el = c.$$("[data-step-from]")[i]; el.value = value; el.dispatchEvent(new c.window.Event("change", { bubbles: true })); };
const turn = (c, v) => { const el = c.$(`[data-vol-on][value="${v}"]`); el.checked = true; el.dispatchEvent(new c.window.Event("change", { bubbles: true })); };

test("it starts with eight steps down from the volume now, presets called Loudness in their places, and off", async (t) => {
  const c = await open(t);
  await c.until(() => c.$(".vol-step"));
  assert.deepEqual(steps(c), [["-22", "Loudness 0"], ["-27", "Loudness 1"], ["-32", "Loudness 2"], ["-37", ""], ["-42", ""], ["-47", ""], ["-52", ""], ["-57", ""]]);
  assert.equal(c.$('[data-vol-on][value="off"]').checked, true);
  assert.equal(c.callsTo("/api/volume-presets").filter((x) => x.method === "POST").length, 0, "nothing is saved by looking");
});

test("turning it on saves the steps; a refusal is said and leaves what's typed", async (t) => {
  const sent = [];
  let refuse = false;
  const c = await open(t, info(), { "POST /api/volume-presets": (r) => { sent.push(r.body); return refuse ? { __status: 400, body: { error: "Two steps have the same volume" } } : info({ on: r.body.on, steps: r.body.steps }); } });
  await c.until(() => c.$(".vol-step"));
  type(c, 7, "");
  turn(c, "on");
  await c.until(() => sent.length && !c.run("VolPresets.busy"));
  assert.equal(sent[0].on, true); assert.equal(sent[0].steps.length, 7); assert.deepEqual(sent[0].steps[1], { from: -27, preset: "Loudness 1" });
  assert.equal(c.$('[data-vol-on][value="on"]').checked, true);
  refuse = true;
  type(c, 1, "-22");
  c.click('[data-action="vol-steps-save"]');
  await c.until(() => sent.length === 2 && !c.run("VolPresets.busy"));
  assert.equal(steps(c)[1][0], "-22");
  assert.match(c.text("#toast") || c.document.body.textContent, /same volume/);
});

test("the step the volume is on is marked as it moves, without losing what's typed; steps can be spaced evenly", async (t) => {
  const c = await open(t);
  await c.until(() => c.$(".vol-step"));
  const now = () => c.$$(".vol-step").findIndex((el) => el.classList.contains("now"));
  assert.equal(now(), 0);
  type(c, 7, "-50");
  c.push({ type: "zones", zones: [zoneAt(-28)] });
  await c.until(() => c.text("[data-vol-now]") === "-28 dB");
  assert.equal(now(), 2);
  assert.equal(steps(c)[7][0], "-50");
  c.click('[data-action="vol-steps-even"]');
  assert.deepEqual(steps(c).map((s) => s[0]), ["-22", "-26", "-30", "-34", "-38", "-42", "-46", "-50"]);
});

test("a zone that can't have it says why; a preset gone from Roon is still shown", async (t) => {
  let c = await open(t, { zone_id: "z1", available: false, reason: "This zone’s volume is fixed", on: false });
  await c.until(() => /volume is fixed/.test(c.text("#volPresets")));
  assert.equal(c.$(".vol-step"), null);
  c = await open(t, info({ on: true, note: "DSP is off", steps: [{ from: -10, preset: "Old <b>" }, { from: -20, preset: "Loudness 0" }] }));
  await c.until(() => c.$(".vol-step"));
  assert.deepEqual(steps(c)[0], ["-10", "Old <b>"]);
  assert.match(c.text(".vol-step select"), /Old <b> \(not in Roon\)/);
  assert.equal(c.text("[data-vol-note]"), "DSP is off");
});

test("the DSP popup says whether the presets follow the volume, and leads there", async (t) => {
  const c = await bootClient({ zones: [zoneAt(-20)], routes: { "GET /api/volume-presets": () => info(), "/api/versions": () => ({}), "/api/dsp": () => ({ zone_id: "z1", available: true, on: true, preset: "Loudness 0", presets: PRESETS, parts: [], by_volume: true }) } });
  t.after(c.close);
  c.click('[data-action="dsp"]');
  await c.until(() => c.$("[data-dsp-by-volume]"));
  assert.match(c.text("[data-dsp-by-volume]"), /On$/);
  c.click("[data-dsp-by-volume]");
  await c.until(() => c.$(".vol-step"));
  assert.equal(c.text(".page-title"), "Settings");
  assert.ok(c.$("#popover").hidden);
});

test("the page loaded again on Settings: the zone and its steps are there once the zones are known", async (t) => {
  const c = await bootClient({ url: "http://192.168.5.133:3000/#/settings", storage: { "roonweb.zone": "z1" }, routes: { "GET /api/volume-presets": () => info({ on: true, steps: [{ from: -10, preset: "Loudness 0" }] }), "/api/versions": () => ({}) }, zones: [] });
  t.after(c.close);
  await c.until(() => /No zones/.test(c.text("#volPresets")));
  c.push({ type: "zones", zones: [zoneAt(-20), zoneAt(-30, { zone_id: "z2", display_name: "Kitchen", outputs: [] })] });
  await c.until(() => c.$(".vol-step"));
  assert.equal(c.$("[data-vol-zone]").value, "z1");
  assert.deepEqual(steps(c)[0], ["-10", "Loudness 0"]);
  assert.equal(c.$('[data-vol-on][value="on"]').checked, true);
});

test("the list of zones keeps up, and a zone that's grouped or gone is asked about again", async (t) => {
  const c = await open(t);
  await c.until(() => c.$(".vol-step"));
  const asked = () => c.callsTo("/api/volume-presets").map((x) => x.query.zone_id);
  type(c, 0, "-19");
  const other = zoneAt(-30, { zone_id: "z2", display_name: "Kitchen", outputs: [{ output_id: "o2", volume: { type: "db", value: -30 } }] });
  c.push({ type: "zones", zones: [zoneAt(-20), other] });
  assert.deepEqual([...c.$("[data-vol-zone]").options].map((o) => o.textContent), ["Kitchen", "Office"]);
  assert.equal(c.$("[data-vol-zone]").value, "z1");
  assert.equal(steps(c)[0][0], "-19", "what's typed stays");
  assert.equal(asked().length, 1);
  c.push({ type: "zones", zones: [zoneAt(-20, { outputs: [...zoneAt(-20).outputs, ...other.outputs] })] });
  assert.deepEqual(asked(), ["z1", "z1"]);
  c.push({ type: "zones", zones: [other] });
  assert.equal(asked().at(-1), "z2");
});

test("from the DSP popup with another zone showing on Settings, it's the playing bar's zone", async (t) => {
  const c = await open(t, info(), { "/api/dsp": () => ({ zone_id: "z1", available: true, on: true, presets: PRESETS, parts: [] }) });
  await c.until(() => c.$(".vol-step"));
  c.push({ type: "zones", zones: [zoneAt(-20), zoneAt(-30, { zone_id: "z2", display_name: "Kitchen" })] });
  const list = c.$("[data-vol-zone]");
  list.value = "z2"; list.dispatchEvent(new c.window.Event("change", { bubbles: true }));
  await c.until(() => c.run("VolPresets.zoneId") === "z2");
  c.run("openVolPresets()");
  await c.until(() => c.$(".vol-step"));
  assert.equal(c.$("[data-vol-zone]").value, "z1");
  assert.equal(c.callsTo("/api/volume-presets").at(-1).query.zone_id, "z1");
});
