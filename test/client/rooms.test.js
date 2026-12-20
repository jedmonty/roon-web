"use strict";
// The zones panel: every zone with play/pause and volume, moving the music,
// grouping, and the sleep timer.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const ok = () => ({ ok: true });
const vol = (value) => ({ type: "number", min: 0, max: 100, value, step: 1, is_muted: false });
const out = (id, name, volume, can = ["o1", "o2", "o3"]) => ({ output_id: id, display_name: name, volume, can_group_with_output_ids: can });
const office = (over = {}) => makeZone({ outputs: [out("o1", "Office", vol(40))], ...over });
const kitchen = (over = {}) => makeZone({ zone_id: "z2", display_name: "Kitchen", state: "paused", now_playing: null, outputs: [out("o2", "Kitchen", vol(22))], ...over });
const desk = () => makeZone({ zone_id: "z3", display_name: "Desk", state: "stopped", now_playing: null, outputs: [out("o4", "Desk", null, ["o4"])] });

async function open(t, o = {}) {
  const c = await bootClient({
    zones: o.zones || [office(), kitchen(), desk()],
    routes: {
      "/api/transport/control": ok, "/api/transport/volume": ok, "/api/transport/mute": ok, "/api/transport/transfer": ok, "/api/transport/group": ok,
      "/api/sleep": () => ({ available: true, zones: {} }),
      "/api/transport/sleep": (req) => ({ ok: true, until: req.body.minutes ? Date.now() + req.body.minutes * 60000 : null }),
      ...o.routes,
    },
  });
  t.after(c.close);
  c.click("#zoneBtn");
  await c.until(() => c.$$("#popover .room").length);
  return c;
}
const room = (c, name) => c.$(`#popover .room[aria-label="${name}"]`);
const act = (c, what, zone) => c.$(`#popover [data-room-act="${what}"]${zone ? `[data-room="${zone}"]` : ""}`);
const posted = (c, p) => c.callsTo(p, "POST").map((x) => x.body);

test("every zone shows play/pause and its own volume, whichever zone this tab controls", async (t) => {
  const c = await open(t);
  assert.deepEqual(c.$$("#popover .room").map((r) => r.getAttribute("aria-label")), ["Desk", "Kitchen", "Office"], "A to Z");
  assert.equal(c.$('[data-room-play="z1"]').getAttribute("aria-label"), "Pause Office");
  assert.equal(c.$('[data-room-play="z2"]').getAttribute("aria-label"), "Play Kitchen");
  assert.match(room(c, "Desk").textContent, /Fixed volume/);
  c.click('[data-room-play="z2"]');
  await c.until(() => posted(c, "/api/transport/control").length);
  assert.deepEqual(posted(c, "/api/transport/control")[0], { zone_id: "z2", control: "playpause" });
  const r = c.$('#popover input[data-vol="o2"]');
  r.value = "30";
  r.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  assert.equal(c.text('#popover [data-vol-label="o2"]'), "30");
  await c.until(() => posted(c, "/api/transport/volume").length);
  assert.deepEqual(posted(c, "/api/transport/volume")[0], { output_id: "o2", how: "absolute", value: 30 });
  c.click('#popover [data-vol-mute="o2"]');
  await c.until(() => posted(c, "/api/transport/mute").length);
  assert.deepEqual(posted(c, "/api/transport/mute")[0], { output_id: "o2", how: "mute" });
  assert.equal(c.run("S.zoneId"), "z1", "none of that changed which zone this tab controls");
});

test("zones are listed A to Z whatever order Roon sends them in: panel, Group, Home and Settings", async (t) => {
  const named = (name, i, can) => makeZone({ zone_id: `z${i}`, display_name: name, state: "paused", now_playing: null, outputs: [out(`o${i}`, name, vol(10), can)] });
  const all = ["o1", "o2", "o3", "o4", "o5"];
  const zones = ["Study 10", "kitchen", "Élan Room", "Study 2", "Attic"].map((n, i) => named(n, i + 1, all));
  const sorted = ["Attic", "Élan Room", "kitchen", "Study 2", "Study 10"];
  const c = await open(t, { zones });
  const names = () => c.$$("#popover .room").map((r) => r.getAttribute("aria-label"));
  assert.deepEqual(names(), sorted);
  assert.equal(c.run("S.zoneId"), "z1", "which zone this tab starts with hasn't changed");
  c.click(act(c, "group"));
  assert.deepEqual(c.$$("#popover .room-pick span").map((x) => x.textContent), sorted.filter((n) => n !== "Study 10"));
  c.click(act(c, "back"));
  // Roon gives a regrouped zone a new place in its list: ours stays put
  c.push({ type: "zones", zones: [...zones.slice(2), ...zones.slice(0, 2)] });
  assert.deepEqual(names(), sorted);
  assert.deepEqual(c.$$("#homeZones .zname").map((x) => x.textContent.trim()), sorted);
  assert.equal(c.run(`JSON.stringify(CHOICES.flatMap((g) => g.rows).find((r) => r.id === "zone").list().map((z) => z[1]))`), JSON.stringify(sorted));
});

test("a zone update redraws the panel without losing the keyboard's place, and not while a slider is dragged", async (t) => {
  const c = await open(t);
  c.$('#popover input[data-vol="o1"]').focus();
  c.push({ type: "zones", zones: [office({ outputs: [out("o1", "Office", vol(55))] }), kitchen(), desk()] });
  assert.equal(c.$('#popover input[data-vol="o1"]').value, "55");
  assert.equal(c.document.activeElement.dataset.vol, "o1");
  const r = c.$('#popover input[data-vol="o1"]');
  r.value = "60";
  r.dispatchEvent(new c.window.Event("input", { bubbles: true }));
  c.push({ type: "zones", zones: [office({ outputs: [out("o1", "Office", vol(56))] }), kitchen(), desk()] });
  assert.equal(c.$('#popover input[data-vol="o1"]'), r, "the slider being dragged stays");
  assert.equal(r.value, "60");
});

test("Move music here sends this zone's music there, and this tab follows it", async (t) => {
  const c = await open(t);
  assert.equal(act(c, "move", "z1"), null, "not on the zone it's coming from");
  c.click(act(c, "move", "z2"));
  await c.until(() => c.run("S.zoneId") === "z2");
  assert.deepEqual(posted(c, "/api/transport/transfer"), [{ from: "z1", to: "z2" }]);
  assert.equal(c.$("#popover").hidden, true);
  assert.equal(c.text("#toast"), "Moved to Kitchen");
});

test("moving to a zone that's playing something asks for a second tap; nothing to move offers nothing", async (t) => {
  const busy = kitchen({ state: "playing", now_playing: { one_line: { line1: "Other Song" } } });
  const c = await open(t, { zones: [office(), busy] });
  c.click(act(c, "move", "z2"));
  assert.equal(posted(c, "/api/transport/transfer").length, 0);
  assert.match(act(c, "move", "z2").textContent, /Tap again to replace what’s playing here/);
  c.click(act(c, "move", "z2"));
  await c.until(() => posted(c, "/api/transport/transfer").length === 1);
  c.run('setZone("z1")');
  c.push({ type: "zones", zones: [office({ now_playing: null }), busy] });
  c.click("#zoneBtn");
  assert.equal(act(c, "move", "z2"), null);
});

test("a move Roon refuses says so and leaves this tab where it was", async (t) => {
  const c = await open(t, { routes: { "/api/transport/transfer": () => ({ __status: 500, body: { error: "Roon refused" } }) } });
  c.click(act(c, "move", "z2"));
  await c.until(() => c.text("#toast") === "Roon refused");
  assert.equal(c.run("S.zoneId"), "z1");
});

test("Group lists only devices that can join, ticks those already in, and saves the lot", async (t) => {
  const grouped = office({ outputs: [out("o1", "Office", vol(40)), out("o3", "Den", vol(10))] });
  const c = await open(t, { zones: [grouped, kitchen(), desk()] });
  assert.match(act(c, "group").textContent, /Change group/);
  assert.deepEqual([...room(c, "Office").querySelectorAll(".room-out")].map((e) => e.textContent), ["Office", "Den"], "each device's volume, by name");
  c.click(act(c, "group"));
  const box = (id) => c.$(`#popover [data-group-out="${id}"]`);
  assert.deepEqual(c.$$("#popover [data-group-out]").map((b) => [b.dataset.groupOut, b.checked]), [["o3", true], ["o2", false]]);
  const toggle = (id) => { box(id).checked = !box(id).checked; box(id).dispatchEvent(new c.window.Event("change", { bubbles: true })); };
  toggle("o2");
  toggle("o3");
  c.push({ type: "zones", zones: [grouped, kitchen({ state: "playing" }), desk()] });
  assert.equal(box("o2").checked, true, "a zone update doesn't undo the ticks");
  c.click(act(c, "group-done"));
  await c.until(() => posted(c, "/api/transport/group").length);
  assert.deepEqual(posted(c, "/api/transport/group")[0], { zone_id: "z1", output_ids: ["o1", "o2"] });
  await c.until(() => c.$("#popover").hidden);
});

test("Group: nothing ticked or unticked asks Roon nothing; a zone nothing can join says why", async (t) => {
  const c = await open(t);
  c.click(act(c, "group"));
  c.click(act(c, "group-done"));
  assert.equal(posted(c, "/api/transport/group").length, 0);
  assert.equal(c.$$("#popover .room").length, 3, "back to the zones");
  c.run('setZone("z3")');
  c.run("renderZonesPopover()");
  c.click(act(c, "group"));
  assert.match(c.text("#popover"), /Roon groups only devices of the same kind/);
  c.click(act(c, "back"));
  assert.equal(c.$$("#popover .room").length, 3);
});

test("when grouping gives the zone another id, this tab stays with its device", async (t) => {
  const c = await open(t);
  const both = makeZone({ zone_id: "z9", display_name: "Office + Kitchen", state: "paused", outputs: [out("o1", "Office", vol(40)), out("o2", "Kitchen", vol(22))] });
  c.push({ type: "zones", zones: [makeZone({ zone_id: "z5", display_name: "Attic", outputs: [out("o5", "Attic", vol(1))] }), both] });
  assert.equal(c.run("S.zoneId"), "z9", "not the other zone that happens to be playing");
});

test("Sleep timer: pick a time, see how long is left, turn it off", async (t) => {
  const c = await open(t);
  c.click(act(c, "sleep"));
  c.click('#popover [data-sleep="30"]');
  await c.until(() => act(c, "sleep") && /Stops in 30 min/.test(act(c, "sleep").textContent));
  assert.deepEqual(posted(c, "/api/transport/sleep")[0], { zone_id: "z1", minutes: 30 });
  assert.equal(c.text("#toast"), "The music stops in 30 minutes");
  c.click(act(c, "sleep"));
  assert.match(c.text("#popover .menu-note"), /The music stops at .+, in 30 minutes\./);
  c.click('#popover [data-sleep="0"]');
  await c.until(() => act(c, "sleep") && /Sleep timer/.test(act(c, "sleep").textContent));
  assert.equal(posted(c, "/api/transport/sleep")[1].minutes, 0);
});

test("Sleep timer: one already running shows; without Deep Roon the page says why", async (t) => {
  const c = await open(t, { routes: { "/api/sleep": () => ({ available: true, zones: { z1: { until: Date.now() + 12 * 60000 } } }) } });
  await c.until(() => /Stops in 12 min/.test(act(c, "sleep").textContent));
  const d = await open(t, { routes: { "/api/sleep": () => ({ available: false, reason: "The sleep timer needs Deep Roon, which isn’t running", zones: {} }) } });
  d.click(act(d, "sleep"));
  await d.until(() => /needs Deep Roon/.test(d.text("#popover")));
  assert.equal(d.$("#popover [data-sleep]"), null);
});

test("names from Roon can't put markup in the panel", async (t) => {
  const c = await open(t, { zones: [office({ display_name: "<img src=x>", outputs: [out("o1", "<b>A</b>", vol(1)), out("o3", "<b>B</b>", vol(2))] }), kitchen({ display_name: '"><script>1</script>' })] });
  assert.equal(c.$('#popover img[src="x"], #popover script, #popover .room b'), null);
  c.click(act(c, "group"));
  assert.equal(c.$("#popover .room-pick b"), null);
});
