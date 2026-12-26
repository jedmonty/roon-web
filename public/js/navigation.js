"use strict";
// Roon Web: Navigation: the page stack (mirroring Roon's browse sessions), browser history and page addresses, and browse actions.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Navigation (mirrors Roon's per-session browse stack)
   ====================================================================== */

function setBusy(on) {
  document.body.classList.toggle("busy", on);
  if (on) holdPictures(); else resumePictures();
}
// A browser opens at most six connections to the connector, and pictures it's still getting ready (a page's
// covers seen for the first time) can take them all: what someone just clicked would wait until one is done.
// So while the page is busy with a click, or about to be replaced, the pictures not here yet are let go; the
// ones still on the page after it are asked for again.
let heldPictures = [];
function holdPictures(resume = true) {
  for (const im of view.querySelectorAll("img[src]")) {
    if (im.complete) continue;
    if (resume) heldPictures.push({ im, src: im.getAttribute("src"), srcset: im.getAttribute("srcset") });
    im.removeAttribute("srcset");
    im.removeAttribute("src");
  }
}
function resumePictures() {
  for (const { im, src, srcset } of heldPictures) {
    if (!im.isConnected || im.hasAttribute("src")) continue;
    if (srcset) im.setAttribute("srcset", srcset);
    im.setAttribute("src", src);
  }
  heldPictures = [];
}

// Ask the connector to play something in this tab's zone, and say how it went: said(answer), or what
// went wrong. False when it was asked and couldn't.
async function playVia(path, body, said) {
  if (!S.zoneId) return toast("Pick a zone first");
  setBusy(true);
  try { said(await api(path, { zone_id: S.zoneId, ...body })); }
  catch (e) { toast(e.message); return false; }
  finally { setBusy(false); }
}

// Start afresh with a page of Roon's: what body asks for, made into a page by make(answer), or what went
// wrong. Nothing if you have gone on to another page meanwhile.
async function openFirst(route, body, make) {
  const t = S.token;
  let page;
  try { page = make(await api("/api/browse", body)); } catch (e) { page = { kind: "error", message: e.message }; }
  if (t !== S.token) return;
  S.stack = [page];
  render();
  navigated(page, route);
}

async function openNav(id, opts = {}) {
  if (id === "library") return openLibrary(); // tabs.js
  const nav = NAV.find((n) => n.id === id);
  if (!nav) return;
  S.navId = id;
  holdPictures(false); // this page goes
  renderNav();
  closeSidebar();
  closeNowPlaying({ leaving: true });
  ++S.token;
  const route = id === "home" ? "/" : `/nav/${id}`;
  // Clicking the page you're already on reopens it: no second entry.
  if (S.stack.length === 1 && S.stack[0].route === route) S.replaceNext = true;
  if (id === "home") {
    S.stack = [{ kind: "home" }];
    render();
    navigated(cur(), route);
    return;
  }
  if (id === "history") {
    S.stack = [{ kind: "history", items: null, total: 0 }];
    render();
    navigated(cur(), route);
    loadHistory(cur(), true);
    return;
  }
  if (id === "folders") return openFolders([]);
  if (id === "discover") return openDiscover(route); // discover.js
  if (id === "map") return openMap(route); // music-map.js
  if (id === "timeline") return openTimeline(); // timeline.js
  if (id === "later") return openLater(); // listen-later.js
  if (id === "radio" && !opts.browse) return openRadio(); // radio.js; comes back here for Roon's own list without Deep Roon
  // Tracks is always the sortable table (all tracks, or favourites only);
  // Albums only switches to the favourites grid when its heart is on.
  // opts.browse forces Roon's plain list (used when Deep Roon can't help).
  if (LIB_SORTS[id] && !opts.browse) {
    const page = { kind: "favs", nav, favKind: id, all: !Library.favOn[id], sort: libSort(id), items: null, total: 0, start: 0, q: "" };
    S.stack = [page];
    const had = plainCovers(page) && keptList(id, String(listQuery(page))); // kept-lists.js
    if (had) Object.assign(page, { items: had.rows, total: had.total, kept: true });
    render();
    navigated(page, route);
    const asked = loadFavourites(page, true);
    if (page.kept) page.kept = asked;
    return;
  }
  if (!S.paired || id !== "composers" || !keptList(id, composersAsk())) {
    S.stack = [{ kind: "loading", title: nav.pageTitle || nav.title, full: fullPage(id) }];
    render();
  }
  if (!S.paired) return render();
  const body = bbase(nav.hierarchy);
  if (nav.path) body.path = nav.path; else body.pop_all = true;
  if (Library.refresh) { body.refresh = true; Library.refresh = false; }
  if (id === "composers" && !body.refresh) {
    const kept = openKeptComposers(route, body, nav);
    if (kept) return kept;
  }
  await openFirst(route, body, (r) => makePage(r, { hierarchy: nav.hierarchy, nav }));
  if (id === "composers" && cur() && cur().route === route) keepComposers(cur());
}

async function openSearch(q) {
  q = q.trim();
  if (!q) return;
  S.navId = null;
  renderNav();
  closeSidebar();
  closeNowPlaying({ leaving: true });
  ++S.token;
  S.stack = [{ kind: "loading", title: "Search" }];
  render();
  await openFirst(`/search/${enc(q)}`, { ...bbase("search"), pop_all: true, input: q }, (r) =>
    Object.assign(makePage(r, { hierarchy: "search" }), { titleOverride: `“${q}”`, subOverride: "Search results", query: q }));
}

function makePage(r, ctx) {
  return {
    kind: "list",
    hierarchy: ctx.hierarchy,
    list: r.list || { title: "", count: 0, level: 0 },
    items: r.items || [],
    nav: ctx.nav || null,
    round: !!ctx.round,
    from: ctx.from || null,
    session: ctx.session || null,
    filter: "",
    scroll: 0,
  };
}

/* Where you were on a page, for Back: the scroll position, and which row or cover was at the top of the
   screen. In a long list the position alone isn't enough: the browser only guesses the height of what it
   hasn't drawn (content-visibility in app.css), and after Back that's all of it, so the same position
   can be rows away from where you were. A list scrolling across (sideways.js) keeps its place along its strip the same way. */
// Its rows, in order: after A–Z, Albums and Artists have two grids of covers (library.js cardGrids)
const longList = () => {
  const lists = [...view.querySelectorAll(".fgrid .grid, .ftable, .htable, .page.full #listBody > .grid")];
  return lists.length ? { children: lists.flatMap((l) => [...l.children]) } : null;
};
// Which way a list scrolls: down the page, or across its strip.
function listAxis() {
  const strip = view.querySelector(".hstrip");
  return strip ? { box: strip, from: "left", to: "right", size: "width", pos: "scrollLeft" } : { box: view, from: "top", to: "bottom", size: "height", pos: "scrollTop" };
}
function keepPlace(page, under = 0) { // under: rather the first that starts at least this far down the screen
  if (!page) return;
  const a = listAxis(), along = a.box[a.pos];
  page.scroll = view.scrollTop;
  page.side = a.box === view ? 0 : along;
  if (a.box !== view) under = 0; // nothing in front of a strip
  if (along && view.querySelector(".wall")) { page.place = wallPlace(page, under); return; } // wall.js
  const list = along ? longList() : null, top = a.box.getBoundingClientRect()[a.from];
  const n = list ? [...list.children].findIndex((el) => el.matches(".card, .frow, .hrow, .wph, .fgroup") && (under ? el.getBoundingClientRect()[a.from] >= top + under - 1 : el.getBoundingClientRect()[a.to] > top)) : -1;
  page.place = n < 0 ? null : { n, top: list.children[n].getBoundingClientRect()[a.from] - top };
}
function returnToPlace(page) {
  view.scrollTop = page.scroll || 0;
  const a = listAxis();
  if (a.box !== view) a.box.scrollLeft = page.side || 0;
  if (page.place && view.querySelector(".wall")) return returnToWall(page, page.place);
  const list = page.place && longList(), el = list && list.children[page.place.n];
  if (!el) return;
  const box = a.box.getBoundingClientRect(), top = box[a.from], bottom = box[a.to], height = box[a.size];
  const land = () => { const at = longList().children[page.place.n]; a.box[a.pos] += at.getBoundingClientRect()[a.from] - top - page.place.top; };
  land();
  const nearby = (x) => { const r = x.getBoundingClientRect(); return r[a.to] > top - 2 * height && r[a.from] < bottom + 2 * height; };
  for (const x of longList().children.filter((x) => x.dataset.wh !== undefined && nearby(x))) windowing.inflate(x);
  // What's there and two screens around it is drawn now, at its real size; drawn a moment later, it would push the rest away
  const near = longList().children.filter(nearby);
  for (const x of near) x.style.contentVisibility = "visible";
  land();
}

async function openItem(item, anchor, opts = {}) {
  const page = cur();
  if (!page || page.kind !== "list") return;
  if (item.hint === "header") return;
  if (page.kept) return withKey(page, item, (now) => (cur() === page ? openItem(now, anchor, opts) : undefined));
  if (item.hint === "action_list") return showActions(item, anchor);
  if (item.hint === "action") return runAction(item);

  const body = { ...bbase(page.hierarchy, page), item_key: item.item_key };
  if (item.input_prompt) {
    const v = window.prompt(item.input_prompt.prompt || "Enter text", item.input_prompt.value || "");
    if (!v) return;
    body.input = v;
  }
  const t = ++S.token;
  keepPlace(page);
  setBusy(true);
  try {
    const r = await api("/api/browse", body);
    if (t !== S.token) return;
    if (r.action === "list") {
      const round = opts.round || page.hierarchy === "artists" || /^\d+ albums?$/i.test(clean(item.subtitle));
      const next = makePage(r, { hierarchy: page.hierarchy, round, from: item, session: page.session });
      if (page.genrePath) next.genrePath = [...page.genrePath, clean(item.title)]; // a subgenre of a pill-opened genre
      S.stack.push(next);
      render();
      view.scrollTop = 0;
      navigated(next, `${page.route || ""}/${opts.round ? "@" : ""}${itemSeg(page, item)}`);
    } else if (r.message) toast(r.message);
  } catch (e) { toast(e.message); }
  finally { setBusy(false); }
}

// Back (Backspace / Alt+←) is the browser's Back (see "browser history" below).
// Pages opened only on the way to something else (a genre's Albums list when
// you picked an album from its shelf, a search section, a versions page) are
// marked `transit`: they get no history entry of their own, so Back skips them.
function back() {
  if (history.state && history.state.app && history.state.pos > 0) return history.back();
  // No earlier entry of ours (opened straight at a deep address): go up a page.
  let i = S.stack.length - 2;
  while (i > 0 && S.stack[i].transit) i--;
  if (i >= 0) popTo(i);
}

// The browser doesn't say whether there's a page to go forward to, so the place
// of the newest entry is remembered (for this window, also over a reload): a new
// page drops the ones after it, going back and forth doesn't.
let newestPos = 0;
try { newestPos = Number(sessionStorage.getItem("roonweb.newest")) || 0; } catch { /* no storage: known until a reload */ }
function noteNewest(pos) {
  newestPos = pos;
  try { sessionStorage.setItem("roonweb.newest", String(pos)); } catch { /* as above */ }
}

// Back and Forward buttons, only in an installed app's window (no browser arrows
// there) unless Settings says otherwise: in the menu under the logo, always, so that nothing below them moves; on a
// phone, where the menu is out of sight, in the top bar, and only when there's
// somewhere to go. They come and go together, the one with nowhere to go greyed.
const inAppWindow = () => {
  try {
    return window.navigator.standalone === true
      || ["standalone", "minimal-ui", "fullscreen", "window-controls-overlay"].some((m) => window.matchMedia(`(display-mode: ${m})`).matches);
  } catch { return false; }
};
const browseBtnsChoice = () => { const v = lsGet("roonweb.browsebtns"); return v === "show" || v === "hide" ? v : "auto"; };
function setBrowseBtns(v) {
  lsSet("roonweb.browsebtns", v);
  updateBackBtn();
}
const wantsBrowseBtns = () => { const v = browseBtnsChoice(); return v === "auto" ? inAppWindow() : v === "show"; };
function placeBackBtns() {
  if (phoneScreen.matches) $(".topbar").prepend($("#browseBtns"));
  else $("#nav").before($("#browseBtns"));
  updateBackBtn();
}
function updateBackBtn() {
  const b = $("#backBtn"), f = $("#fwdBtn");
  if (!b || !f) return;
  const st = history.state && history.state.app ? history.state : null;
  const canBack = !!(st && st.pos > 0) || S.stack.length > 1, canForward = !!st && st.pos < newestPos;
  b.hidden = f.hidden = !(wantsBrowseBtns() && (canBack || canForward || !phoneScreen.matches));
  const had = document.activeElement;
  b.disabled = !canBack;
  f.disabled = !canForward;
  if (had === b && b.disabled && canForward) f.focus(); // the keyboard's place isn't lost
  else if (had === f && f.disabled && canBack) b.focus();
}
ACTIONS.back = () => back();
ACTIONS.forward = () => history.forward();
const markTransit = (page) => { if (page && page.kind === "list") page.transit = true; };

// Back to S.stack[i]: drop the pages above it, then put Roon's browse position
// back to that page's exact level (not "up N levels": a click still loading
// when Back was pressed would leave Roon one level off). The connector runs
// a session's requests in order, so the click finishes first, then this
// restore; it also hands back the list's current item keys.
async function popTo(i) {
  S.stack.splice(i + 1);
  const prev = cur();
  ++S.token;
  holdPictures(false); // this page goes
  render();
  returnToPlace(prev);
  if (prev.kind === "favs" && !prev.loading && (prev.kept || !prev.items)) loadFavourites(prev, true); // left before its list was in
  if (prev.kind !== "list" || prev.kept) return; // Home, History, library pages hold no Roon position
  try {
    const r = await readAgain(prev);
    if (cur() !== prev) return;
    if (r.lost) { // Roon is shallower than this page (reset elsewhere): open it again from its address
      if (prev.route) { S.stack.pop(); await openAt(prev.route); }
      return;
    }
    applyFresh(prev, r);
  } catch { /* the page still shows; a click will report any problem */ }
}

async function refreshCurrent() {
  // The page was loaded at an address (reload, bookmark): open it once paired.
  if (S.pendingRoute && S.paired) { const r = S.pendingRoute; S.pendingRoute = null; return openAt(r); }
  if (S.pendingRoute) return;
  if (cur() && cur().kind === "settings") return openSettings();
  if (cur() && cur().kind === "later") return loadLater(cur());
  if (cur() && cur().kind === "radio") return loadRadio(cur());
  if (cur() && cur().kind === "timeline") return loadTimeline(cur()); // the same day
  S.replaceNext = true; // the same page again: no new history entry
  if (S.navId) return openNav(S.navId);
  return openNav("home");
}
// Open an address into the current history entry (no new entry).
function openAt(route) {
  const st = history.state && history.state.app ? history.state : null;
  if (!st) noteNewest(0);
  restoring = { seq: (st && st.seq) || `${LOAD_ID}.${++navN}`, pos: st ? st.pos : 0 };
  return openRoute(route).finally(() => { restoring = null; });
}

/* ---------- browser history: Back / Forward and page addresses ----------
   Every page the app opens gets an address after the # (so the
   connector only ever serves one page) and a browser history entry. The app's back button and the
   browser's Back / Forward then move through the same list. Going back to a
   page still in memory is instant; anything else (Forward after Back, a
   reload, a bookmarked address) is opened again from its address:
     #/                          Home
     #/nav/albums                a sidebar page (albums, tracks, genres, history …)
     #/nav/genres/Pop%2FRock     …and pages opened from it, by title
     #/nav/radio/Music~~<key>    a category of Live Radio (and those in it)
     #/nav/timeline/2026-12-17   the Timeline on a day (…/timeline/week/2026-12-14: a week)
     #/settings                  the Settings page
     #/library                   the Library page (phones' Library tab)
     #/search/dreams[/Albums/…]  search results and pages opened from them
     #/album/<title>/<artist>    an album opened by name (Home, History, links);
                                 "~~<name>" after the artist: opened from that artist's Appearances
     #/artist/<name>             an artist opened by name
     #/composer/<name>           a composer opened by name
     #/genre/Pop%2FRock/Art%20Rock  a genre opened from a pill (and pages opened from it)
     #/only/genre/Art%20Rock/1970   the albums of a genre, a label or neither ("only/decade/1970"), from one decade or any
     #/only/artists/genre/Art%20Rock  the artists of a genre
     #/only/tracks/artist/Kate%20Bush  the tracks that credit an artist
   A title that appears twice in its list carries its subtitle ("~~Simply Red");
   "@" marks an artist page opened from a list. Now Playing gets an entry too. */
const LOAD_ID = Math.random().toString(36).slice(2, 8); // entries from another page load never match ours
let navN = 0;
let restoring = null; // { seq, pos } while re-opening an address for an existing entry
const enc = encodeURIComponent;
function itemSeg(parent, item) {
  const t = clean(item.title);
  const twin = parent && parent.items && parent.items.some((i) => i !== item && clean(i.title) === t);
  return enc(t) + (twin && item.subtitle ? `~~${enc(clean(item.subtitle))}` : "");
}
// Record a page that's now showing: a new entry, or (re-opening an address,
// replacing a passed-through page, refreshing) the current one.
function navigated(page, route) {
  if (!page || cur() !== page) return;
  page.route = route;
  const url = `${location.pathname}${location.search}#${route}`;
  let st;
  if (restoring) {
    for (const p of S.stack) if (p !== page && p.seq === restoring.seq) p.seq = null;
    st = { app: true, seq: restoring.seq, pos: restoring.pos };
    history.replaceState(st, "", url);
  } else {
    const before = S.stack[S.stack.length - 2];
    const now = history.state && history.state.app ? history.state : null;
    const replace = S.replaceNext || !now || (before && before.transit);
    S.replaceNext = false;
    st = { app: true, seq: `${LOAD_ID}.${++navN}`, pos: replace ? (now ? now.pos : 0) : now.pos + 1 };
    (replace ? history.replaceState : history.pushState).call(history, st, "", url);
    if (!replace || !now) noteNewest(st.pos);
  }
  page.seq = st.seq;
  updateBackBtn();
}
// Open the page at an address (Forward, reload, bookmark).
async function openRoute(route) {
  const segs = String(route || "").replace(/^\/+/, "").split("/").filter(Boolean);
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const [kind, a, b] = segs;
  let rest = [];
  if (!kind) return openNav("home");
  if (kind === "settings") return openSettings();
  if (kind === "library") return openLibrary();
  if ((kind === "nav" && a === "folders") || kind === "folders") {
    S.navId = "folders"; renderNav();
    return openFolders(segs.slice(kind === "nav" ? 2 : 1).map(dec), { stack: true });
  }
  if ((kind === "nav" && a === "radio" && segs.length > 2) || (kind === "radio" && segs.length > 1)) return openRadioAt(segs.slice(kind === "nav" ? 2 : 1).map(dec));
  if ((kind === "nav" && a === "timeline") || kind === "timeline") return openTimelineAt(segs.slice(kind === "nav" ? 2 : 1));
  if (kind === "nav" && NAV.some((n) => n.id === a)) { await openNav(a); rest = segs.slice(2); }
  else if (kind === "search" && a) { await openSearch(dec(a)); rest = segs.slice(2); }
  else if (kind === "album" || kind === "artist" || kind === "composer") {
    // An album, artist or composer opened by name sits on top of Home (so it shows as a page, not a top level)
    S.navId = null; renderNav();
    S.stack = [{ kind: "home" }];
    if (kind === "album") { const [by, featuring] = (b || "").split("~~").map(dec); await openAlbumByName(dec(a || ""), by, featuring); }
    else if (kind === "composer") await openComposerByName(dec(a || ""));
    else await openArtistByName(dec(a || ""));
    // Then pages opened from it (an album on the artist's page). Not if it
    // wasn't found (that shows search results instead).
    const p = cur();
    if (!p || !p.route || !p.route.startsWith(`/${kind}/`)) return;
    rest = segs.slice(kind === "album" ? 3 : 2);
  } else if (kind === "genre" && a) {
    // A genre opened from a pill (and pages opened from it), on top of Home
    S.navId = null; renderNav();
    S.stack = [{ kind: "home" }];
    try { await openGenrePath(segs.slice(1).map(dec)); } catch { toast("Couldn’t find that genre any more"); openNav("home"); }
    return;
  } else if (kind === "only" && narrowFrom(segs.slice(1).map(dec))) {
    S.navId = null; renderNav();
    S.stack = [{ kind: "home" }];
    return openNarrowed(narrowFrom(segs.slice(1).map(dec)), a === "artists" || a === "tracks" ? a : "albums");
  } else if (NAV.some((n) => n.id === kind)) {
    // A short address for a sidebar page (#/history for #/nav/history); the address bar gets the full one
    await openNav(kind); rest = segs.slice(1);
  } else {
    toast(`There’s no page at “#${String(route).replace(/^\/*/, "/")}”, so here’s Home`);
    return openNav("home");
  }
  // Walk the rest of the way by title, as if clicking through.
  await walk(rest.map((seg) => {
    const [title, sub] = seg.replace(/^@/, "").split("~~").map(dec);
    return { title, sub, round: seg.startsWith("@") };
  }), { notFound: (s) => toast(`Couldn’t find “${s.title}” any more`) });
}

/* ---------- walking through lists ----------
   Opening something several clicks deep (an address, a genre from Home, a
   search result, an album from a genre's shelf) clicks through Roon's lists
   by title, from the current page. A step is
     { title, sub?, preferSub?, index?, list?, round?, through?, versions?, item? }
   - sub: the subtitle must match too (twins in one list); preferSub: rather
     this subtitle, but any will do; index: where it should be (non-header
     rows), checked first; list: only lists (not tracks or actions); item: the
     row itself, already found.
   - round: it opens an artist's page.
   - through: the page this step starts from is only passed through, so it
     gets no history entry of its own and Back skips it (unless the walk ends
     there).
   - versions: if it opens a page listing an album's versions, step into the
     first (as Roon's search does for albums).
   Returns true when the whole walk was made. */
const sameTitle = (a, b) => sameText(clean(a), clean(b));
// A page that only lists the versions of one album (all of them called `title`).
const isVersionsPage = (items, title) => items.length > 0 && items.every((i) => i.hint === "list" && sameTitle(i.title, title));
function findStep(page, s) {
  if (s.item) return page.items.includes(s.item) ? s.item : null;
  const rows = page.items.filter((i) => i.hint !== "header" && (!s.list || i.hint === "list"));
  const titled = (i) => sameTitle(i.title, s.title);
  if (s.index != null && rows[s.index] && titled(rows[s.index])) return rows[s.index];
  if (s.sub !== undefined) return rows.find((i) => titled(i) && sameTitle(i.subtitle, s.sub)) || null;
  if (s.preferSub !== undefined) return rows.find((i) => titled(i) && sameTitle(i.subtitle, s.preferSub)) || rows.find(titled) || null;
  return rows.find(titled) || null;
}
async function walk(steps, { notFound } = {}) {
  for (const s of steps) {
    const page = cur();
    if (!page || page.kind !== "list") return false;
    const item = findStep(page, s);
    if (!item) { if (notFound) notFound(s); return false; }
    if (s.through) markTransit(page);
    await openItem(item, null, { round: !!s.round });
    if (cur() === page) { if (s.through) page.transit = false; return false; } // didn't get further; keep the page reachable
    const p = cur();
    if (s.versions && p.kind === "list" && isVersionsPage(p.items, item.title)) {
      markTransit(p);
      await openItem(p.items[0], null);
      if (cur() === p) p.transit = false;
    }
  }
  return true;
}
async function onHistory(st) {
  // Now Playing has an entry of its own (pushed when it opens)
  const npOpen = !$("#nowPlaying").hidden;
  if (st && st.np) { if (!npOpen) openNowPlaying({ fromHistory: true }); return; }
  if (npOpen) closeNowPlaying({ fromHistory: true });
  const seq = st && st.app ? st.seq : null;
  const i = seq ? S.stack.findIndex((p) => p.seq === seq) : -1;
  if (i >= 0) {
    if (i < S.stack.length - 1) await popTo(i);
    return;
  }
  // Not in memory (Forward after Back, an address typed or reloaded): open it again.
  if (!(st && st.app)) noteNewest(0); // typed
  restoring = st && st.app ? { seq, pos: st.pos } : { seq: `${LOAD_ID}.${++navN}`, pos: 0 };
  try { await openRoute(location.hash.replace(/^#/, "")); } finally { restoring = null; }
}
window.addEventListener("popstate", (e) => { onHistory(e.state).finally(updateBackBtn); });

/* ---------- actions ---------- */

// The menu opens at once, from what Roon offered for this kind of list the last
// time (until it has been asked once: the usual four). A pick runs the action
// by its name (/api/quickplay opens the item and finds it), so nothing has to
// be browsed before the menu can show. The first menu of each kind also asks
// Roon in the background and redraws itself if Roon's own list differs.
const learnedActions = {};   // hierarchy -> the action titles Roon offered for its tracks
let learning = null;         // the one background look at Roon's list now in progress
async function showActions(item, anchor) {
  const page = cur();
  const level = page.list ? page.list.level : 0;
  const kind = page.hierarchy || "browse";
  const draw = (titles) => {
    // Roon has no "Play From Here"; offer our own (connector runs Play Now, then
    // Add Next on the later tracks) when this is a track with tracks after it.
    // A playlist sorted by a column plays on in the order shown (shownAfter), not the playlist's own.
    const at = page.items.indexOf(item);
    const after = shownAfter(page, item);
    const fromHere = at >= 0 && !PLAY_GROUP.test(item.title) && titles.some((t) => /^play now$/i.test(t))
      && (after ? after.length > 0 : page.items.slice(at + 1).some((i) => i.hint === "action_list" && !PLAY_GROUP.test(i.title)));
    const menu = titles.map((title) => ({
      title,
      run: async () => {
        if (learning) await learning; // the background look leaves Roon's list one level in until it's put back
        return quickPlay(item, page, title);
      },
    }));
    if (fromHere) {
      const p = menu.findIndex((m) => /^play now$/i.test(m.title));
      menu.splice(p + 1, 0, { title: "Play From Here", icon: "playlist", run: async () => { if (learning) await learning; return playFromHere(page, item, at, level, after); } });
    }
    if (!PLAY_GROUP.test(item.title)) menu.push(...keepEntries(listTrack(page, item)), ...(page.isPlaylist && page.ownKey ? [{ title: "Remove from this playlist", icon: "close", run: () => removeFromPlaylist(page, item) }] : []));
    else if (laterOfPage(page)) menu.push(laterEntry(laterOfPage(page).kind, laterOfPage(page))); // the page's own Play menu
    actionMenu(anchor, clean(item.title), menu);
    return S.pop;
  };
  const pop = draw(learnedActions[kind] || PLAY_ACTIONS);
  if (learnedActions[kind] || learning) return;
  learning = (async () => {
    try {
      const r = await api("/api/browse", { ...bbase(page.hierarchy, page), item_key: item.item_key });
      const titles = r.action === "list" ? (r.items || []).filter((i) => i.hint === "action").map((i) => i.title) : [];
      await restoreQuiet(page, level);
      if (!titles.length) return;
      learnedActions[kind] = titles;
      if (S.pop === pop && titles.join("|") !== PLAY_ACTIONS.join("|")) draw(titles); // still open: show Roon's own list
    } catch (e) {
      // The list changed in Roon: its page has been refreshed (api), so this menu's keys are old.
      if (e.stale) { if (S.pop === pop) closePopover(true); toast(e.message); }
    } // otherwise: try again with the next menu
    finally { learning = null; }
  })();
}

async function runAction(item) {
  const page = cur();
  try {
    const res = await api("/api/action", { ...bbase(page.hierarchy, page), item_key: item.item_key, title: item.title, restore_level: page.list.level, reload: page.items.length });
    applyFresh(page, res);
    feedback(res, clean(item.title));
  } catch (e) { toast(e.message); }
}

// The … on an album's or playlist's cover: the ways to play it, without opening it.
function showCoverActions(page, item, anchor) {
  const title = clean(item.title), artist = clean(item.subtitle || ""), album = artist && page.hierarchy !== "playlists" && !page.isPlaylist;
  actionMenu(anchor, title, [...PLAY_ACTIONS.map((how) => ({ title: how, run: () => quickPlay(item, page, how) })), ...(album ? [laterEntry("album", { title, artist })] : [])]);
}

// Play an item of a list (its cover's play button). action: another way to play it, by name.
async function quickPlay(item, page = cur(), action) {
  if (!S.zoneId) return toast("Pick a zone first");
  if (page.kept) return withKey(page, item, (now) => quickPlay(now, page, action));
  try {
    const res = await api("/api/quickplay", {
      ...bbase(page.hierarchy, page), item_key: item.item_key, restore_level: page.list.level, action, reload: page.items.length,
    });
    applyFresh(page, res);
    feedback(res, `${action && action !== "Play Now" ? `${action}:` : "Playing"} ${clean(item.title).replace(/^play\s+/i, "")}`);
  } catch (e) { toast(e.message); }
}

// Swap in the item keys the connector re-read after an action (Roon may have
// rebuilt the list). Same items in the same order: just update them in place.
function applyFresh(page, res) {
  if (!res || !Array.isArray(res.items) || !page || page.kind !== "list") return;
  const same = res.items.length === page.items.length && res.items.every((it, i) => it.title === page.items[i].title);
  const playTitle = page.playItem && page.playItem.title;
  page.items = res.items;
  if (!same) page.wall = null;
  if (res.list) page.list = { ...page.list, ...res.list };
  if (playTitle) page.playItem = page.items.find((i) => i.title === playTitle) || null;
  if (!same && cur() === page) keepScroll(render);
}

// (PLAY_GROUP, rows that play a whole group rather than a single track, is in shared.js.)
async function playFromHere(page, item, index, level, after) {
  if (!S.zoneId) { restoreQuiet(page, level); return toast("Pick a zone first"); }
  setBusy(true);
  toast("Playing from here…");
  try {
    const res = await api("/api/play-from-here", { ...bbase(page.hierarchy, page), index, title: item.title, ...(after ? { after } : {}), restore_level: level, reload: page.items.length });
    applyFresh(page, res);
    feedback(res, `Playing from ${clean(item.title)}`);
  } catch (e) { toast(e.message); restoreQuiet(page, level); }
  finally { setBusy(false); }
}
const restoreQuiet = (page, level) => readAgain(page, level).then((res) => applyFresh(page, res)).catch(() => {});

function feedback(res, fallback) {
  if (res.message) toast(res.message, res.undo);
  else if (res.is_error) toast("Something went wrong");
  else toast(fallback, res.undo);
}
