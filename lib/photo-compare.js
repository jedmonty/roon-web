"use strict";
// Telling photos apart for the Now Playing slideshow, so the same picture
// found on two sources (or Roon's own artist image found again on the web)
// shows once. Each photo gets a fingerprint: shrunk to 16×16 grey pixels.
// How alike two photos are is how closely those pixels go up and down
// together (their correlation): a copy at another size, quality or tint, or
// with a name printed over it, comes out above 90%; different photos come out
// near 0%, and rarely above 70% even when they're alike in layout. Over 75%
// counts as the same picture, and only the bigger copy is kept (more pixels,
// then the larger file).

let sharp = null;
try { sharp = require("sharp"); } catch { /* no fingerprints: nothing is merged */ }

const SIDE = 16;
const SAME_ABOVE = 0.75;

// A photo's size and fingerprint (base64 of its 256 grey pixels), or null if
// it can't be read.
async function photoPrint(buf) {
  if (!sharp || !buf || !buf.length) return null;
  try {
    const meta = await sharp(buf).metadata();
    const px = await sharp(buf).rotate().resize(SIDE, SIDE, { fit: "fill" }).grayscale().raw().toBuffer();
    const turned = meta.orientation >= 5; // EXIF says it's shown on its side
    return { width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height, hash: px.subarray(0, SIDE * SIDE).toString("base64") };
  } catch { return null; }
}

// How alike two fingerprints are, from 0 (unrelated, or opposite) to 1 (the same).
function likeness(a, b) {
  const x = Buffer.from(a, "base64"), y = Buffer.from(b, "base64");
  const n = x.length;
  if (!n || n !== y.length) return 0;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; }
  const mx = sx / n, my = sy / n;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; xy += dx * dy; xx += dx * dx; yy += dy * dy; }
  return xx && yy ? Math.max(0, xy / Math.sqrt(xx * yy)) : 0; // a flat grey picture matches nothing
}
const sameImage = (a, b) => !!(a && b && a.hash && b.hash) && likeness(a.hash, b.hash) > SAME_ABOVE;
const bigger = (a, b) => (a.width * a.height) - (b.width * b.height) || (a.bytes || 0) - (b.bytes || 0);

// Photos in order ({ id, width, height, bytes, hash }): one of each picture,
// the biggest copy, in the place where that picture first appeared. Photos
// without a fingerprint are all kept.
function keepDistinct(photos) {
  const kept = [];
  for (const p of photos) {
    const i = kept.findIndex((k) => sameImage(k, p));
    if (i < 0) kept.push(p);
    else if (bigger(p, kept[i]) > 0) kept[i] = p;
  }
  return kept;
}

module.exports = { photoPrint, likeness, sameImage, keepDistinct, SAME_ABOVE };
