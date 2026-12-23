"use strict";
// "Enable external sources" on the Settings page: one setting for every
// browser, kept in settings.json, on until someone turns it off. Off, nothing
// is asked of the internet and nothing found there before is shown. (The page
// itself never loads anything from other sites.)

const path = require("path");
const express = require("express");
const { ROOT, broadcast } = require("../lib/context");
const { wrap, HttpError } = require("../lib/http");
const store = require("../lib/shared-settings");
const external = require("../lib/external");
const { sitePage } = require("../lib/site-page");

const router = express.Router();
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

// The page's own mark that they're off (public/js/external.js reads it).
const withoutInternet = (html) => html.replace(/<html\b/, '<html data-external="off"');
// Goes before the site's files
const page = sitePage(path.join(ROOT, "public"), (html) => (external.isOn() ? html : withoutInternet(html)));

module.exports = { router, page, message };
