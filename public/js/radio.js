"use strict";
// Roon Web: the Live Radio page: your own stations, Roon's categories, the stations near you and the popular
// ones, and a page for each category. Without Deep Roon it's Roon's own list instead (lists.js), which only
// has your stations.
// Plain script sharing one global scope with the others; index.html loads them in order.

const RADIO = {
  distances: [25, 50, 100, 250, 500], // km
  first: { local: 12, popular: 24, category: 60 }, // stations shown, until "Show all"
  icons: [[/music/i, "track"], [/news|talk/i, "talk"], [/sport/i, "sport"], [/location|place/i, "pin"]],
};
const Radio = {
  // How to narrow it, remembered in this browser
  prefs: (() => {
    let p = null;
    try { p = JSON.parse(lsGet("roonweb.radio")); } catch { /* none, or damaged */ }
    p = p && typeof p === "object" ? p : {};
    return { distance: RADIO.distances.includes(p.distance) ? p.distance : 100, language: typeof p.language === "string" ? p.language : "", adFree: p.adFree === true };
  })(),
  languages: [],
};

/* ---------- opening it ---------- */

// path: the categories down to this one, each { name, key }; none: the page itself. stack: from its address.
function openRadio(path = [], { stack } = {}) {
  const route = `/nav/radio${path.map((c) => `/${enc(c.name)}~~${enc(c.key)}`).join("")}`;
  const blank = (p) => ({ kind: "radio", path: p, top: null, lists: {}, error: null, q: "", all: {}, asked: 0 });
  const page = blank(path);
  if (stack) S.stack = path.map((_, n) => blank(path.slice(0, n)));
  else if (path.length) keepPlace(cur());
  else S.stack = [];
  S.stack.push(page);
  ++S.token;
  render();
  view.scrollTop = 0;
  navigated(page, route);
}
// Its address: /nav/radio/Music~~<key>/Jazz~~<key>
function openRadioAt(segs) {
  S.navId = "radio";
  renderNav();
  const path = segs.map((s) => { const at = s.lastIndexOf("~~"); return at > 0 ? { name: s.slice(0, at), key: s.slice(at + 2) } : null; });
  return openRadio(path.every((c) => c && /^[0-9a-f]{20,64}$/i.test(c.key)) ? path : [], { stack: true });
}

async function loadRadio(page) {
  const n = ++page.asked, still = () => page.asked === n && S.stack.includes(page), key = page.path.length ? page.path.at(-1).key : "";
  const draw = () => { if (cur() === page) drawRadio(page); };
  page.loading = true;
  if (!key) {
    try {
      const top = await api("/api/radio");
      if (!still()) return;
      if (!top.available && cur() === page) { S.replaceNext = true; return openNav("radio", { browse: true }); }
      page.top = top;
      page.error = null;
      if (top.languages) Radio.languages = top.languages;
    } catch (e) { if (still()) { page.error = e.message; page.loading = false; draw(); } return; }
    draw();
  }
  const { distance, language, adFree } = Radio.prefs, narrow = { ...(language ? { language } : {}), ...(adFree ? { ad_free: "1" } : {}) };
  const ask = async (id, what) => {
    let got;
    try { got = await api(`/api/radio/stations?${new URLSearchParams({ ...what, ...narrow })}`); } catch (e) { got = { error: e.message, stations: [], categories: [] }; }
    if (!still()) return;
    page.lists[id] = got;
    if (got.languages) Radio.languages = got.languages;
    draw();
  };
  await Promise.all(key ? [ask("category", { category: key })] : [ask("local", { distance }), ask("popular", {})]);
  if (!still()) return;
  page.loading = false;
  draw();
}

/* ---------- drawing it ---------- */

function renderRadio(page) {
  const title = page.path.length ? page.path.at(-1).name : "Live Radio";
  setTitle(title);
  view.innerHTML = `<div class="page wide radio">
    <div class="title-row"><h1 class="page-title">${esc(title)}</h1><span class="rd-tools" id="rdTools"></span>
      <label class="lib-filter">${icon("search")}<input id="rdFilter" type="search" placeholder="Filter stations" aria-label="Filter the stations on this page" value="${esc(page.q)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label></div>
    ${page.path.length ? `<p class="page-sub folder-crumbs">${[{ name: "Live Radio" }, ...page.path.slice(0, -1)].map((c, i) => `<button class="linkish" data-action="radio-up" data-up="${i}">${esc(c.name)}</button>`).join(" / ")}</p>` : ""}
    <div id="rdBody"></div></div>`;
  drawRadio(page);
  if (!page.loading && !page.error && !(page.path.length ? page.lists.category : page.top)) loadRadio(page);
}
const radioSelect = (id, label, options, value) =>
  `<span class="choice"><select data-radio="${id}" aria-label="${label}">${options.map(([v, name]) => `<option value="${esc(String(v))}"${v === value ? " selected" : ""}>${esc(name)}</option>`).join("")}</select></span>`;
function drawRadio(page) {
  const { language, adFree } = Radio.prefs, langs = [...new Set([...(language ? [language] : []), ...Radio.languages])].sort((a, b) => a.localeCompare(b));
  const lists = Object.values(page.lists), can = !lists.length || lists.some((l) => l.filtered); // (Deep Roon without our addition can't)
  patchInPlace($("#rdTools"), can ? `${radioSelect("language", "Language", [["", "Any language"], ...langs.map((l) => [l, l])], language)}<button class="chip rd-adfree" data-action="radio-adfree" aria-pressed="${adFree}">Ad-free only</button>` : "");
  patchInPlace($("#rdBody"), radioBodyHTML(page));
}
const radioMatches = (page, name, place = "") => page.q.toLowerCase().split(/\s+/).every((w) => `${name} ${place}`.toLowerCase().includes(w));
function radioBodyHTML(page) {
  const empty = (title, text, more = "") => `<div class="empty"><div><h2>${title}</h2><p>${esc(text)}</p>${more}</div></div>`;
  const again = `<button class="chip" data-action="radio-retry">Try again</button>`;
  if (page.error) return empty("Couldn’t load Live Radio", page.error, again);
  if (page.path.length) {
    const l = page.lists.category;
    if (!l) return `<div class="spinner"></div>`;
    if (l.error) return empty("Couldn’t load these stations", l.error, again);
    const cats = l.categories.filter((c) => radioMatches(page, c.name)), found = l.stations.filter((s) => radioMatches(page, s.name, s.place));
    if (!cats.length && !found.length) return page.q ? empty("Nothing found", `No station on this page matches “${page.q}”.`) : empty("No stations here", radioNarrowed() ? "Try any language, or stations with adverts too." : "Roon has none in this category.");
    return radioCategoriesHTML(page, cats, found.length > 0) + (found.length ? radioStationsHTML(page, "category", found) + (l.stations.length >= l.most ? `<p class="rd-note">The first ${l.most} stations. A smaller category or a language shows others.</p>` : "") : "");
  }
  if (!page.top) return `<div class="spinner"></div>`;
  const { local, popular } = page.lists, mine = page.top.mine.filter((s) => radioMatches(page, s.name, s.place)), cats = page.top.categories.filter((c) => radioMatches(page, c.name));
  const section = (id, title, inner, extra = "") => `<section class="rd-sec rd-${id}"><h2 class="section-title"><span>${title}</span>${extra}</h2>${inner}</section>`;
  const none = (text) => `<p class="rd-note">${esc(text)}</p>`;
  const list = (id, l, nothing) => {
    if (!l) return `<div class="spinner"></div>`;
    if (l.error) return none(`Roon didn’t give these: ${l.error}`);
    const found = l.stations.filter((s) => radioMatches(page, s.name, s.place));
    return found.length ? radioStationsHTML(page, id, found) : none(page.q && l.stations.length ? `None matches “${page.q}”.` : nothing);
  };
  const { distance } = Radio.prefs, can = ![local, popular].some((l) => l && !l.error && !l.filtered);
  const nearer = radioSelect("distance", "How far away", RADIO.distances.map((d) => [d, `Within ${d} km`]), distance);
  return (mine.length || !page.q ? section("mine", "My stations", mine.length ? radioStationsHTML(page, "mine", mine) : none("None yet. The heart on a station adds it here.")) : "")
    + (cats.length ? section("cats", "Categories", radioCategoriesHTML(page, cats)) : "")
    + (can ? `<div class="rd-both">${section("local", "Local stations", list("local", local, `None within ${distance} km${radioNarrowed() ? " like that" : ""}.`), nearer)}${section("popular", "Popular stations", list("popular", popular, radioNarrowed() ? "None like that." : "Roon gave none."))}</div>`
      : none("Local and popular stations need Roon Web’s addition to Deep Roon. Restarting Roon Web’s connector may help, if it was just updated."));
}
const radioNarrowed = () => !!Radio.prefs.language || Radio.prefs.adFree;
// Tiles; above a category's stations, a line of buttons
function radioCategoriesHTML(page, cats, small = false) {
  if (!cats.length) return "";
  const at = (c) => `data-action="radio-open" data-key="${esc(c.key)}" data-name="${esc(c.name)}"`;
  if (small) return `<div class="rd-chips">${cats.map((c) => `<button class="chip" ${at(c)}>${esc(c.name)}</button>`).join("")}</div>`;
  return `<div class="rd-tiles">${cats.map((c) => {
    const known = RADIO.icons.find(([is]) => is.test(c.name));
    return `<button class="tile" ${at(c)}>${known && !page.path.length ? icon(known[1]) : ""}<span>${esc(c.name)}</span></button>`;
  }).join("")}</div>`;
}
function radioStationsHTML(page, id, list) {
  const most = page.all[id] || page.q ? list.length : RADIO.first[id] || list.length;
  return `<div class="grid">${list.slice(0, most).map(radioCardHTML).join("")}</div>${most < list.length ? `<button class="chip rd-all" data-action="radio-all" data-list="${id}">Show all ${list.length}</button>` : ""}`;
}
// A cover like an album's (components.js coverCard), with a heart where that has its menu. The name's initials
// are behind the logo, for a station without one or whose logo doesn't load.
function radioCardHTML(s) {
  const at = `data-action="radio-play" data-key="${esc(s.key)}"`, label = s.mine ? `Take ${s.name} out of My stations` : `Add ${s.name} to My stations`;
  return `<div class="card rd-card">
    <div class="art-wrap">
      <button class="art" ${at} aria-label="${esc(`Play ${s.name}`)}"${s.about ? ` title="${esc(s.about)}"` : ""}><span class="initials">${esc(initials(s.name))}</span>${s.image_src ? `<img loading="lazy" decoding="async" src="${esc(thumb(s.image_src, 320))}" alt="" data-optional>` : ""}</button>
      <button class="hover-play" ${at} tabindex="-1" aria-hidden="true">${icon("play")}</button>
      <button class="cover-more rd-heart${s.mine ? " on" : ""}" data-action="radio-mine" data-key="${esc(s.key)}" aria-pressed="${s.mine}" aria-label="${esc(label)}" title="${s.mine ? "Take out of My stations" : "Add to My stations"}">${icon("heart")}</button>
    </div>
    <button class="card-text" ${at} tabindex="-1"><div class="card-title">${esc(s.name)}</div>${s.place ? `<div class="card-sub">${esc(s.place)}</div>` : ""}${s.ad_free ? `<span class="rd-tag">Ad-free</span>` : ""}</button>
  </div>`;
}

/* ---------- what its buttons do ---------- */

const radioLists = (page) => [page.top && page.top.mine, ...Object.values(page.lists).map((l) => l.stations)].filter(Boolean);
const radioStation = (key) => radioLists(cur()).flat().find((s) => s.key === key);
function setRadioPref(change) {
  const page = cur();
  Object.assign(Radio.prefs, change);
  lsSet("roonweb.radio", JSON.stringify(Radio.prefs));
  // The pages behind this one are narrowed too: they're read again when you go back
  for (const p of S.stack) if (p.kind === "radio") { if ("distance" in change) delete p.lists.local; else p.lists = {}; p.all = {}; if (p !== page) p.top = null; }
  drawRadio(page);
  return loadRadio(page);
}
Object.assign(ACTIONS, {
  "radio-play": (a) => { const s = radioStation(a.dataset.key); if (s) return playVia("/api/radio/play", { key: s.key }, (r) => toast(`Playing ${s.name}`, r.undo)); },
  "radio-open": (a) => openRadio([...cur().path, { name: a.dataset.name, key: a.dataset.key }]),
  "radio-up": (a) => openRadio(cur().path.slice(0, Number(a.dataset.up))),
  "radio-all": (a) => { const page = cur(); page.all[a.dataset.list] = true; drawRadio(page); },
  "radio-adfree": () => setRadioPref({ adFree: !Radio.prefs.adFree }),
  "radio-retry": () => { const page = cur(); page.error = null; page.lists = {}; drawRadio(page); return loadRadio(page); },
  "radio-mine": async (a) => {
    const page = cur(), s = radioStation(a.dataset.key);
    if (!s || s.saving) return;
    s.saving = true;
    try {
      const { mine } = await api("/api/radio/mine", { key: s.key, on: !s.mine });
      for (const p of S.stack.filter((p) => p.kind === "radio")) {
        for (const x of radioLists(p).flat()) if (x.key === s.key) x.mine = mine;
        if (p.top) p.top.mine = [...p.top.mine.filter((x) => x.key !== s.key), ...(mine ? [p.top.mine.find((x) => x.key === s.key) || { ...s, mine, saving: false }] : [])];
      }
      toast(mine ? `${s.name} is in My stations` : `${s.name} is no longer in My stations`);
    } catch (e) { toast(e.message); } finally { s.saving = false; }
    if (cur() === page) drawRadio(page);
  },
});
view.addEventListener("change", (e) => {
  const what = e.target.dataset && e.target.dataset.radio;
  if (what === "language") setRadioPref({ language: e.target.value });
  else if (what === "distance") setRadioPref({ distance: Number(e.target.value) });
});
view.addEventListener("input", (e) => {
  const page = cur();
  if (e.target.id !== "rdFilter" || !page || page.kind !== "radio") return;
  page.q = e.target.value.trim();
  drawRadio(page);
});
