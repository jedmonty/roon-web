"use strict";
// Roon Web: Changing the queue in its drawer: the ✕ takes a track out, the
// handle moves it (drag it, or the arrow keys when it has the focus).
// Plain script sharing one global scope with the others; index.html loads them in order.

const QueueEdit = {
  pending: 0,   // edits on their way; the list already shows them
  held: null,   // a queue that arrived meanwhile: shown when they're done
  drag: null,   // the drag under way
};
const queueBusy = () => QueueEdit.pending > 0 || !!QueueEdit.drag;
// The connector can change the first 200 rows (as many as Deep Roon lists).
const QUEUE_EDIT_MAX = 200;

function queueEditRowHTML(q, idx, html) {
  if (idx === 0 || idx >= QUEUE_EDIT_MAX) return `<div class="qrow">${html}</div>`;
  const title = esc(clean((q.two_line || q.one_line).line1)), id = esc(q.queue_item_id);
  return `<div class="qrow edit" data-row="${id}">
      <button class="q-grip" data-grip="${id}" title="Drag to move" aria-label="Move ${title}, number ${idx} up next. Use the up and down arrow keys">${icon("grip")}</button>
      ${html}
      <button class="icon-btn q-remove" data-action="queue-remove" data-id="${id}" title="Remove from the queue" aria-label="Remove ${title} from the queue">${icon("close")}</button>
    </div>`;
}

// A queue from the connector: shown now, or after the edit under way.
function holdQueue(msg) {
  if (!queueBusy()) return false;
  QueueEdit.held = msg;
  return true;
}
function releaseQueue() {
  if (queueBusy() || !QueueEdit.held) return;
  const msg = QueueEdit.held;
  QueueEdit.held = null;
  ON_MESSAGE.queue(msg);
}

// Show the edit at once, then send it. If Roon refuses, the real queue comes back.
async function editQueue(items, path, body) {
  const zoneId = S.zoneId;
  NowPlaying.queue = { zoneId, items };
  QueueEdit.pending++;
  renderQueue();
  renderNowPlaying();
  let failed = false;
  try { await api(path, { zone_id: zoneId, ...body }); }
  catch (e) { failed = true; toast(e.message); }
  QueueEdit.pending--;
  releaseQueue();
  if (failed) requestQueue();
}
const queueNow = () => (NowPlaying.queue.zoneId === S.zoneId && NowPlaying.queue.items) || [];

function removeQueued(id) {
  const items = queueNow(), i = items.findIndex((q) => q.queue_item_id === id);
  if (i < 1) return;
  editQueue(items.filter((q) => q.queue_item_id !== id), "/api/queue/remove", { queue_item_id: id });
  // Keep the keyboard's place: the next track's ✕, or the last one's.
  const buttons = $("#queueDrawer").querySelectorAll(".q-remove");
  const next = buttons[Math.min(i - 1, buttons.length - 1)];
  if (next) next.focus({ preventScroll: true });
}

// Move a track to place `to` in the list (0 is the playing track).
function moveQueued(id, to) {
  const items = queueNow(), from = items.findIndex((q) => q.queue_item_id === id);
  if (from < 1) return;
  const rest = items.filter((q) => q.queue_item_id !== id);
  to = Math.max(1, Math.min(to, rest.length, QUEUE_EDIT_MAX - 1));
  if (to === from) return;
  const before = to < rest.length ? { before_id: rest[to].queue_item_id } : { after_id: rest[to - 1].queue_item_id };
  editQueue([...rest.slice(0, to), items[from], ...rest.slice(to)], "/api/queue/move", { queue_item_id: id, ...before });
}

/* ---------- dragging ---------- */

const queueRows = () => [...$("#queueDrawer").querySelectorAll(".qrow.edit")];
function dragQueueTo(y) {
  const d = QueueEdit.drag;
  d.y = y;
  d.row.style.transform = `translateY(${y - d.startY + d.body.scrollTop - d.startScroll}px)`;
  // It goes before the first other row whose middle is below the pointer.
  const others = queueRows().filter((r) => r !== d.row);
  const at = others.findIndex((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
  d.to = (at < 0 ? others.length : at) + 1;
  others.forEach((r, i) => {
    r.classList.toggle("drop-before", i === at);
    r.classList.toggle("drop-after", at < 0 && i === others.length - 1);
  });
}
// Held near the top or bottom edge, the list scrolls.
function dragQueueScroll() {
  const d = QueueEdit.drag;
  if (!d) return;
  const b = d.body.getBoundingClientRect(), edge = 48;
  const step = d.y < b.top + edge ? -8 : d.y > b.bottom - edge ? 8 : 0;
  if (step) {
    const was = d.body.scrollTop;
    d.body.scrollTop = Math.max(0, Math.min(was + step, d.scrollMax)); // the dragged row mustn't stretch the list
    if (d.body.scrollTop !== was) dragQueueTo(d.y);
  }
  d.frame = requestAnimationFrame(dragQueueScroll);
}
function endQueueDrag(drop) {
  const d = QueueEdit.drag;
  if (!d) return;
  QueueEdit.drag = null;
  cancelAnimationFrame(d.frame);
  d.row.classList.remove("dragging");
  d.row.style.transform = "";
  for (const r of queueRows()) r.classList.remove("drop-before", "drop-after");
  // A queue that came in meanwhile is shown first; the move is worked out on it.
  const nextId = d.to ? (d.ids.filter((id) => id !== d.id)[d.to - 1] ?? null) : undefined;
  releaseQueue();
  if (!drop || nextId === undefined) return;
  const rest = queueNow().filter((q) => q.queue_item_id !== d.id);
  const at = nextId === null ? rest.length : rest.findIndex((q) => q.queue_item_id === nextId);
  if (at > 0) moveQueued(d.id, at);
}

$("#queueDrawer").addEventListener("pointerdown", (e) => {
  const grip = e.target.closest("[data-grip]");
  if (!grip || e.button || QueueEdit.drag) return;
  const row = grip.closest(".qrow"), body = grip.closest(".drawer-body");
  QueueEdit.drag = {
    id: Number(grip.dataset.grip), row, body, pointer: e.pointerId, startY: e.clientY, y: e.clientY, to: null,
    startScroll: body.scrollTop, scrollMax: body.scrollHeight - body.clientHeight,
    ids: queueRows().map((r) => Number(r.dataset.row)),
  };
  grip.setPointerCapture(e.pointerId);
  row.classList.add("dragging");
  QueueEdit.drag.frame = requestAnimationFrame(dragQueueScroll);
});
const ofDrag = (e) => QueueEdit.drag && QueueEdit.drag.pointer === e.pointerId;
$("#queueDrawer").addEventListener("pointermove", (e) => { if (ofDrag(e)) dragQueueTo(e.clientY); });
$("#queueDrawer").addEventListener("pointerup", (e) => { if (ofDrag(e)) endQueueDrag(true); });
$("#queueDrawer").addEventListener("pointercancel", (e) => { if (ofDrag(e)) endQueueDrag(false); });
$("#queueDrawer").addEventListener("lostpointercapture", (e) => { if (ofDrag(e)) endQueueDrag(false); });

$("#queueDrawer").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && QueueEdit.drag) { e.stopPropagation(); return endQueueDrag(false); }
  const grip = e.target.closest("[data-grip]");
  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!grip || !step || QueueEdit.drag) return;
  e.preventDefault();
  const id = Number(grip.dataset.grip);
  moveQueued(id, queueNow().findIndex((q) => q.queue_item_id === id) + step);
  const again = $("#queueDrawer").querySelector(`[data-grip="${id}"]`); // the list was drawn again
  if (again) again.focus();
});

ACTIONS["queue-remove"] = (a) => removeQueued(Number(a.dataset.id));
