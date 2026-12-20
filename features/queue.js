"use strict";
// Editing a zone's queue: taking a track out, or moving it. The official API
// can't do either, so it goes through Deep Roon, whose rows carry an id of
// their own (`item`). Roon's two ids for the same row aren't known to be the
// same, so a row is looked up by its place in the queue and checked by title,
// its neighbours' too: an edit hits the track that was meant, or nothing.

const express = require("express");
const deep = require("../deeproon");
const { state } = require("../lib/context");
const { requireCore, wrap, HttpError, NO_DEEP, zoneOf } = require("../lib/http");
const { norm } = require("../lib/text");

const router = express.Router();
const DEEP_MAX = 200; // rows roon_queue gives at most
const EDIT = { tries: 3, waitMs: 400 }; // the tests shorten the wait

const titleOf = (q) => norm(((q && (q.two_line || q.one_line)) || {}).line1);
// Roon's own title can be longer (a work and its movement), so one within the other counts.
const sameTitle = (ours, theirs) => !!ours && !!theirs && (ours === theirs || ours.includes(theirs) || theirs.includes(ours));

// Deep Roon's row for our queue's row `i`, or null. Usually it's in the same
// place; when a track has just ended, one side is a row or two behind.
function matchRow(items, i, rows) {
  const fits = (k, j, must) => {
    const ours = titleOf(items[k]), theirs = norm((rows[j] || {}).title);
    return ours && theirs ? sameTitle(ours, theirs) : !must; // an unknown neighbour says nothing
  };
  for (const shift of [0, -1, 1, -2, 2]) {
    const j = i + shift;
    if (j < 1 || !rows[j] || !rows[j].item) continue; // row 0 is playing
    if (fits(i, j, true) && fits(i - 1, j - 1) && fits(i + 1, j + 1)) return { n: j + 1, item: String(rows[j].item) };
  }
  return null;
}

// Deep Roon's rows for these queue_item_ids. Asked again a moment later when
// the two sides don't agree (a track ended, or an edit just before this one).
async function findRows(zone, ids) {
  for (let attempt = 1; ; attempt++) {
    const q = state.queues.get(zone.zone_id); // kept up to date while a tab shows the queue (lib/live.js)
    const items = q && q.ready ? [...q.items] : [];
    const at = ids.map((id) => items.findIndex((x) => x.queue_item_id === id));
    if (at.includes(0)) throw new HttpError(400, "That track is playing now");
    if (Math.max(...at) >= DEEP_MAX) throw new HttpError(400, `Only the first ${DEEP_MAX} tracks of the queue can be changed`);
    if (!at.includes(-1)) {
      const r = await deep.call("roon_queue", { zone: zone.display_name, limit: Math.min(DEEP_MAX, Math.max(...at) + 4) });
      const found = at.map((i) => matchRow(items, i, r.rows || []));
      if (found.every(Boolean) && new Set(found.map((f) => f.item)).size === found.length) return found;
    }
    if (attempt >= EDIT.tries) throw new HttpError(409, "The queue has changed in Roon. Try again");
    await new Promise((r) => setTimeout(r, EDIT.waitMs));
  }
}

// One edit at a time: each starts from the queue the one before it left.
let last = Promise.resolve();
const inTurn = (fn) => { const p = last.then(fn); last = p.catch(() => {}); return p; };

const idIn = (b, field) => {
  if (!Number.isSafeInteger(b[field])) throw new HttpError(400, `“${field}” must be a queue_item_id`);
  return b[field];
};
const edit = (fn) => [requireCore, wrap(async (req, res) => {
  const b = req.body || {};
  const zone = zoneOf(b.zone_id);
  if (!deep.ready) throw new HttpError(503, "Changing the queue needs Deep Roon, which isn’t running", NO_DEEP);
  await inTurn(fn(b, zone));
  res.json({ ok: true });
})];

router.post("/api/queue/remove", ...edit((b, zone) => {
  const id = idIn(b, "queue_item_id");
  return async () => {
    const [row] = await findRows(zone, [id]);
    await deep.call("roon_queue_remove", { zone: zone.display_name, ns: [row.n], items: [row.item] });
  };
}));

// Give before_id or after_id: the track it goes next to.
router.post("/api/queue/move", ...edit((b, zone) => {
  const where = b.before_id !== undefined ? "before" : "after";
  const id = idIn(b, "queue_item_id"), to = idIn(b, `${where}_id`);
  if (id === to) throw new HttpError(400, "A track can’t go next to itself");
  return async () => {
    const [row, next] = await findRows(zone, [id, to]);
    await deep.call("roon_queue_move", { zone: zone.display_name, n: row.n, to: next.n, where, item: row.item, to_item: next.item });
  };
}));

module.exports = { router, matchRow, sameTitle, EDIT, DEEP_MAX };
