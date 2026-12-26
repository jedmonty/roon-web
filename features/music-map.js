"use strict";
// The music map (being built). Its data: every artist, album and link between artists, with genres, years
// and places, at /api/map; and a page to judge it by, /api/map/check, with the numbers and examples of the
// links. Both come from one reading of the whole library through Deep Roon, 100 rows at a time in the
// background, so pages go first. It changes nothing in Roon. The result is kept in DATA_DIR/music-map.json.
// What a link is: lib/collaborations.js. How the map is made of the lists: lib/map-graph.js.

const fs = require("fs");
const path = require("path");
const express = require("express");
const deep = require("../deeproon");
const { DATA_DIR } = require("../lib/context");
const { requireCore, wrap, needDeep } = require("../lib/http");
const { writeWhole } = require("../lib/json-store");
const { trackReader, strength, severalNames } = require("../lib/collaborations");
const { makeGraph } = require("../lib/map-graph");
const { addGenres } = require("../lib/map-genres");
const { addYears } = require("../lib/map-years");
const { addMembers } = require("../lib/map-members");
const { getGenreTree } = require("./genres");
const sway = require("../lib/influences");

const router = express.Router();
const PAGE = 100; // rows per call (Deep Roon's most)
const SAVED = path.join(DATA_DIR, "music-map.json");
const FORM = 1; // of the file: one from another version of Roon Web is read again
const OLD_MS = 24 * 3600000; // a map older than this is made again when it's next asked for
const RETRY_MS = 10 * 60000; // after a failure, no sooner than this by itself
const map = { busy: null, step: "", done: 0, total: 0, startedAt: 0, failedAt: 0, error: null, report: null, graph: null, at: 0, loading: null, joining: null, joinedAt: 0 };

// Every row of one of Deep Roon's lists, once each, as keep(row) makes it. `took`: what it cost.
async function readAll(tool, args, step, keep = (x) => x) {
  Object.assign(map, { step, done: 0, total: 0 });
  const rows = new Map(), t0 = Date.now();
  let calls = 0, total = 0;
  for (let offset = 0; ; offset += PAGE) {
    const r = await deep.callLow(tool, { ...args, limit: PAGE, offset });
    calls++;
    total = Number(r.total) || total;
    for (const x of r.rows || []) if (!rows.has(String(x.key))) rows.set(String(x.key), keep(x));
    Object.assign(map, { done: Math.min(total, offset + PAGE), total });
    if (offset + PAGE >= total) break; // (not at a short page: Roon can leave out a row it was slow with)
  }
  return { rows: [...rows.values()], total, took: { calls, seconds: Math.round((Date.now() - t0) / 1000) } };
}

const tally = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const shown = (p) => ({ a: p.a.name, b: p.b.name, album: p.album, track: p.track, guest: p.guest, feature: p.feature, example: p.example });

// What the page says about the map
function summary({ albums, artists, tracks, graph, pairs, credited, seconds }) {
  const partners = new Map(), kinds = { album: 0, track: 0, guest: 0, feature: 0 };
  for (const p of pairs) {
    for (const k of Object.keys(kinds)) if (p[k]) kinds[k]++;
    tally(partners, p.a.name); tally(partners, p.b.name);
  }
  const ranked = [...pairs].sort((x, y) => strength(y) - strength(x) || x.a.name.localeCompare(y.a.name, "en"));
  // A spread through the rest, the same each time
  const rest = ranked.slice(25), every = Math.max(1, Math.floor(rest.length / 25));
  const years = graph.albums.map((a) => a.year).filter(Boolean).sort((a, b) => a - b), { albums: covers } = graph, dots = graph.artists.filter((a) => !a.member);
  const count = (list, f) => list.filter(f).length;
  return {
    albums: {
      total: albums.total, read: covers.length, with_year: years.length, first_year: years[0] || null, last_year: years[years.length - 1] || null,
      with_cover: count(covers, (a) => a.image), genre_guessed: count(covers, (a) => a.guessed), no_genre: count(covers, (a) => a.genre < 0),
      various: count(covers, (a) => a.various), misfiled: covers.filter((a) => a.various && a.by.length).map((a) => [a.title, a.artist || ""]).slice(0, 40),
    },
    artists: { total: artists.total, read: artists.rows.length, shown: dots.length, with_albums: count(dots, (a) => a.albums), linked: partners.size, with_photo: count(dots, (a) => a.image), joined: count(dots, (a) => severalNames(a.name)) },
    tracks: { total: tracks.total, read: tracks.rows.length, with_credits: credited },
    genres: graph.genres.map((g) => [g.name, g.albums]),
    links: { total: pairs.length, both_with_albums: count(graph.links, (l) => !l.member && dots[l.a].albums && dots[l.b].albums), by_kind: kinds },
    most_partners: [...partners].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en")).slice(0, 15),
    strongest: ranked.slice(0, 25).map(shown),
    others: rest.filter((_, i) => i % every === 0).slice(0, 25).map(shown),
    took: { albums: albums.took, artists: artists.took, tracks: tracks.took, making: seconds },
  };
}

// Read the library and make the map (again); one at a time. Until it's done the one before stays.
function start() {
  if (map.busy) return map.busy;
  Object.assign(map, { startedAt: Date.now(), error: null });
  map.busy = (async () => {
    const reader = trackReader();
    let credited = 0, any = false;
    const albums = await readAll("roon_library", { sort: "title", ascending: true }, "albums");
    const artists = await readAll("roon_artists", { sort: "name", ascending: true }, "artists");
    const composers = await readAll("roon_artists", { classical: true, composers: true, sort: "name", ascending: true }, "composers", (x) => String(x.key));
    const tracks = await readAll("roon_tracks", { sort: "title", ascending: true, credits: true }, "tracks", (t) => {
      if (Array.isArray(t.credits)) any = true;
      if (t.credits && t.credits.length) credited++;
      return reader.keep(t);
    });
    if (tracks.rows.length && !any) throw new Error("Deep Roon gave no credits. Roon Web’s additions may not fit this version of it: see the connector’s log");
    map.step = "";
    const t0 = Date.now(), tree = await getGenreTree().catch((e) => {
      console.warn(`[map] no genre tree: ${e.message}`);
      return {};
    });
    const { graph, pairs } = await makeGraph({
      albums: albums.rows, artists: artists.rows, tracks: tracks.rows, people: reader.people, classical: new Set(composers.rows),
      genrePath: (g) => (tree[g.toLowerCase()] || {}).path || null,
    });
    await sway.load();
    await addMembers(graph, known);
    graph.read = sway.state.version;
    await addGenres(graph);
    await addYears(graph);
    const report = { deep_roon: require("deep-roon-mcp/package.json").version, ...summary({ albums, artists, tracks, graph, pairs, credited, seconds: Math.round((Date.now() - t0) / 1000) }) };
    Object.assign(map, { at: Date.now(), graph, report });
    console.log(`[map] ${graph.artists.length} artists, ${graph.albums.length} albums, ${graph.links.length} links in ${Math.round((Date.now() - map.startedAt) / 1000)} s`);
    await save();
  })().catch((e) => {
    Object.assign(map, { error: e.message, failedAt: Date.now() });
    console.warn(`[map] ${e.message}`);
  }).finally(() => { map.busy = null; });
  return map.busy;
}

const known = (key) => sway.state.artists.get(key);
// The bands' members read since the map was made (or last got them) are put on it: at the end of the reading, and
// now and then during it. Everyone else stays where they are; by genre the circles make room.
const MEMBERS_MS = 10 * 60000;
const due = () => map.graph && !map.busy && map.graph.read !== sway.state.version && (!sway.state.reading || Date.now() - map.joinedAt > MEMBERS_MS);
function join() {
  if (map.joining || !due()) return map.joining;
  map.joinedAt = Date.now();
  map.joining = (async () => {
    const was = map.graph, read = sway.state.version, copy = (list) => list.map((x) => ({ ...x })), list = (g) => JSON.stringify([g.artists.slice(g.base.artists).map((a) => [a.key, a.image]), g.links.slice(g.base.links)]);
    const graph = await addMembers({ ...was, artists: copy(was.artists), albums: copy(was.albums) }, known);
    if (was.base ? list(graph) === list(was) : graph.artists.length === graph.base.artists && graph.links.length === graph.base.links) { was.read = read; return; }
    await addGenres(graph);
    await addYears(graph);
    if (map.graph !== was) return; // (a new one was made meanwhile)
    Object.assign(map, { graph: Object.assign(graph, { read }), at: map.at + 1 }); // (another map to the page, as old as it was)
    await save();
  })().catch((e) => console.warn(`[map] members: ${e.message}`)).finally(() => { map.joining = null; });
  return map.joining;
}

const save = () => writeWhole(SAVED, JSON.stringify({ form: FORM, at: map.at, graph: map.graph, report: map.report })).catch((e) => console.warn(`[map] couldn't save it: ${e.message}`));
// The one kept from before, read once (everyone asking meanwhile waits for it)
const load = () => map.loading || (map.loading = (async () => {
  try {
    const { form, at, graph, report } = JSON.parse(await fs.promises.readFile(SAVED, "utf8"));
    if (form !== FORM) return;
    const older = !graph.circles || !graph.years; // from before there were genres, or years
    if (!graph.circles) await addGenres(graph);
    if (!graph.years) await addYears(graph);
    if (map.graph) return;
    delete graph.read; // (readings are counted from the start of each run: what was read since is looked at again)
    Object.assign(map, { at, graph, report });
    if (older) await save();
  } catch { /* not made yet */ }
})());

// The map, or how far its making is. An old one is given while a new one is made.
// Who influenced whom among its artists, as far as that's been read (lib/influences.js); asking for it goes on with the
// reading. `have`: the version asked for last; nothing but how far it is when there's none newer.
router.get("/api/map/influences", requireCore, wrap(async (req, res) => {
  await Promise.all([load(), sway.load()]);
  if (!map.graph) return res.json({ at: 0, reading: null });
  sway.read(map.graph.artists, () => map.busy);
  join();
  const { links, outside, version } = sway.influences(map.graph.artists), v = `${map.at}-${version}`;
  res.json({ at: map.at, version: v, reading: sway.state.reading ? { done: sway.state.done, total: sway.state.total } : null, soon: !!map.joining, ...(req.query.have === v ? {} : { links, outside }) });
}));

router.get("/api/map", requireCore, wrap(async (req, res) => {
  await load();
  if (!map.graph) needDeep("The music map needs");
  if (deep.ready && Date.now() - map.at > OLD_MS && (Date.now() - map.failedAt > RETRY_MS || req.query.again === "1")) start();
  const making = map.busy ? { step: map.step, done: map.done, total: map.total } : null;
  if (!map.graph) return res.json(making ? { status: "building", ...making } : { status: "error", error: map.error });
  res.json({ status: "ready", at: map.at, making, ...map.graph });
}));

/* ---------- the page ---------- */

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n) => (Number(n) || 0).toLocaleString("en");
const table = (head, rows) => `<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${typeof c === "number" ? num(c) : esc(c)}</td>`).join("")}</tr>`).join("")}</table>`;
const WHY = { album: "an album by both", track: "a track by both", guest: "a track by one on the other’s album", feature: "a guest on the other’s track (drawn fainter)" };
const pairTable = (list) => table(["Artist", "Artist", "Albums by both", "Tracks by both", "Tracks on the other’s album", "As a guest", "For example"],
  list.map((p) => [p.a, p.b, p.album, p.track, p.guest, p.feature, p.example.kind === "album" ? p.example.album : `${p.example.title} (${p.example.album || "?"})`]));

function influencesHTML() {
  const { links, read, some } = sway.influences(map.graph.artists), { reading, done, total } = sway.state;
  const members = map.graph.artists.filter((a) => a.member).length, joins = map.graph.links.filter((l) => l.member);
  return `<h2>Band members: ${num(new Set(joins.map((l) => l.a)).size)}</h2>
    <p>In ${num(new Set(joins.map((l) => l.b)).size)} bands; ${num(members)} of them are on the map only as a member.</p>
    <h2>Influences between artists: ${num(links.length)}</h2>
    <p>Of ${num(read)} artists read, Roon has influences for ${num(some)}. ${reading ? `Still reading: ${num(done)} of ${num(total)}.` : "They’re read one artist at a time once the map has been opened."}</p>`;
}
function reportHTML(r) {
  const min = (s) => (s < 90 ? `${s} s` : `${Math.round(s / 60)} min`);
  const { albums: al, artists: ar, tracks: tr, links: li } = r;
  return `<p>Read on ${esc(new Date(map.at).toLocaleString("en-GB"))} with Deep Roon ${esc(r.deep_roon)}. To share it, select all of this page and copy it. <a href="?again=1">Read it again</a></p>
    <h2>On the map</h2>
    <p>${num(ar.shown)} artists: ${num(ar.with_albums)} with albums, ${num(ar.shown - ar.with_albums)} linked to someone but with no album here. ${num(ar.with_photo)} have a photo${ar.joined ? `; ${num(ar.joined)} are still several people under one name` : ""}.</p>
    ${table(["", "In Roon", "Read", "Took", ""], [
    ["Albums", al.total, al.read, min(r.took.albums.seconds), `${num(al.with_year)} with a year (${al.first_year ?? "?"} to ${al.last_year ?? "?"}), ${num(al.with_cover)} with a cover; ${num(al.genre_guessed)} have their artist’s genre, ${num(al.no_genre)} none`],
    ["Artists with albums", ar.total, ar.read, min(r.took.artists.seconds), ""],
    ["Tracks", tr.total, tr.read, min(r.took.tracks.seconds), `${num(tr.with_credits)} with credits`],
    ["Making the map", "", "", min(r.took.making), ""],
  ])}
    <h2>Links between artists: ${num(li.total)}</h2>
    <p>${num(ar.linked)} artists are linked to at least one other. In ${num(li.both_with_albums)} of the links, both have albums here.</p>
    ${table(["Because of", "Links"], Object.keys(WHY).map((k) => [WHY[k], li.by_kind[k]]))}
    ${influencesHTML()}
    <h2>Compilations, which make no links: ${num(al.various)}</h2>
    ${al.misfiled.length ? `<p>These are filed under an artist, but taken as compilations because that artist is on less than half of the tracks:</p>${table(["Album", "Filed under"], al.misfiled)}` : ""}
    <h2>Strongest links</h2>${pairTable(r.strongest)}
    <h2>A sample of the others</h2>${pairTable(r.others)}
    <h2>Most partners</h2>${table(["Artist", "Linked to"], r.most_partners)}
    <h2>Main genres: ${num(r.genres.length)}</h2>${table(["Genre", "Albums"], r.genres)}`;
}
function pageHTML() {
  const { busy, step, done, total, error, report } = map;
  const body = busy ? `<p><b>${step ? `Reading your ${esc(step)}: ${num(done)} of ${num(total)}.` : "Making the map."}</b> It began ${Math.round((Date.now() - map.startedAt) / 60000)} min ago. This page updates by itself, and you can close it and come back: the reading goes on.</p>`
    : error ? `<p><b>It couldn’t be finished:</b> ${esc(error)}</p><p><a href="?again=1">Try again</a></p>`
      : report ? reportHTML(report)
        : !deep.ready ? "<p>This needs Deep Roon, which isn’t running.</p>"
          : `<p>This reads your whole library through Deep Roon, to see what a map of it would show. It changes nothing in Roon, and nothing leaves your network. With a large library it can take a good while; Roon Web keeps working meanwhile.</p><p><a href="?again=1">Start reading</a></p>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${busy ? '<meta http-equiv="refresh" content="5;url=check">' : ""}<title>Music map: data check</title>
<style>:root{color-scheme:light dark}body{font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin:32px auto;padding:0 20px}table{border-collapse:collapse;margin:10px 0 22px}td,th{text-align:left;padding:4px 18px 4px 0;border-bottom:1px solid #8884;vertical-align:top}h2{margin:28px 0 6px;font-size:18px}</style>
</head><body><h1>Music map: data check</h1>${body}</body></html>`;
}

router.get("/api/map/check", requireCore, wrap(async (req, res) => {
  await Promise.all([load(), sway.load()]);
  if (req.query.again === "1") {
    if (deep.ready) start();
    return res.redirect(303, "check"); // so that a reload doesn't start it once more
  }
  res.set("Cache-Control", "no-store").type("html").send(pageHTML());
}));

module.exports = { router, map, start };
