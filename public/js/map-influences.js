"use strict";
// Roon Web: influences on the music map: lines from an artist to those they influenced, as Roon's artist pages say it,
// in a colour of their own and with arrows at what's chosen. They move nothing: everyone's place comes from whom they
// worked with (music-map.js). The connector reads them one artist at a time (lib/influences.js), so they come in bit by bit.
// Plain script sharing one global scope with the others; index.html loads them in order.

const MapSway = {
  at: 0, version: "",  // which map they're for, and which reading
  lines: [], of: new Map(), outside: {}, // { a, b }: a influenced b; an artist's place -> { by, to }: the lines to and from them
  reading: null,       // { done, total } while the connector reads them
  more: false,         // whether there's more to come
  poll: 12000, timer: 0,
};
// Gold: tells apart from the lines for working together in both themes, also for the colour blind
const SWAY_COLOUR = { light: "#b07a00", dark: "#c99018" };
const NO_SWAY = { by: [], to: [] };
const swayOf = (i) => MapSway.of.get(i) || NO_SWAY;
const swayShown = () => MAP_LINES.influences.on && !byYear(); // (by year an artist is in many places)
const swayLines = (i) => (swayShown() ? [...swayOf(i).by, ...swayOf(i).to] : []);

// links: [who, whom they influenced], by their places on the map
function setSway(at, version, links, outside) {
  const of = new Map(), its = (i) => of.get(i) || of.set(i, { by: [], to: [] }).get(i);
  const lines = links.map(([a, b]) => { const l = { a, b }; its(a).to.push(l); its(b).by.push(l); return l; });
  Object.assign(MapSway, { at, version, lines, of, outside });
}
// Another map: the same lines between the same artists, at their places there, until its own are here
function moveSway(from, to) {
  if (!from || MapSway.at !== from.at) return setSway(0, "", [], {});
  const places = new Map(to.dots.slice(0, to.artists).map((d, i) => [d.key, i])), place = (i) => places.get(from.dots[i].key);
  const links = MapSway.lines.map((l) => [place(l.a), place(l.b)]).filter(([a, b]) => a !== undefined && b !== undefined);
  setSway(to.at, "", links, Object.fromEntries(Object.entries(MapSway.outside).map(([i, n]) => [place(i), n]).filter(([i]) => i !== undefined)));
}
function swayLater(page) {
  clearTimeout(MapSway.timer);
  MapSway.timer = setTimeout(() => { if (cur() === page) loadInfluences(page); }, MapSway.poll);
}
async function loadInfluences(page) {
  clearTimeout(MapSway.timer);
  const at = MusicMap.data.at;
  let r;
  try { r = await api(`/api/map/influences?have=${MapSway.at === at ? encodeURIComponent(MapSway.version) : ""}`); } catch {
    if (MapSway.more && cur() === page) swayLater(page);
    return; // (the map does without)
  }
  if (cur() !== page || !MusicMap.data || MusicMap.data.at !== at || !r.at) return;
  if (r.at !== at) { if (r.at > at) { MapSway.more = true; loadMap(page); } return; } // (another map since: with the bands' members)
  MapSway.reading = r.reading || null;
  if (r.links) {
    setSway(at, r.version, r.links, r.outside || {});
    MusicMap.beside = besideOf(MusicMap.sel);
    queueMap();
    if (MusicMap.sel >= 0) keepCardPlace(showMapCard);
  }
  showMapLines();
  showMapSub();
  MapSway.more = !!(MapSway.reading || r.soon);
  if (MapSway.more) swayLater(page);
}
/* ---------- on the page ---------- */

// After the numbers under the title
function swaySub() {
  const { lines, reading } = MapSway, n = MusicMap.data && MapSway.at === MusicMap.data.at ? lines.length : 0;
  if (byYear()) return "";
  return (n && MAP_LINES.influences.on ? ` · ${countOf(n, "influence")}` : "") + (reading ? ` · reading influences and members, ${fmtNum(reading.done)} of ${fmtNum(reading.total)} artists` : "");
}
// In an artist's card
function swayCardHTML(i) {
  const { dots } = MusicMap.data, [moreBy, moreTo] = MapSway.outside[i] || [0, 0];
  const part = (title, list, more) => {
    if (!list.length && !more) return "";
    const them = list.sort((a, b) => dots[b].albums - dots[a].albums), left = them.length - MAP.partners;
    return `<h3 data-sway="${title}">${title}</h3>${them.slice(0, MAP.partners).map((n) => mapPersonHTML(n, mapDotSub(dots[n]))).join("")}${left > 0 ? `<p>and ${fmtNum(left)} more</p>` : ""}${more ? `<p>${them.length ? "and " : ""}${fmtNum(more)} not on your map</p>` : ""}`;
  };
  return part("Influenced by", swayOf(i).by.map((l) => l.a), moreBy) + part("Influenced", swayOf(i).to.map((l) => l.b), moreTo);
}

// …which can be a long way down it: straight there
const swayJumpsHTML = (i) => [["Influenced by", swayOf(i).by.length], ["Influenced", swayOf(i).to.length]].filter(([, n]) => n)
  .map(([title, n]) => `<button class="chip" data-action="map-jump" data-to="${title}">${title} ${fmtNum(n)}</button>`).join("");
ACTIONS["map-jump"] = (b) => {
  const list = view.querySelector(".mm-list"), h = list && list.querySelector(`[data-sway="${b.dataset.to}"]`);
  if (h) list.scrollTop += h.getBoundingClientRect().top - list.getBoundingClientRect().top - 8;
};

/* ---------- drawing ---------- */

// stroke: music-map.js's own, for lines. at: what's chosen, or -1; back: how much of the rest is still seen
function drawSway(ctx, stroke, { at, back, wide }) {
  if (!swayShown() || !MapSway.lines.length) return;
  const colour = SWAY_COLOUR[effectiveTheme()];
  // The more there are, the fainter, so that the map itself stays the first thing seen
  stroke(MapSway.lines, colour, wide * .7, Math.max(.07, Math.min(.3, .3 * Math.sqrt(300 / MapSway.lines.length))) * back);
  if (at < 0) return;
  const mine = swayLines(at), { dots } = MusicMap.data, k = MusicMap.z.k;
  stroke(mine, colour, wide, .7, true);
  // An arrow on each, beside what's chosen (the other end is often out of sight): in from an influence, out to the influenced
  ctx.fillStyle = colour; ctx.globalAlpha = 1;
  ctx.beginPath();
  for (const { a, b } of mine) {
    const o = dots[at], x0 = mapX(dots[a].x), y0 = mapY(dots[a].y), x1 = mapX(dots[b].x), y1 = mapY(dots[b].y), far = Math.hypot(x1 - x0, y1 - y0);
    if (far < (dots[a].r + dots[b].r) * k + 40) continue; // no room for one
    const u = (x1 - x0) / far, v = (y1 - y0) / far, r = o.r * k + 14, s = b === at ? -r : r + 11, x = mapX(o.x) + u * s, y = mapY(o.y) + v * s; // its tip
    ctx.moveTo(x, y); ctx.lineTo(x - u * 11 - v * 5, y - v * 11 + u * 5); ctx.lineTo(x - u * 11 + v * 5, y - v * 11 - u * 5); ctx.closePath();
  }
  ctx.fill();
}
