"use strict";
// The Live Radio page: your own stations, and Roon's directory of them all: by category, near you, and the
// popular ones, in one language or without adverts if you like. All through Deep Roon; the filters, and lists
// that aren't of a category, need a small patch (lib/deep-roon-patch.js). Without Deep Roon the page is Roon's
// own list for extensions, which only has your own stations.

const express = require("express");
const deep = require("../deeproon");
const { requireCore, wrap, needDeep, zoneOf, HttpError } = require("../lib/http");
const { dimg } = require("../lib/text");
const { undoable } = require("./undo");
const outsideImages = require("./outside-images");
const external = require("../lib/external");

const router = express.Router();
const MOST = 100; // stations in one answer: the most Deep Roon gives
// Roon's ids are bytes, in hex, of any length: a category's can be a few bytes. (Deep Roon takes a station's
// under 20 characters for a name.)
const CATEGORY = /^([0-9a-f]{2}){1,200}$/i, KEY = /^[0-9a-f]{20,400}$/i;

/* ---------- languages ----------
   Roon wants a language spelled as its stations have it. Those of the stations seen say how that is: by name
   ("English") or by code ("en"). The ones there are to choose from are these, and any others seen. */
const LANGUAGES = { af: "Afrikaans", ar: "Arabic", hy: "Armenian", eu: "Basque", be: "Belarusian", bn: "Bengali", bs: "Bosnian", bg: "Bulgarian", ca: "Catalan",
  zh: "Chinese", hr: "Croatian", cs: "Czech", da: "Danish", nl: "Dutch", en: "English", et: "Estonian", fi: "Finnish", fr: "French", ka: "Georgian", de: "German",
  el: "Greek", he: "Hebrew", hi: "Hindi", hu: "Hungarian", is: "Icelandic", id: "Indonesian", ga: "Irish", it: "Italian", ja: "Japanese", ko: "Korean", lv: "Latvian",
  lt: "Lithuanian", mk: "Macedonian", ms: "Malay", mi: "Maori", no: "Norwegian", fa: "Persian", pl: "Polish", pt: "Portuguese", pa: "Punjabi", ro: "Romanian",
  ru: "Russian", sr: "Serbian", sk: "Slovak", sl: "Slovenian", es: "Spanish", sw: "Swahili", sv: "Swedish", tl: "Tagalog", ta: "Tamil", te: "Telugu", th: "Thai",
  tr: "Turkish", uk: "Ukrainian", ur: "Urdu", vi: "Vietnamese", cy: "Welsh" };
const isCode = (s) => /^[a-z]{2,3}([-_][a-z0-9]+)*$/i.test(s) && s === s.toLowerCase();
const spelled = new Map(); // "english" or "en" -> as Roon's stations have it
const nameOf = (s) => (isCode(s) ? LANGUAGES[s.split(/[-_]/)[0]] || s : s);
const see = (list) => { for (const l of list || []) if (typeof l === "string" && l.trim()) spelled.set(l.toLowerCase(), l); };
function languageNames() {
  return [...new Set([...Object.values(LANGUAGES), ...[...spelled.values()].map(nameOf)])].sort((a, b) => a.localeCompare(b));
}
function asRoonHas(name) {
  const code = Object.keys(LANGUAGES).find((k) => LANGUAGES[k] === name);
  const seen = [...spelled.values()].filter((l) => nameOf(l).toLowerCase() === name.toLowerCase());
  if (seen.length) return seen;
  const codes = [...spelled.values()].filter(isCode).length;
  return [code && codes > spelled.size / 2 ? code : name];
}

/* ---------- stations ---------- */

// A logo at the Core, or on the internet: then the connector fetches and keeps it, if pictures from outside are on
function logoOf(s) {
  if (s.image) return dimg(s.image);
  const url = String(s.image_url || "").replace(/^http:/, "https:");
  return external.isOn() && external.isHttps(url) ? outsideImages.address(url) : null;
}
const station = (s) => {
  see(s.languages);
  return { key: s.key, name: s.name, place: [s.location, [s.frequency, s.band].filter(Boolean).join(" ")].filter(Boolean).join(", "), about: s.description || "",
    image_src: logoOf(s), mine: !!s.in_library, ...(s.ad_free ? { ad_free: true } : {}) };
};
const stations = (rows) => (rows || []).filter((s) => s.key && s.name).map(station);

router.get("/api/radio", wrap(async (req, res) => {
  if (!deep.ready || !deep.has("roon_radio")) return res.json({ available: false });
  const r = await deep.cached("radio:top", 30000, () => deep.call("roon_radio", {}));
  const mine = stations(r.my_stations).map((s) => ({ ...s, mine: true }));
  res.json({ available: true, mine, categories: r.categories || [], languages: languageNames() });
}));

// ?category=<key>: a category's own categories and its stations; ?distance=<km>: those near you; neither: the popular
// ones. &language=French, &ad_free=1. `filtered: false`: Deep Roon can't filter, and only a category could be given.
router.get("/api/radio/stations", wrap(async (req, res) => {
  needDeep("Live Radio needs");
  const category = String(req.query.category || ""), distance = Number(req.query.distance) || 0, adFree = req.query.ad_free === "1";
  const language = String(req.query.language || "").slice(0, 60);
  if (category && !CATEGORY.test(category)) throw new HttpError(400, "That isn’t a category");
  if (!Number.isInteger(distance) || distance < 0 || distance > 20000) throw new HttpError(400, "Give a distance in kilometres");
  const args = { limit: MOST, stations: true, ...(category ? { category, stations: false } : {}), ...(distance ? { distance } : {}),
    ...(language ? { languages: asRoonHas(language) } : {}), ...(adFree ? { ad_free: true } : {}) };
  const r = await deep.cached(`radio:${JSON.stringify(args)}`, 10 * 60000, () => deep.call("roon_radio", args));
  res.json({ filtered: !!r.filtered, categories: category ? r.categories || [] : [], stations: category || r.filtered ? stations(r.stations) : [], most: MOST, languages: languageNames() });
}));

router.post("/api/radio/play", requireCore, wrap(async (req, res) => {
  const b = req.body || {}, z = zoneOf(b.zone_id);
  needDeep("Playing a station needs");
  if (!KEY.test(b.key || "")) throw new HttpError(400, "Give a station’s key");
  res.json(await undoable(z.zone_id, async () => ({ ok: true, result: await deep.call("roon_play_radio", { key: b.key, zone: z.display_name }) })));
}));

// Into My stations (Roon's My Live Radio), or out of it
router.post("/api/radio/mine", wrap(async (req, res) => {
  const b = req.body || {};
  needDeep("Changing your stations needs");
  if (!KEY.test(b.key || "") || typeof b.on !== "boolean") throw new HttpError(400, "Give a station’s key, and whether it’s one of yours");
  let r;
  try { r = await deep.call("roon_radio_favorite", { key: b.key, on: b.on }); } finally { deep.invalidate("radio:"); }
  res.json({ ok: r.ok !== false, mine: typeof r.in_library === "boolean" ? r.in_library : b.on });
}));

module.exports = { router, asRoonHas, forgetLanguages: () => spelled.clear() };
