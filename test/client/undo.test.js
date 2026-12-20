"use strict";
// The Undo button on the message after Play Now (and Clear).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const OFFER = { zone_id: "z1", id: "u1" };
const boot = (routes = {}) => bootClient({ zones: [makeZone()], routes: {
  "/api/favourites/play": () => ({ ok: true, undo: OFFER }),
  "/api/queue/undo": () => ({ ok: true, restored: 12, total: 12 }),
  ...routes,
} });
const playAlbum = (c) => c.run('playFavourites({ kind: "album", key: "9", mode: "now" }, "Playing Rumours")');
const button = (c) => (c.$("#toast").hidden ? null : c.$("#toast button"));
const press = (c, key, o = {}, on = c.document.body) => on.dispatchEvent(new c.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...o }));
// The page's timers, run by hand: fire() runs the last one set.
function timers(c) {
  const t = { ms: null, fire: null };
  c.window.setTimeout = (fn, ms) => { t.ms = ms; t.fire = fn; return 1; };
  c.window.clearTimeout = () => { t.fire = null; };
  return t;
}

test("Play Now: the message has an Undo, which puts the queue back", async (t) => {
  const c = await boot();
  t.after(c.close);
  await playAlbum(c);
  assert.equal(c.text("#toast span"), "Playing Rumours");
  assert.equal(button(c).textContent, "Undo");
  assert.match(c.text("#announce"), /^Playing Rumours\. Undo is available/);
  assert.equal(button(c).closest("[aria-hidden]"), null, "screen readers can reach it");
  c.click(button(c));
  assert.equal(c.text("#toast"), "Putting your queue back…");
  await c.until(() => c.text("#toast") === "Your queue is back");
  assert.deepEqual(c.callsTo("/api/queue/undo").map((x) => x.body), [OFFER]);
  assert.equal(button(c), null, "once only");
});

test("no Undo when there was nothing to bring back, or when adding to the queue", async (t) => {
  const c = await boot({ "/api/favourites/play": () => ({ ok: true, undo: null }) });
  t.after(c.close);
  await playAlbum(c);
  assert.equal(c.text("#toast"), "Playing Rumours");
  assert.equal(button(c), null);
  c.run('feedback({ action: "message" }, "Queue: Rumours")');
  assert.equal(button(c), null);
});

test("every kind of play passes it on: lists and search, mixes, folders, Clear", async (t) => {
  const yes = () => ({ ok: true, undo: OFFER, played: 3, total: 3 });
  const c = await boot({ "/api/mixes/play": yes, "/api/folders/play": yes, "/api/transport/clear_queue": yes });
  t.after(c.close);
  for (const [go, says] of [
    ['feedback({ message: "Play Now: Rumours", undo: { zone_id: "z1", id: "u1" } }, "x")', "Play Now: Rumours"],
    ['feedback({ undo: { zone_id: "z1", id: "u1" } }, "Playing Rumours")', "Playing Rumours"],
    ['playMix("m1", "now", "Playing A Mix")', "Playing A Mix"],
    ['playFolder({ path: [] }, "now")', "Playing 3 tracks"],
    ["clearQueue(), clearQueue()", "Queue cleared"],
  ]) {
    await c.run(go);
    await c.until(() => c.text("#toast span") === says);
    assert.ok(button(c), says);
  }
});

test("Live Radio: the station's name goes with it, so the connector can tell what's played", async (t) => {
  const c = await boot({ "/api/action": () => ({ message: "Playing", undo: OFFER }) });
  t.after(c.close);
  c.run('S.stack.push({ kind: "list", hierarchy: "internet_radio", list: { level: 0 }, items: [] })');
  await c.run('runAction({ title: "Radio Nowhere", item_key: "r1" })');
  assert.equal(c.callsTo("/api/action")[0].body.title, "Radio Nowhere");
  assert.ok(button(c));
});

test("Ctrl+Z does the same while the Undo is there, but not while typing", async (t) => {
  const c = await boot();
  t.after(c.close);
  press(c, "z", { ctrlKey: true });
  assert.equal(c.callsTo("/api/queue/undo").length, 0, "nothing to undo");
  await playAlbum(c);
  press(c, "z", { ctrlKey: true }, c.$("#searchInput"));
  press(c, "z");
  assert.equal(c.callsTo("/api/queue/undo").length, 0);
  press(c, "z", { ctrlKey: true });
  await c.until(() => c.text("#toast") === "Your queue is back");
  assert.equal(c.callsTo("/api/queue/undo").length, 1);
});

test("it stays 10 seconds, waits under the pointer or the keyboard, and comes back after a shorter message", async (t) => {
  const c = await boot();
  t.after(c.close);
  const time = timers(c);
  const on = (type) => c.$("#toast").dispatchEvent(new c.window.Event(type, { bubbles: true }));
  c.run('toast("Playing Rumours", { zone_id: "z1", id: "u1" })');
  assert.ok(time.ms > 9000 && time.ms <= 10000, String(time.ms));
  for (const [enter, leave] of [["mouseenter", "mouseleave"], ["focusin", "focusout"]]) {
    on(enter);
    assert.equal(time.fire, null, enter);
    on(leave);
    assert.equal(time.ms, 3000, leave);
  }
  c.run('toast("Volume 30")');
  assert.equal(button(c), null);
  assert.equal(time.ms, 2600);
  time.fire();
  assert.equal(c.text("#toast span"), "Playing Rumours");
  assert.ok(button(c), "back for the time it has left");
  time.fire();
  assert.equal(c.$("#toast").hidden, true);
  c.run('toast("Volume 31")');
  time.fire();
  assert.equal(c.$("#toast").hidden, true, "and gone for good after that");
  press(c, "z", { ctrlKey: true });
  assert.equal(c.callsTo("/api/queue/undo").length, 0);
});

test("playing something with nothing to bring back ends the Undo from before", async (t) => {
  const c = await boot();
  t.after(c.close);
  const time = timers(c);
  c.run('toast("Playing Rumours", { zone_id: "z1", id: "u1" })');
  c.run('feedback({ undo: null }, "Playing Tusk")');
  time.fire();
  assert.equal(c.$("#toast").hidden, true);
});

test("says when only part came back, and offers it again only when it can still work", async (t) => {
  let answer = { ok: true, restored: 200, total: 1340 };
  const c = await boot({ "/api/queue/undo": () => answer });
  t.after(c.close);
  const go = async () => { await playAlbum(c); c.click(button(c)); await c.until(() => c.text("#toast span") !== "Putting your queue back…"); };
  await go();
  assert.equal(c.text("#toast"), "Put back 200 of 1,340 tracks");
  answer = { __status: 409, body: { error: "That can’t be undone any more" } };
  await go();
  assert.equal(c.text("#toast"), "That can’t be undone any more");
  answer = { __status: 500, body: { error: "Roon is busy" } };
  await go();
  assert.equal(c.text("#toast span"), "Roon is busy");
  assert.ok(button(c), "try again");
});

test("a message can't put HTML in the page", async (t) => {
  const c = await boot();
  t.after(c.close);
  c.run('toast("<img src=x> & Sons", { zone_id: "z1", id: "u1" })');
  assert.equal(c.$("#toast img"), null);
  assert.equal(c.text("#toast span"), "<img src=x> & Sons");
});
