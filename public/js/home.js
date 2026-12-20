"use strict";
// Roon Web: The page shell (sidebar, status) and the Home page.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Rendering: shell
   ====================================================================== */

function renderNav() {
  $("#nav").innerHTML = NAV.map((n) =>
    n.section
      ? `<div class="nav-section">${esc(n.section)}</div>`
      : `<button class="nav-item${S.navId === n.id ? " active" : ""}"${S.navId === n.id ? ' aria-current="page"' : ""} data-action="nav" data-id="${n.id}">${icon(n.icon)}<span>${esc(n.title)}</span></button>`
  ).join("");
  renderTabs(); // phones (tabs.js)
}

function renderStatus() {
  const on = S.connected && S.paired;
  const text = !S.connected ? "Reconnecting to connector…" : S.paired ? `Connected to ${S.core}` : "Waiting for Roon Core";
  $("#coreStatus").innerHTML = `<span class="dot${on ? " on" : ""}"></span><span>${esc(text)}</span>` +
    (on && S.deepProblem ? `<button class="deep-warn" data-action="deep-problem" title="${esc(S.deepProblem)}">⚠ Deep Roon isn’t working; history, bios, formats and signal path are limited. <u>Why?</u></button>` : "");
}

Object.assign(ACTIONS, {
  "nav": (a) => openNav(a.dataset.id),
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
  if (!S.paired && page.kind !== "home" && page.kind !== "history" && page.kind !== "settings") { view.innerHTML = notPairedHTML(); setTitle(""); return; }
  switch (page.kind) {
    case "home": renderHome(); break;
    case "history": renderHistory(page); break;
    case "loading": view.innerHTML = `<div class="page"><h1 class="page-title">${esc(page.title)}</h1><div class="spinner"></div></div>`; setTitle(page.title); break;
    case "error": view.innerHTML = `<div class="page"><div class="empty"><div><h2>Couldn’t load that</h2><p>${esc(page.message)}</p></div></div></div>`; break;
    case "list": renderList(page); break;
    case "favs": renderFavourites(page); break;
    case "folders": renderFolders(page); break;
    case "settings": renderSettings(page); break;
    case "library": renderLibraryPage(); break;
    case "discover": renderDiscover(page); break;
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

// What Home shows, kept between visits (each with the time it was fetched).
const Home = {
  stats: null,          // library counts
  statsRetryMs: 4000,   // how long before asking for them again when one is missing (times the attempt)
  shelves: null,        // Recent activity: played / added
  gfy: null,            // Genres for you
  mixes: null,          // Roon's Daily Mixes (home-sections.js)
  activityTab: "played", // which Recent activity tab is showing
};

function renderHome() {
  const h = new Date().getHours();
  const greet = h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const st = Home.stats || {};
  const stat = (key, label, ic, nav) =>
    `<button class="stat" data-action="nav" data-id="${nav}">${icon(ic)}<div><b>${fmtNum(st[key])}</b><small>${label}</small></div></button>`;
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
    <div class="home-head"><h1 class="page-title">${greet}</h1>${S.paired ? `<div class="home-tools">
      <button class="chip" data-action="random-album" title="Open an album picked at random">${icon("dice")}<span>Random album</span></button>
      <button class="icon-btn" data-action="arrange-home" aria-label="Arrange Home" title="Arrange Home">${icon("sliders")}</button></div>` : ""}</div>
    ${S.paired ? shown.map((id) => sections[id]()).join("") || `<div class="empty"><p>Every section of Home is hidden. Choose what shows with the button at the top.</p></div>` : notPairedHTML()}
  </div>`;
  setTitle(greet);
  if (S.paired) {
    renderHomeZones();
    renderActivity();
    renderGenresForYou();
    renderMixes();
    const want = (id, had, forMs) => shown.includes(id) && (!had || Date.now() - had.at > forMs);
    if (want("mixes", Home.mixes, 30 * 60000)) loadMixes();
    if (want("genres", Home.gfy, 30 * 60000)) {
      api("/api/genres-for-you").then((d) => {
        Home.gfy = { ...d, at: Date.now() };
        renderGenresForYou();
      }).catch(() => {});
    }
    if (want("activity", Home.shelves, 60000)) {
      api("/api/shelves").then((d) => {
        Home.shelves = { ...d, at: Date.now() };
        renderActivity();
      }).catch(() => {});
    }
    if (shown.includes("stats") && !Home.stats) { Home.stats = {}; loadStats(); }
  }
}
// The arrows that scroll a strip of covers sideways
const stripNavHTML = (action) => `<span class="panel-nav">
    <button class="pnav" data-action="${action}" data-dir="-1" aria-label="Scroll left">${icon("back")}</button>
    <button class="pnav" data-action="${action}" data-dir="1" aria-label="Scroll right">${icon("chevron")}</button>
  </span>`;

// The library counts. A count the connector couldn't read (null) or a failed ask is tried
// again a few times, a little later each time, rather than leaving dashes until Home is reopened.
function loadStats(attempt = 1) {
  const again = () => { if (attempt < 4) setTimeout(() => loadStats(attempt + 1), Home.statsRetryMs * attempt); else Home.stats = null; };
  api("/api/stats").then((s) => {
    Home.stats = s;
    if (cur() && (cur().kind === "home" || cur().kind === "library")) render();
    if (Object.values(s).some((v) => v == null)) again();
  }).catch(again);
}

function renderActivity() {
  const el = $("#activity");
  const sec = $("#activitySec");
  const sh = Home.shelves;
  if (!el || !sec || !sh || !sh.available) return;
  const tab = Home.activityTab || "played";
  const items = (tab === "played" ? sh.played : sh.added) || [];
  sec.hidden = false;
  el.innerHTML = `<div class="panel-tabs">
      <button class="ptab${tab === "played" ? " on" : ""}" data-action="activity-tab" data-tab="played">Played</button>
      <button class="ptab${tab === "added" ? " on" : ""}" data-action="activity-tab" data-tab="added">Added</button>
      ${stripNavHTML("activity-scroll")}
    </div>
    <div class="strip" id="activityStrip">${items.length ? items.map((a) => stripCard({
      src: thumb(a.image_src, 320), title: a.title, sub: a.artist || "",
      kicker: tab === "played" ? (timeAgo(a.at) ? `Played ${timeAgo(a.at)}` : "") : [a.year, a.format].filter(Boolean).join(" · "),
      attrs: `data-action="open-album" data-title="${esc(a.title)}" data-artist="${esc(a.artist || "")}"`,
      play: a.key ? `data-action="play-album" data-key="${esc(a.key)}" data-title="${esc(a.title)}"` : "",
    })).join("") : `<p>Nothing yet.</p>`}
    </div>`;
  $("#activityStrip").style.setProperty("--count", Math.max(1, items.length)); // fewer than fit share the row (app.css)
}

// A mosaic like Roon's home screen: rows mixing square and wide tiles. How
// many tiles show and which are wide depends on the width (see .home-gfy in
// app.css), so every row ends up full.
function renderGenresForYou() {
  const el = $("#gfy");
  const d = Home.gfy;
  if (!el || !d || !d.available || !d.genres || !d.genres.length) return;
  el.hidden = false;
  el.innerHTML = `<h2 class="section-title">Genres for you</h2>
    <div class="gfy-grid home-gfy">${d.genres.map((g, i) => `
      <button class="tile" data-action="open-genre" data-idx="${i}"
        title="${esc(`${g.plays} albums played in the last ${d.days} days · photo: ${g.artist}`)}">
        ${g.image_src ? `<img loading="lazy" decoding="async" src="${esc(thumb(g.image_src, 640))}" alt="" data-optional>` : ""}
        <span>${esc(g.name)}</span>
      </button>`).join("")}
    </div>`;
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

// Find an album, artist or composer by name through Roon's search and read its
// page: Roon's answer, or an error when it isn't there. With `exact`, an album
// of that name by someone else won't do. Runs in `session` (see lookupSession).
async function findByName(session, kind, title, artist, { exact = false } = {}) {
  const call = (body) => api("/api/browse", { ...bbase("search"), session, ...body });
  const find = async (input) => {
    const root = await call({ pop_all: true, input });
    const cat = (root.items || []).find((i) => i.hint === "list" && i.title.toLowerCase() === kind);
    if (!cat) return null;
    const list = await call({ item_key: cat.item_key, count: 200 });
    const items = (list.items || []).filter((i) => i.hint === "list");
    return items.find((i) => sameTitle(i.title, title) && (!artist || sameTitle(i.subtitle, artist)))
      || (exact ? null : items.find((i) => sameTitle(i.title, title)));
  };
  // A name with an apostrophe that isn't found is tried with the other kind (' or ’).
  const name = clean(title), other = /['’]/.test(name) ? name.replace(/['’]/g, (c) => (c === "'" ? "’" : "'")) : null;
  const hit = (await find(name)) || (other && (await find(other)));
  if (!hit) throw new Error("not found");
  let r = await call({ item_key: hit.item_key });
  // Albums with several versions sit behind a page listing them; take the first.
  if (!isPersonKind(kind) && r.action === "list" && isVersionsPage(r.items || [], title)) r = await call({ item_key: r.items[0].item_key });
  if (r.action !== "list") throw new Error("not found");
  return r;
}

// Start Roon's radio from an album known only by name (Albums, from Deep Roon).
async function startAlbumRadio(title, artist) {
  if (!S.zoneId) return toast("Pick a zone first");
  const session = lookupSession();
  setBusy(true);
  try {
    const r = await findByName(session, "albums", title, artist, { exact: true });
    const play = (r.items || []).find((i) => i.hint === "action_list" && PLAY_GROUP.test(i.title));
    if (!play) throw new Error("not found");
    const res = await api("/api/quickplay", { ...bbase("search"), session, item_key: play.item_key, action: "Start Radio" });
    feedback(res, `Start Radio: ${clean(title)}`);
  } catch (e) { toast(e.message === "not found" ? `Couldn’t find “${clean(title)}” in Roon to start its radio` : e.message); }
  finally { setBusy(false); }
}

// Find it and open its page on top of the current one, in a session of its own,
// so going from similar artist to similar artist never breaks the pages behind.
async function openByName(kind, title, artist, featuring) {
  const from = cur();
  const t = ++S.token;
  const h = "search";
  const session = lookupSession();
  const round = isPersonKind(kind);
  setBusy(true);
  try {
    const r = await findByName(session, kind, title, artist);
    if (t !== S.token || cur() !== from) return;
    if (from) from.scroll = view.scrollTop;
    const page = makePage(r, { hierarchy: h, round, session, from: { title, image_key: r.list && r.list.image_key } });
    if (featuring) { page.featuring = featuring; page.featuringBy = clean(artist || ""); }
    S.stack.push(page);
    render();
    view.scrollTop = 0;
    navigated(page, kind === "albums" ? `/album/${enc(clean(title))}/${enc(clean(artist || ""))}${featuring ? `~~${enc(featuring)}` : ""}` : `/${kind === "composers" ? "composer" : "artist"}/${enc(clean(title))}`);
  } catch {
    if (t === S.token) { toast(`Couldn’t open “${clean(title)}” directly; showing search results`); openSearch(clean(title)); }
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
  if (from) from.scroll = view.scrollTop;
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
