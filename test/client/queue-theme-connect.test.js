"use strict";
// The queue drawer (list, shuffle / repeat, Clear with a second tap, jump to a
// track), Composers and Playlists, the light / dark switch, and connecting a
// hosted copy of the site to a connector with a pairing code.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");

const ok = () => ({ ok: true });
const qItem = (id, title, artist, length = 200) => ({ queue_item_id: id, length, image_key: null, one_line: { line1: title }, two_line: { line1: title, line2: artist } });
const queue = [qItem(1, "Dream On", "Aerosmith"), qItem(2, "Walk This Way", "Aerosmith"), qItem(3, "Sweet Emotion", "Aerosmith")];

/* ---------- queue ---------- */

test("the queue drawer asks for the zone's queue and lists it", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  c.click('#transportButtons [data-action="queue"]');
  assert.equal(c.$("#queueDrawer").hidden, false);
  assert.deepEqual(c.ws().sent.at(-1), { type: "queue", zone_id: "z1" });
  c.push({ type: "queue", zone_id: "z1", items: queue });
  assert.equal(c.text(".queue-count"), "2 up next");
  assert.deepEqual(c.$$("#queueDrawer .qitem .t").map((x) => x.textContent), ["Dream On", "Walk This Way", "Sweet Emotion"]);
  assert.ok(c.$("#queueDrawer .qitem.current"));
});

test("Clear needs a second tap, then clears what's after the playing track", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/transport/clear_queue": ok } });
  t.after(c.close);
  c.click('#transportButtons [data-action="queue"]');
  c.push({ type: "queue", zone_id: "z1", items: queue });
  c.click('[data-action="clear-queue"]');
  assert.equal(c.text('[data-action="clear-queue"] span'), "Tap again to clear");
  assert.equal(c.callsTo("/api/transport/clear_queue").length, 0);
  c.click('[data-action="clear-queue"]');
  await c.until(() => c.callsTo("/api/transport/clear_queue").length === 1);
  assert.deepEqual(c.callsTo("/api/transport/clear_queue")[0].body, { zone_id: "z1" });
  await c.until(() => c.text("#toast") === "Queue cleared");
});

test("Clear is disabled when nothing is up next", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  c.click('#transportButtons [data-action="queue"]');
  c.push({ type: "queue", zone_id: "z1", items: queue.slice(0, 1) });
  assert.equal(c.text(".queue-count"), "Nothing up next");
  assert.equal(c.$('[data-action="clear-queue"]').disabled, true);
});

test("with Auto radio on, an empty queue says \"Auto playing\"", async (t) => {
  const c = await bootClient({ zones: [makeZone({ settings: { shuffle: false, loop: "disabled", auto_radio: true } })] });
  t.after(c.close);
  c.click('#transportButtons [data-action="queue"]');
  c.push({ type: "queue", zone_id: "z1", items: queue.slice(0, 1) });
  assert.equal(c.text(".queue-count"), "Auto playing");
});

test("the queue's Shuffle and Repeat change the zone's settings and show their state", async (t) => {
  const c = await bootClient({ zones: [makeZone({ settings: { shuffle: true, loop: "loop_one" } })], routes: { "/api/transport/settings": ok } });
  t.after(c.close);
  c.click('#transportButtons [data-action="queue"]');
  c.push({ type: "queue", zone_id: "z1", items: queue });
  assert.equal(c.$('.qtool[data-ctl="shuffle"]').getAttribute("aria-pressed"), "true");
  assert.equal(c.text('.qtool[data-ctl="loop"] span'), "Repeat one");
  c.click('.qtool[data-ctl="shuffle"]');
  await c.until(() => c.callsTo("/api/transport/settings").length);
  assert.deepEqual(c.callsTo("/api/transport/settings")[0].body.settings, { shuffle: false });
});

test("tapping a queued track plays from there", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/transport/play_from_here": ok } });
  t.after(c.close);
  c.click('#transportButtons [data-action="queue"]');
  c.push({ type: "queue", zone_id: "z1", items: queue });
  c.click('#queueDrawer [data-qid="3"]');
  await c.until(() => c.callsTo("/api/transport/play_from_here").length);
  assert.deepEqual(c.callsTo("/api/transport/play_from_here")[0].body, { zone_id: "z1", queue_item_id: 3 });
});

/* ---------- Composers and Playlists ---------- */

for (const [id, title, round] of [["composers", "Composers", true], ["playlists", "Playlists", false]]) {
  test(`${title} is a full-width grid${round ? " of round photos" : ""}`, async (t) => {
    const items = Array.from({ length: 5 }, (_, i) => ({ title: `Item ${i + 1}`, subtitle: "", hint: "list", image_key: null, item_key: `k${i}` }));
    const c = await bootClient({ zones: [makeZone()], routes: { "/api/browse": () => ({ action: "list", list: { title, count: 5, level: 1 }, items }) } });
    t.after(c.close);
    c.click(`[data-action="nav"][data-id="${id}"]`);
    await c.until(() => c.$$(".grid .card").length === 5);
    assert.equal(c.text(".page-title"), title);
    assert.ok(c.$(".page.wide"));
    assert.equal(!!c.$(".grid .card.round"), round);
    assert.equal(c.text(".page-sub"), `5 ${id}`);
  });
}

/* ---------- light / dark ---------- */

test("the theme switch flips light and dark and remembers it", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  assert.equal(c.$("#themeBtn").getAttribute("aria-label"), "Switch to dark mode");
  c.click("#themeBtn");
  assert.equal(c.document.documentElement.dataset.theme, "dark");
  assert.equal(c.window.localStorage.getItem("roonweb.theme"), "dark");
  assert.equal(c.$("#themeBtn").getAttribute("aria-label"), "Switch to light mode");
  c.click("#themeBtn");
  assert.equal(c.document.documentElement.dataset.theme, "light");
});

/* ---------- hosted site: connecting with a pairing code ---------- */

const HOSTED = "https://roonweb.example.net/";
const hostedRoutes = (pair) => ({
  "/api/ping": (req) => {
    if (req.host === "roonweb.example.net") throw new TypeError("Failed to fetch"); // the hosting site isn't a connector
    return { app: "roon-web", authorized: req.headers.Authorization === "Bearer tok123" };
  },
  "POST /api/pair": pair,
});

test("a hosted copy asks for the connector's address and pairing code", async (t) => {
  const c = await bootClient({ url: HOSTED, connect: false, routes: hostedRoutes(() => ({})) });
  t.after(c.close);
  await c.until(() => !c.$("#connect").hidden);
  assert.equal(c.$("#connectAddr").value, "http://localhost:3000");
  assert.equal(c.$('[data-action="disconnect"]'), null, "nothing to disconnect yet");
});

test("a right code pairs, saves the token and connects to that connector", async (t) => {
  const c = await bootClient({ url: HOSTED, connect: false, routes: hostedRoutes((req) => (req.body.code === "ABCD-EFGH" ? { token: "tok123" } : { __status: 401, body: { error: "That code isn’t right." } })) });
  t.after(c.close);
  await c.until(() => !c.$("#connect").hidden);
  c.$("#connectAddr").value = "192.168.5.133:3000";
  c.$("#connectCode").value = "WXYZ-2345";
  c.$("#connectForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => !c.$("#connectError").hidden);
  assert.equal(c.text("#connectError"), "That code isn’t right.");
  c.$("#connectCode").value = "ABCD-EFGH";
  c.$("#connectForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => c.$("#connect").hidden);
  assert.equal(c.window.localStorage.getItem("roonweb.connector"), "http://192.168.5.133:3000");
  assert.equal(c.window.localStorage.getItem("roonweb.token:http://192.168.5.133:3000"), "tok123");
  await c.until(() => c.sockets.some((s) => s.url === "ws://192.168.5.133:3000/ws" && s.sent.length));
  assert.deepEqual(c.sockets.at(-1).sent[0], { type: "auth", token: "tok123" }, "the live connection signs in with the token");
  assert.equal(c.$('[data-action="disconnect"]').title, "http://192.168.5.133:3000", "the sidebar now offers Disconnect");
});

test("a saved pairing that the connector no longer accepts asks for a new code", async (t) => {
  const c = await bootClient({
    url: HOSTED, connect: false, routes: hostedRoutes(() => ({})),
    storage: { "roonweb.connector": "http://192.168.5.133:3000", "roonweb.token:http://192.168.5.133:3000": "old" },
  });
  t.after(c.close);
  await c.until(() => !c.$("#connect").hidden);
  assert.match(c.text("#connectError"), /pairing with the connector has ended/);
});

test("the connector's own page, opened by a name it doesn't answer to, says why instead of starting", async (t) => {
  const error = "The connector doesn’t answer to the name “roon.lan”. Open it by its IP address, or add this name to ALLOWED_HOSTS on the connector.";
  const c = await bootClient({
    url: "http://roon.lan:3000/", connect: false,
    routes: { "/api/ping": () => ({ app: "roon-web", authorized: false, unknown_host: true, error }) },
  });
  t.after(c.close);
  await c.until(() => /Can’t open Roon Web/.test(c.text("#view")));
  assert.match(c.text("#view"), /ALLOWED_HOSTS/);
  assert.equal(c.$("#connect").hidden, true, "not the hosted site's pairing form");
  assert.equal(c.sockets.length, 0, "no live connection is tried");
});

test("an https site can't reach a plain http address on the network, and says why", async (t) => {
  const c = await bootClient({ url: HOSTED, connect: false, routes: hostedRoutes(() => { throw new TypeError("Failed to fetch"); }) });
  t.after(c.close);
  await c.until(() => !c.$("#connect").hidden);
  c.$("#connectAddr").value = "http://192.168.5.133:3000";
  c.$("#connectCode").value = "ABCD-EFGH";
  c.$("#connectForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => !c.$("#connectError").hidden);
  assert.match(c.text("#connectError"), /browsers block it from reaching a plain http:\/\/ address/);
});
