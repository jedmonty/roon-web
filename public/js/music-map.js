"use strict";
// Roon Web: the music map: your artists as round dots with their photos, their albums around them, and lines
// between artists who worked together. The connector makes the map (features/music-map.js); this draws it
// on a canvas and zooms in on it, as the listening mosaics do (listening-mosaic.js).
// Three ways to look at it: Artists, everyone placed by whom they worked with; Genres, a circle for each main
// genre, with its photo, that opens to show its artists and albums, those of a closer genre together; and Years, a
// circle for each year with some of its covers, a row for each decade, that opens to its albums and whose they are.
// What's typed in its filter leaves only what matches in each of them, the rest a faint trace.
// Plain script sharing one global scope with the others; index.html loads them in order.

const MAP = {
  out: .8, in: 14,        // how far out (of all of it in the window: 1) and in (pixels per unit of the map)
  step: 1.8, ms: 260,     // a button or key, and how long it takes
  pan: 80,                // pixels an arrow key moves it
  pic: 7, cover: 9,       // the smallest a photo's radius and a cover's side are drawn at, in pixels; under that, a dot
  name: 11, title: 64,    // …and an artist's radius and an album's side with its name whatever its rank
  names: 60,              // names shown at once otherwise, the artists with the most albums first
  loads: 8, pixels: 24e6, // pictures loading at once, and kept (the ones out of sight are forgotten past that)
  found: 2,               // …and at most, for going to what the filter found
  close: 1.2,             // how far in, at least, for going to one
  near: 6,                // pixels beside a dot that still count as on it
  typed: 220, letters: 2, // ms after the last key before it filters, and the fewest letters it does it for
  member: [4, 6],         // pixels: the radius from which a band's member is there without being asked for, and is there fully
  trail: 100,             // the most steps back that are kept
  trace: .09,             // how much of what doesn't match is still seen
  poll: 2500,             // ms between questions while the connector is making the map
  opens: { genres: [1.7, 2.6], years: [2.2, 3.2] }, // zoomed in this many times all circles begin to open, and have
  open: 320,              // ms a circle takes to open or close
  circle: 34,             // pixels: the smallest radius of a closer genre's circle that has its name
  decade: .09,            // by year: the room at the left for the decades' names, as part of the width
  partners: 60,           // the most listed in an artist's card
};
// The three main genres with the most albums have a colour each; the rest are grey (more couldn't be told apart).
// Blue, orange and aqua: checked for colour blindness against both themes' backgrounds.
const MAP_COLOURS = { light: ["#257de0", "#f47230", "#00b894"], dark: ["#338ced", "#e76624", "#00a888"] };
const MusicMap = {
  data: null,                // { at, dots, lines, genres, artists } (readMap)
  by: ["genres", "years"].find((x) => x === lsGet("roonweb.map")) || "artists", // which way it's looked at
  open: -1, shown: [],       // in circles: the main one opened (its place in data.circles), and how open each is (0 to 1)
  kept: {},                  // the other ways: where each was looked at, and what was open
  z: null, fit: 1,           // where it's looked at: { k, x, y } (k pixels a unit; x, y of the map in the middle), and the k that shows all
  text: "", match: null, best: -1, // the filter: what's typed, the dots that match (null: not filtering), and the likeliest one meant
  lit: null, whose: null,    // …the circles with some of them: circle -> its albums that match, and -> how many artists
  beside: new Set(),         // what's chosen and what it's connected to, there whatever the filter
  w: 0, h: 0, sel: -1,
  trail: [], step: -1,       // what's been chosen, one after the other: { key, album }, and which of them was last
  pics: new Map(), queue: [], busy: 0, watch: null, anim: 0, queued: false, dragged: -1e9,
};
const mapCanvas = () => { const p = cur(); return p && p.kind === "map" ? view.querySelector(".mmap > canvas") : null; };

// The connector's answer, for drawing: every dot in one list, artists first, each knowing its lines
function readMap(r) {
  const dots = [
    ...r.artists.map((a) => ({ ...a, r: a.size, src: a.image ? `/api/dimage/${a.image}` : "" })),
    ...r.albums.map((a) => ({ ...a, album: true, name: a.title, r: a.size, src: a.image ? `/api/dimage/${a.image}` : "" })),
  ].map((d) => ({ ...d, lines: [] }));
  const lines = [], line = (a, b, l) => { const x = { a, b, l }; lines.push(x); dots[a].lines.push(x); dots[b].lines.push(x); };
  r.albums.forEach((al, i) => al.by.forEach((a) => line(a, r.artists.length + i, null)));
  for (const l of r.links) line(l.a, l.b, l);
  const ranked = dots.map((_, i) => i).slice(0, r.artists.length).sort((a, b) => dots[b].albums - dots[a].albums || dots[b].lines.length - dots[a].lines.length);
  for (const d of dots) d.minor = !!d.member && d.lines.length < 2; // (in one band only: seen closer by)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of dots) { x0 = Math.min(x0, d.x - d.r); x1 = Math.max(x1, d.x + d.r); y0 = Math.min(y0, d.y - d.r); y1 = Math.max(y1, d.y + d.r); }
  return { at: r.at, dots, lines, genres: r.genres, artists: r.artists.length, albums: r.albums.length, links: r.links.filter((l) => !l.member).length, members: r.artists.filter((a) => a.member).length, ranked, box: { x0, y0, x1, y1 }, ways: mapWays(r, dots, ranked, lines) };
}
// What each way has of its own: its circles, its lines, its artists by rank, and where every dot is: [x, y, circle],
// nothing for one that isn't in it. By year an artist is in several places: a dot for each, after all the others, that
// stands for the artist (`of`) and is never chosen itself.
function mapWays(r, dots, ranked, lines) {
  const y = r.years || { circles: [], albums: [], artists: [] }, n = r.artists.length, whole = dots.length;
  const genres = { circles: r.circles || [], lines, ranked, at: dots.map((d) => [d.gx, d.gy, d.in]) };
  const artists = { circles: [], lines, ranked, at: dots.map((d) => [d.x, d.y, -1]) };
  const years = { circles: y.circles.map((c) => ({ ...c })), lines: [], ranked: [], at: dots.map((_, i) => (i < n ? null : y.albums[i - n] || null)) };
  const there = new Map();
  for (const d of dots) d.yearLines = [];
  for (const [a, px, py, c, size] of y.artists) {
    there.set(`${a} ${c}`, dots.length);
    years.ranked.push(dots.length);
    years.at.push([px, py, c]);
    dots.push({ ...dots[a], of: a, r: size, lines: [], yearLines: [], own: [] });
  }
  r.albums.forEach((al, i) => {
    const c = (y.albums[i] || [])[2];
    for (const a of al.by) {
      const b = there.get(`${a} ${c}`);
      if (b === undefined) continue;
      const x = { a: b, b: n + i, l: null };
      dots[b].own.push(n + i);
      years.lines.push(x); dots[a].yearLines.push(x); dots[n + i].yearLines.push(x);
    }
  });
  years.ranked.sort((a, b) => dots[b].albums - dots[a].albums);
  // The covers on a closed year: of the artists with the most albums, one each
  years.circles.forEach((c, i) => {
    const own = years.ranked.filter((b) => years.at[b][2] === i).map((b) => years.lines.find((x) => x.a === b && dots[x.b].src)).filter(Boolean).map((x) => x.b);
    c.covers = [...new Set(own)].slice(0, 4);
  });
  genres.circles.forEach((c, i) => { c.main = c.sub ? genres.circles.findIndex((m) => !m.sub && m.genre === c.genre) : i; });
  years.circles.forEach((c, i) => { c.main = i; });
  dots.forEach((d, i) => { d.id = d.of === undefined ? i : d.of; });
  return { artists, genres, years, whole };
}
// Everything put where it is in the way chosen
const byGenre = () => MusicMap.by === "genres", byYear = () => MusicMap.by === "years", inCircles = () => byGenre() || byYear();
function placeMap() {
  const data = MusicMap.data, way = data.ways[MusicMap.by];
  data.dots.forEach((d, i) => {
    const at = way.at[i];
    d.off = !at;
    if (at) [d.x, d.y, d.in] = at; else d.in = -1;
  });
  if (!way.box) {
    way.box = inCircles() ? boxOf(way.circles) : data.box;
    if (byYear()) way.box.x0 -= (way.box.x1 - way.box.x0) * MAP.decade; // (the decades' names)
  }
  Object.assign(data, { circles: way.circles, lines: way.lines, ranked: way.ranked, box: way.box });
  lightCircles();
}
const boxOf = (list) => list.reduce((b, { x, y, r }) => ({ x0: Math.min(b.x0, x - r), y0: Math.min(b.y0, y - r), x1: Math.max(b.x1, x + r), y1: Math.max(b.y1, y + r) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
// How far the circle a dot is in is open (1: there are none; 0: the dot isn't there this way)
const mainOf = (d) => (MusicMap.data.circles[d.in] || { main: -1 }).main;
const openOf = (d) => (d.off ? 0 : (inCircles() ? MusicMap.shown[mainOf(d)] || 0 : 1) * closeOf(d));
// A member of one band only is there from closer by, beside what's chosen, or when the filter finds them
function closeOf(d) {
  const M = MusicMap, [from, to] = MAP.member;
  if (!d.minor || M.beside.has(d.id) || (M.match && foundIt(d))) return 1;
  return Math.max(0, Math.min(1, (d.r * (M.z ? M.z.k : 0) - from) / (to - from)));
}
// (an artist's place in a year is found by their albums of that year)
const foundIt = (d) => (d.own ? d.own.some((i) => MusicMap.match.has(i)) : MusicMap.match.has(d.id));
const onMapNow = (d) => !MusicMap.match || foundIt(d) || MusicMap.beside.has(d.id);
const shownOf = (d) => (onMapNow(d) ? openOf(d) : 0);
const chosenOf = (i) => { const d = MusicMap.data.dots[i]; return d && d.of !== undefined ? d.of : i; };
// The kinds of lines between artists, each of which can be hidden; the cards list what they stand for either way
const MAP_LINES = {
  together: { name: "Worked together", title: "the lines between artists who worked together", any: (d) => d.links > 0 },
  members: { name: "Band members", title: "the lines from bands to their members", any: (d) => d.dots.some((x) => x.lines.some((l) => l.l && l.l.member)) },
  influences: { name: "Influences", title: "the lines for who influenced whom", any: () => MapSway.lines.length > 0 || !!MapSway.reading },
};
for (const kind in MAP_LINES) MAP_LINES[kind].on = lsGet(`roonweb.map.${kind}`) !== "off";
const lineShown = ({ l }) => !l || MAP_LINES[l.member ? "members" : "together"].on; // (an album's always is)
const linesOf = (i) => { const d = MusicMap.data.dots[i]; return byYear() ? d.yearLines : d.lines.filter(lineShown); };
const mapLinesHTML = () => `<div class="mm-lines" role="group" aria-label="Lines on the map" hidden>${Object.entries(MAP_LINES).map(([kind, { name }]) => `<button class="${kind}" data-action="map-lines" data-kind="${kind}"><i></i>${name}</button>`).join("")}</div>`;
function showMapLines() {
  const el = view.querySelector(".mm-lines"), d = MusicMap.data;
  if (!el || !d) return;
  for (const b of el.children) {
    const kind = MAP_LINES[b.dataset.kind];
    b.hidden = !kind.any(d);
    b.setAttribute("aria-pressed", kind.on);
    b.title = `${kind.on ? "Hide" : "Show"} ${kind.title}`;
  }
  el.hidden = byYear() || [...el.children].every((b) => b.hidden); // (by year there are only those to albums)
}
ACTIONS["map-lines"] = (b) => {
  const kind = MAP_LINES[b.dataset.kind];
  kind.on = !kind.on;
  lsSet(`roonweb.map.${b.dataset.kind}`, kind.on ? "on" : "off");
  MusicMap.beside = besideOf(MusicMap.sel);
  showMapLines();
  showMapSub();
  queueMap();
};
// By year: the circles with something of what's chosen, each with its albums there; null: nothing is chosen, or nothing of it is here
function yearsChosen() {
  const { data, sel } = MusicMap, d = byYear() && data.dots[sel];
  if (!d) return null;
  const has = new Map();
  for (const i of d.album ? [sel] : [...new Set(d.yearLines.map((l) => l.b))]) { const c = data.dots[i].in; if (c >= 0) (has.get(c) || has.set(c, []).get(c)).push(i); }
  return has.size ? has : null;
}
// The circles that stand out, each with its albums that make it: of what's chosen, else of what the filter found; null: all alike
const litCircles = () => yearsChosen() || (inCircles() ? MusicMap.lit : null);

/* ---------- the filter ---------- */

// For comparing: no accents or capitals, and signs as spaces
const MAP_LETTERS = { ø: "o", æ: "ae", œ: "oe", ß: "ss", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i" };
const plainText = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'’`]/g, "").replace(/[øæœßłđðþı]/g, (c) => MAP_LETTERS[c]).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const unspaced = (s) => s.replace(/ /g, "");
// What a dot is found by: its name, also run together ("acdc", "rem"), and an album's artist, year and decade
function mapText(d) {
  if (d.text === undefined) {
    const name = plainText(d.name), by = d.album ? plainText(d.artist) : "";
    d.text = ` ${name} ${unspaced(name)} ${by} ${unspaced(by)}${d.year ? ` ${d.year} ${Math.floor(d.year / 10)}0s` : ""}`;
  }
  return d.text;
}
// Every word typed begins one of its words; or the whole is a genre's name. An artist found brings their albums, an
// album its artists. Gives { match, best }
function findOnMap(typed) {
  const { data } = MusicMap, whole = data.ways.whole, q = plainText(typed), match = new Set();
  const words = typed.trim().split(/\s+/).map(plainText).filter(Boolean).map((w) => [` ${w}`, ` ${unspaced(w)}`]);
  if (unspaced(q).length < MAP.letters) return { match: null, best: -1 };
  let best = -1, most = 0;
  for (let i = 0; i < whole; i++) {
    const d = data.dots[i], text = mapText(d);
    if (!words.every(([a, b]) => text.includes(a) || text.includes(b))) continue;
    match.add(i);
    const name = plainText(d.name), score = (name === q || unspaced(name) === unspaced(q) ? 4e6 : name.startsWith(q) ? 2e6 : 0) + (d.album ? 0 : 1e6 + d.albums);
    if (/^\d+s?$/.test(q) && score < 2e6) continue; // (a year is nobody in particular)
    if (best < 0 || score > most) { most = score; best = i; }
  }
  for (const i of [...match]) for (const l of data.dots[i].lines) if (!l.l) match.add(l.a === i ? l.b : l.a);
  data.genres.forEach((g, n) => { if (plainText(g.name) === q) for (let i = 0; i < whole; i++) if (data.dots[i].genre === n) match.add(i); });
  for (let i = data.artists; i < whole; i++) if (data.dots[i].sub && plainText(data.dots[i].sub) === q) { match.add(i); for (const l of data.dots[i].lines) match.add(l.a); }
  return { match, best };
}
function lightCircles() {
  const M = MusicMap;
  M.lit = M.whose = null;
  if (!M.match) return;
  M.lit = new Map(); M.whose = new Map();
  M.data.dots.forEach((d, i) => {
    if (d.off || !foundIt(d)) return;
    for (const c of new Set([d.in, mainOf(d)])) if (c >= 0) {
      if (!M.lit.has(c)) { M.lit.set(c, []); M.whose.set(c, 0); }
      if (d.album) M.lit.get(c).push(i); else M.whose.set(c, M.whose.get(c) + 1);
    }
  });
}
function filterMap(text) {
  const M = MusicMap, was = M.match;
  M.text = text;
  if (!M.data) return;
  Object.assign(M, findOnMap(text));
  if (!was && !M.match) return;
  lightCircles();
  pointAt(-1);
  if (M.sel >= 0) pickMapDot(-1);
  showMapSub();
  const live = view.querySelector(".mm-live");
  if (live) live.textContent = view.querySelector(".page-sub").textContent;
  if (M.z) goToFound();
}
// All that was found in the window: in its genre or year if it's all in one; without a filter all of the map
function goToFound() {
  const M = MusicMap, found = M.match ? M.data.dots.filter((d) => !d.off && foundIt(d)) : [], mains = M.lit ? [...M.lit.keys()].filter((i) => !M.data.circles[i].sub) : [];
  if (M.match && !found.length) { showMapCrumb(); return queueMap(); }
  if (inCircles() && (byYear() || mains.length !== 1)) return openCircle(mains.length === 1 ? mains[0] : -1);
  if (inCircles()) { M.open = mains[0]; showMapCrumb(); }
  moveMap(M.match ? mapViewOf(boxOf(found), MAP.found, 60) : mapViewOf(M.data.box), true);
}
// What it says under the title
function showMapSub() {
  const M = MusicMap, el = view.querySelector(".page-sub");
  if (!el) return;
  if (!M.match) { el.textContent = mapSub(M.data) + swaySub(); return; }
  const found = new Set(M.data.dots.filter((d) => !d.off && foundIt(d)).map((d) => d.id)), albums = [...found].filter((i) => M.data.dots[i].album).length;
  const what = [[found.size - albums, "artist"], [albums, "album"]].filter(([n]) => n).map(([n, w]) => countOf(n, w)).join(" and ");
  el.textContent = found.size ? `${what} for “${M.text.trim()}”` : `Nothing ${M.match.size ? "in this view" : "on the map"} for “${M.text.trim()}”`;
}
let mapTyping = 0;
view.addEventListener("input", (e) => {
  if (e.target.id !== "mapFilter") return;
  clearTimeout(mapTyping);
  mapTyping = setTimeout(() => { if (view.contains(e.target)) filterMap(e.target.value); }, MAP.typed);
});
// Enter goes to the likeliest one, Escape lets go of the filter
view.addEventListener("keydown", (e) => {
  if (e.target.id !== "mapFilter" || e.isComposing || (e.key !== "Enter" && !(e.key === "Escape" && e.target.value))) return;
  e.preventDefault();
  e.stopPropagation();
  clearTimeout(mapTyping);
  if (e.key === "Escape") e.target.value = "";
  if (e.target.value !== MusicMap.text) filterMap(e.target.value);
  if (e.key === "Enter" && MusicMap.match && MusicMap.best >= 0) pickMapDot(MusicMap.best, true);
});

/* ---------- the page ---------- */

function openMap(route) {
  S.stack = [{ kind: "map" }];
  render();
  view.scrollTop = 0;
  navigated(cur(), route);
}
const mapSub = (d) => byYear() ? `${countOf(d.albums, "album")} from ${countOf(d.circles.filter((c) => c.year !== null).length, "year")}. Click one to look inside` : byGenre() ? `${fmtNum(d.artists - d.members)} artists and ${fmtNum(d.albums)} albums in ${countOf(d.circles.filter((c) => !c.sub && c.genre >= 0).length, "genre")}. Click one to look inside` : `${fmtNum(d.artists - d.members)} artists and ${fmtNum(d.albums)} albums${MAP_LINES.together.on ? `, with ${fmtNum(d.links)} lines between artists who worked together` : ""}${d.members ? ` · ${countOf(d.members, "band member")}` : ""}`;
function renderMap(page) {
  setTitle("Music map");
  view.innerHTML = `<div class="page full map-page"><div class="home-head"><h1 class="page-title">Music map</h1>
      <div class="home-tools"><label class="lib-filter">${icon("search")}<input id="mapFilter" type="search" placeholder="Filter" aria-label="Filter the map by artist, album, genre or year" value="${esc(MusicMap.text)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"></label><div class="seg" role="radiogroup" aria-label="Show by">${[["artists", "Artists"], ["genres", "Genres"], ["years", "Years"]].map(([v, name]) => `<label><input type="radio" name="mapBy" value="${v}" data-action="map-by"${MusicMap.by === v ? " checked" : ""}><span>${name}</span></label>`).join("")}</div></div></div>
    <p class="page-sub">${MusicMap.data ? mapSub(MusicMap.data) : "Your artists, their albums and who worked with whom"}</p>
    <div class="mmap"></div></div>`;
  if (MusicMap.data) { showMapSub(); drawMapPage(page); }
  else view.querySelector(".mmap").innerHTML = `<div class="spinner"></div>`;
  loadMap(page);
}
const mapSays = (title, text, button = "") => {
  const el = view.querySelector(".mmap");
  if (el && !MusicMap.data) el.innerHTML = `<div class="empty"><div><h2>${title}</h2><p role="status">${esc(text)}</p>${button}</div></div>`;
};
// Ask for the map, and again while it's being made; `again`: also after it failed
async function loadMap(page, again = false) {
  let r;
  try { r = await api(`/api/map${again ? "?again=1" : ""}`); } catch (e) {
    if (cur() === page) mapSays("The map isn’t available", e.message, `<button class="chip" data-action="map-again">Try again</button>`);
    if (cur() === page && MusicMap.data) swayLater(page); // (the one that's here stays)
    return;
  }
  if (cur() !== page) return;
  if (r.status === "error") return mapSays("Couldn’t make the map", r.error || "", `<button class="chip" data-action="map-again">Try again</button>`);
  if (r.status === "building") {
    const how = r.step ? `Reading your ${r.step}: ${fmtNum(r.done)} of ${fmtNum(r.total)}.` : "Working out where everything goes.";
    mapSays("Making your map", `${how} This takes some minutes the first time, and goes on if you leave this page.`);
    setTimeout(() => { if (cur() === page) loadMap(page); }, MAP.poll);
    return;
  }
  if (MusicMap.data && MusicMap.data.at === r.at) { loadInfluences(page); return; }
  // (a newer one: what was chosen stays chosen, if it's still there)
  const was = MusicMap.data, had = was && was.dots[MusicMap.sel], inside = was && was.circles[MusicMap.open];
  MusicMap.data = readMap(r);
  moveSway(was, MusicMap.data);
  MusicMap.open = -1; MusicMap.shown = []; MusicMap.kept = {};
  Object.assign(MusicMap, findOnMap(MusicMap.text));
  placeMap();
  MusicMap.sel = had ? MusicMap.data.dots.findIndex((d) => d.key === had.key && !!d.album === !!had.album) : -1;
  MusicMap.beside = besideOf(MusicMap.sel);
  // The view stays too, moved along with what's chosen; all of the map when that's gone
  const now = MusicMap.data.dots[MusicMap.sel];
  if (had && !now) MusicMap.z = null;
  else if (had && MusicMap.z && !had.off && !now.off && (had.x !== now.x || had.y !== now.y)) {
    cancelAnimationFrame(MusicMap.anim);
    MusicMap.z = { ...MusicMap.z, x: MusicMap.z.x + now.x - had.x, y: MusicMap.z.y + now.y - had.y };
  }
  if (inside && (now || !had)) MusicMap.open = MusicMap.data.circles.findIndex((c) => !c.sub && c.name === inside.name);
  if (byGenre() && now) MusicMap.open = mainOf(now);
  showMapSub();
  const first = !MusicMap.z;
  keepCardPlace(() => drawMapPage(page));
  loadInfluences(page);
  if (first && MusicMap.match && MusicMap.z && MusicMap.sel < 0) goToFound(); // (typed while it was being made)
}
function drawMapPage(page) {
  const el = view.querySelector(".mmap"), d = MusicMap.data;
  if (!d.dots.length) { el.innerHTML = `<div class="empty"><p>Nothing in your library to show yet.</p></div>`; return; }
  const named = d.genres.slice(0, 3);
  el.innerHTML = `<canvas class="k-genre" tabindex="0" data-action="map-pick" role="img" aria-label="A map of your artists, their albums and who worked with whom. Arrow keys move it, plus and minus zoom, 0 shows all of it, Enter picks what’s in the middle, Escape lets go of it."></canvas>
    <div class="mm-trail" role="group" aria-label="What you’ve looked at" hidden><button data-action="map-trail" data-by="-1">${icon("back")}</button><button data-action="map-trail" data-by="1">${icon("chevron")}</button></div>
    <div class="mm-crumb" hidden></div><div class="mm-legend"${byGenre() ? " hidden" : ""} aria-label="Colours">${named.map((g, i) => `<span><i class="g${i}"></i>${esc(g.name)}</span>`).join("")}${d.genres.length > 3 ? `<span><i></i>Other genres</span>` : ""}</div>
    <div class="lm-card mm-tip" hidden></div><div class="mm-card" hidden></div>
    ${mapLinesHTML()}
    <div class="lm-zoom" role="group" aria-label="Zoom">
      <button data-action="map-zoom" data-by="out" aria-label="Zoom out" title="Zoom out (−)">${icon("minus")}</button><button data-action="map-zoom" data-by="in" aria-label="Zoom in" title="Zoom in (+)">${icon("plus")}</button><button class="lm-z-fit" data-action="map-zoom" data-by="fit" aria-label="Show all of it" title="Show all of it (0)">Fit</button></div>
    <p class="mm-live sr-only" aria-live="polite"></p>`;
  watchMap(el);
  sizeMap();
  showMapCard();
  showMapTrail();
  showMapCrumb();
  showMapLines();
  if (byGenre()) loadMapGenrePhotos(page);
  if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(queueMap);
}

/* ---------- where it's looked at ---------- */

const mapX = (x) => (x - MusicMap.z.x) * MusicMap.z.k + MusicMap.w / 2;
const mapY = (y) => (y - MusicMap.z.y) * MusicMap.z.k + MusicMap.h / 2;
// Never further out or in than there's something to see, and always with some of the map in the middle
function keepMap({ k, x, y }) {
  const { x0, y0, x1, y1 } = MusicMap.data.box, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  return { k: clamp(k, MusicMap.fit * MAP.out, MAP.in), x: clamp(x, x0, x1), y: clamp(y, y0, y1) };
}
// The view that shows a part of the map, no closer than k
function mapViewOf({ x0, y0, x1, y1 }, most = MAP.in, gap = 24) {
  const k = Math.min(most, (MusicMap.w - 2 * gap) / Math.max(1, x1 - x0), (MusicMap.h - 2 * gap) / Math.max(1, y1 - y0));
  return { k, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}
function sizeMap() {
  const canvas = mapCanvas(), M = MusicMap;
  if (!canvas || !M.data) return;
  const b = canvas.parentElement.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (!b.width || !b.height) return;
  M.w = b.width; M.h = b.height;
  canvas.width = Math.round(M.w * dpr); canvas.height = Math.round(M.h * dpr);
  const all = mapViewOf(M.data.box), whole = M.z && Math.abs(M.z.k - M.fit) < 1e-6;
  M.fit = all.k;
  M.z = !M.z || whole ? all : keepMap(M.z);
  drawMap();
  wantMapPics();
}
function moveMap(to, animate = false) {
  const M = MusicMap, from = { ...M.z }, t0 = performance.now();
  cancelAnimationFrame(M.anim);
  to = keepMap(to);
  if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) { M.z = to; return queueMap(); }
  const step = (now) => {
    const t = Math.min(1, Math.max(0, now - t0) / MAP.ms), e = 1 - (1 - t) ** 3, k = from.k * (to.k / from.k) ** e;
    // (the middle moves along with the zoom, so that it goes straight to where it's going)
    const s = Math.abs(to.k / from.k - 1) < .01 ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
    M.z = t >= 1 ? to : { k, x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s };
    drawMap();
    if (t < 1) M.anim = requestAnimationFrame(step); else wantMapPics();
  };
  M.anim = requestAnimationFrame(step);
}
// `by` times closer, with what's at [px, py] staying there
function zoomMap(by, px = MusicMap.w / 2, py = MusicMap.h / 2, animate = false, from = MusicMap.z) {
  const M = MusicMap, k = keepMap({ ...from, k: from.k * by }).k, dx = px - M.w / 2, dy = py - M.h / 2;
  moveMap({ k, x: from.x + dx / from.k - dx / k, y: from.y + dy / from.k - dy / k }, animate);
}
function queueMap() {
  if (MusicMap.queued) return;
  MusicMap.queued = true;
  requestAnimationFrame(() => { MusicMap.queued = false; if (mapCanvas()) { drawMap(); wantMapPics(); } });
}
// The dot at a point of the canvas: the one on top, else the nearest just beside it; -1 for none
function mapDotAt(px, py) {
  let best = -1, least = MAP.near;
  MusicMap.data.dots.forEach((d, i) => {
    if (shownOf(d) < .5) return;
    const off = Math.hypot(mapX(d.x) - px, mapY(d.y) - py) - d.r * MusicMap.z.k;
    if (off < least) { least = off; best = i; }
  });
  return chosenOf(best);
}

// The circle there, a closer genre's where its main one is open; -1 for none
function mapCircleAt(px, py) {
  if (!inCircles()) return -1;
  let best = -1;
  MusicMap.data.circles.forEach((c, i) => {
    if (Math.hypot(mapX(c.x) - px, mapY(c.y) - py) <= c.r * MusicMap.z.k && (!c.sub || MusicMap.shown[c.main] >= .5)) best = i; // (main ones come first)
  });
  return best;
}

/* ---------- pictures ---------- */

const mapPicSize = (px) => PIC_SIZES.find((s) => s >= px * (window.devicePixelRatio || 1)) || 640;
function mapPic(src, size) {
  let best = null;
  for (const s of PIC_SIZES) { const p = MusicMap.pics.get(`${src}@${s}`); if (p && p.ok) { best = p.im; if (s >= size) break; } }
  return best;
}
// The ones in sight and large enough, the largest first; the oldest others forgotten when there are too many
function wantMapPics() {
  const M = MusicMap, want = [], keep = new Set();
  for (const d of M.data.dots) {
    const r = d.r * M.z.k;
    if (!d.src || r < (d.album ? MAP.cover / 2 : MAP.pic) || !mapSeen(d, 0) || d.off || !onMapNow(d) || (inCircles() && !shownOf(d) && mainOf(d) !== M.open)) continue;
    want.push({ src: d.src, size: mapPicSize(2 * r), r });
  }
  const chosen = litCircles();
  M.data.circles.forEach((c, i) => {
    if (c.sub || (M.shown[i] || 0) >= 1 || !mapSeen(c, 0)) return;
    for (const p of circlePics(c, chosen && chosen.get(i))) { const px = Math.max(p.w, p.h) * c.r * M.z.k; want.push({ src: p.src, size: mapPicSize(px), r: px / 2 }); }
  });
  for (const x of want) keep.add(x.k = `${x.src}@${x.size}`);
  let px = 0;
  for (const p of M.pics.values()) px += p.px;
  for (const [k, p] of M.pics) { if (px <= MAP.pixels) break; if (p.ok && !keep.has(k)) { px -= p.px; M.pics.delete(k); } }
  M.queue = want.filter((x) => !M.pics.has(x.k)).sort((a, b) => b.r - a.r);
  pumpMapPics();
}
function pumpMapPics() {
  const M = MusicMap;
  while (M.busy < MAP.loads && M.queue.length) {
    const { src, size, k } = M.queue.shift();
    if (M.pics.has(k)) continue;
    const im = new Image(), entry = { im, ok: null, px: size * size };
    M.pics.set(k, entry);
    M.busy++;
    const done = (ok) => {
      entry.ok = ok; M.busy--;
      if (!ok) entry.px = 0;
      pumpMapPics();
      if (ok && !M.queued) { M.queued = true; requestAnimationFrame(() => { M.queued = false; if (mapCanvas()) drawMap(); }); }
    };
    im.addEventListener("load", () => done(true));
    im.addEventListener("error", () => done(false));
    im.decoding = "async";
    im.src = thumb(src, size);
  }
}

/* ---------- drawing ---------- */

function mapSeen(d, more) {
  const x = mapX(d.x), y = mapY(d.y), r = d.r * MusicMap.z.k + more;
  return x + r > 0 && y + r > 0 && x - r < MusicMap.w && y - r < MusicMap.h;
}
function drawMap() {
  const canvas = mapCanvas(), ctx = canvas && canvas.getContext("2d"), M = MusicMap;
  if (!ctx || !M.data || !M.z || !M.w) return;
  const dpr = window.devicePixelRatio || 1, { dots, lines, ranked } = M.data, k = M.z.k;
  const css = getComputedStyle(canvas), v = (n, or) => css.getPropertyValue(n).trim() || or;
  const bg = v("--bg", "#fff"), text = v("--text", "#222"), faint = v("--faint", "#999"), accent = v("--accent", "#6256ea"), card = v("--card", "#eee");
  const hues = MAP_COLOURS[effectiveTheme()], hue = (d) => hues[d.genre] || faint;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, M.w, M.h);

  const circles = inCircles();
  if (circles) { openCircles(); drawCircles(ctx, { bg, text, faint, hues, css, accent }); }

  // What's chosen stands out with what it's connected to; the rest steps back
  let at = M.sel;
  if (at >= 0 && dots[at].off && !linesOf(at).length) at = -1; // (not here by year: no album)
  const near = new Set();
  if (at >= 0) { near.add(at); for (const l of linesOf(at)) { near.add(l.a); near.add(l.b); } for (const l of swayLines(at)) { near.add(l.a); near.add(l.b); } }
  const back = at >= 0 ? .22 : 1;

  // Lines, one path for each look: an artist's to their album, to a partner, to a guest
  const stroke = (list, colour, width, alpha, all = false) => {
    ctx.beginPath();
    for (const { a, b } of list) {
      // (those that match, and in circles within an open one; the others only for what's chosen)
      if (!all && (dots[a].in !== dots[b].in || shownOf(dots[a]) < .5 || shownOf(dots[b]) < .5)) continue;
      const x0 = mapX(dots[a].x), y0 = mapY(dots[a].y), x1 = mapX(dots[b].x), y1 = mapY(dots[b].y);
      if (Math.max(x0, x1) < 0 || Math.max(y0, y1) < 0 || Math.min(x0, x1) > M.w || Math.min(y0, y1) > M.h) continue;
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    }
    ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.globalAlpha = alpha;
    ctx.stroke();
  };
  const isMember = (l) => !!l.member, onlyGuest = (l) => !(l.album || l.track || l.guest), wide = Math.max(.6, Math.min(2, k * 1.2));
  const looks = [[(x) => !x.l || isMember(x.l), faint, .55], [(x) => x.l && !isMember(x.l) && onlyGuest(x.l), accent, .16], [(x) => x.l && !isMember(x.l) && !onlyGuest(x.l), accent, .4]];
  drawSway(ctx, stroke, { at, back, wide }); // (map-influences.js)
  const all = lines.filter(lineShown);
  for (const [is, colour, alpha] of looks) stroke(all.filter(is), colour, wide, alpha * back);
  if (at >= 0) for (const [is, colour, alpha] of looks) stroke(linesOf(at).filter(is), colour, wide + .8, Math.min(1, alpha * 2), !byYear());

  const drawDot = (i) => {
    const d = dots[i], x = mapX(d.x), y = mapY(d.y), r = d.r * k;
    if (d.off || !mapSeen(d, 4)) return;
    const chosen = chosenOf(i) === M.sel, shown = near.has(i) && !byYear() ? 1 : shownOf(d); // (by year a closed circle shows what's chosen itself)
    if (!shown) {
      const trace = onMapNow(d) ? 0 : openOf(d) * MAP.trace;
      if (!trace) return;
      ctx.globalAlpha = trace; ctx.fillStyle = hue(d);
      if (d.album) ctx.fillRect(x - r * .9, y - r * .9, r * 1.8, r * 1.8); else { ctx.beginPath(); ctx.arc(x, y, Math.max(1.2, r), 0, 7); ctx.fill(); }
      return;
    }
    ctx.globalAlpha = (near.size && !near.has(i) ? back : 1) * shown;
    const im = d.src && r >= (d.album ? MAP.cover / 2 : MAP.pic) ? mapPic(d.src, mapPicSize(2 * r)) : null;
    if (d.album) {
      const s = r * 1.8, x0 = x - s / 2, y0 = y - s / 2;
      ctx.fillStyle = im || s >= 24 ? card : hue(d);
      if (!im && s < 24) ctx.globalAlpha *= .6; // (an album's dot is paler than an artist's)
      ctx.fillRect(x0, y0, s, s);
      if (im) drawCover(ctx, im, x0, y0, s, s);
      else if (s >= 24) { ctx.strokeStyle = faint; ctx.lineWidth = 1; ctx.strokeRect(x0 + .5, y0 + .5, s - 1, s - 1); }
      if (i === M.sel) { ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.strokeRect(x0 - 2, y0 - 2, s + 4, s + 4); }
      return;
    }
    ctx.beginPath(); ctx.arc(x, y, Math.max(1.2, r), 0, 7);
    ctx.fillStyle = r >= MAP.pic ? card : hue(d);
    ctx.fill();
    if (im) { ctx.save(); ctx.clip(); drawCover(ctx, im, x - r, y - r, 2 * r, 2 * r, true); ctx.restore(); }
    else if (r >= MAP.pic) {
      ctx.fillStyle = text; ctx.font = `600 ${r * .7}px ${sans}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(initials(d.name), x, y);
    }
    if (r >= MAP.pic) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.strokeStyle = chosen ? accent : hue(d); ctx.lineWidth = chosen ? 4 : Math.min(3, 1 + r / 20); ctx.stroke(); }
  };
  const sans = cssFont("--sans"), order = dots.map((_, i) => i).reverse(); // artists over their albums
  for (const i of order) if (!near.has(i)) drawDot(i);
  for (const i of order) if (near.has(i)) drawDot(i);

  // Names: what stands out first, then the artists with the most albums, wherever there's room
  const placed = circles ? nameCircles(ctx, { bg, text, sans }) : [], fonts = { artist: `600 13px ${sans}`, album: `12px ${sans}` };
  ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.lineJoin = "round";
  let named = 0;
  const name = (i, must) => {
    const d = dots[i], r = d.r * k;
    if (d.off || !mapSeen(d, 0) || ((byYear() || !near.has(i)) && shownOf(d) < .6)) return;
    if (d.album ? r * 1.8 < MAP.title && i !== at : r < MAP.name && !must && named >= MAP.names) return;
    ctx.font = d.album ? fonts.album : fonts.artist;
    const label = fitLines(ctx, d.name || "", d.album ? Math.max(90, r * 2) : 170, 1)[0] || "", w = ctx.measureText(label).width;
    const x = mapX(d.x), gap = chosenOf(i) === M.sel ? 7 : 4;
    const above = d.member && bandsOf(d).some((b) => dots[b].y - d.y > dots[b].r / 2 && Math.hypot(dots[b].x - d.x, dots[b].y - d.y) < 90); // (a member's name isn't put on their band)
    const y = mapY(d.y) + (above ? -r - gap - 14 : (d.album ? r * .9 : r) + gap), q = [x - w / 2 - 4, y - 1, x + w / 2 + 4, y + 16];
    if (placed.some((p) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) return;
    placed.push(q);
    if (!d.album) named++;
    ctx.globalAlpha = near.size && !near.has(i) ? .35 : 1;
    ctx.strokeStyle = bg; ctx.lineWidth = 4; ctx.strokeText(label, x, y);
    ctx.fillStyle = text; ctx.fillText(label, x, y);
  };
  if (at >= 0) { if (!dots[at].off) name(at, true); for (const i of ranked) if (near.has(i)) name(i, true); }
  else for (const i of ranked) name(i, false);
  if (k * 8 * 1.8 >= MAP.title) dots.forEach((d, i) => { if (d.album && (at < 0 || near.has(i))) name(i, false); });
  ctx.globalAlpha = 1;
}

/* ---------- by genre and by year: circles ---------- */

const mapReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// How open each main circle should be now: the one opened, and all once zoomed in; a little closer to it at each frame
function openCircles() {
  const M = MusicMap, [from, to] = MAP.opens[M.by], all = Math.max(0, Math.min(1, (M.z.k / M.fit - from) / (to - from))), now = performance.now();
  const by = mapReduced() ? 1 : Math.min(1, Math.min(50, now - (M.drawnAt || now)) / MAP.open);
  let more = false;
  M.data.circles.forEach((c, i) => {
    if (c.sub) return;
    const want = i === M.open ? 1 : all, is = M.shown[i] || 0;
    M.shown[i] = mapReduced() || Math.abs(want - is) <= by ? want : is + Math.sign(want - is) * by;
    if (M.shown[i] !== want) more = true;
  });
  M.drawnAt = more ? now : 0;
  if (more) queueMap();
}
const genrePhoto = (name) => { const g = genreImgs.get(name.toLowerCase()); return g ? g.image_src : ""; }; // (genre-tiles.js)
async function loadMapGenrePhotos(page) {
  const names = MusicMap.data.circles.filter((c) => !c.sub && c.genre >= 0 && !genreImgs.has(c.name.toLowerCase())).map((c) => c.name);
  for (let s = 0; s < names.length; s += 4) {
    if (cur() !== page || !byGenre()) return;
    let r;
    try { r = await api("/api/genre-images", { names: names.slice(s, s + 4) }); } catch { return; }
    if (!r.available) return;
    for (const [name, v] of Object.entries(r.images || {})) genreImgs.set(name.toLowerCase(), v);
    queueMap();
  }
}
// What a closed circle is filled with, each where in the circle as if it were 2 wide: its genre's photo, or covers of
// its year, those of what's chosen first
function circlePics(c, albums) {
  if (byGenre()) { const src = genrePhoto(c.name); return src ? [{ src, x: -1, y: -1, w: 2, h: 2 }] : []; }
  const all = (albums || c.covers).map((i) => MusicMap.data.dots[i].src).filter(Boolean), n = all.length > 3 ? 4 : Math.min(2, all.length);
  return all.slice(0, n).map((src, i) => (n === 1 ? { src, x: -1, y: -1, w: 2, h: 2 } : n === 2 ? { src, x: i - 1, y: -1, w: 1, h: 2 } : { src, x: i % 2 - 1, y: (i >> 1) - 1, w: 1, h: 1 }));
}
// The circles, under everything: a closed one filled with its pictures (a genre's in the look chosen in Settings), an open
// one tinted, with its closer genres' circles in it. By year those without what's chosen step back
function drawCircles(ctx, { text, faint, hues, css, accent }) {
  const M = MusicMap, { circles } = M.data, look = css.getPropertyValue("--gp-photo").trim() || "none", tint = css.getPropertyValue("--gp-tint").trim(), blend = css.getPropertyValue("--gp-blend").trim();
  const ring = (c, alpha, colour, width) => { ctx.globalAlpha = alpha; ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(mapX(c.x), mapY(c.y), c.r * M.z.k, 0, 7); ctx.stroke(); };
  const chosen = litCircles();
  circles.forEach((c, i) => {
    if (!mapSeen(c, 4)) return;
    const back = chosen && !chosen.has(i) ? .18 : 1, lit = chosen && chosen.has(i);
    const x = mapX(c.x), y = mapY(c.y), r = c.r * M.z.k, shown = M.shown[c.main] || 0;
    const colour = hues[c.genre] || faint;
    if (c.sub) {
      if (!shown) return;
      ctx.globalAlpha = .07 * shown; ctx.fillStyle = text;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      return;
    }
    ctx.globalAlpha = .1; ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    if (shown < 1) {
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
      ctx.globalAlpha = (1 - shown) * back;
      ctx.fillStyle = "#5c5c64"; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      for (const p of circlePics(c, chosen && chosen.get(i))) {
        const im = mapPic(p.src, mapPicSize(Math.max(p.w, p.h) * r));
        if (!im) continue;
        if (byGenre() && "filter" in ctx) ctx.filter = look;
        drawCover(ctx, im, x + p.x * r, y + p.y * r, p.w * r, p.h * r, byGenre());
        if (byGenre() && "filter" in ctx) ctx.filter = "none";
        if (byGenre() && tint && tint !== "transparent") { ctx.globalCompositeOperation = blend === "screen" ? "screen" : "source-over"; ctx.fillStyle = tint; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.globalCompositeOperation = "source-over"; }
      }
      ctx.fillStyle = lit ? "rgba(0, 0, 0, .22)" : "rgba(0, 0, 0, .38)"; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      ctx.restore();
    }
    const marked = lit && shown < .5;
    ring(c, marked ? 1 : .7 * back, marked ? accent : colour, marked ? 3 : 1.5);
  });
}
// Their names: in a closed circle, with its albums under it; above a closer genre's, and an open year's. Gives the places taken, for the names that follow.
function nameCircles(ctx, { bg, text, sans }) {
  const M = MusicMap, serif = cssFont("--serif"), placed = [], chosen = litCircles();
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  if (byYear()) nameDecades(ctx, { text, serif });
  M.data.circles.forEach((c, i) => {
    const back = chosen && !chosen.has(i) ? .35 : 1;
    const x = mapX(c.x), y = mapY(c.y), r = c.r * M.z.k, shown = M.shown[c.main] || 0;
    if (!mapSeen(c, 20)) return;
    if (c.sub || (byYear() && shown >= .5)) {
      if (shown < .5 || r < MAP.circle || c.main === M.open && !c.sub) return; // (the one opened is named above the map)
      ctx.font = `600 ${Math.max(12, Math.min(20, r / 7))}px ${sans}`;
      const name = fitLines(ctx, c.name, Math.max(90, r * 2), 1)[0] || "", w = ctx.measureText(name).width, top = Math.max(16, y - r + 4), q = [x - w / 2 - 4, top - 11, x + w / 2 + 4, top + 11];
      if (top > y + r || placed.some((p) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) return;
      placed.push(q);
      ctx.globalAlpha = shown * back; ctx.strokeStyle = bg; ctx.lineWidth = 5; ctx.strokeText(name, x, top); ctx.fillStyle = text; ctx.fillText(name, x, top);
      return;
    }
    if (shown >= 1) return;
    // As large as fits; a circle too small for its name has it at its foot
    const size = Math.max(byYear() && r < 18 ? 10 : 12, Math.min(44, r / 3.2));
    ctx.globalAlpha = (1 - shown) * back;
    ctx.font = `${size < 16 ? 700 : 400} ${size}px ${size < 16 ? sans : serif}`;
    if (r < (byYear() ? 13 : 30)) {
      if (byYear() && M.w < 600) return; // (on a phone its row and its place there tell)
      ctx.font = `600 12px ${sans}`;
      const w = ctx.measureText(c.name).width, q = [x - w / 2 - 3, y + r + 3, x + w / 2 + 3, y + r + 19];
      // (not over another year: which one it is shows from its place)
      if (byYear() && M.data.circles.some((o) => o !== c && Math.hypot(Math.max(q[0] - mapX(o.x), mapX(o.x) - q[2], 0), Math.max(q[1] - mapY(o.y), mapY(o.y) - q[3], 0)) < o.r * M.z.k)) return;
      if (placed.some((p) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1])) return;
      placed.push(q);
      ctx.strokeStyle = bg; ctx.lineWidth = 4; ctx.strokeText(c.name, x, y + r + 11); ctx.fillStyle = text; ctx.fillText(c.name, x, y + r + 11);
      return;
    }
    const lines = c.year ? [c.name] : fitLines(ctx, c.name, r * 1.7, 2), high = size * 1.1, count = r > 60 && (!M.lit || yearsChosen() || M.lit.has(i));
    ctx.fillStyle = "#fff"; ctx.shadowColor = "rgba(0, 0, 0, .55)"; ctx.shadowBlur = 8;
    lines.forEach((l, n) => ctx.fillText(l, x, y + (n - (lines.length - 1) / 2) * high - (count ? 9 : 0)));
    if (count) { ctx.font = `14px ${sans}`; ctx.fillText(countOf(M.lit && !yearsChosen() ? (M.lit.get(i) || []).length : c.albums, "album"), x, y + lines.length * high / 2 + 6); }
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0;
  });
  return placed;
}
// By year, beside each row
function nameDecades(ctx, { text, serif }) {
  const M = MusicMap, room = (M.data.box.x1 - M.data.box.x0) * MAP.decade * M.z.k, x = mapX(M.data.box.x0), seen = new Set();
  if (room < 24 || x < 0) return;
  const size = Math.max(10, Math.min(26, room / 4));
  ctx.save();
  ctx.font = `400 ${size}px ${serif}`; ctx.textAlign = "left"; ctx.fillStyle = text;
  for (const c of M.data.circles) {
    const name = c.year === null ? "" : `${Math.floor(c.year / 10)}0s`;
    if (!name || seen.has(name)) continue;
    seen.add(name);
    ctx.globalAlpha = .6 * (1 - Math.max(0, ...M.shown));
    ctx.fillText(name, x, mapY(c.y));
  }
  ctx.restore();
}
function mapCircleSub(c) {
  const { lit, whose, data } = MusicMap, i = data.circles.indexOf(c);
  if (!lit) return `${countOf(c.artists, "artist")}, ${countOf(c.albums, "album")}`;
  return lit.has(i) ? `${countOf(whose.get(i), "artist")}, ${countOf(lit.get(i).length, "album")} found` : "Nothing found here";
}
// Into a genre, a closer one or a year; -1: all of them again
function openCircle(i) {
  const M = MusicMap, c = M.data.circles[i];
  M.open = c ? c.main : -1;
  const tip = view.querySelector(".mm-tip");
  if (tip) tip.hidden = true; // (until the pointer moves again)
  const chosen = yearsChosen(); // (stays chosen where there's something of it)
  if (M.sel >= 0 && !(chosen && (!c || chosen.has(i)))) pickMapDot(-1);
  showMapCrumb();
  const live = view.querySelector(".mm-live");
  if (live) live.textContent = c ? `${c.name}. ${mapCircleSub(c)}` : allCircles();
  moveMap(mapViewOf(c ? { x0: c.x - c.r, y0: c.y - c.r, x1: c.x + c.r, y1: c.y + c.r } : M.data.box), true);
}
const allCircles = () => (byYear() ? "All years" : "All genres");
// Which one is open, the way back to all of them, and to a genre's own page or the years beside it
function showMapCrumb() {
  const el = view.querySelector(".mm-crumb"), i = MusicMap.open, c = inCircles() && MusicMap.data.circles[i];
  if (!el) return;
  el.hidden = !c;
  const beside = (n, which, pic) => {
    const { lit } = MusicMap, on = which === "After" ? 1 : -1;
    while (lit && lit.size && !lit.has(n) && MusicMap.data.circles[n]) n += on; // (the next with something found)
    const to = byYear() && MusicMap.data.circles[n]; return to ? `<button class="icon-btn" data-action="map-circle" data-i="${n}" aria-label="${which}: ${esc(to.name)}" title="${esc(to.name)}">${icon(pic)}</button>` : "";
  };
  patch(el, c ? `<button class="chip" data-action="map-genres">${icon("back")}<span>${allCircles()}</span></button>${beside(i - 1, "Before", "back")}<span class="mm-now"><b>${esc(c.name)}</b> <small>${mapCircleSub(c)}</small></span>${beside(i + 1, "After", "chevron")}${c.genre >= 0 ? `<button class="chip" data-action="open-genre-name" data-name="${esc(c.name)}">Open genre</button>` : ""}` : "");
}
function setMapBy(by) {
  const M = MusicMap, page = cur();
  if (by === M.by) return;
  lsSet("roonweb.map", by);
  if (!M.data) { M.by = by; return; }
  cancelAnimationFrame(M.anim);
  M.kept[M.by] = { z: M.z, open: M.open };
  M.by = by;
  M.shown = [];
  placeMap();
  ({ z: M.z, open: M.open } = M.kept[by] || { z: null, open: -1 });
  if (byGenre() && M.sel >= 0) M.open = mainOf(M.data.dots[M.sel]);
  showMapSub();
  view.querySelector(".mm-legend").hidden = byGenre();
  showMapLines();
  const box = { ...M.data.box }; // (as large as fits, also when the other way's size was another)
  M.fit = mapViewOf(box).k;
  if (!M.z) M.z = mapViewOf(box);
  showMapCrumb();
  if (M.sel >= 0) pickMapDot(M.sel, true); else if (M.match) goToFound(); else queueMap();
  if (byGenre()) loadMapGenrePhotos(page);
}

/* ---------- the pointer and the keys ---------- */

// A mouse's wheel turns in steps (120 each), or in lines; a Mac's mouse in fractions of a pixel, its trackpad in whole ones
function fromTrackpad(e) {
  if (e.deltaMode !== 0 || (/Mac/.test(navigator.platform) && !Number.isInteger(e.deltaY))) return false;
  return !!((e.wheelDeltaX || 0) % 120 || (e.wheelDeltaY || 0) % 120);
}
function watchMap(el) {
  const M = MusicMap, canvas = el.querySelector("canvas"), spot = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  if (M.watch) M.watch.disconnect();
  M.watch = new ResizeObserver(() => { if (el.isConnected) sizeMap(); else M.watch.disconnect(); });
  M.watch.observe(el);
  // A mouse's wheel zooms; two fingers on a trackpad move it, and their pinch (which comes with Ctrl) zooms
  let pad = false, turned = -1e9;
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (!M.z) return;
    pad = (pad && e.timeStamp - turned < 200) || fromTrackpad(e);
    turned = e.timeStamp;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? M.h : 1, dx = e.deltaX * unit, dy = e.deltaY * unit;
    if (!e.ctrlKey && pad) return moveMap({ ...M.z, x: M.z.x + dx / M.z.k, y: M.z.y + dy / M.z.k });
    if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy)) return moveMap({ ...M.z, x: M.z.x + dx / M.z.k, y: M.z.y });
    zoomMap(Math.max(.5, Math.min(2, Math.exp(-dy * (e.ctrlKey ? ZOOM.pinch : ZOOM.wheel)))), ...spot(e));
  }, { passive: false });
  // One pointer drags it about, two pinch it
  const pts = new Map();
  let grip = null;
  const hold = () => {
    const p = [...pts.values()], moved = !!(grip && grip.moved);
    if (!p.length) return null;
    const [a, b = a] = p;
    return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart: p.length > 1 ? Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 : 0, moved };
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (!M.z || (e.pointerType === "mouse" && e.button !== 0)) return;
    pts.set(e.pointerId, spot(e));
    grip = hold();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!M.z) return;
    if (grip && pts.has(e.pointerId)) {
      pts.set(e.pointerId, spot(e));
      const now = hold();
      if (!grip.moved && !grip.apart && Math.hypot(now.mid[0] - grip.mid[0], now.mid[1] - grip.mid[1]) < ZOOM.drag) return;
      if (!grip.moved) {
        grip.moved = now.moved = true;
        try { canvas.setPointerCapture(e.pointerId); } catch { /* (gone already) */ }
        el.classList.add("dragging");
        pointAt(-1);
      }
      // From where it is now, not from where the drag began: so turning back at an edge moves it at once, and a zoom meanwhile stays
      const z = M.z, k = keepMap({ ...z, k: z.k * (grip.apart ? now.apart / grip.apart : 1) }).k;
      moveMap({ k, x: z.x + (grip.mid[0] - M.w / 2) / z.k - (now.mid[0] - M.w / 2) / k, y: z.y + (grip.mid[1] - M.h / 2) / z.k - (now.mid[1] - M.h / 2) / k });
      grip = now;
      return;
    }
    if (e.pointerType !== "touch") { const [x, y] = spot(e); pointAt(mapDotAt(x, y), [x, y]); }
  });
  const up = (e) => {
    if (!pts.delete(e.pointerId)) return;
    if (grip && grip.moved) M.dragged = performance.now(); // the click that follows picks nothing
    grip = hold();
    if (!pts.size) el.classList.remove("dragging");
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("dragstart", (e) => e.preventDefault()); // (with text on the page selected, the browser would drag that)
  canvas.addEventListener("pointerleave", () => { pointAt(-1); if (!grip || !grip.moved) { pts.clear(); grip = null; } });
  canvas.addEventListener("dblclick", (e) => { const i = mapDotAt(...spot(e)); if (i >= 0) openMapDot(i); });
  canvas.addEventListener("keydown", (e) => {
    if (!M.z || e.ctrlKey || e.metaKey || e.altKey) return;
    const go = !e.shiftKey && { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    const by = { "+": "in", "=": "in", "-": "out", _: "out", 0: "fit" }[e.key];
    if (go) moveMap({ ...M.z, x: M.z.x + go[0] * MAP.pan / M.z.k, y: M.z.y + go[1] * MAP.pan / M.z.k });
    else if (by) ACTIONS["map-zoom"]({ dataset: { by } });
    else if (e.key === "Enter") { const i = nearestToMiddle(); if (i >= 0) pickMapDot(i, false); else openCircle(mapCircleAt(M.w / 2, M.h / 2)); }
    else if (e.key === "Escape" && M.sel >= 0) pickMapDot(-1);
    else if (e.key === "Escape" && inCircles() && M.open >= 0) openCircle(-1);
    else if (e.key === "Escape" && M.match) { view.querySelector("#mapFilter").value = ""; filterMap(""); }
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
}
function nearestToMiddle() {
  let best = -1, least = Infinity;
  MusicMap.data.dots.forEach((d, i) => { if (shownOf(d) < .5) return; const off = Math.hypot(d.x - MusicMap.z.x, d.y - MusicMap.z.y) - d.r; if (off < least) { least = off; best = i; } });
  return chosenOf(best);
}
// What's under the pointer: its name beside the pointer. The map itself stays as it is until something is clicked
function pointAt(i, at) {
  const M = MusicMap, tip = view.querySelector(".mm-tip"), d = M.data.dots[i], o = !d && at ? circleToOpen(...at) : -1, c = M.data.circles[o];
  const el = mapCanvas();
  if (el) el.style.cursor = d || c ? "pointer" : "";
  if (!tip) return;
  tip.hidden = !d && !c;
  if (tip.hidden) return;
  patch(tip, d ? `<b>${esc(d.name || "")}</b><span>${esc(mapDotSub(d))}</span>` : `<b>${esc(c.name)}</b><span>${esc(mapCircleSub(c))}</span>`);
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${at[0] + 16 + w > M.w ? Math.max(0, at[0] - 16 - w) : at[0] + 16}px`;
  tip.style.top = `${at[1] + 16 + h > M.h ? Math.max(0, at[1] - 16 - h) : at[1] + 16}px`;
}
// The circle a click there would open: not the one looked into already, which fills the window
function circleToOpen(px, py) {
  const M = MusicMap, i = mapCircleAt(px, py), c = M.data.circles[i];
  if (M.lit && !yearsChosen() && !M.lit.has(i)) return -1; // (nothing found in it)
  return c && (c.sub ? 2 * c.r * M.z.k < .75 * Math.min(M.w, M.h) : (M.shown[i] || 0) < .5 || (M.open >= 0 && M.open !== i)) ? i : -1;
}
const countOf = (n, what) => `${fmtNum(n)} ${what}${n === 1 ? "" : "s"}`;
// The bands an artist is in, and a band's members
const bandsOf = (d) => d.lines.filter((x) => x.l && x.l.member && x.l.a === d.id).map((x) => x.l.b);
const membersOf = (d) => d.lines.filter((x) => x.l && x.l.member && x.l.b === d.id).map((x) => x.l.a);
function mapDotSub(d) {
  const genre = (MusicMap.data.genres[d.genre] || {}).name || "";
  if (d.album) return [d.artist, d.year].filter(Boolean).join(" · ");
  const partners = d.lines.filter((x) => x.l && !x.l.member).length, influenced = swayOf(d.id).to.length;
  const bands = bandsOf(d).map((n) => MusicMap.data.dots[n].name), band = bands.length ? `member of ${bands[0]}${bands.length > 1 ? ` and ${fmtNum(bands.length - 1)} more` : ""}` : "";
  return [d.albums ? countOf(d.albums, "album") : band ? "" : "No album of their own here", band, partners ? `worked with ${fmtNum(partners)}` : "", influenced ? `influenced ${fmtNum(influenced)}` : "", genre].filter(Boolean).join(" · ");
}

/* ---------- what's chosen ---------- */

const besideOf = (i) => new Set(i < 0 ? [] : [i, ...[...MusicMap.data.dots[i].lines.filter(lineShown), ...swayLines(i)].map((l) => (l.a === i ? l.b : l.a))]);
// The way back along what's been chosen, and forward again. Choosing something else from there starts a new way on
const isStep = (d, s) => !!d && !!s && d.key === s.key && !!d.album === s.album;
function keepStep(d) {
  const M = MusicMap;
  if (isStep(d, M.trail[M.step])) return;
  M.trail = [...M.trail.slice(0, M.step + 1), { key: d.key, album: !!d.album }].slice(-MAP.trail);
  M.step = M.trail.length - 1;
}
// Where a step back (-1) or forward (1) leads: { step, i }, or null. With nothing chosen, back is to what was last;
// what isn't on the map any more is passed over
function stepTo(by) {
  const { trail, step, sel, data } = MusicMap;
  for (let n = by < 0 && sel < 0 ? step : step + by; trail[n]; n += by) {
    const i = data.dots.findIndex((d) => isStep(d, trail[n]));
    if (i >= 0) return { step: n, i };
  }
  return null;
}
function showMapTrail() {
  const el = view.querySelector(".mm-trail");
  if (!el) return;
  el.hidden = !MusicMap.trail.length;
  for (const b of el.children) {
    const to = stepTo(Number(b.dataset.by)), way = b.dataset.by < 0 ? "Back" : "Forward";
    b.setAttribute("aria-disabled", !to);
    b.title = to ? `${way} to ${MusicMap.data.dots[to.i].name}` : way;
    b.setAttribute("aria-label", b.title);
  }
}
ACTIONS["map-trail"] = (b) => {
  const to = stepTo(Number(b.dataset.by));
  if (!to) return;
  MusicMap.step = to.step;
  pickMapDot(to.i, true);
};
// go: move there, so that it and what it's connected to fill the window
function pickMapDot(i, go = false) {
  const M = MusicMap, d = M.data.dots[i];
  M.sel = d ? i : -1;
  if (d) keepStep(d);
  showMapTrail();
  M.beside = besideOf(M.sel);
  if (d && byGenre() && shownOf(d) < 1) { M.open = mainOf(d); showMapCrumb(); }
  showMapCard();
  const live = view.querySelector(".mm-live");
  if (live) live.textContent = d ? `${d.name}. ${mapDotSub(d)}` : "";
  if (!d || !go) return queueMap();
  if (byYear()) return showYears();
  const all = [d, ...d.lines.filter(lineShown).map((l) => M.data.dots[l.a === i ? l.b : l.a])], box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const o of all) { box.x0 = Math.min(box.x0, o.x - o.r); box.y0 = Math.min(box.y0, o.y - o.r); box.x1 = Math.max(box.x1, o.x + o.r); box.y1 = Math.max(box.y1, o.y + o.r); }
  // (whom they influenced isn't counted: they can be all over the map.) Partners can be anywhere: no further out than its own albums can still be seen
  const to = mapViewOf(box, 4, 70), at = to.k < MAP.close ? { k: MAP.close, x: d.x, y: d.y } : to, card = view.querySelector(".mm-card").getBoundingClientRect();
  // …in the middle of what the card leaves free: beside it, or above it on a phone
  const beside = card.width < M.w / 2;
  moveMap({ k: at.k, x: at.x + (beside ? card.width / 2 / at.k : 0), y: at.y + (beside ? 0 : card.height / 2 / at.k) }, true);
}
// By year: an album in its year; an artist's years, all closed to show their covers, or the only one opened
function showYears() {
  const M = MusicMap, chosen = yearsChosen(), at = chosen && [...chosen.keys()], one = at && at.length === 1;
  M.open = one ? at[0] : -1;
  showMapCrumb();
  const box = at ? boxOf(at.map((n) => M.data.circles[n])) : { ...M.data.box };
  if (!one) box.x0 = M.data.box.x0; // (with the decades' names)
  // In what the card leaves free: beside it, or above it on a phone
  const card = view.querySelector(".mm-card").getBoundingClientRect(), beside = card.width < M.w / 2, to = mapViewOf(box, one ? MAP.in : M.fit * (MAP.opens.years[0] - .1));
  const k = beside ? Math.min(to.k, (M.w - card.width - 48) / (box.x1 - box.x0)) : to.k;
  moveMap({ k, x: to.x + (beside ? card.width / 2 / k : 0), y: to.y + (beside ? 0 : card.height / 2 / k) }, true);
}
function whyLinked(l) {
  const why = [l.album && `${countOf(l.album, "album")} together`, l.track && `${countOf(l.track, "track")} together`,
    l.guest && `${countOf(l.guest, "track")} on the other’s album`, l.feature && `guest on ${countOf(l.feature, "track")}`].filter(Boolean);
  const of = l.example && (l.example.kind === "album" ? l.example.album : l.example.title);
  return why.join(", ") + (of ? `: ${l.album + l.track + l.guest + l.feature > 1 ? "such as " : ""}${of}` : "");
}
const mapPersonHTML = (i, sub) => {
  const d = MusicMap.data.dots[i];
  return `<button class="mm-row" data-action="map-go" data-i="${i}"><span class="mm-pic${d.album ? "" : " round"}">${d.src ? `<img data-optional alt="" loading="lazy" src="${esc(thumb(d.src, 128))}">` : d.album ? icon("album") : esc(initials(d.name))}</span>
    <span class="mm-text"><b>${esc(d.name || "")}</b><small>${esc(sub)}</small></span></button>`;
};
function showMapCard() {
  const M = MusicMap, el = view.querySelector(".mm-card"), i = M.sel, d = M.data.dots[i];
  if (!el) return;
  el.hidden = !d;
  if (!d) { el.innerHTML = ""; return; }
  const other = (l) => (l.a === i ? l.b : l.a), force = ({ l }) => l.album * 3 + l.track + l.guest + l.feature / 2;
  const partners = d.lines.filter((x) => x.l && !x.l.member).sort((a, b) => force(b) - force(a)), own = d.lines.filter((x) => !x.l).map(other);
  const pic = d.src ? `<img data-optional alt="" src="${esc(thumb(d.src, 256))}">` : d.album ? icon("album") : esc(initials(d.name));
  const albums = own.sort((a, b) => (M.data.dots[a].year || 9999) - (M.data.dots[b].year || 9999));
  el.innerHTML = `<div class="mm-top"><span class="mm-pic big${d.album ? "" : " round"}">${pic}</span>
      <div class="mm-text"><h2>${esc(d.name || "")}</h2><small>${esc(mapDotSub(d))}</small></div>
      <button class="icon-btn" data-action="map-close" aria-label="Close" title="Close">${icon("close")}</button></div>
    <div class="mm-acts">${d.album ? `<button class="chip" data-action="map-play">${icon("play")}<span>Play</span></button>` : ""}<button class="chip" data-action="map-open">Open ${d.album ? "album" : "artist"}</button>${d.album ? "" : swayJumpsHTML(i)}</div>
    <div class="mm-list">
      ${d.album ? "" : [["Member of", bandsOf(d)], ["Members", membersOf(d)]].filter(([, list]) => list.length).map(([title, list]) => `<h3>${title}</h3>${list.map((n) => mapPersonHTML(n, mapDotSub(M.data.dots[n]))).join("")}`).join("")}
      ${partners.length ? `<h3>Worked with</h3>${partners.slice(0, MAP.partners).map((x) => mapPersonHTML(other(x), whyLinked(x.l))).join("")}${partners.length > MAP.partners ? `<p>and ${fmtNum(partners.length - MAP.partners)} more</p>` : ""}` : ""}
      ${d.album ? "" : swayCardHTML(i)}
      ${own.length ? `<h3>${d.album ? "By" : "Albums"}</h3>${(d.album ? own : albums).map((n) => mapPersonHTML(n, d.album ? mapDotSub(M.data.dots[n]) : String(M.data.dots[n].year || ""))).join("")}` : ""}
    </div>`;
}
// Draws the same card again, as far down its lists as it was
function keepCardPlace(draw) {
  const list = view.querySelector(".mm-list"), down = list ? list.scrollTop : 0;
  draw();
  const now = down && view.querySelector(".mm-list");
  if (now) now.scrollTop = down;
}
function openMapDot(i) {
  const d = MusicMap.data.dots[i];
  if (d) return d.album ? openAlbumByName(d.title, d.artist || "") : openArtistByName(d.name);
}
Object.assign(ACTIONS, {
  "map-again": () => { const page = cur(); view.querySelector(".mmap").innerHTML = `<div class="spinner"></div>`; loadMap(page, true); },
  "map-zoom": (b) => (b.dataset.by === "fit" && MusicMap.match && MusicMap.sel < 0 ? goToFound() : b.dataset.by === "fit" ? (byYear() || (byGenre() && MusicMap.sel < 0)) ? openCircle(-1) : moveMap(mapViewOf(MusicMap.data.box), true) : zoomMap(b.dataset.by === "in" ? MAP.step : 1 / MAP.step, undefined, undefined, true)),
  "map-pick": (canvas, e) => {
    if (!MusicMap.z || !e || performance.now() - MusicMap.dragged < 300) return;
    const b = canvas.getBoundingClientRect(), i = mapDotAt(e.clientX - b.left, e.clientY - b.top);
    const c = i < 0 ? circleToOpen(e.clientX - b.left, e.clientY - b.top) : -1;
    if (c >= 0) return openCircle(c);
    pickMapDot(i, i >= 0 && MusicMap.z.k < 1 && !byYear()); // far out: closer; else it stays put
  },
  "map-by": (input) => setMapBy(input.value),
  "map-genres": () => { openCircle(-1); const c = mapCanvas(); if (c) c.focus({ preventScroll: true }); },
  "map-circle": (b) => openCircle(Number(b.dataset.i)),
  "map-go": (b) => pickMapDot(Number(b.dataset.i), true),
  "map-close": () => { pickMapDot(-1); const c = mapCanvas(); if (c) c.focus({ preventScroll: true }); },
  "map-open": () => openMapDot(MusicMap.sel),
  "map-play": () => { const d = MusicMap.data.dots[MusicMap.sel]; if (d) playFavourites({ kind: "album", key: d.key, mode: "now" }, `Playing ${d.title}`); },
});
