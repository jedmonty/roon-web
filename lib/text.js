"use strict";
// Small text helpers for matching what Roon and Deep Roon say.

// Deep Roon image key -> the connector's image route (null for anything odd).
const dimg = (key) => (key && /^[a-z0-9]+$/i.test(key) ? `/api/dimage/${key}` : null);

// Roon's "2024-05-01 21:14" (local time) -> ms
const parseRoonTime = (s) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(s || "");
  return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null;
};

const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

// For matching titles: no [[123|links]], no "3. " track numbers, one space.
const norm = (s) => String(s || "").toLowerCase().replace(/\[\[\d+\|([^\]]*)\]\]/g, "$1").replace(/^\d+\.\s+/, "").replace(/\s+/g, " ").trim();

// "Willy DeVille / Mike Deville" → "Willy DeVille" (shared with the website)
const { primaryArtist } = require("../public/js/shared");

module.exports = { dimg, parseRoonTime, same, norm, primaryArtist };
