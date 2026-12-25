"use strict";
// Home's Recent listening: how long music was listened to in this week and the three before it, by the day.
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
// The Monday the first of the weeks starts on
const firstDay = (now) => dayStart(now, -((now.getDay() + 6) % 7) - 7 * (WEEKS - 1));

// Plays that started at `from` or later. Deep Roon takes a date for the start of that day in UTC, so
// the day before is asked for too.
async function playsSince(from) {
  const since = dayName(dayStart(from, -1)), out = [];
  for (let offset = 0; offset < 40 * PAGE; offset += PAGE) {
    const plays = (await deep.callLow("roon_history", { limit: PAGE, offset, since })).plays || [];
    out.push(...plays);
    if (plays.length < PAGE) break;
  }
  return out.map((p) => ({ at: parseRoonTime(p.at) || 0, heard: p.played_s, pct: p.played_pct, track_key: p.track_key, album_key: p.album_key }))
    .filter((p) => p.at >= from.getTime());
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
// The weeks, oldest first: { from: "2026-12-21", seconds, days: seven of seconds, null for one still to come }
function weeksOf(plays, now) {
  const first = firstDay(now), days = new Map(), unknown = new Set();
  let about = false;
  for (const p of plays) {
    let s = Number(p.heard);
    if (p.heard == null || !Number.isFinite(s)) {
      about = true;
      const length = secondsOf(trackExtras(p).length);
      if (!length && p.album_key) unknown.add(p.album_key);
      s = (length * (p.pct == null ? 100 : Number(p.pct) || 0)) / 100;
    }
    const day = dayName(new Date(p.at));
    days.set(day, (days.get(day) || 0) + Math.max(0, s));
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

router.get("/api/listening", wrap(async (req, res) => {
  if (!deep.ready) return res.json({ available: false });
  res.json(await deep.cached("listening", 60000, async () => {
    const now = new Date();
    return { available: true, ...weeksOf(await recentPlays(now), now) };
  }));
}));

module.exports = { router, weeksOf, forget: () => { kept = null; } };
