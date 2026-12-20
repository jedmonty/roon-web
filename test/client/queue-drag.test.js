"use strict";
// Moving a track in the queue by dragging its handle: where it would land is marked, the list
// scrolls at its edges, and letting go (or breaking off) does what it should.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");

const item = (n) => ({ queue_item_id: n, length: 200, image_key: null, one_line: { line1: `Song ${n}` }, two_line: { line1: `Song ${n}`, line2: "Someone" } });
const queue = (...ids) => ids.map(item);
const ROW = 50; // px; the list starts at the top of the screen

async function boot() {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/queue/move": () => ({ ok: true }) } });
  c.click('#transportButtons [data-action="queue"]');
  c.push({ type: "queue", zone_id: "z1", items: queue(1, 2, 3, 4) });
  const body = c.$("#queueDrawer .drawer-body"), frames = [];
  c.place(body, { left: 0, top: 0, width: 300, height: 400 });
  Object.defineProperty(body, "clientHeight", { value: 400, configurable: true });
  Object.defineProperty(body, "scrollHeight", { value: 900, configurable: true });
  c.window.requestAnimationFrame = (f) => frames.push(f);
  c.window.cancelAnimationFrame = () => { frames.length = 0; };
  const layOut = () => c.$$("#queueDrawer .qrow").forEach((r, i) => c.place(r, { left: 0, top: i * ROW, width: 300, height: ROW }));
  layOut();
  const pointer = (type, y, { on = c.$("#queueDrawer"), id = 1, button = 0 } = {}) => {
    const e = new c.window.MouseEvent(type, { bubbles: true, cancelable: true, clientY: y, button });
    e.pointerId = id;
    on.dispatchEvent(e);
  };
  const grab = (id, y, o) => { const g = c.$(`[data-grip="${id}"]`); g.setPointerCapture = () => {}; pointer("pointerdown", y, { on: g, ...o }); };
  return { c, body, frames, pointer, grab, layOut, moves: () => c.callsTo("/api/queue/move").map((x) => x.body), shown: () => c.$$("#queueDrawer .qitem .t").map((x) => x.textContent.slice(5)).join("") };
}

test("dragged down past the others: marked where it lands, shown there at once, and sent", async (t) => {
  const { c, grab, pointer, moves, shown } = await boot();
  t.after(c.close);
  grab(2, 75);
  const row = c.$('[data-row="2"]');
  assert.ok(row.classList.contains("dragging"));
  pointer("pointermove", 130);
  assert.equal(row.style.transform, "translateY(55px)");
  assert.deepEqual(c.$$(".drop-before, .drop-after").map((r) => r.dataset.row), ["4"]);
  assert.ok(c.$('[data-row="4"]').classList.contains("drop-before"));
  pointer("pointermove", 190);
  assert.ok(c.$('[data-row="4"]').classList.contains("drop-after"), "after the last");
  pointer("pointermove", 60, { id: 7 }); // another finger
  assert.ok(c.$('[data-row="4"]').classList.contains("drop-after"));
  pointer("pointerup", 190);
  await c.until(() => moves().length);
  assert.deepEqual(moves(), [{ zone_id: "z1", queue_item_id: 2, after_id: 4 }]);
  assert.equal(shown(), "1342");
  assert.equal(c.$$(".drop-before, .drop-after, .dragging").length, 0);
});

test("dragged up, it goes before the track it's over, but never above the playing one", async (t) => {
  const { c, grab, pointer, moves, shown } = await boot();
  t.after(c.close);
  grab(4, 175);
  pointer("pointermove", 5);
  pointer("pointerup", 5);
  await c.until(() => moves().length);
  assert.deepEqual(moves(), [{ zone_id: "z1", queue_item_id: 4, before_id: 2 }]);
  assert.equal(shown(), "1423");
});

test("nothing moves when it's let go where it was, not moved at all, broken off, or Esc is pressed", async (t) => {
  const { c, grab, pointer, moves, shown } = await boot();
  t.after(c.close);
  grab(3, 125); pointer("pointerup", 125);
  grab(3, 125); pointer("pointermove", 128); pointer("pointerup", 128);
  grab(3, 125); pointer("pointermove", 60); pointer("pointercancel", 60);
  grab(3, 125); pointer("pointermove", 60); pointer("lostpointercapture", 60);
  grab(3, 125); pointer("pointermove", 60);
  c.$('[data-grip="3"]').dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  pointer("pointerup", 60);
  grab(3, 125, { button: 2 });
  assert.equal(c.run("QueueEdit.drag"), null, "the other mouse button doesn't drag");
  await tick(20);
  assert.deepEqual(moves(), []);
  assert.equal(shown(), "1234");
  assert.equal(c.$("#queueDrawer").hidden, false, "Esc ended the drag, and left the panel open");
});

test("held near the top or bottom edge, the list scrolls, as far as it goes", async (t) => {
  const { c, body, frames, grab, pointer } = await boot();
  t.after(c.close);
  grab(2, 75);
  const run = (n) => { for (let i = 0; i < n; i++) frames.splice(0).forEach((f) => f()); };
  run(2);
  assert.equal(body.scrollTop, 0, "not in the middle");
  pointer("pointermove", 390);
  run(3);
  assert.equal(body.scrollTop, 24);
  assert.equal(c.$('[data-row="2"]').style.transform, "translateY(339px)", "the row stays under the pointer");
  run(200);
  assert.equal(body.scrollTop, 500);
  pointer("pointermove", 10);
  run(300);
  assert.equal(body.scrollTop, 0);
  pointer("pointercancel", 10);
  run(1);
  assert.equal(frames.length, 0, "and it stops");
});

test("a track that ends while you drag: the new queue waits, and the move is worked out on it", async (t) => {
  const { c, grab, pointer, moves, shown } = await boot();
  t.after(c.close);
  grab(4, 175);
  pointer("pointermove", 110); // before 3
  c.push({ type: "queue", zone_id: "z1", items: queue(2, 3, 4) });
  assert.equal(shown(), "1234", "not redrawn under your hand");
  pointer("pointerup", 110);
  await c.until(() => moves().length);
  assert.deepEqual(moves(), [{ zone_id: "z1", queue_item_id: 4, before_id: 3 }]);
  assert.equal(shown(), "243");
});
