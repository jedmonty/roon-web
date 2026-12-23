"use strict";
// The music map (being built): for now only its data check, a page at /api/map/check that reads the whole
// library through Deep Roon and says what a map of it would have: how many artists, albums and links
// between artists, with examples to judge them by, and how long reading it took. It changes nothing in Roon.
// The reading is background work, 100 at a time, so pages go first; its result is kept in DATA_DIR/map-check.json.

const fs = require("fs");
const path = require("path");
const express = require("express");
const deep = require("../deeproon");
const { DATA_DIR } = require("../lib/context");
const { requireCore, wrap } = require("../lib/http");
const { writeWhole } = require("../lib/json-store");
const { collaborations, artistsOfAlbum, isSomebody, MAIN } = require("../lib/collaborations");

const router = express.Router();
const PAGE = 100; // rows per call (Deep Roon's most)
const SAVED = path.join(DATA_DIR, "map-check.json");
const KIND = { 1: "composition", 2: "conductor", 3: "main artist", 4: "performance", 5: "ensemble", 6: "production" };
const check = { busy: null, step: "", done: 0, total: 0, startedAt: 0, error: null, report: null };

// Every row of one of Deep Roon's lists, once each, as keep(row) makes it. `took`: what it cost.
async function readAll(tool, args, step, keep = (x) => x) {
  Object.assign(check, { step, done: 0, total: 0 });
  const rows = new Map(), t0 = Date.now();
  let calls = 0, total = 0;
  for (let offset = 0; ; offset += PAGE) {
    const r = await deep.callLow(tool, { ...args, limit: PAGE, offset });
    calls++;
    total = Number(r.total) || total;
    for (const x of r.rows || []) if (!rows.has(String(x.key))) rows.set(String(x.key), keep(x));
    Object.assign(check, { done: Math.min(total, offset + PAGE), total });
    if (offset + PAGE >= total) break; // (not at a short page: Roon can leave out a row it was slow with)
  }
  return { rows: [...rows.values()], total, took: { calls, seconds: Math.round((Date.now() - t0) / 1000) } };
}

const most = (map, n) => [...map].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), "en")).slice(0, n);
const tally = (map, k, n = 1) => map.set(k, (map.get(k) || 0) + n);
const strength = (p) => p.album * 3 + p.track + p.guest;
const shown = (p) => ({ a: p.a.name, b: p.b.name, album: p.album, track: p.track, guest: p.guest, example: p.example });

// Of a large library's tracks only what the links are made of is kept, not every credit: the rest is counted as it comes.
function trackCounter() {
  const counts = { credits: false, credited: 0, unnamed: 0, featured: 0, roles: new Map() };
  return { counts, keep(t) {
    const all = t.credits || [], main = all.filter((c) => c.type === MAIN), mainKeys = new Set(main.map((c) => c.key));
    if (Array.isArray(t.credits)) counts.credits = true;
    if (all.length) counts.credited++;
    for (const c of all) {
      if (!c.key) counts.unnamed++;
      tally(counts.roles, `${KIND[c.type] || `type ${c.type}`}: ${c.role || "(no role)"}`);
    }
    if (all.some((c) => /feat|guest/i.test(c.role || "") && isSomebody(c) && !mainKeys.has(c.key))) counts.featured++;
    return { title: t.title, album: t.album, album_key: t.album_key, credits: main, album_artists: t.album_artists };
  } };
}

// What the map would be made of, from the three lists.
function summary({ albums, artists, tracks, counts }) {
  const genres = new Map(), years = [], partners = new Map(), kinds = { album: 0, track: 0, guest: 0 };
  for (const a of albums.rows) {
    for (const g of a.genres || []) tally(genres, g);
    if (a.year) years.push(a.year);
  }
  const has = (rows, k) => rows.filter((x) => (Array.isArray(x[k]) ? x[k].length : x[k])).length;
  const pairs = [...collaborations(tracks.rows).values()], own = new Set(artists.rows.map((x) => String(x.key)));
  let both = 0;
  for (const p of pairs) {
    for (const k of Object.keys(kinds)) if (p[k]) kinds[k]++;
    if (own.has(p.a.key) && own.has(p.b.key)) both++;
    tally(partners, p.a.key); tally(partners, p.b.key);
  }
  const names = new Map(pairs.flatMap((p) => [[p.a.key, p.a.name], [p.b.key, p.b.name]]));
  const ranked = pairs.sort((x, y) => strength(y) - strength(x) || x.a.name.localeCompare(y.a.name, "en"));
  // A spread through the rest, the same each time
  const rest = ranked.slice(25), every = Math.max(1, Math.floor(rest.length / 25));
  const byNobody = tracks.rows.filter((t) => !artistsOfAlbum(t).length).length;
  return {
    albums: { total: albums.total, read: albums.rows.length, with_year: years.length, with_genre: has(albums.rows, "genres"), with_cover: has(albums.rows, "image"), first_year: years.length ? years.reduce((a, b) => Math.min(a, b)) : null, last_year: years.length ? years.reduce((a, b) => Math.max(a, b)) : null },
    artists: { total: artists.total, read: artists.rows.length, with_photo: has(artists.rows, "image") },
    tracks: { total: tracks.total, read: tracks.rows.length, with_credits: counts.credited, on_albums_by_nobody: byNobody, credits_without_a_name: counts.unnamed, with_a_guest_who_is_no_main_artist: counts.featured },
    genres: { total: genres.size, most: most(genres, 15) },
    links: { total: pairs.length, both_with_albums: both, artists: partners.size, by_kind: kinds },
    most_partners: most(partners, 15).map(([k, n]) => [names.get(k), n]),
    strongest: ranked.slice(0, 25).map(shown),
    others: rest.filter((_, i) => i % every === 0).slice(0, 25).map(shown),
    roles: most(counts.roles, 30),
    took: { albums: albums.took, artists: artists.took, tracks: tracks.took },
  };
}

function start() {
  if (check.busy) return check.busy;
  Object.assign(check, { startedAt: Date.now(), error: null });
  check.busy = (async () => {
    const { counts, keep } = trackCounter();
    const albums = await readAll("roon_library", { sort: "title", ascending: true }, "albums");
    const artists = await readAll("roon_artists", { sort: "name", ascending: true }, "artists");
    const tracks = await readAll("roon_tracks", { sort: "title", ascending: true, credits: true }, "tracks", keep);
    if (tracks.rows.length && !counts.credits) {
      throw new Error("Deep Roon gave no credits. Roon Web’s additions may not fit this version of it: see the connector’s log");
    }
    check.report = { at: Date.now(), deep_roon: require("deep-roon-mcp/package.json").version, ...summary({ albums, artists, tracks, counts }) };
    await writeWhole(SAVED, JSON.stringify(check.report)).catch((e) => console.warn(`[map] couldn't save the data check: ${e.message}`));
  })().catch((e) => {
    check.error = e.message;
    console.warn(`[map] data check: ${e.message}`);
  }).finally(() => { check.busy = null; });
  return check.busy;
}

/* ---------- the page ---------- */

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n) => (Number(n) || 0).toLocaleString("en");
const table = (head, rows) => `<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${typeof c === "number" ? num(c) : esc(c)}</td>`).join("")}</tr>`).join("")}</table>`;
const WHY = { album: "an album by both", track: "a track by both", guest: "a track by one on the other’s album" };
const pairTable = (list) => table(["Artist", "Artist", "Albums by both", "Tracks by both", "Tracks on the other’s album", "For example"],
  list.map((p) => [p.a, p.b, p.album, p.track, p.guest, p.example.kind === "album" ? p.example.album : `${p.example.title} (${p.example.album || "?"})`]));

function reportHTML(r) {
  const min = (s) => (s < 90 ? `${s} s` : `${Math.round(s / 60)} min`);
  const { albums: al, artists: ar, tracks: tr, links: li } = r;
  return `<p>Read on ${esc(new Date(r.at).toLocaleString("en-GB"))} with Deep Roon ${esc(r.deep_roon)}. To share it, select all of this page and copy it. <a href="?again=1">Read it again</a></p>
    <h2>In the library</h2>
    ${table(["", "In Roon", "Read", "Took", ""], [
    ["Albums", al.total, al.read, min(r.took.albums.seconds), `${num(al.with_year)} with a year (${al.first_year ?? "?"} to ${al.last_year ?? "?"}), ${num(al.with_genre)} with a genre, ${num(al.with_cover)} with a cover`],
    ["Artists with albums", ar.total, ar.read, min(r.took.artists.seconds), `${num(ar.with_photo)} with a photo`],
    ["Tracks", tr.total, tr.read, min(r.took.tracks.seconds), `${num(tr.with_credits)} with credits; ${num(tr.on_albums_by_nobody)} on albums by no artist in particular (compilations); ${num(tr.credits_without_a_name)} credits came without a name`],
  ])}
    <h2>Links between artists: ${num(li.total)}</h2>
    <p>${num(li.artists)} artists are linked to at least one other. In ${num(li.both_with_albums)} of the links, both have albums of their own here.</p>
    ${table(["Because of", "Links"], Object.keys(WHY).map((k) => [WHY[k], li.by_kind[k]]))}
    <p>${num(tr.with_a_guest_who_is_no_main_artist)} tracks credit a featured artist or guest whom Roon doesn’t count as a main artist: those aren’t links yet.</p>
    <h2>Strongest links</h2>${pairTable(r.strongest)}
    <h2>A sample of the others</h2>${pairTable(r.others)}
    <h2>Most partners</h2>${table(["Artist", "Linked to"], r.most_partners)}
    <h2>Genres: ${num(r.genres.total)}</h2>${table(["Genre", "Albums"], r.genres.most)}
    <h2>What Roon credits people for</h2>${table(["Credit", "Times"], r.roles)}`;
}
function pageHTML() {
  const { busy, step, done, total, error, report } = check;
  const body = busy ? `<p><b>Reading your ${esc(step)}: ${num(done)} of ${num(total)}.</b> It began ${Math.round((Date.now() - check.startedAt) / 60000)} min ago. This page updates by itself, and you can close it and come back: the reading goes on.</p>`
    : error ? `<p><b>It couldn’t be finished:</b> ${esc(error)}</p><p><a href="?again=1">Try again</a></p>`
      : report ? reportHTML(report)
        : !deep.ready ? "<p>This needs Deep Roon, which isn’t running.</p>"
          : `<p>This reads your whole library through Deep Roon, to see what a map of it would show. It changes nothing in Roon, and nothing leaves your network. With a large library it can take a good while; Roon Web keeps working meanwhile.</p><p><a href="?again=1">Start reading</a></p>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${busy ? '<meta http-equiv="refresh" content="5;url=check">' : ""}<title>Music map: data check</title>
<style>:root{color-scheme:light dark}body{font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin:32px auto;padding:0 20px}table{border-collapse:collapse;margin:10px 0 22px}td,th{text-align:left;padding:4px 18px 4px 0;border-bottom:1px solid #8884;vertical-align:top}h2{margin:28px 0 6px;font-size:18px}</style>
</head><body><h1>Music map: data check</h1>${body}</body></html>`;
}

router.get("/api/map/check", requireCore, wrap(async (req, res) => {
  if (!check.report && !check.busy) {
    try { check.report = JSON.parse(await fs.promises.readFile(SAVED, "utf8")); } catch { /* not made yet */ }
  }
  if (req.query.again === "1") {
    if (deep.ready) start();
    return res.redirect(303, "check"); // so that a reload doesn't start it once more
  }
  res.set("Cache-Control", "no-store").type("html").send(pageHTML());
}));

module.exports = { router, check, start };
