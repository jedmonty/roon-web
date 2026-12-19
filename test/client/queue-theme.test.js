"use strict";
// The queue drawer (list, shuffle / repeat, Clear with a second tap, jump to a
// track), Composers and Playlists, the light / dark switch, and starting up
// when the connector refuses or isn't there.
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
  assert.deepEqual(c.$$("#queueDrawer .qitem.current .t").map((x) => x.textContent), ["Dream On"]);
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

/* ---------- removing and moving ---------- */

const openQueue = async (t, routes) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.click('#transportButtons [data-action="queue"]');
  c.push({ type: "queue", zone_id: "z1", items: [...queue, qItem(4, "Mama Kin", "Aerosmith")] });
  return { c, titles: () => c.$$("#queueDrawer .qitem .t").map((x) => x.textContent) };
};
const key = (c, id, k) => c.$(`[data-grip="${id}"]`).dispatchEvent(new c.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

test("the ✕ takes a track out at once; the playing track has no controls", async (t) => {
  const { c, titles } = await openQueue(t, { "/api/queue/remove": ok });
  assert.deepEqual(c.$$(".q-remove").map((x) => x.dataset.id), ["2", "3", "4"]);
  assert.equal(c.$$("[data-grip]").length, 3);
  c.click('.q-remove[data-id="3"]');
  assert.deepEqual(titles(), ["Dream On", "Walk This Way", "Mama Kin"]);
  assert.equal(c.text(".queue-count"), "2 up next");
  await c.until(() => c.callsTo("/api/queue/remove").length);
  assert.deepEqual(c.callsTo("/api/queue/remove")[0].body, { zone_id: "z1", queue_item_id: 3 });
  assert.equal(c.callsTo("/api/transport/play_from_here").length, 0, "nothing is played");
});

test("the arrow keys on a track's handle move it, and the handle keeps the focus", async (t) => {
  const { c, titles } = await openQueue(t, { "/api/queue/move": ok });
  key(c, 4, "ArrowUp");
  assert.deepEqual(titles(), ["Dream On", "Walk This Way", "Mama Kin", "Sweet Emotion"]);
  assert.equal(c.window.document.activeElement.dataset.grip, "4");
  key(c, 2, "ArrowUp"); // already next: it can't go before the playing track
  key(c, 2, "ArrowDown");
  key(c, 2, "ArrowDown");
  assert.deepEqual(titles(), ["Dream On", "Mama Kin", "Sweet Emotion", "Walk This Way"]);
  await c.until(() => c.callsTo("/api/queue/move").length === 3);
  assert.deepEqual(c.callsTo("/api/queue/move").map((x) => x.body), [
    { zone_id: "z1", queue_item_id: 4, before_id: 3 },
    { zone_id: "z1", queue_item_id: 2, before_id: 3 },
    { zone_id: "z1", queue_item_id: 2, after_id: 3 },
  ]);
});

test("if Roon refuses, it says why and asks for the real queue again", async (t) => {
  const { c, titles } = await openQueue(t, { "/api/queue/remove": () => { throw Object.assign(new Error("The queue has changed in Roon. Try again"), { status: 409 }); } });
  const asked = () => c.ws().sent.filter((m) => m.type === "queue").length;
  const before = asked();
  c.click('.q-remove[data-id="2"]');
  await c.until(() => asked() === before + 1);
  assert.ok(c.text("#toast"));
  c.push({ type: "queue", zone_id: "z1", items: queue });
  assert.deepEqual(titles(), ["Dream On", "Walk This Way", "Sweet Emotion"]);
});

test("a queue that arrives during an edit waits until it's done", async (t) => {
  let finish;
  const { c, titles } = await openQueue(t, { "/api/queue/remove": () => new Promise((r) => { finish = () => r({ ok: true }); }) });
  c.click('.q-remove[data-id="2"]');
  c.push({ type: "queue", zone_id: "z1", items: queue.slice(1) });
  assert.deepEqual(titles(), ["Dream On", "Sweet Emotion", "Mama Kin"]);
  await c.until(() => finish);
  finish();
  await c.until(() => titles()[0] === "Walk This Way");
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

/* ---------- starting up ---------- */

test("opened by a name the connector doesn't answer to, the page says why instead of starting", async (t) => {
  const error = "The connector doesn’t answer to the name “roon.lan”. Open it by its IP address, or add this name to ALLOWED_HOSTS on the connector.";
  const c = await bootClient({
    url: "http://roon.lan:3000/", connect: false,
    routes: { "/api/ping": () => ({ app: "roon-web", refused: true, unknown_host: true, error }) },
  });
  t.after(c.close);
  await c.until(() => /Can’t open Roon Web/.test(c.text("#view")));
  assert.match(c.text("#view"), /ALLOWED_HOSTS/);
  assert.equal(c.sockets.length, 0, "no live connection is tried");
});

test("with no answer from the connector, the page still starts and keeps trying to connect", async (t) => {
  const c = await bootClient({ connect: false, routes: { "/api/ping": () => { throw new TypeError("Failed to fetch"); } } });
  t.after(c.close);
  await c.until(() => c.sockets.length === 1);
  assert.equal(c.sockets[0].url, "ws://192.168.5.133:3000/ws");
  c.sockets[0].onclose({ code: 1006 });
  assert.match(c.text("#coreStatus"), /Reconnecting/);
  assert.match(c.text("#view"), /Can’t reach the Roon Web server/);
  await c.until(() => c.sockets.length === 2);
});
