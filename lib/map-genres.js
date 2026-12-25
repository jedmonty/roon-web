"use strict";
// The music map by genre: every main genre a circle with its artists and albums in it, those of one closer
// genre ("Art Rock" in "Pop/Rock") together in a circle of their own. Worked out from the map itself
// (map-graph.js), so one kept from before gets it too without reading the library again.
// Each artist is in it once, in the genre of most of their albums, with their albums around them.

const { layout } = require("./map-layout");

const turn = () => new Promise((r) => setImmediate(r));
const APART = { sub: 16, main: 46 }; // between circles
const EDGE = { sub: 14, main: 26 };  // between a circle and what's in it
const FEW = 4;                       // artists and albums: a closer genre with fewer goes with the rest of its main genre
const WIDE = 1.35;                   // the main circles lie wider than high, as map-layout.js's dots do

// Circles of these sizes side by side, the largest in the middle: each touches two placed before it, where
// that's nearest the middle. Gives [[x, y], …].
async function pack(radii, wide = 1) {
  const order = radii.map((_, i) => i).sort((a, b) => radii[b] - radii[a] || a - b), at = [], put = [];
  const far = (x, y) => Math.hypot(x / wide, y * wide);
  for (const i of order) {
    const r = radii[i];
    let best = null;
    const offer = (x, y) => {
      const d = far(x, y);
      if ((!best || d < best.d - 1e-6) && put.every((o) => Math.hypot(o.x - x, o.y - y) >= o.r + r - 1e-6)) best = { x, y, d };
    };
    if (!put.length) best = { x: 0, y: 0 };
    for (let a = 0; a < put.length; a++) {
      const A = put[a];
      if (put.length === 1) offer(A.x + A.r + r, A.y);
      for (let b = a + 1; b < put.length; b++) {
        const B = put[b], d = Math.hypot(B.x - A.x, B.y - A.y), ra = A.r + r, rb = B.r + r;
        if (d > ra + rb || !d) continue;
        const along = (ra * ra - rb * rb + d * d) / (2 * d), h = Math.sqrt(Math.max(0, ra * ra - along * along)), ux = (B.x - A.x) / d, uy = (B.y - A.y) / d;
        for (const s of [1, -1]) offer(A.x + ux * along - uy * h * s, A.y + uy * along + ux * h * s);
      }
    }
    put.push({ x: best.x, y: best.y, r });
    at[i] = [best.x, best.y];
    if (put.length % 10 === 0) await turn();
  }
  return at;
}
// The circle around circles: { x, y, r }, near enough the smallest
function around(list) {
  let x = 0, y = 0, r = 0;
  for (let step = .5, n = 0; n < 200; n++, step *= .97) {
    const far = list.reduce((m, c) => { const d = Math.hypot(c.x - x, c.y - y) + c.r; return d > m.d ? { d, c } : m; }, { d: -1 });
    const d = Math.hypot(far.c.x - x, far.c.y - y) || 1, by = Math.min(d, (far.d - r) || 0, far.d) * step * .2;
    x += (far.c.x - x) / d * by; y += (far.c.y - y) / d * by;
  }
  for (const c of list) r = Math.max(r, Math.hypot(c.x - x, c.y - y) + c.r);
  return { x, y, r };
}
const tally = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const top = (m) => [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), "en"))[0];

// Adds to the graph: gx, gy of every artist and album, `in` (the circle it's in, a position in `circles`), and
// circles: [{ genre, name, sub, x, y, r, artists, albums }], main ones (sub: false) before theirs. genre: -1 for none.
async function addGenres(graph) {
  const { artists, albums, links, genres } = graph;
  // Whose each album is here: its first artist's; one by nobody in particular stands by itself
  const home = albums.map((al) => (al.by.length ? al.by.find((a) => artists[a].genre === al.genre) ?? al.by[0] : -1));

  // Each artist's closer genre: of most of their albums in their genre, or of those they worked with
  const subs = artists.map(() => new Map());
  albums.forEach((al) => { if (al.sub) for (const a of al.by) if (artists[a].genre === al.genre) tally(subs[a], al.sub); });
  const closer = subs.map((m) => (m.size ? top(m)[0] : null)), near = new Map();
  for (const { a, b } of links) for (const [x, y] of [[a, b], [b, a]]) if (!closer[x] && !artists[x].albums && closer[y] && artists[x].genre === artists[y].genre) tally(near.get(x) || near.set(x, new Map()).get(x), closer[y]);
  for (const [x, m] of near) closer[x] = top(m)[0];

  // Who and what is in each: main genre -> closer genre (null: the rest) -> dots (albums after the artists)
  const mains = new Map(), dot = (genre, sub, i) => {
    const g = mains.get(genre) || mains.set(genre, new Map()).get(genre);
    (g.get(sub) || g.set(sub, []).get(sub)).push(i);
  };
  const A = artists.length;
  artists.forEach((a, i) => dot(a.genre, closer[i], i));
  albums.forEach((al, i) => { const h = home[i]; if (h >= 0) dot(artists[h].genre, closer[h], A + i); else dot(al.genre, al.sub || null, A + i); });
  for (const g of mains.values()) for (const [sub, list] of [...g]) if (sub !== null && list.length < FEW) { g.delete(sub); g.set(null, (g.get(null) || []).concat(list)); }

  const size = (i) => (i < A ? artists[i].size : albums[i - A].size);
  const joined = [...albums.flatMap((_, i) => (home[i] >= 0 ? [[home[i], A + i, 2]] : [])), ...links.map((l) => [l.a, l.b, l.album ? 1 : l.track || l.guest || l.member ? .5 : .2])];
  const edges = new Map(); // by the first dot, for picking those within one circle
  for (const e of joined) (edges.get(e[0]) || edges.set(e[0], []).get(e[0])).push(e);

  const big = [];
  for (const [genre, g] of mains) {
    const parts = [];
    for (const [sub, list] of g) {
      const place = new Map(list.map((i, k) => [i, k]));
      const inside = list.flatMap((i) => (edges.get(i) || []).filter((e) => place.has(e[1])).map(([a, b, w]) => [place.get(a), place.get(b), w]));
      const at = await layout(list.map(size), inside, 1);
      const c = around(list.map((i, k) => ({ x: at[k][0], y: at[k][1], r: size(i) })));
      parts.push({ sub, list, at, c, r: c.r + EDGE.sub });
    }
    const at = await pack(parts.map((p) => p.r + APART.sub / 2)), one = parts.length === 1;
    const c = around(parts.map((p, k) => ({ x: at[k][0], y: at[k][1], r: p.r })));
    big.push({ genre, parts, at, c, one, r: c.r + (one ? 0 : EDGE.main) });
  }
  big.sort((a, b) => b.r - a.r);
  const at = await pack(big.map((b) => b.r + APART.main / 2), WIDE);
  const circles = [], many = (list) => ({ artists: list.filter((i) => i < A && !artists[i].member).length, albums: list.filter((i) => i >= A).length }), whole = Math.round;
  big.forEach((b, n) => {
    const name = b.genre < 0 ? "No genre" : genres[b.genre].name, [x, y] = at[n];
    circles.push({ genre: b.genre, name, sub: false, x: whole(x), y: whole(y), r: whole(b.r), ...many(b.parts.flatMap((p) => p.list)) });
    b.parts.forEach((p, k) => {
      const px = x - b.c.x + b.at[k][0], py = y - b.c.y + b.at[k][1];
      if (!b.one) circles.push({ genre: b.genre, name: p.sub || `Other ${name}`, sub: true, x: whole(px), y: whole(py), r: whole(p.r), ...many(p.list) });
      p.list.forEach((i, j) => Object.assign(i < A ? artists[i] : albums[i - A], { gx: whole(px - p.c.x + p.at[j][0]), gy: whole(py - p.c.y + p.at[j][1]), in: circles.length - 1 }));
    });
  });
  graph.circles = circles;
  return graph;
}

module.exports = { addGenres, pack, around };
