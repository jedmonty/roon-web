"use strict";
// Small text helpers for matching what Roon and Deep Roon say.

// Shared with the website: same("Destiny's Child", "Destiny’s Child") is true;
// primaryArtist("Willy DeVille / Mike Deville") is "Willy DeVille".
const { primaryArtist, plainMarks, sameText: same } = require("../public/js/shared");

// Deep Roon image key -> the connector's image route (null for anything odd).
const dimg = (key) => (key && /^[a-z0-9]+$/i.test(key) ? `/api/dimage/${key}` : null);

// Roon's "2024-05-01 21:14" (local time) -> ms
const parseRoonTime = (s) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(s || "");
  return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null;
};

// For matching titles: plain quotes and hyphens, no [[123|links]], no "3. " track numbers, one space.
const norm = (s) => plainMarks(s).toLowerCase().replace(/\[\[\d+\|([^\]]*)\]\]/g, "$1").replace(/^\d+\.\s+/, "").replace(/\s+/g, " ").trim();

// The same for a song on any of its albums: "The Logical Song" and "Logical Song (2010 Remaster)".
// Only notes about the recording are dropped, so "(Part 1)" and "(Part 2)" stay two songs.
const VERSION = "(?:re-?master(?:ed)?|re-?mix(?:ed)?|mix|version|edit|live|mono|stereo|single|demo|acoustic|explicit|bonus|feat|ft|featuring|hidden track)";
const VERSION_NOTE = new RegExp(`\\s*(?:\\([^()]*\\b${VERSION}\\b[^()]*\\)|\\[[^\\[\\]]*\\b${VERSION}\\b[^\\[\\]]*\\]|\\s-\\s(?:(?!\\s-\\s).)*\\b${VERSION}\\b(?:(?!\\s-\\s).)*$)`, "g");
const bare = (t) => t.replace(/^the\s+/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); // the words alone
const songKey = (title) => {
  const t = norm(title);
  return bare(t.replace(VERSION_NOTE, "")) || t;
};

// The same artist, however a service writes the name: "Sigur Rós" and "Sigur Ros", "The Cure" and "Cure".
const bareName = (s) => bare(norm(s).normalize("NFD").replace(/\p{M}/gu, ""));
const sameName = (a, b) => !!bareName(a) && bareName(a) === bareName(b);

// What a playing track or a row of the queue is called, to compare with another title
const titleOf = (x) => norm(((x && (x.three_line || x.two_line || x.one_line)) || {}).line1);

// Everyone credited, however Roon lists them ("Jeff Buckley, Leonard Cohen", "A / B", "A; B")
// (Trimmed afterwards: a pattern that takes in the spaces around the marks itself is very slow on a long run of spaces)
const splitNames = (s) => String(s || "").split(/[,;]|\s\/\s/).map((n) => n.trim());
const namesIn = (...lists) => new Set(lists.flatMap(splitNames).map(norm).filter(Boolean));

module.exports = { titleOf, splitNames, namesIn, dimg, parseRoonTime, same, norm, songKey, primaryArtist, bareName, sameName };
