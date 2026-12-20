"use strict";
// "Enable external sources" on the Settings page: one setting for every
// browser, kept in settings.json, on until someone turns it off. Off, nothing
// is asked of the internet and nothing found there before is shown; the page
// itself is served without Google's fonts, and with a policy that keeps the
// browser from loading anything from other sites.

const fs = require("fs");
const path = require("path");
const express = require("express");
const { DATA_DIR, ROOT, broadcast } = require("../lib/context");
const { wrap, HttpError } = require("../lib/http");
const { jsonStore } = require("../lib/json-store");
const external = require("../lib/external");

const router = express.Router();
const store = jsonStore(path.join(DATA_DIR, "settings.json"), { delay: 100, pretty: true });
external.set(store.data.external !== false);

const message = () => ({ type: "external", on: external.isOn() });
router.get("/api/external", (req, res) => res.json({ on: external.isOn() }));
router.post("/api/external", wrap(async (req, res) => {
  const on = (req.body || {}).on;
  if (typeof on !== "boolean") throw new HttpError(400, "“on” must be true or false");
  if (external.set(on)) {
    store.data.external = on;
    store.save();
    console.log(`External sources turned ${on ? "on" : "off"}`);
    broadcast(message()); // every open tab loads the page again if it needs to
  }
  res.json({ on });
}));

// index.html for use without the internet.
function withoutInternet(html) {
  return html
    .replace(/<html\b/, '<html data-external="off"')
    .replace(/[ \t]*<link\b[^>]*https:\/\/fonts\.[^>]*>\r?\n?/g, "")
    .replace(/(http-equiv="Content-Security-Policy" content=")([^"]*)/, (m, start, policy) => start + policy.replace(/ https:[^\s;]*/g, "").replace(/font-src(?=;)/, "font-src 'none'"));
}
// Goes before the site's files: with external sources on, they're served as they are.
const page = express.Router();
page.get(["/", "/index.html"], (req, res, next) => {
  if (external.isOn()) return next();
  fs.readFile(path.join(ROOT, "public", "index.html"), "utf8", (e, html) => {
    if (e) return next(e);
    res.set("Cache-Control", "no-cache").type("html").send(withoutInternet(html));
  });
});

module.exports = { router, page, message, withoutInternet };
