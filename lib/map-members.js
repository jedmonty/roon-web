"use strict";
// Band members on the music map: who plays in a band with albums here, as Roon's artist pages say it (read by
// influences.js). They're put in the room left around their band after everyone else has a place, so nobody else
// moves. Someone who is on the map already, or in several of the bands, is one dot that leads to all of them.

const { finder } = require("./influences");

const SIZE = 8, GAP = 3;
const MOST = 24; // new ones of one band (an orchestra has them all)
const CELL = 40; // larger than two dots that touch can be apart
const turn = () => new Promise((r) => setImmediate(r));

// Finds the nearest free place around a dot, for one of SIZE, and keeps it
function roomFinder(dots) {
  const cells = new Map(), key = (x, y) => `${Math.floor(x / CELL)} ${Math.floor(y / CELL)}`;
  const put = (d) => { const k = key(d.x, d.y); (cells.get(k) || cells.set(k, []).get(k)).push(d); };
  dots.forEach(put);
  const free = (x, y) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const d of cells.get(key(x + i * CELL, y + j * CELL)) || []) if (Math.hypot(d.x - x, d.y - y) < d.size + SIZE + GAP) return false;
    }
    return true;
  };
  return (around, from) => {
    for (let r = around.size + SIZE + GAP; ; r += 5) {
      const steps = Math.ceil(2 * Math.PI * r / 7);
      for (let n = 0; n < steps; n++) {
        const at = from + n / steps * 2 * Math.PI, x = Math.round(around.x + r * Math.cos(at)), y = Math.round(around.y + r * Math.sin(at));
        if (free(x, y)) { put({ x, y, size: SIZE }); return { x, y }; }
      }
    }
  };
}

// Adds to the graph, after the artists it was made with, those who are only here as a member (member: true), and
// links { a: the member, b: their band, member: true }; the ones added before make way. of(key): what's known of an
// artist: { m: [[key, name, image]], of: [[key, name]] }, their members and the bands they're in, or nothing.
async function addMembers(graph, of) {
  const base = graph.base || { artists: graph.artists.length, links: graph.links.length };
  const artists = graph.artists.slice(0, base.artists), links = graph.links.slice(0, base.links);
  const find = finder(artists, artists.flatMap((a) => { const x = of(a.key) || {}; return [...x.m || [], ...x.of || []]; }));
  const people = new Map(); // a place in `artists`, or a key or name -> { at, key, name, image, bands }
  const add = (id, who, band) => {
    const p = people.get(id) || people.set(id, { ...who, bands: new Set() }).get(id);
    if (!p.image) p.image = who.image;
    if (p.at !== band) p.bands.add(band);
  };
  artists.forEach((a, i) => {
    const x = of(a.key);
    if (!x) return;
    for (const [key, name, image] of x.m || []) {
      const at = find([key, name]);
      if (at >= 0) add(at, { at }, i); else add(key || name, { at: -1, key: key || `member ${name}`, name, image: image || null }, i);
    }
    for (const band of x.of || []) { const at = find(band); if (at >= 0) add(i, { at: i }, at); }
  });

  const many = new Map(), room = roomFinder([...artists, ...graph.albums]);
  let n = 0;
  // (those in several bands first: they're the ones that connect)
  for (const p of [...people.values()].filter((x) => x.bands.size).sort((x, y) => y.bands.size - x.bands.size)) {
    const bands = [...p.bands].sort((x, y) => artists[y].albums - artists[x].albums), first = bands[0];
    if (p.at < 0) {
      const had = many.get(first) || 0;
      if (had >= MOST && bands.length < 2) continue;
      many.set(first, had + 1);
      p.at = artists.length;
      artists.push({ key: p.key, name: p.name, image: p.image, albums: 0, genre: artists[first].genre, size: SIZE, member: true, ...room(artists[first], had * 2.4) });
      if (++n % 200 === 0) await turn();
    }
    for (const b of bands) links.push({ a: p.at, b, member: true, album: 0, track: 0, guest: 0, feature: 0, example: null });
  }
  return Object.assign(graph, { artists, links, base });
}

module.exports = { addMembers };
