"use strict";
// Images from outside services (artist photos, pictures of albums), served by
// the connector: browsers get an address here, never the service's own. An image
// is fetched the first time it's shown and saved in DATA_DIR/outside-images, so
// it shows again without the service, on every device. Together they take at
// most the size set on the Settings page (100 MB at first); when that's reached,
// the ones that haven't been shown for longest go.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const express = require("express");
const { DATA_DIR } = require("../lib/context");
const { wrap, HttpError } = require("../lib/http");
const external = require("../lib/external");
const settings = require("../lib/shared-settings");

const router = express.Router();

const DIR = path.join(DATA_DIR, "outside-images");
const MB = 1024 * 1024;
const LIMIT = { start: 100, most: 100000 }; // MB
const MAX_IMAGE = 25 * MB;
const UA = "RoonWeb/1.1 (self-hosted Roon remote)";

const isLimit = (n) => Number.isInteger(n) && n >= 0 && n <= LIMIT.most;
const limitMb = () => (isLimit(settings.data.image_cache_mb) ? settings.data.image_cache_mb : LIMIT.start);

/* ---------- addresses ---------- */

// Only links the connector found itself have an address, so nobody can have it fetch something else.
const links = new Map(); // id -> the service's link
const idOf = (url) => crypto.createHash("sha256").update(url).digest("hex").slice(0, 32);
function address(url) {
  if (!/^https:\/\//.test(url)) return url;
  const id = idOf(url);
  links.set(id, url);
  return `/api/outside-image/${id}`;
}
// After a restart, a page still open can ask for an address given out before: the
// features say which links they have on disk, and those are read the first time one is missing.
const onDisk = [];
const addLinks = (list) => onDisk.push(list);
function linkOf(id) {
  if (!links.has(id)) for (const list of onDisk.splice(0)) for (const url of list()) if (typeof url === "string") address(url);
  return links.get(id);
}

/* ---------- the saved images ---------- */

// What an image really is, by its first bytes. Nothing else is served: from the
// connector's own address, an SVG or a page could run code.
function kindOf(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "png";
  const head = b.toString("latin1", 0, 12);
  if (/^GIF8[79]a/.test(head)) return "gif";
  if (head.startsWith("RIFF") && head.endsWith("WEBP")) return "webp";
  return null;
}
const TYPES = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };
const FILE = /^([0-9a-f]{32})\.(jpg|png|gif|webp)$/;

const saved = new Map(); // id -> { kind, size, at }, the one shown longest ago first
let total = 0;
// What's there from before, by when each was last shown (the file's time).
const ready = (async () => {
  let names = [];
  try { names = await fs.promises.readdir(DIR); } catch { return; } // none yet
  const found = [];
  for (const n of names) {
    const m = FILE.exec(n), file = path.join(DIR, n);
    if (m) { try { const st = await fs.promises.stat(file); found.push([m[1], { kind: m[2], size: st.size, at: st.mtimeMs }]); } catch { /* gone */ } }
    else if (/^[0-9a-f]{32}\.\w+\.tmp$/.test(n)) await fs.promises.unlink(file).catch(() => {}); // cut short by a stop
  }
  for (const [id, f] of found.sort((a, b) => a[1].at - b[1].at)) { saved.set(id, f); total += f.size; }
  trim();
})();

const fileOf = (id, f) => path.join(DIR, `${id}.${f.kind}`);
function forget(id) {
  const f = saved.get(id);
  if (!f) return;
  saved.delete(id);
  total -= f.size;
  fs.promises.unlink(fileOf(id, f)).catch(() => {});
}
function trim() {
  const most = limitMb() * MB;
  for (const id of saved.keys()) {
    if (total <= most) return;
    forget(id);
  }
}
async function save(id, kind, body) {
  if (body.length > limitMb() * MB) return; // it would push everything else out and still not fit
  const f = { kind, size: body.length, at: Date.now() }, file = fileOf(id, f);
  try {
    await fs.promises.mkdir(DIR, { recursive: true });
    await fs.promises.writeFile(`${file}.tmp`, body);
    await fs.promises.rename(`${file}.tmp`, file);
  } catch (e) { return console.warn(`[outside images] couldn't save one: ${e.message}`); } // shown all the same
  if (saved.has(id)) total -= saved.get(id).size;
  saved.delete(id);
  saved.set(id, f);
  total += f.size;
  trim();
}
async function fromDisk(id) {
  const f = saved.get(id);
  if (!f) return null;
  let body;
  try { body = await fs.promises.readFile(fileOf(id, f)); } catch { if (saved.get(id) === f) forget(id); return null; } // someone deleted it
  if (saved.get(id) !== f) return { kind: f.kind, body }; // pushed out just now
  saved.delete(id); // to the end: shown last
  saved.set(id, f);
  if (Date.now() - f.at > 60000) { f.at = Date.now(); fs.promises.utimes(fileOf(id, f), new Date(), new Date()).catch(() => {}); }
  return { kind: f.kind, body };
}

async function readUpTo(r, most) {
  if (Number(r.headers.get("content-length")) > most) throw new Error("too large");
  const parts = [];
  let size = 0;
  for await (const part of r.body) {
    size += part.length;
    if (size > most) throw new Error("too large");
    parts.push(part);
  }
  return Buffer.concat(parts);
}
const pending = new Map(); // id -> the download under way, shared by everyone who wants it
function download(id, url) {
  if (!pending.has(id)) {
    pending.set(id, (async () => {
      const r = await external.outside(url, { headers: { "User-Agent": UA, Accept: "image/*" }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = await readUpTo(r, MAX_IMAGE), kind = kindOf(body);
      if (!kind) throw new Error("not an image");
      await save(id, kind, body);
      return { kind, body };
    })().finally(() => pending.delete(id)));
  }
  return pending.get(id);
}

router.get("/api/outside-image/:id", wrap(async (req, res) => {
  const id = req.params.id;
  res.set("Cache-Control", "no-store"); // unless it's found
  if (!external.isOn() || !/^[0-9a-f]{32}$/.test(id)) return res.status(404).end();
  await ready;
  let im = await fromDisk(id);
  if (!im) {
    const url = linkOf(id);
    if (!url) return res.status(404).end();
    try { im = await download(id, url); } catch (e) {
      if (!e.externalOff) console.warn(`[outside images] ${new URL(url).host}: ${e.message}`);
      return res.status(502).end();
    }
  }
  res.set({ "Content-Type": TYPES[im.kind], "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=604800, immutable" });
  res.end(im.body);
}));

/* ---------- the size, on the Settings page ---------- */

const state = async () => { await ready; return { limit_mb: limitMb(), used_mb: Math.round((total / MB) * 10) / 10, images: saved.size }; };
router.get("/api/image-cache", wrap(async (req, res) => res.json(await state())));
router.post("/api/image-cache", wrap(async (req, res) => {
  const n = (req.body || {}).limit_mb;
  if (!isLimit(n)) throw new HttpError(400, `Give a whole number of MB, from 0 to ${LIMIT.most}`);
  await ready;
  settings.data.image_cache_mb = n;
  settings.save();
  trim();
  res.json(await state());
}));

module.exports = { router, address, addLinks, kindOf };
