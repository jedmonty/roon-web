"use strict";
// A track's lyrics, from LRCLIB (https://lrclib.net): a free, open collection that
// needs no account. Neither Roon's API nor Deep Roon gives lyrics. It's sent the
// track's title, artist, album and length, and nothing else. (features/lyrics.js
// decides when to ask, and remembers the answers.)

const { norm, same, primaryArtist } = require("./text");
const { outside } = require("./external");

const SERVICE = "https://lrclib.net/api";
const UA = "RoonWeb/1.1 (self-hosted Roon remote)";
const MAX_LINES = 1000, MAX_LINE = 500;

// "It's busy" (or down): when to ask again, in ms
class Busy extends Error {
  constructor(ms) { super("The lyrics service is busy. Try again in a minute."); this.retryMs = ms; }
}
async function ask(path, params, fetchIt) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  const r = await fetchIt(`${SERVICE}/${path}?${q}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return null;
  if (r.status === 429 || r.status === 503) {
    const wait = Number(r.headers.get("retry-after"));
    throw new Busy(Math.min(3600, wait > 0 ? wait : 60) * 1000);
  }
  if (!r.ok) throw new Error(`LRCLIB answered ${r.status}`);
  return r.json();
}

// "[01:02.50] words" lines -> [{ t: 62.5, text }], in order. A line can have several times (a chorus).
function timedLines(lrc) {
  const out = [];
  for (const line of String(lrc || "").split(/\r?\n/)) {
    const m = /^((?:\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\])+)(.*)$/.exec(line);
    if (!m) continue; // "[ar: …]" and other notes
    for (const [, min, sec, frac] of m[1].matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)) {
      out.push({ t: Number(min) * 60 + Number(sec) + (frac ? Number(`0.${frac}`) : 0), text: m[2].trim().slice(0, MAX_LINE) });
    }
  }
  return out.sort((a, b) => a.t - b.t).slice(0, MAX_LINES);
}
const plainLines = (s) => String(s || "").trim().split(/\r?\n/).slice(0, MAX_LINES).map((text) => ({ text: text.trim().slice(0, MAX_LINE) }));

// What LRCLIB has for a track -> what the page shows. timed: its times fit this recording.
function view(x, timed) {
  if (!x) return null;
  if (x.instrumental) return { found: true, instrumental: true, synced: false, lines: [] };
  const lines = timed ? timedLines(x.syncedLyrics) : [];
  if (lines.some((l) => l.text)) return { found: true, synced: true, lines };
  const plain = x.plainLyrics ? plainLines(x.plainLyrics) : timedLines(x.syncedLyrics).map(({ text }) => ({ text }));
  return plain.some((l) => l.text) ? { found: true, synced: false, lines: plain } : null;
}

// Roon's titles often name the edition, which lyrics don't depend on:
// "Small Hours (2011 Remaster)", "Small Hours - Remastered 2011"
const EDITION = "remaster(?:ed)?|deluxe|mono|stereo|(?:album|single|original) version|bonus track|anniversary";
const plainTitle = (s) => s
  .replace(new RegExp(`\\s*[([][^)\\]]*\\b(?:${EDITION})\\b[^)\\]]*[)\\]]`, "gi"), "")
  .replace(new RegExp(`\\s+[-–—]\\s+[^-–—]*\\b(?:${EDITION})\\b.*$`, "i"), "").trim() || s;

/**
 * { found: false }, or { found: true, synced, instrumental?, lines: [{ text, t? }] }.
 * track: { title, artist, album?, seconds? }. Throws Busy when asked to wait.
 */
async function findLyrics({ title, artist, album, seconds }, fetchIt = outside) {
  const who = primaryArtist(artist) || artist, name = plainTitle(title);
  // The very recording: LRCLIB checks title, artist, album and length (to two seconds).
  const exact = album && seconds ? view(await ask("get", { track_name: name, artist_name: who, album_name: album, duration: seconds }, fetchIt), true) : null;
  if (exact) return exact;
  // Otherwise the same song by them on another album. Its times only fit if it's as long.
  const rows = await ask("search", { track_name: name, artist_name: who }, fetchIt) || [];
  const apart = (x) => (seconds && x.duration ? Math.abs(x.duration - seconds) : 1000);
  const fits = rows.filter((x) => x && norm(plainTitle(x.trackName || "")) === norm(name) && (same(x.artistName, who) || same(primaryArtist(x.artistName || ""), who)))
    .sort((a, b) => apart(a) - apart(b));
  const close = fits.filter((x) => apart(x) <= 3);
  for (const x of [...close.filter((y) => y.syncedLyrics), ...fits]) {
    const v = view(x, close.includes(x));
    if (v) return v;
  }
  return { found: false };
}

module.exports = { findLyrics, timedLines, plainTitle, Busy };
