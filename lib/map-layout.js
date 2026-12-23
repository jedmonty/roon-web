"use strict";
// Places for the music map's dots, so that what's connected sits together: each group of connected dots
// is spread out by itself (connections pull, all dots push apart), then the groups are packed around the
// largest, smaller ones further out. The same map always gives the same places. The work is done in
// short turns, so the connector keeps answering meanwhile.

const turn = () => new Promise((r) => setImmediate(r));
const PULL = 1.2; // toward the middle, so that a group is round rather than a string
const WIDE = 1.35; // …or rather an oval, wider than high by this squared, as a window is
const GAP = 6, GOLDEN = Math.PI * (3 - Math.sqrt(5));

function groupsOf(n, edges) {
  const to = Array.from({ length: n }, () => []), seen = new Uint8Array(n), groups = [];
  for (const [a, b] of edges) { to[a].push(b); to[b].push(a); }
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    const g = [i];
    seen[i] = 1;
    for (let k = 0; k < g.length; k++) for (const j of to[g[k]]) if (!seen[j]) { seen[j] = 1; g.push(j); }
    groups.push(g);
  }
  return { groups, degree: to.map((x) => x.length) };
}

// One group: x, y are changed in place. ids: its dots; edges: between them, as positions in ids.
async function spread(x, y, r, edges, degree, wide) {
  const n = x.length, K = 34;
  for (let i = 0; i < n; i++) { const d = K * Math.sqrt(i + 0.5), a = i * GOLDEN; x[i] = d * Math.cos(a); y[i] = d * Math.sin(a); }
  if (n < 2) return;
  const fx = new Float64Array(n), fy = new Float64Array(n), rounds = n > 300 ? 260 : 160;
  for (let round = 0; round < rounds; round++) {
    const heat = K * 3 * (1 - round / rounds) + 0.5;
    fx.fill(0); fy.fill(0);
    // Pushing apart: dots in cells nearby one by one, further cells as one dot at their middle
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { x0 = Math.min(x0, x[i]); x1 = Math.max(x1, x[i]); y0 = Math.min(y0, y[i]); y1 = Math.max(y1, y[i]); }
    const side = Math.max(K, Math.max(x1 - x0, y1 - y0) / Math.sqrt(3 * Math.sqrt(n)) + 1e-6), cells = new Map();
    const cx = (i) => Math.floor((x[i] - x0) / side), cy = (i) => Math.floor((y[i] - y0) / side);
    for (let i = 0; i < n; i++) {
      const u = cx(i), v = cy(i), id = u * 4096 + v;
      let c = cells.get(id);
      if (!c) cells.set(id, c = { u, v, x: 0, y: 0, in: [] });
      c.x += x[i]; c.y += y[i]; c.in.push(i);
    }
    const list = [...cells.values()];
    for (const c of list) { c.mx = c.x / c.in.length; c.my = c.y / c.in.length; }
    for (const c of list) for (const o of list) {
      const near = Math.abs(c.u - o.u) < 2 && Math.abs(c.v - o.v) < 2;
      for (const i of c.in) {
        if (!near) {
          const dx = x[i] - o.mx, dy = y[i] - o.my, f = K * K * o.in.length / (dx * dx + dy * dy);
          fx[i] += dx * f; fy[i] += dy * f;
        } else for (const j of o.in) {
          if (i === j) continue;
          let dx = x[i] - x[j], dy = y[i] - y[j];
          if (!dx && !dy) dx = i < j ? -0.1 : 0.1;
          const d2 = dx * dx + dy * dy, f = K * K / d2;
          fx[i] += dx * f; fy[i] += dy * f;
        }
      }
    }
    for (const [a, b, w = 1] of edges) {
      const dx = x[a] - x[b], dy = y[a] - y[b], d = Math.sqrt(dx * dx + dy * dy) || 0.1;
      const f = (d / K) * w; // (a dot with very many connections isn't torn between them all: shared out below)
      fx[a] -= dx * f / Math.sqrt(degree[a]); fy[a] -= dy * f / Math.sqrt(degree[a]);
      fx[b] += dx * f / Math.sqrt(degree[b]); fy[b] += dy * f / Math.sqrt(degree[b]);
    }
    for (let i = 0; i < n; i++) {
      fx[i] -= x[i] * PULL / wide; fy[i] -= y[i] * PULL * wide;
      const d = Math.hypot(fx[i], fy[i]) || 1, m = Math.min(d, heat) / d;
      x[i] += fx[i] * m; y[i] += fy[i] * m;
    }
    if (n > 60) await turn();
  }
  // None on top of another
  for (let round = 0; round < 60; round++) {
    let moved = false;
    const side = 2 * Math.max(...r) + GAP, cells = new Map();
    for (let i = 0; i < n; i++) { const id = `${Math.floor(x[i] / side)},${Math.floor(y[i] / side)}`; (cells.get(id) || cells.set(id, []).get(id)).push(i); }
    for (let i = 0; i < n; i++) {
      const u = Math.floor(x[i] / side), v = Math.floor(y[i] / side);
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const j of cells.get(`${u + a},${v + b}`) || []) {
        if (j <= i) continue;
        const dx = x[j] - x[i], dy = y[j] - y[i], d = Math.hypot(dx, dy) || 0.01, over = r[i] + r[j] + GAP - d;
        if (over <= 0.5) continue;
        moved = true;
        x[i] -= dx / d * over / 2; y[i] -= dy / d * over / 2; x[j] += dx / d * over / 2; y[j] += dy / d * over / 2;
      }
    }
    if (n > 60) await turn();
    if (!moved) break;
  }
}

// radii: one per dot; edges: [a, b, weight]; wide: 1 for round. Gives [[x, y], …], whole numbers around 0, 0.
async function layout(radii, edges, wide = WIDE) {
  const n = radii.length, out = Array(n);
  const { groups, degree } = groupsOf(n, edges);
  const place = new Int32Array(n), of = new Int32Array(n), inside = groups.map(() => []);
  groups.forEach((g, k) => {
    g.sort((a, b) => degree[b] - degree[a] || a - b); // the most connected start in the middle
    g.forEach((i, at) => { place[i] = at; of[i] = k; });
  });
  for (const [a, b, w] of edges) inside[of[a]].push([place[a], place[b], w]);
  const discs = [];
  for (let k = 0; k < groups.length; k++) {
    const g = groups[k], x = new Float64Array(g.length), y = new Float64Array(g.length), r = g.map((i) => radii[i]);
    await spread(x, y, r, inside[k], g.map((i) => degree[i]), wide);
    const mx = x.reduce((a, b) => a + b, 0) / g.length, my = y.reduce((a, b) => a + b, 0) / g.length;
    let size = 0;
    for (let i = 0; i < g.length; i++) { x[i] -= mx; y[i] -= my; size = Math.max(size, Math.hypot(x[i], y[i]) + r[i]); }
    discs.push({ g, x, y, r: size + GAP });
    if (k % 50 === 0) await turn();
  }
  discs.sort((a, b) => b.r - a.r || a.g[0] - b.g[0]);
  // Packing: each at the first spot of a spiral outward where none of its dots' surroundings are taken,
  // which may be a bay of the largest group. The search for one of about the same size as the last goes
  // on from where that went.
  const CELL = 24, taken = new Set(), cell = (u, v) => `${u},${v}`;
  const cellsOf = (x, y, r, f) => {
    for (let u = Math.floor((x - r) / CELL); u <= Math.floor((x + r) / CELL); u++) for (let v = Math.floor((y - r) / CELL); v <= Math.floor((y + r) / CELL); v++) if (f(cell(u, v)) === false) return false;
    return true;
  };
  let from = 0, size = Infinity;
  for (const [k, d] of discs.entries()) {
    if (d.r < size * 0.8) { from = 0; size = d.r; }
    let cx = 0, cy = 0;
    for (let s = from; k; s++) {
      const dist = Math.max(8, size * 0.6) * Math.sqrt(s), a = s * GOLDEN;
      cx = dist * Math.cos(a) * wide; cy = dist * Math.sin(a) / wide;
      if (cellsOf(cx, cy, d.r, (c) => !taken.has(c))) { from = s + 1; break; }
      if (s % 500 === 499) await turn();
    }
    if (k) cellsOf(cx, cy, d.r, (c) => { taken.add(c); });
    d.g.forEach((i, at) => {
      const x = d.x[at] + cx, y = d.y[at] + cy;
      out[i] = [Math.round(x), Math.round(y)];
      if (!k) cellsOf(x, y, radii[i] + 3 * GAP, (c) => { taken.add(c); });
    });
    if (k % 20 === 0) await turn();
  }
  return out;
}

module.exports = { layout };
