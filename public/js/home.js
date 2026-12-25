"use strict";
// Roon Web: The page shell (sidebar, status) and the Home page.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Rendering: shell
   ====================================================================== */

// The menu folded away to a strip of icons (not on phones, where it's a drawer): remembered, and set before
// anything is drawn by theme.js. The look is in app.css.
const menuFolded = () => document.documentElement.dataset.menu === "folded";
function renderFoldBtn() {
  const btn = $("#foldBtn"), label = menuFolded() ? "Unfold the menu" : "Fold the menu away";
  btn.innerHTML = icon("menu");
  btn.setAttribute("aria-expanded", String(!menuFolded()));
  btn.setAttribute("aria-label", label);
  btn.title = label;
}
function setMenuFolded(folded) {
  if (folded === menuFolded()) return;
  if (folded) document.documentElement.dataset.menu = "folded"; else delete document.documentElement.dataset.menu;
  lsSet("roonweb.menu", folded ? "folded" : "full");
  renderFoldBtn();
  renderNav();
  window.dispatchEvent(new Event("resize")); // the page has another width now
}
function renderNav() {
  $("#nav").innerHTML = NAV.map((n) =>
    n.section
      ? `<div class="nav-section">${esc(n.section)}</div>`
      : `<button class="nav-item${S.navId === n.id ? " active" : ""}"${S.navId === n.id ? ' aria-current="page"' : ""} data-action="nav" data-id="${n.id}"${menuFolded() ? ` title="${esc(n.title)}"` : ""}>${icon(n.icon)}<span>${esc(n.title)}</span></button>`
  ).join("");
  renderTabs(); // phones (tabs.js)
}

function renderStatus() {
  const on = S.connected && S.paired;
  const text = !S.known ? "Connecting…" : !S.connected ? "Reconnecting to connector…" : S.paired ? `Connected to ${S.core}` : "Waiting for Roon Core";
  $("#coreStatus").title = text; // (folded, only the dot shows)
  $("#coreStatus").innerHTML = `<span class="dot${on ? " on" : ""}"></span><span class="core-text">${esc(text)}</span>` +
    (on && S.deepProblem ? `<button class="deep-warn" data-action="deep-problem" title="${esc(S.deepProblem)}">⚠<span> Deep Roon isn’t working; history, bios, formats and signal path are limited. <u>Why?</u></span></button>` : "");
}

Object.assign(ACTIONS, {
  "nav": (a) => openNav(a.dataset.id),
  "fold-menu": () => setMenuFolded(!menuFolded()),
  "deep-problem": () => toast(S.deepProblem || "Deep Roon is working"),
  // Opening an album, artist or genre by name (Home, History, track lists,
  // artist pages, pills, the player bar, Now Playing). From Now Playing, the
  // page opens in its place (Back returns to the page beneath it).
  "open-album": (a) => { closeNowPlaying({ leaving: true }); openAlbumByName(a.dataset.title, a.dataset.artist, a.dataset.featuring); },
  "open-artist": (a) => { closeNowPlaying({ leaving: true }); openArtistByName(a.dataset.name); },
  "open-genre-name": (a) => openGenreByName(a.dataset.name),
  // Home
  "open-genre": (a) => { const g = Home.gfy && Home.gfy.genres[Number(a.dataset.idx)]; if (g) openGenre(g); },
  "activity-tab": (a) => { Home.activityTab = a.dataset.tab; renderActivity(); },
  "activity-scroll": (a) => scrollStrip($("#activityStrip"), a.dataset.dir),
});

// deep-roon fails quietly (features just fall back), so check it and say so.
async function checkDeep() {
  if (!S.paired || !S.connected) return;
  try {
    const d = await api("/api/deep-state");
    S.deepProblem = d.ok ? null : (d.problem || "Unknown problem");
  } catch { /* older connector without this check */ }
  renderStatus();
}

function render() {
  const page = cur();
  if (!page) return;
  if (!S.paired && S.known && page.kind !== "home" && page.kind !== "history" && page.kind !== "settings") { view.innerHTML = notPairedHTML(); setTitle(""); return; }
  switch (page.kind) {
    case "home": renderHome(); break;
    case "history": renderHistory(page); break;
    case "loading": view.innerHTML = `<div class="page${page.full ? " wide full" : ""}"><h1 class="page-title">${esc(page.title)}</h1><div class="spinner"></div></div>`; setTitle(page.title); break;
    case "error": view.innerHTML = `<div class="page"><div class="empty"><div><h2>Couldn’t load that</h2><p>${esc(page.message)}</p></div></div></div>`; break;
    case "list": renderList(page); break;
    case "favs": renderFavourites(page); break;
    case "folders": renderFolders(page); break;
    case "settings": renderSettings(page); break;
    case "library": renderLibraryPage(); break;
    case "discover": renderDiscover(page); break;
    case "map": renderMap(page); break;
    case "timeline": renderTimeline(page); break;
    case "radio": renderRadio(page); break;
    case "later": renderLater(page); break;
  }
  renderTabs();
  onScroll();
  updateBackBtn();
}

function setTitle(t) { $("#topbarTitle").textContent = t; }

function notPairedHTML() {
  return `<div class="page narrow"><div class="empty"><div>
    <h2>Connect to your Roon Core</h2>
    <p>This app runs as a Roon extension. To finish setting it up:</p>
    <ol>
      <li>Open Roon on any device.</li>
      <li>Go to <b>Settings → Extensions</b>.</li>
      <li>Click <b>Enable</b> next to <b>Roon Web</b>.</li>
    </ol>
    <p>${S.connected ? "This page will update by itself once it’s paired." : "Can’t reach the Roon Web server — is it still running?"}</p>
  </div></div></div>`;
}

/* ======================================================================
   Rendering: home
   ====================================================================== */

// What Home shows, kept between visits (each with the time it was fetched, `at`; 0: ask again), and in
// this browser for the next time the page loads, so that Home is there at once and then brought up to date.
const Home = {
  stats: null,          // library counts
  statsAsked: false,    // they've been asked for since the Core was paired
  statsRetryMs: 4000,   // how long before asking for them again when one is missing (times the attempt)
  shelves: null,        // Recent activity: played / added
  gfy: null,            // Genres for you
  listening: null,      // Recent listening: the last four weeks (home-sections.js)
  mixes: null,          // Roon's Daily Mixes (home-sections.js)
  activityTab: "played", // which Recent activity tab is showing
};

const HOME_KEPT = "roonweb.lasthome", HOME_KEPT_DAYS = 7;
try {
  const kept = JSON.parse(lsGet(HOME_KEPT)) || {};
  if (Date.now() - kept.saved < HOME_KEPT_DAYS * 86400000) {
    Home.stats = kept.stats || null;
    for (const k of ["shelves", "listening", "gfy", "mixes"]) if (kept[k]) Home[k] = { ...kept[k], at: 0 };
  }
} catch { /* nothing kept, or not readable: Home fills in as it comes */ }
let keepHomeTimer = 0;
function keepHome() {
  clearTimeout(keepHomeTimer); // the answers come close together
  keepHomeTimer = setTimeout(() => {
    const good = (d) => (d && d.available ? d : undefined);
    lsSet(HOME_KEPT, JSON.stringify({ saved: Date.now(), stats: Home.stats || undefined, shelves: good(Home.shelves), listening: good(Home.listening), gfy: good(Home.gfy), mixes: good(Home.mixes) }));
  }, 500);
}
// One part of Home from the connector. Asked while an answer is on its way, that one will do,
// unless something has changed since (again).
const homeAsked = new Map(); // part -> ask once more after this
function askHome(key, path, draw, again = false) {
  if (homeAsked.has(key)) { if (again) homeAsked.set(key, true); return; }
  homeAsked.set(key, false);
  api(path).then((d) => {
    // Deep Roon still starting: what was there before stays
    Home[key] = { ...(!d.available && Home[key] ? Home[key] : d), at: Date.now() };
    draw();
    if (d.available) keepHome();
  }).catch(() => {}).finally(() => {
    const more = homeAsked.get(key);
    homeAsked.delete(key);
    if (more) askHome(key, path, draw);
  });
}
// Ask for what Home shows and hasn't got, or not lately
function loadHome() {
  if (!S.paired) return;
  const want = (id, had, forMs) => homeShows(id) && (!had || Date.now() - had.at > forMs);
  if (want("mixes", Home.mixes, 30 * 60000)) loadMixes();
  if (want("genres", Home.gfy, 30 * 60000)) askHome("gfy", "/api/genres-for-you", renderGenresForYou);
  if (want("activity", Home.shelves, 60000)) loadShelves();
  if (want("listening", Home.listening, 60000)) loadListening();
  if (homeShows("stats") && !Home.statsAsked) loadStats();
}

function renderHome() {
  const ready = S.paired || !S.known; // until the connector has said, as if it were
  const h = new Date().getHours();
  const greet = h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const st = Home.stats || {};
  const stat = (key, label, ic, nav) =>
    `<button class="stat" data-action="nav" data-id="${nav}">${icon(ic)}<div><b data-stat="${key}">${fmtNum(st[key])}</b><small>${label}</small></div></button>`;
  const sections = {
    stats: () => `<div class="stats">
      ${stat("artists", "Artists", "artist", "artists")}
      ${stat("albums", "Albums", "album", "albums")}
      ${stat("tracks", "Tracks", "track", "tracks")}
      ${stat("composers", "Composers", "composer", "composers")}
    </div>`,
    activity: () => `<section class="home-sec" id="activitySec" hidden>
      <h2 class="section-title">Recent activity</h2>
      <div class="panel light" id="activity"></div>
    </section>`,
    listening: () => `<section class="home-sec" id="listeningSec" hidden>
      <h2 class="section-title">Recent listening</h2>
      <div class="panel light" id="listening"></div>
    </section>`,
    mixes: () => `<section class="home-sec" id="mixesSec" hidden>
      <h2 class="section-title">Daily Mixes</h2>
      <div class="panel light">
        <div class="panel-tabs"><p class="panel-sub">New ones every day, made by Roon from what you play</p>${stripNavHTML("mix-scroll")}</div>
        <div class="strip" id="mixStrip"></div>
      </div>
    </section>`,
    zones: () => `<section class="home-sec" id="zonesSec">
      <h2 class="section-title">Zones</h2>
      <div class="panel light">
        <p class="panel-sub">Tap a zone to control it</p>
        <div class="zone-cards" id="homeZones"></div>
      </div>
    </section>`,
    genres: () => `<section class="gfy" id="gfy" hidden></section>`,
    start: () => `<section class="later">
      <h3>Start<br>somewhere</h3>
      <div>
        <p>Dig into your library, tune in to live radio, or search for anything.</p>
        <div class="actions-row">
          <button class="chip" data-action="nav" data-id="discover">Discover</button>
          <button class="chip" data-action="nav" data-id="genres">Genres</button>
          <button class="chip" data-action="nav" data-id="radio">Live Radio</button>
          <button class="chip" data-action="nav" data-id="playlists">Playlists</button>
          <button class="chip" data-action="focus-search">Search</button>
        </div>
      </div>
    </section>`,
  };
  const shown = homeLayout().filter((s) => s.shown).map((s) => s.id); // home-sections.js
  view.innerHTML = `<div class="page home">
    <div class="home-head"><h1 class="page-title">${greet}</h1>${ready ? `<div class="home-tools">
      <button class="chip" data-action="random-album" title="Open an album picked at random">${icon("dice")}<span>Random album</span></button>
      <button class="icon-btn" data-action="arrange-home" aria-label="Arrange Home" title="Arrange Home">${icon("sliders")}</button></div>` : ""}</div>
    ${ready ? shown.map((id) => sections[id]()).join("") || `<div class="empty"><p>Every section of Home is hidden. Choose what shows with the button at the top.</p></div>` : notPairedHTML()}
  </div>`;
  setTitle(greet);
  if (ready) {
    renderHomeZones();
    renderActivity();
    renderListening();
    renderGenresForYou();
    renderMixes();
    loadHome();
  }
}
// Recent activity
const loadShelves = (again) => askHome("shelves", "/api/shelves", renderActivity, again);
// The arrows that scroll a strip of covers sideways
const stripNavHTML = (action) => `<span class="panel-nav">
    <button class="pnav" data-action="${action}" data-dir="-1" aria-label="Scroll left">${icon("back")}</button>
    <button class="pnav" data-action="${action}" data-dir="1" aria-label="Scroll right">${icon("chevron")}</button>
  </span>`;

// The library counts. A count the connector couldn't read (null) or a failed ask is tried
// again a few times, a little later each time, rather than leaving dashes until Home is reopened.
function loadStats(attempt = 1) {
  Home.statsAsked = true;
  const again = () => { if (attempt < 4) setTimeout(() => loadStats(attempt + 1), Home.statsRetryMs * attempt); else Home.statsAsked = false; };
  api("/api/stats").then((s) => {
    const read = Object.fromEntries(Object.entries(s).filter(([, v]) => v != null));
    Home.stats = { ...Home.stats, ...read };
    if (cur() && cur().kind === "library") render();
    for (const b of view.querySelectorAll("[data-stat]")) b.textContent = fmtNum(Home.stats[b.dataset.stat]);
    keepHome();
    if (Object.keys(read).length < Object.keys(s).length) again();
  }).catch(again);
}

const activityAlbums = () => (Home.shelves && Home.shelves[(Home.activityTab || "played") === "played" ? "played" : "added"]) || [];
function renderActivity() {
  const el = $("#activity");
  const sec = $("#activitySec");
  const sh = Home.shelves;
  if (!el || !sec || !sh || !sh.available) return;
  const tab = Home.activityTab || "played", items = activityAlbums();
  sec.hidden = false;
  const drawn = patch(el, `<div class="panel-tabs">
      <button class="ptab${tab === "played" ? " on" : ""}" data-action="activity-tab" data-tab="played">Played</button>
      <button class="ptab${tab === "added" ? " on" : ""}" data-action="activity-tab" data-tab="added">Added</button>
      ${stripNavHTML("activity-scroll")}
    </div>
    <div class="strip" id="activityStrip">${items.length ? items.map((a, i) => stripCard({
      src: thumb(a.image_src, 320), title: a.title, titleAttrs: albumAttrs(a.title, a.artist || ""), links: artistLinks(a.artist || ""),
      kicker: tab === "played" ? (timeAgo(a.at) ? `Played ${timeAgo(a.at)}` : "") : [a.year, a.format].filter(Boolean).join(" · "),
      attrs: `data-action="activity-open" data-i="${i}"`,
      play: a.key ? `data-action="play-album" data-key="${esc(a.key)}" data-title="${esc(a.title)}"` : "",
    })).join("") : `<p>Nothing yet.</p>`}
    </div>`);
  if (drawn) $("#activityStrip").style.setProperty("--count", Math.max(1, items.length)); // fewer than fit share the row (app.css)
}
// An album's menu there: play it, or go to it or its artist
ACTIONS["activity-open"] = (a) => {
  const al = activityAlbums()[Number(a.dataset.i)];
  if (al) albumMenu(a, al, null, goToEntries({ album: al.title, artist: al.artist })); // library.js, tracks-view.js
};

// A mosaic like Roon's home screen: rows mixing square and wide tiles. How
// many tiles show and which are wide depends on the width (see .home-gfy in
// app.css), so every row ends up full.
function renderGenresForYou() {
  const el = $("#gfy");
  const d = Home.gfy;
  if (!el || !d || !d.available || !d.genres || !d.genres.length) return;
  el.hidden = false;
  patch(el, `<h2 class="section-title">Genres for you</h2>
    <div class="gfy-grid home-gfy">${d.genres.map((g, i) => `
      <button class="tile" data-action="open-genre" data-idx="${i}"
        title="${esc(`${g.plays} albums played in the last ${d.days} days · photo: ${g.artist}`)}">
        ${g.image_src ? `<img loading="lazy" decoding="async" src="${esc(thumb(g.image_src, 640))}" alt="" data-optional>` : ""}
        <span>${esc(g.name)}</span>
      </button>`).join("")}
    </div>`);
}

// Open an album page straight from a title and artist (Home shelves, History),
// as if it had been picked from the Albums list: look it up through Roon's
// search, step past the versions page, and push the album onto the current page.
// featuring: the artist whose Appearances it was opened from; the page then starts with their tracks on it.
async function openAlbumByName(title, artist, featuring) { return openByName("albums", title, artist, featuring); }
async function openArtistByName(name) { return openByName("artists", name); }
async function openComposerByName(name) { return openByName("composers", name); }

// Is it a person's page (photo, biography)?
const isPersonKind = (kind) => kind === "artists" || kind === "composers";

// Whether two credits are the same artists, however they're joined ("A / B", "A, B") and with or
// without "The", or one names some of the other's ("A" and "A / B").
function sameArtists(a, b) {
  const names = (s) => clean(s).split(/\s*[/,;]\s*/).map((n) => n.replace(/^the\s+/i, "")).filter(Boolean);
  const x = names(a), y = names(b), within = (p, q) => p.length > 0 && p.every((n) => q.some((m) => sameText(n, m)));
  return within(x, y) || within(y, x);
}
// How well an album in Roon's search fits: 3 by that artist, 2 by the same artists credited another
// way, 1 a compilation, the only album of that name (the artist may be on one track of it), 0 not at
// all: many artists have a "Greatest Hits".
function albumFit(item, artist, titled) {
  if (!artist || sameTitle(item.subtitle, artist)) return 3;
  if (sameArtists(item.subtitle, artist)) return 2;
  return titled.length === 1 && sameTitle(item.subtitle, "Various Artists") ? 1 : 0;
}

// Find an album, artist or composer by name through Roon's search and read its
// page: Roon's answer, or an error when it isn't there. An album of that name by
// someone else is never taken for it; with `exact`, nor is a compilation (see
// albumFit). Runs in `session` (see lookupSession).
async function findByName(session, kind, title, artist, { exact = false } = {}) {
  const call = (body) => api("/api/browse", { ...bbase("search"), session, ...body });
  const find = async (input) => {
    const root = await call({ pop_all: true, input });
    const cat = (root.items || []).find((i) => i.hint === "list" && i.title.toLowerCase() === kind);
    if (!cat) return null;
    const list = await call({ item_key: cat.item_key, count: 200 });
    const titled = (list.items || []).filter((i) => i.hint === "list" && sameTitle(i.title, title));
    return titled.map((item) => ({ item, input, fit: albumFit(item, artist, titled) }))
      .reduce((best, x) => (x.fit > (best ? best.fit : exact ? 1 : 0) ? x : best), null);
  };
  // A name with an apostrophe that isn't found is tried with the other kind (' or ’).
  const name = clean(title), other = /['’]/.test(name) ? name.replace(/['’]/g, (c) => (c === "'" ? "’" : "'")) : null;
  // An album is then looked for with its artist's name too: of a common title, Roon's search may leave it out.
  const by = artist ? clean(artist).split(" / ")[0] : "", names = other ? [name, other] : [name];
  let hit = null, last = null;
  for (const input of by ? [...names, ...names.map((n) => `${n} ${by}`)] : names) {
    const got = await find(last = input);
    if (got && (!hit || got.fit > hit.fit)) hit = got;
    if (hit && hit.fit === 3) break;
  }
  if (hit && hit.input !== last) hit = await find(hit.input); // (another search since: its keys are gone)
  if (!hit) throw new Error("not found");
  let r = await call({ item_key: hit.item.item_key });
  // Albums with several versions sit behind a page listing them; take the first.
  if (!isPersonKind(kind) && r.action === "list" && isVersionsPage(r.items || [], title)) r = await call({ item_key: r.items[0].item_key });
  if (r.action !== "list") throw new Error("not found");
  return r;
}

// Play an album known only by its name through Roon's own list: Start Radio, which Deep Roon hasn't got, and
// for one without a key of Deep Roon's (played, but not in the library) the other ways too.
function playAlbumByName(title, artist, action) {
  return playPage("search", (session) => findByName(session, "albums", title, artist, { exact: true }), title, action);
}
// An artist or composer (kind: "artists", "composers") or a genre: the first way Roon offers to play one, which is
// Shuffle for a person.
function playPersonByName(kind, name) { return playPage("search", (session) => findByName(session, kind, name), name); }
function playGenreByName(name) {
  return playPage("genres", async (session) => {
    const { path } = await api(`/api/genre-path?name=${enc(name)}`);
    if (!path) throw new Error("not found");
    return api("/api/browse", { ...bbase("genres"), session, path });
  }, name);
}
// Play what a page of Roon's is about: find(session) opens the page
async function playPage(hierarchy, find, name, action) {
  if (!S.zoneId) return toast("Pick a zone first");
  const session = lookupSession();
  setBusy(true);
  try {
    const r = await find(session);
    const play = (r.items || []).find((i) => i.hint === "action_list" && PLAY_GROUP.test(i.title));
    if (!play) throw new Error("not found");
    const res = await api("/api/quickplay", { ...bbase(hierarchy), session, item_key: play.item_key, ...(action ? { action } : {}) });
    feedback(res, `${action ? `${action}:` : "Playing"} ${clean(name)}`);
  } catch (e) { toast(e.message === "not found" ? `Couldn’t find “${clean(name)}” in Roon${action === "Start Radio" ? " to start its radio" : ""}` : e.message); }
  finally { setBusy(false); }
}

// Find it and open its page on top of the current one, in a session of its own,
// so going from similar artist to similar artist never breaks the pages behind.
async function openByName(kind, title, artist, featuring) {
  const from = cur();
  const t = ++S.token;
  const session = lookupSession();
  const round = isPersonKind(kind);
  setBusy(true);
  try {
    const r = await findByName(session, kind, title, artist);
    if (t !== S.token || cur() !== from) return;
    keepPlace(from);
    const page = makePage(r, { hierarchy: "search", round, session, from: { title, image_key: r.list && r.list.image_key } });
    if (featuring) { page.featuring = featuring; page.featuringBy = clean(artist || ""); }
    S.stack.push(page);
    render();
    view.scrollTop = 0;
    navigated(page, kind === "albums" ? `/album/${enc(clean(title))}/${enc(clean(artist || ""))}${featuring ? `~~${enc(featuring)}` : ""}` : `/${kind === "composers" ? "composer" : "artist"}/${enc(clean(title))}`);
  } catch {
    if (t === S.token) { toast(`Couldn’t open “${clean(title)}” directly; showing search results`); openSearch(clean(kind === "albums" && artist ? `${title} ${clean(artist).split(" / ")[0]}` : title)); }
  } finally { setBusy(false); }
}

// Walk Roon's Genres browser to the genre (Genres → Pop/Rock → Art Rock) so Back works normally.
// A genre pill: open that genre's page on top of the current page (so Back
// returns here), walking Roon's Genres browser in a session of its own (so
// genre pages further back keep their place). Unknown genre: search for it.
async function openGenreByName(name) {
  const from = cur();
  const t = ++S.token;
  setBusy(true);
  try {
    const g = await api(`/api/genre-path?name=${enc(name)}`);
    if (!g.path) throw new Error("not found");
    if (t !== S.token || cur() !== from) return;
    await openGenrePath(g.path);
  } catch {
    if (t === S.token) { toast(`Couldn’t open the genre “${name}”; showing search results`); openSearch(name); }
  } finally { setBusy(false); }
}
// Walk Genres → … by title in a fresh session; push only the last page.
// `steps` are titles, or address segments ("Title~~Subtitle", "@Artist").
async function openGenrePath(steps) {
  const from = cur();
  const t = ++S.token;
  const session = lookupSession();
  const call = (body) => api("/api/browse", { ...bbase("genres"), session, ...body });
  let r = await call({ pop_all: true });
  const path = [];
  let round = false;
  for (const step of steps) {
    round = step.startsWith("@");
    const [title, sub] = step.replace(/^@/, "").split("~~");
    const it = (r.items || []).find((i) => i.hint === "list" && clean(i.title).toLowerCase() === title.toLowerCase()
      && (sub === undefined || clean(i.subtitle) === sub));
    if (!it) throw new Error("not found");
    path.push(clean(it.title));
    r = await call({ item_key: it.item_key });
  }
  if (t !== S.token || cur() !== from || r.action !== "list") return;
  keepPlace(from);
  const page = makePage(r, { hierarchy: "genres", session, round });
  page.genrePath = path;
  S.stack.push(page);
  render();
  view.scrollTop = 0;
  navigated(page, `/genre/${path.map(enc).join("/")}`);
}

async function openGenre(g) {
  if (!g.path) return openSearch(g.name);
  await openNav("genres");
  await walk(g.path.map((title) => ({ title, list: true })), { notFound: (s) => toast(`Couldn’t find ${s.title} in Genres`) });
}

function renderHomeZones() {
  const el = $("#homeZones");
  if (!el) return;
  const zones = zonesByName();
  if (!zones.length && !S.known) return; // they come with the connection
  // For one full row of them, or two (app.css)
  const sec = $("#zonesSec").style;
  sec.setProperty("--count", Math.max(1, zones.length));
  sec.setProperty("--half", Math.max(1, Math.ceil(zones.length / 2)));
  if (!zones.length) { patch(el, `<p>No zones found. Make sure your audio devices are enabled in Roon.</p>`); return; }
  patch(el, zones.map((z) => {
    const np = z.now_playing;
    const art = np && np.image_key
      ? `<div class="art"><img src="${esc(img(np.image_key, 340))}" alt="" loading="lazy"></div>`
      : `<div class="art placeholder"></div>`;
    const state = { playing: "Playing", paused: "Paused", loading: "Loading", stopped: "Stopped" }[z.state] || z.state;
    return `<button class="zone-card${z.zone_id === S.zoneId ? " selected" : ""}" data-action="select-zone" data-id="${esc(z.zone_id)}">
      ${art}
      <div class="zstate">${z.state === "playing" ? icon("play") : ""}${esc(state)}</div>
      <div class="card-title zname" title="${esc(zoneDeviceTitle(z))}">${zoneIcon(z)}<span>${esc(z.display_name)}</span></div>
      <div class="card-sub">${np ? esc(clean(np.two_line ? np.two_line.line1 : np.one_line.line1)) : "Nothing playing"}</div>
    </button>`;
  }).join(""));
}
