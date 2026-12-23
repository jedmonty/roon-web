"use strict";
// Cover and artist images: Roon's own image service (/api/image) and the
// Core's web server, which serves the internal protocol's images (/api/dimage).

const fs = require("fs");
const path = require("path");
const express = require("express");
const deep = require("../deeproon");
const { state, DATA_DIR } = require("../lib/context");
const { requireCore } = require("../lib/http");
const { Memo } = require("../lib/memo");

const router = express.Router();

// Images that come from the internal protocol live on the Core's own web server,
// always at full size (often 1000+ px and 0.3–0.7 MB). Lists show them small,
// so ?w=N returns a WebP shrunk to fit N×N (rounded up to one of THUMB_SIZES),
// made once and kept in DATA_DIR/thumbs. WebP at quality 75 is about a third
// smaller than the JPEG (quality 82) used before, and looks the same at these
// sizes. Without sharp, the original is sent.
let sharp = null;
try { sharp = require("sharp"); sharp.cache(false); } catch (e) { console.warn(`[images] sharp unavailable, covers stay full size: ${e.message}`); }
const THUMB_SIZES = [64, 128, 256, 400, 640, 1280]; // 1280: genre page banners
const THUMB_DIR = path.join(DATA_DIR, "thumbs");
const thumbPending = new Map(); // "key_w" -> Promise<Buffer>
const coreImageUrl = (key) => `http://${deep.coreAddress}:9330/image/${key}.jpg`;

async function coreImage(key) {
  const r = await fetch(coreImageUrl(key), { signal: AbortSignal.timeout(20000) });
  if (!r.ok) { const e = new Error("not found"); e.status = 404; throw e; }
  return { type: r.headers.get("content-type") || "image/jpeg", body: Buffer.from(await r.arrayBuffer()) };
}
// The next size up made before (at least half as large again), to make a smaller one from: the Core isn't asked for the whole picture again.
async function largerThumb(key, w) {
  for (const s of THUMB_SIZES) if (s >= w * 1.5) { try { return await fs.promises.readFile(path.join(THUMB_DIR, `${key}_${s}.webp`)); } catch { /* not that one */ } }
  return null;
}
async function thumbnail(key, w) {
  const file = path.join(THUMB_DIR, `${key}_${w}.webp`);
  try { return await fs.promises.readFile(file); } catch { /* not made yet */ }
  const id = `${key}_${w}`;
  if (!thumbPending.has(id)) {
    thumbPending.set(id, (async () => {
      const body = (await largerThumb(key, w)) || (await coreImage(key)).body;
      const out = await sharp(body).resize(w, w, { fit: "inside", withoutEnlargement: true }).webp({ quality: 75, effort: 5 }).toBuffer();
      await fs.promises.mkdir(THUMB_DIR, { recursive: true });
      await fs.promises.writeFile(file, out).catch(() => {});
      return out;
    })().finally(() => thumbPending.delete(id)));
  }
  return thumbPending.get(id);
}

// Does the Core really serve this image? (Roon sometimes lists keys it can't.)
// Answers are remembered for a day; each check gives up after 5 s, and one
// that timed out or couldn't reach the Core isn't remembered.
const imageOk = new Memo({ max: 5000 });
function coreImageExists(key) {
  if (!key || !deep.coreAddress) return Promise.resolve(false);
  return imageOk.get(key, 86400000, async () => {
    const ac = new AbortController();
    const r = await fetch(coreImageUrl(key), { signal: AbortSignal.any([ac.signal, AbortSignal.timeout(5000)]) });
    ac.abort(); // only the status matters
    return r.ok;
  }).catch(() => false);
}

// The thumbnails folder would only ever grow (every cover ever shown, in each
// size asked for). At start-up, thumbnails not made or used for 90 days go,
// and so do JPEG ones from before thumbnails were WebP (never used again);
// any still needed are simply made again.
async function pruneThumbs(maxAgeDays = 90) {
  let names;
  try { names = await fs.promises.readdir(THUMB_DIR); } catch { return 0; } // none yet
  const cutoff = Date.now() - maxAgeDays * 86400000;
  let removed = 0;
  for (const n of names) {
    const m = /^[a-z0-9]+_\d+\.(jpg|webp)$/i.exec(n);
    if (!m) continue;
    const file = path.join(THUMB_DIR, n);
    try {
      const st = await fs.promises.stat(file);
      if (m[1].toLowerCase() === "jpg" || Math.max(st.mtimeMs, st.atimeMs) < cutoff) { await fs.promises.unlink(file); removed++; }
    } catch { /* gone already */ }
  }
  if (removed) console.log(`[images] removed ${removed} old thumbnails (unused for ${maxAgeDays} days, or JPEGs from before WebP)`);
  return removed;
}

router.get("/api/dimage/:key", async (req, res) => {
  const key = req.params.key;
  if (!/^[a-z0-9]+$/i.test(key) || !deep.coreAddress) return res.status(404).end();
  const want = Number(req.query.w) || 0;
  const w = want > 0 ? THUMB_SIZES.find((s) => s >= want) || THUMB_SIZES[THUMB_SIZES.length - 1] : 0;
  res.set("Cache-Control", "public, max-age=2592000, immutable");
  try {
    if (w && sharp) {
      try { res.set("Content-Type", "image/webp"); return res.end(await thumbnail(key, w)); }
      catch (e) { if (e.status === 404) throw e; /* a file sharp can't read: send it as it is */ }
    }
    const img = await coreImage(key);
    res.set("Content-Type", img.type);
    res.end(img.body);
  } catch (e) { res.status(e.status || 502).end(); }
});

const sizeOf = (asked, usual) => Math.max(1, Math.min(2000, Math.round(Number(asked)) || usual));
router.get("/api/image/:key", requireCore, (req, res) => {
  if (!/^[\w-]+$/.test(req.params.key)) return res.status(404).end();
  const w = sizeOf(req.query.w, 300), h = sizeOf(req.query.h, w);
  state.image.get_image(req.params.key, { scale: "fit", width: w, height: h, format: "image/jpeg" }, (err, type, body) => {
    if (err) return res.status(404).end();
    res.set("Content-Type", type);
    res.set("Cache-Control", "public, max-age=604800, immutable");
    res.end(body);
  });
});

module.exports = { router, coreImageExists, pruneThumbs, THUMB_DIR };
