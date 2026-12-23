"use strict";
// The music map by year: a circle for each year with the albums that came out then, a row for each decade and
// the years of one digit under each other. An artist is in every year they have an album of, beside those
// albums; one without albums isn't here. Worked out from the map itself, as the genres are (map-genres.js).

const { layout } = require("./map-layout");
const { around } = require("./map-genres");

const EDGE = 14;                       // between a circle and what's in it
const GAP = { x: 40, y: 70 };          // between circles; more under them, where a small one's year goes
const size = (albums) => 11 + Math.min(6, 1.5 * albums); // an artist's, by their albums in that year

// Adds to the graph: years: { circles: [{ year (null: the albums without one), name, x, y, r, artists, albums }], the
// earliest first; albums: [[x, y, circle], …], as graph.albums; artists: [[artist, x, y, circle, size], …] }
async function addYears(graph) {
  const byYear = new Map();
  graph.albums.forEach((al, i) => { const y = al.year || null; (byYear.get(y) || byYear.set(y, []).get(y)).push(i); });
  const known = [...byYear.keys()].filter((y) => y !== null).sort((a, b) => a - b);

  const parts = [];
  for (const year of byYear.has(null) ? [...known, null] : known) {
    const list = byYear.get(year), of = new Map();
    list.forEach((i, k) => { for (const a of graph.albums[i].by) (of.get(a) || of.set(a, []).get(a)).push(k); });
    const who = [...of.keys()], radii = [...list.map((i) => graph.albums[i].size), ...who.map((a) => size(of.get(a).length))];
    const at = await layout(radii, who.flatMap((a, n) => of.get(a).map((k) => [list.length + n, k, 2])), 1);
    // An artist with a few albums has them above, clear of the name under the photo: turned there about their middle
    who.forEach((a, n) => {
      const own = of.get(a), all = [list.length + n, ...own];
      if (own.length > 3 || own.some((k) => graph.albums[list[k]].by.length > 1)) return;
      const mean = (ks) => [0, 1].map((d) => ks.reduce((s, k) => s + at[k][d], 0) / ks.length), [mx, my] = mean(all), [ax, ay] = at[all[0]], [bx, by] = mean(own);
      const turn = -Math.PI / 2 - Math.atan2(by - ay, bx - ax), cos = Math.cos(turn), sin = Math.sin(turn);
      for (const k of all) { const x = at[k][0] - mx, y = at[k][1] - my; at[k] = [mx + x * cos - y * sin, my + x * sin + y * cos]; }
    });
    const c = around(at.map(([x, y], k) => ({ x, y, r: radii[k] })));
    parts.push({ year, list, who, radii, at, c, r: c.r + EDGE });
  }

  // Rows and columns, each as wide as its largest. Those without a year at the right end of the last row if there's
  // room, else in a row of their own; no column is wider for them
  const decade = (y) => Math.floor(y / 10), last = known[known.length - 1];
  const dated = parts.filter((p) => p.year !== null), none = parts.find((p) => p.year === null);
  for (const p of dated) { p.col = p.year % 10; p.row = decade(p.year); }
  const places = (key, gap, list) => {
    const most = new Map(), mid = new Map();
    for (const p of list) most.set(p[key], Math.max(most.get(p[key]) || 0, p.r));
    let at = 0;
    for (const [k, r] of [...most].sort((a, b) => a[0] - b[0])) { mid.set(k, at + r); at += 2 * r + gap; }
    return mid;
  };
  const cols = places("col", GAP.x, dated), right = Math.max(0, ...dated.map((p) => cols.get(p.col) + p.r));
  if (none) {
    const end = Math.max(0, ...dated.filter((p) => p.row === decade(last)).map((p) => cols.get(p.col) + p.r + GAP.x)), fits = dated.length && right - 2 * none.r >= end;
    none.x = fits ? right - none.r : none.r;
    none.row = dated.length ? decade(last) + (fits ? 0 : 1) : 0;
  }
  const rows = places("row", GAP.y, parts);

  const years = { circles: [], albums: [], artists: [] }, whole = Math.round;
  parts.forEach((p, n) => {
    const x = whole(p === none ? p.x : cols.get(p.col)), y = whole(rows.get(p.row)), put = ([px, py]) => [whole(x + px - p.c.x), whole(y + py - p.c.y)];
    years.circles.push({ year: p.year, name: p.year === null ? "No year" : String(p.year), x, y, r: whole(p.r), artists: p.who.length, albums: p.list.length });
    p.list.forEach((i, k) => { years.albums[i] = [...put(p.at[k]), n]; });
    p.who.forEach((a, k) => years.artists.push([a, ...put(p.at[p.list.length + k]), n, p.radii[p.list.length + k]]));
  });
  graph.years = years;
  return graph;
}

module.exports = { addYears };
