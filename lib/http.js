"use strict";
// How routes answer: errors with a status, the "needs a Core" guard, and zone
// and output lookups that answer 404 for ones Roon doesn't know.

const { state } = require("./context");

function requireCore(req, res, next) {
  if (!state.core) return res.status(503).json({ error: "Not paired with a Roon Core yet" });
  next();
}

// Errors with a status: 404 unknown zone/output, 409 a list that changed in
// Roon (its item keys are stale), 503 something needed isn't running. The
// message is always in `error` (what older hosted copies of the site read).
class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    if (res.headersSent) return;
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message, ...e.extra });
    // Roon's own word for an item key from a list that has since been rebuilt
    if (/InvalidItemKey/.test(e.message)) return res.status(409).json({ error: "That list has changed in Roon", stale: true });
    res.status(500).json({ error: e.message });
  });
const NO_DEEP = { deep: false }; // marks "needs Deep Roon, which isn't running" (503)

const zoneOf = (id) => {
  const z = state.zones.get(id);
  if (!z) throw new HttpError(404, "Unknown zone");
  return z;
};
const outputOf = (id) => {
  for (const z of state.zones.values()) for (const o of z.outputs || []) if (o.output_id === id) return o;
  throw new HttpError(404, "Unknown output");
};

module.exports = { requireCore, HttpError, wrap, NO_DEEP, zoneOf, outputOf };
