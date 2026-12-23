"use strict";
// The page as it's sent to browsers. public/index.html links each of the site's scripts by itself, which
// is how they're written and tested; a browser would fetch those one small batch after another, and
// nothing works until the last is in. So the page sent has them joined, in the same order, as one file:
// js/roon-web.js, made here from the files themselves and made again when one of them changes.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const express = require("express");

const NAME = "js/roon-web.js";
const TAG = /[ \t]*<script src="(js\/[\w-]+\.js)(?:\?[^"]*)?"><\/script>\r?\n?/g;

// change(html): a last change to the page, asked for each time it's sent
function sitePage(dir, change = (html) => html) {
  let made = null; // { files: [{ file, mtimeMs, size }], html, script, stamp }
  const fresh = () => made && made.files.every((f) => { const s = fs.statSync(f.file); return s.mtimeMs === f.mtimeMs && s.size === f.size; });
  function page() {
    if (fresh()) return made;
    const files = [];
    const read = (name) => {
      const file = path.join(dir, name), { mtimeMs, size } = fs.statSync(file);
      files.push({ file, mtimeMs, size });
      return fs.readFileSync(file, "utf8");
    };
    const [head, body] = read("index.html").split(/(?=<body\b)/); // (theme.js, in the head, runs before anything is drawn)
    const parts = [];
    const rest = body.replace(TAG, (m, name) => { parts.push(`/* ${name} */\n${read(name)}`); return ""; });
    const script = parts.join("\n");
    const stamp = crypto.createHash("sha256").update(script).digest("hex").slice(0, 10);
    made = { files, script, stamp, html: head + rest.replace("</body>", () => `  <script src="${NAME}?v=${stamp}"></script>\n</body>`) };
    return made;
  }

  const router = express.Router();
  router.get(["/", "/index.html"], (req, res) => {
    res.set("Cache-Control", "no-cache").type("html").send(change(page().html));
  });
  router.get(`/${NAME}`, (req, res) => {
    const { script, stamp } = page();
    // Asked for by its content, it can be kept for good (as in static-files.js)
    res.set("Cache-Control", req.query.v === stamp ? "public, max-age=31536000, immutable" : "no-cache").type("js").send(script);
  });
  return router;
}

module.exports = { sitePage };
