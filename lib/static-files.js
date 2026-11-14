"use strict";
// The website's own files (public/), with caching that's safe to be generous
// with. index.html links app.css and each script with a content stamp
// (app.css?v=ab12cd34ef, see deploy/stamp-site.ps1). A file asked for with the
// stamp of what it holds now can be kept by the browser for good: when the
// file changes, so does its stamp, and the page asks for the new address.
// Anything else (index.html itself, or a stamp that no longer matches because
// a file was edited without re-stamping) is checked with the connector every
// time, so a browser can never get stuck on an old copy.

const crypto = require("crypto");
const fs = require("fs");
const express = require("express");

const KEEP = "public, max-age=31536000, immutable";
const CHECK = "no-cache";

// The stamp of a file as it is now: the first 10 hex digits of its SHA-256,
// as stamp-site.ps1 makes them. Worked out again only when the file changes.
const stamps = new Map(); // path -> { mtimeMs, size, stamp }
function stampOf(file, stat) {
  const hit = stamps.get(file);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.stamp;
  const stamp = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 10);
  stamps.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, stamp });
  return stamp;
}

function staticFiles(dir) {
  return express.static(dir, {
    setHeaders(res, file, stat) {
      const v = res.req && res.req.query ? res.req.query.v : null;
      let keep = false;
      if (typeof v === "string" && v) { try { keep = v === stampOf(file, stat); } catch { /* unreadable: just don't cache */ } }
      res.setHeader("Cache-Control", keep ? KEEP : CHECK);
    },
  });
}

module.exports = { staticFiles, stampOf };
