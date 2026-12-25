"use strict";
// Home's Recent listening: how long music was listened to in this week and the three before it, by the day.
// The Timeline page (timeline.js) shows the same days, and four weeks at a time further back.
// From Roon's play history, which keeps when each play started and how many seconds of it were heard (a
// small patch has Deep Roon pass those on; without it they're worked out from the percentage heard and the
// track's length, and `about` says so). A play counts for the day it started on, by the connector's clock.

const express = require("express");
const deep = require("../deeproon");
const { state } = require("../lib/context");
const { wrap } = require("../lib/http");
const { parseRoonTime } = require("../lib/text");
const { trackExtras, wantAlbums } = require("./track-extras");

const router = express.Router();
const WEEKS = 4;
const READ_AGAIN = 6 * 3600000; // all of it; in between only what's new
const PAGE = 500;

const dayStart = (d, by = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + by); // (days aren't all 24 hours)
const dayName = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayFrom = (name) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(name || ""); return m && +m[1] > 1970 ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
const mondayOf = (d) => dayStart(d, -((d.getDay() + 6) % 7));
// The Monday the first of the weeks starts on
const firstDay = (now) => dayStart(mondayOf(now), -7 * (WEEKS - 1));

// Plays that started at `from` or later (and before `to`). Deep Roon takes a date for the start of that day
// in UTC, so a day more is asked for.
async function playsSince(from, to) {
  const asked = { since: dayName(dayStart(from, -1)), ...(to ? { before: dayName(dayStart(to, 1)) } : {}) }, out = [];
  for (let offset = 0; offset < 40 * PAGE; offset += PAGE) {
    const plays = (await deep.callLow("roon_history", { limit: PAGE, offset, ...asked })).plays || [];
    out.push(...plays);
    if (plays.length < PAGE) break;
  }
  return out.map((p) => ({ at: parseRoonTime(p.at) || 0, heard: p.played_s, pct: p.played_pct, track_key: p.track_key, album_key: p.album_key }))
    .filter((p) => p.at >= from.getTime() && (!to || p.at < to.getTime()));
}

let kept = null; // { core, read (when all of it was), plays }
async function recentPlays(now) {
  const from = firstDay(now), core = (state.core && state.core.core_id) || null;
  if (!kept || kept.core !== core || now - kept.read > READ_AGAIN) kept = { core, read: now.getTime(), plays: await playsSince(from) };
  else {
    const lately = dayStart(now, -1); // yesterday's too: a play is logged once it's over
    const fresh = await playsSince(lately);
    kept.plays = [...kept.plays.filter((p) => p.at >= from.getTime() && p.at < lately.getTime()), ...fresh];
  }
  return kept.plays;
}

const secondsOf = (length) => String(length || "").split(":").reduce((n, x) => n * 60 + (Number(x) || 0), 0); // "4:14"
// How long a play was heard: { seconds, about: worked out, unknown: from a length that isn't known yet }
function heardOf(p) {
  const s = Number(p.heard);
  if (p.heard != null && Number.isFinite(s)) return { seconds: Math.max(0, s) };
  const length = secondsOf(trackExtras(p).length);
  return { seconds: Math.max(0, (length * (p.pct == null ? 100 : Number(p.pct) || 0)) / 100), about: true, unknown: !length && !!p.album_key };
}
// The weeks, oldest first: { from: "2026-12-21", seconds, days: seven of seconds, null for one still to come }
function weeksOf(plays, now, first = firstDay(now)) {
  const days = new Map(), unknown = new Set();
  let about = false;
  for (const p of plays) {
    const h = heardOf(p), day = dayName(new Date(p.at));
    if (h.about) about = true;
    if (h.unknown) unknown.add(p.album_key);
    days.set(day, (days.get(day) || 0) + h.seconds);
  }
  if (unknown.size) wantAlbums([...unknown]); // their lengths, for next time
  const weeks = Array.from({ length: WEEKS }, (_, w) => {
    const list = Array.from({ length: 7 }, (_x, d) => {
      const day = dayStart(first, w * 7 + d);
      return day > now ? null : Math.round(days.get(dayName(day)) || 0);
    });
    return { from: dayName(dayStart(first, w * 7)), seconds: list.reduce((n, s) => n + (s || 0), 0), days: list };
  });
  return { seconds: weeks.reduce((n, w) => n + w.seconds, 0), about, weeks };
}

const listeningWeeks = (now) => deep.cached("listening", 60000, async () => ({ available: true, ...weeksOf(await recentPlays(now), now) }));

// ?of=YYYY-MM-DD: the four weeks that day is in, counted back from these
router.get("/api/listening", wrap(async (req, res) => {
  if (!deep.ready) return res.json({ available: false });
  const now = new Date(), of = dayFrom(req.query.of);
  let first = firstDay(now);
  if (!of || of >= first) return res.json(await listeningWeeks(now));
  while (of < first) first = dayStart(first, -7 * WEEKS);
  res.json(await deep.cached(`timeline:weeks:${dayName(first)}`, 6 * 3600000, async () => (
    { available: true, ...weeksOf(await playsSince(first, dayStart(first, 7 * WEEKS)), now, first) })));
}));

module.exports = { router, PAGE, dayStart, dayName, dayFrom, mondayOf, heardOf, listeningWeeks, weeksOf, forget: () => { kept = null; } };
