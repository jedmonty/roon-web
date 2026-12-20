"use strict";
// Leaving repeated pictures out of the Now Playing slideshow (lib/photo-compare.js,
// lib/artist-photos.js, features/now-playing.js). Photos are made here with sharp,
// so nothing goes on the network.
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { photoPrint, likeness, sameImage, keepDistinct } = require("../../lib/photo-compare");
const { findArtistPhotos } = require("../../lib/artist-photos");
const { startServer, stopServer } = require("../helpers/server");

test.after(stopServer);

// A "photo": a smooth picture drawn from a seed, as a JPEG of the given size.
function photo(seed, w, h, { quality = 90, tint = 0 } = {}) {
  const W = 64, H = 48, px = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = 128 + 90 * Math.sin((x + seed * 7) / (5 + seed)) * Math.cos((y - seed * 3) / (4 + (seed % 3)));
    const i = (y * W + x) * 3;
    px[i] = Math.max(0, Math.min(255, v + tint)); px[i + 1] = Math.max(0, Math.min(255, v * .8)); px[i + 2] = Math.max(0, Math.min(255, 255 - v));
  }
  return sharp(px, { raw: { width: W, height: H, channels: 3 } }).resize(w, h, { fit: "fill" }).jpeg({ quality }).toBuffer();
}

// A fingerprint made by hand: 256 grey pixels in a wave set by `seed`, a little
// noise added for a near copy.
const fp = (seed, noise = 0) => Buffer.from(Array.from({ length: 256 }, (_, i) =>
  Math.max(0, Math.min(255, Math.round(128 + 100 * Math.sin((i * seed) / 7) + noise * (((i * 37) % 11) - 5)))))).toString("base64");

test("the same picture at another size, quality or tint, or with a name over it, matches; a different picture doesn't", async () => {
  const a = await photoPrint(await photo(1, 1600, 1200));
  assert.equal(a.width, 1600); assert.equal(a.height, 1200);
  assert.equal(Buffer.from(a.hash, "base64").length, 256, "16×16 grey pixels");
  const named = await photoPrint(await sharp(await photo(1, 1600, 1200)).composite([{ input: Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><text x="900" y="1050" font-size="160" font-family="sans-serif" fill="#fff">NAME</text></svg>') }]).jpeg().toBuffer());
  assert.ok(sameImage(a, named), "a name printed over it: the same");
  const smaller = await photoPrint(await photo(1, 640, 480, { quality: 60 }));
  const tinted = await photoPrint(await photo(1, 1000, 750, { tint: 25 }));
  const other = await photoPrint(await photo(4, 1600, 1200));
  assert.ok(likeness(a.hash, smaller.hash) > .75, "resized and recompressed: the same");
  assert.ok(sameImage(a, tinted), "slightly recoloured: the same");
  assert.equal(sameImage(a, other), false, "another picture");
  assert.ok(likeness(a.hash, other.hash) < .5);
  assert.ok(Math.abs(likeness(a.hash, a.hash) - 1) < 1e-9);
  assert.equal(likeness(fp(1), Buffer.alloc(256, 90).toString("base64")), 0, "a flat grey picture matches nothing");
  assert.equal(likeness(fp(1), Buffer.alloc(10).toString("base64")), 0, "fingerprints of another kind don't compare");
  assert.equal(await photoPrint(Buffer.from("not an image")), null);
});

test("keepDistinct keeps one of each picture, the biggest copy, where it first appeared; unmeasured photos all stay", () => {
  const h1 = fp(1), h1b = fp(1, 6), h2 = fp(3);
  assert.ok(likeness(h1, h1b) > .75 && likeness(h1, h2) < .3, "(the made-up fingerprints are what they say)");
  const kept = keepDistinct([
    { id: "a", width: 600, height: 600, hash: h1 },
    { id: "b", width: 1000, height: 800, hash: h2 },
    { id: "c" }, { id: "d" },
    { id: "e", width: 1200, height: 1200, hash: h1b }, // a bigger copy of a
    { id: "f", width: 1000, height: 800, bytes: 900000, hash: h2 }, // same pixels as b, bigger file
  ]);
  assert.deepEqual(kept.map((p) => p.id), ["e", "f", "c", "d"]);
});

test("findArtistPhotos: of photos showing the same picture only the biggest stays, after the 100 KB filter", async () => {
  const files = {
    "https://a/small-copy": { bytes: 150000, width: 600, height: 600, hash: fp(1) },
    "https://b/other": { bytes: 300000, width: 1000, height: 1000, hash: fp(3) },
    "https://c/big-copy": { bytes: 500000, width: 1500, height: 1500, hash: fp(1, 4) },
    "https://c/tiny-copy": { bytes: 40000, width: 2000, height: 2000, hash: fp(1) }, // under 100 KB: never in the running
  };
  const r = await findArtistPhotos("X", {
    a: async () => [{ url: "https://a/small-copy", credit: "A" }],
    b: async () => [{ url: "https://b/other", credit: "B" }],
    c: async () => [{ url: "https://c/big-copy", credit: "C", page: "https://c" }, { url: "https://c/tiny-copy", credit: "C" }],
  }, async (url) => files[url]);
  assert.deepEqual(r.images, ["https://c/big-copy", "https://b/other"]);
  assert.equal(r.credits["https://c/big-copy"], "C");
  assert.equal(r.credits["https://a/small-copy"], undefined);
  assert.equal(r.merged, 1);
  assert.deepEqual(r.prints["https://c/big-copy"], { width: 1500, height: 1500, bytes: 500000, hash: fp(1, 4) });
});

test("against Roon's own artist images: the bigger copy stays, a smaller Roon image is hidden, and fingerprints aren't sent", async () => {
  const { state } = await startServer();
  const { forTabs } = require("../../features/now-playing");
  const images = { big: await photo(1, 1600, 1200), small: await photo(2, 500, 375), own: await photo(6, 800, 800) };
  state.image = { get_image: (k, opts, cb) => (images[k] ? cb(false, "image/jpeg", images[k]) : cb("NotFound")) };
  const web = { one: await photo(1, 800, 600), two: await photo(2, 1500, 1125), three: await photo(5, 900, 900) };
  const found = { images: ["https://w/one", "https://w/two", "https://w/three"], credits: {}, pages: {}, sizes: {}, prints: {} };
  for (const [n, buf] of Object.entries(web)) found.prints[`https://w/${n}`] = await photoPrint(buf);
  const r = await forTabs(found, ["big", "small", "own", "missing"]);
  assert.deepEqual(r.images, ["https://w/two", "https://w/three"].map(require("../../features/outside-images").address), "the web copy of Roon's bigger image goes");
  assert.deepEqual(r.hideKeys, ["small"], "Roon's smaller copy is hidden");
  assert.equal(r.prints, undefined);
  const none = await forTabs(found);
  assert.deepEqual(none.images, found.images.map(require("../../features/outside-images").address));
  assert.deepEqual(none.hideKeys, []);
});

test("for an artist's mosaic: the largest first in pixels, each picture once and none the same as Roon's own, with credits", async () => {
  const { state } = await startServer();
  const { largestPhotos } = require("../../features/now-playing");
  const images = { mine: await photo(6, 1000, 1000), copy: await photo(1, 500, 375) };
  state.image = { get_image: (k, opts, cb) => (images[k] ? cb(false, "image/jpeg", images[k]) : cb("NotFound")) };
  const found = { images: ["https://w/unmeasured", "https://w/small", "https://w/tall", "https://w/one"], credits: { "https://w/tall": "Photo: Ann" }, pages: { "https://w/tall": "https://w/about" }, prints: {
    "https://w/small": await photoPrint(await photo(5, 600, 600)), "https://w/tall": await photoPrint(await photo(2, 1000, 1500)), "https://w/one": await photoPrint(await photo(1, 800, 600)) } };
  const r = await largestPhotos(found, "mine");
  assert.deepEqual(r.map((p) => [p.url, p.width, p.height]), [["https://w/tall", 1000, 1500], ["https://w/one", 800, 600], ["https://w/small", 600, 600], ["https://w/unmeasured", null, null]]);
  assert.deepEqual([r[0].credit, r[0].page], ["Photo: Ann", "https://w/about"]);
  assert.equal(r[0].hash, undefined, "fingerprints stay here");
  assert.deepEqual((await largestPhotos(found, "copy")).map((p) => p.url), ["https://w/tall", "https://w/small", "https://w/unmeasured"], "Roon's own picture isn't in the mosaic too, even when the web's copy is bigger");
  assert.deepEqual(await largestPhotos({ images: [] }), []);
});
