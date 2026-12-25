"use strict";
// The Timeline page: what a day or a week of listening was made of, by genre, artist, album and composer.
// From Roon's play history (see listening.js, which has the time on each day). A small patch has Deep Roon say
// whose music each play was: its main artists, its composers and its album's genres (`details` in the answer;
// without it there are only the artists and albums the history names). A play counts in full for each of its
// genres, artists and composers, so theirs can add up to more than the time listened, as in Roon's own app.

const express = require("express");
const deep = require("../deeproon");
const { wrap } = require("../lib/http");
const { dimg, parseRoonTime, norm } = require("../lib/text");
const { trackExtras, wantAlbums } = require("./track-extras");
const { PAGE, dayStart, dayName, mondayOf, dayFrom, listeningWeeks, heardOf } = require("./listening");

const router = express.Router();

// Everything played from the start of `from` until the start of `to`. Deep Roon takes dates for the start of
// that day in UTC, so a day more is asked for at both ends.
async function playsBetween(from, to) {
  const asked = { since: dayName(dayStart(from, -1)), before: dayName(dayStart(to, 1)), details: true }, out = [];
  for (let offset = 0; offset < 20 * PAGE; offset += PAGE) {
    const plays = (await deep.call("roon_history", { limit: PAGE, offset, ...asked })).plays || [];
    out.push(...plays);
    if (plays.length < PAGE) break;
  }
  return out.filter((p) => { const at = parseRoonTime(p.at) || 0; return at >= from.getTime() && at < to.getTime(); });
}

// Time added up by name (or key), longest first
class Shares {
  constructor() { this.map = new Map(); }
  add(id, seconds, what) {
    if (!id) return;
    const had = this.map.get(id);
    if (!had) return void this.map.set(id, { ...what, seconds });
    had.seconds += seconds;
    if (!had.image_src) had.image_src = what.image_src;
  }
  list() {
    return [...this.map.values()].sort((a, b) => b.seconds - a.seconds).map((x) => ({ ...x, seconds: Math.round(x.seconds) }));
  }
}

function breakdown(plays) {
  const genres = new Shares(), artists = new Shares(), albums = new Shares(), composers = new Shares(), unknown = new Set();
  let seconds = 0, tracks = 0, about = false, details = !plays.length;
  for (const p of plays) {
    const heard = heardOf({ heard: p.played_s, pct: p.played_pct, track_key: p.track_key, album_key: p.album_key });
    if (heard.about) about = true;
    if (heard.unknown) unknown.add(p.album_key);
    if (Array.isArray(p.genres)) details = true;
    const s = heard.seconds;
    if (!(s > 0)) continue; // skipped at once
    seconds += s;
    tracks++;
    const people = (list, to) => { for (const x of new Map((list || []).filter((x) => x.name).map((x) => [norm(x.name), x])).values()) to.add(norm(x.name), s, { name: x.name, image_src: dimg(x.image) }); };
    const by = p.artists && p.artists.length ? p.artists : [{ name: trackExtras(p).track_artist || p.artist }];
    people(by, artists);
    people(p.composers, composers);
    for (const g of new Set(p.genres || [])) genres.add(norm(g), s, { name: g });
    if (p.album) albums.add(p.album_key || `${norm(p.album)}|${norm(p.artist)}`, s, { key: p.album_key || null, title: p.album, artist: p.artist || "", image_src: dimg(p.image) });
  }
  if (unknown.size) wantAlbums([...unknown]); // their lengths, for next time
  return { seconds: Math.round(seconds), tracks, about, details, genres: genres.list(), artists: artists.list(), albums: albums.list(), composers: composers.list() };
}

// ?date=YYYY-MM-DD, that day (&week=1: the week it's in). Without a date: the last day of the latest four weeks with any music.
router.get("/api/timeline", wrap(async (req, res) => {
  if (!deep.ready) return res.json({ available: false });
  const now = new Date(), today = dayStart(now), week = req.query.week === "1";
  let day = dayFrom(req.query.date);
  if (!day) {
    const all = (await listeningWeeks(now)).weeks.flatMap((w) => w.days.map((s, i) => (s > 0 ? dayStart(dayFrom(w.from), i) : null))).filter(Boolean);
    day = all.pop() || today;
  }
  if (day > today) day = today;
  const from = week ? mondayOf(day) : day, to = dayStart(from, week ? 7 : 1);
  // What's over stays as it was; a play is logged once it's over, so yesterday's may still come
  const over = to < today, key = `${over ? "timeline" : "listening"}:${dayName(from)}:${week ? 7 : 1}`;
  const data = await deep.cached(key, over ? 6 * 3600000 : 60000, async () => breakdown(await playsBetween(from, to)));
  res.json({ available: true, date: dayName(from), week, today: dayName(today), ...data });
}));

module.exports = { router, breakdown };
