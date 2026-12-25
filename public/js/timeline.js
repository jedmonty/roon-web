"use strict";
// Roon Web: the Timeline page: what a day or a week of listening was made of, by genre, artist, album and
// composer, with four weeks of days along the top to pick from. Home's Recent listening opens it on a day.
// Plain script sharing one global scope with the others; index.html loads them in order.

const TIMELINE = {
  first: 50,       // rows in a column, until "Show all"
  photosAtOnce: 5, // people's photos asked for at a time, of those Deep Roon didn't send with the plays
  lists: [
    { id: "genres", name: "Genres", none: "No genres known" },
    { id: "artists", name: "Artists", none: "No artists known" },
    { id: "albums", name: "Albums", none: "No albums known" },
    { id: "composers", name: "Composers", none: "No composers known" },
  ],
};
const Timeline = {
  tab: "genres",       // the list showing where there's no room for all four
  photos: new Map(),   // lower-case name -> picture ("" if there's none)
};

/* ---------- days ---------- */

const tlDay = (name, by = 0) => { const [y, m, d] = name.split("-").map(Number); return new Date(y, m - 1, d + by); };
const tlName = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const tlStep = (name, by) => tlName(tlDay(name, by));
const tlMonday = (name) => tlStep(name, -((tlDay(name).getDay() + 6) % 7));
const tlSaid = (name, how) => tlDay(name).toLocaleDateString(undefined, how);
const tlThisYear = (name) => tlDay(name).getFullYear() === new Date().getFullYear();
// "Thursday 17 December", "14 – 20 December", with the year if it isn't this one
function tlTitle(page) {
  if (!page.date) return "Timeline";
  const year = tlThisYear(page.date) ? {} : { year: "numeric" };
  if (!page.week) return tlSaid(page.date, { weekday: "long", day: "numeric", month: "long", ...year });
  const how = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", ...year }), a = tlDay(page.date), b = tlDay(page.date, 6);
  return how.formatRange ? how.formatRange(a, b) : `${how.format(a)} – ${how.format(b)}`;
}
const tlRoute = (date, week) => `/nav/timeline${date ? `${week ? "/week" : ""}/${date}` : ""}`;

/* ---------- opening it ---------- */

// date: "YYYY-MM-DD"; without one, the last day with any music. As from the menu (openNav).
function openTimeline(date = null, week = false) {
  S.navId = "timeline";
  holdPictures(false);
  renderNav();
  closeSidebar();
  closeNowPlaying({ leaving: true });
  ++S.token;
  if (date && week) date = tlMonday(date);
  const page = { kind: "timeline", date, week, data: null, days: null, error: null, all: {}, asked: 0 };
  S.stack = [page];
  render();
  view.scrollTop = 0;
  navigated(page, tlRoute(date, week));
  return loadTimeline(page);
}
// Its address: /nav/timeline, /nav/timeline/2026-12-17 or /nav/timeline/week/2026-12-14
function openTimelineAt(segs) {
  const week = segs[0] === "week", date = segs[week ? 1 : 0], real = /^\d{4}-\d\d-\d\d$/.test(date || "") && tlName(tlDay(date)) === date;
  return openTimeline(real ? date : null, real && week);
}
// Another day or week, on the page that's there: Back still goes to where you came from.
function goTimeline(date, week) {
  const page = cur();
  if (!page || page.kind !== "timeline" || !date) return;
  const today = page.data && page.data.today;
  if (today && date > today) date = today;
  if (week) date = tlMonday(date);
  if (date === page.date && week === page.week) return;
  Object.assign(page, { date, week, all: {}, error: null });
  S.replaceNext = true;
  navigated(page, tlRoute(date, week));
  drawTimeline(page);
  return loadTimeline(page);
}

async function loadTimeline(page) {
  const n = ++page.asked, still = () => page.asked === n && cur() === page;
  const days = page.date ? loadTimelineDays(page, page.date) : null;
  try {
    const d = await api(`/api/timeline?${new URLSearchParams({ ...(page.date ? { date: page.date } : {}), ...(page.week ? { week: "1" } : {}) })}`);
    if (page.asked !== n) return;
    page.data = d;
    page.error = null;
    if (d.available) page.date = d.date;
  } catch (e) { if (page.asked === n) page.error = e.message; }
  if (!still()) return;
  drawTimeline(page);
  if (!page.data || !page.data.available || page.error) return;
  await (days || loadTimelineDays(page, page.date));
  if (still()) loadTimelinePictures(page, still);
}
// The four weeks along the top. The ones there stay while another of their days is picked.
async function loadTimelineDays(page, date, again = false) {
  const has = page.days && date >= page.days.weeks[0].from && date <= tlStep(page.days.weeks[3].from, 6);
  if (has && !again) return;
  try {
    const d = await api(`/api/listening?of=${date}`);
    if (!d.available || cur() !== page) return;
    page.days = d;
    drawTimeline(page);
  } catch { /* the page does without */ }
}
// Photos: of the genres, and of the people Deep Roon had none for. Each shows as it comes.
async function loadTimelinePictures(page, still) {
  const d = page.data, shown = (id) => (page.all[id] ? d[id] : d[id].slice(0, TIMELINE.first)).map((x) => x.name);
  const genres = shown("genres").filter((n) => !genreImgs.has(n.toLowerCase()));
  const names = [...new Set(["artists", "composers"].flatMap((id) => shown(id).filter((n, i) => !d[id][i].image_src)))].filter((n) => !Timeline.photos.has(n.toLowerCase()));
  const each = async (list, size, ask) => {
    for (let i = 0; i < list.length && still(); i += size) {
      try { if (await ask(list.slice(i, i + size)) === false) return; } catch { return; }
      if (still()) drawTimeline(page);
    }
  };
  await Promise.all([
    each(genres, 4, async (some) => {
      const r = await api("/api/genre-images", { names: some });
      if (!r.available) return false;
      for (const [name, v] of Object.entries(r.images || {})) genreImgs.set(name.toLowerCase(), v);
    }),
    each(names, TIMELINE.photosAtOnce, async (some) => {
      const r = await api(`/api/deep/artist-photos?${new URLSearchParams(some.map((n) => ["name", n]))}`);
      for (const a of r.artists || []) Timeline.photos.set(a.name.toLowerCase(), a.image_src || "");
    }),
  ]);
}
// Something was played: a page with today on it follows
function timelinePlayed(page) {
  const today = page.data && page.data.today;
  if (!today || (page.week ? tlStep(page.date, 6) : page.date) < tlStep(today, -1)) return;
  return Promise.all([loadTimeline(page), loadTimelineDays(page, page.date, true)]);
}

/* ---------- drawing it ---------- */

function renderTimeline(page) {
  view.innerHTML = `<div class="page wide timeline"><div class="title-row" id="tlHead"></div><div id="tlDays"></div><div id="tlLists"></div></div>`;
  drawTimeline(page);
  const on = $("#tlDays .on"), strip = $("#tlDays .tl-days"); // on a phone the days scroll
  if (on && strip) strip.scrollLeft = on.offsetLeft - strip.clientWidth / 2;
}
function drawTimeline(page) {
  if (cur() !== page || !$("#tlHead")) return;
  setTitle(tlTitle(page));
  patchInPlace($("#tlHead"), timelineHeadHTML(page));
  const strip = $("#tlDays .tl-days"), along = strip && strip.scrollLeft;
  if (patchInPlace($("#tlDays"), timelineDaysHTML(page)) !== false && $("#tlDays .on")) {
    const now = $("#tlDays .tl-days"), on = $("#tlDays .on");
    now.scrollLeft = along || 0;
    if (on.offsetLeft < now.scrollLeft || on.offsetLeft + on.offsetWidth > now.scrollLeft + now.clientWidth) now.scrollLeft = on.offsetLeft - now.clientWidth / 2;
  }
  patchInPlace($("#tlLists"), timelineListsHTML(page));
}

const tlOwn = (page) => page.data && page.data.available && page.data.date === page.date && !!page.data.week === !!page.week; // (not the last one's, while this one is read)
function timelineHeadHTML(page) {
  const d = page.data, own = tlOwn(page), step = page.week ? 7 : 1, what = page.week ? "week" : "day";
  const today = (d && d.today) || tlName(new Date()), last = !page.date || tlStep(page.date, step) > today;
  const of = own && d.tracks ? `<span class="tl-total"><b>${d.about ? "About " : ""}${listenTime(d.seconds)}</b> · ${d.tracks} track${d.tracks === 1 ? "" : "s"}</span>` : "";
  return `<h1 class="page-title">${esc(tlTitle(page))}</h1>
    <span class="tl-steps"><button data-action="tl-step" data-by="${-step}" aria-label="The ${what} before" title="The ${what} before"${page.date ? "" : " disabled"}>${icon("back")}</button><button data-action="tl-step" data-by="${step}" aria-label="The next ${what}" title="The next ${what}"${last ? " disabled" : ""}>${icon("chevron")}</button></span>
    ${of}<span class="tl-tools"><span class="seg" role="group" aria-label="Show a day or a week">${[["day", "Day"], ["week", "Week"]].map(([id, name]) =>
      `<button data-action="tl-span" data-span="${id}" aria-pressed="${(id === "week") === page.week}">${name}</button>`).join("")}</span>
    <label class="chip tl-pick"><span>Pick a date</span><input type="date" id="tlDate" aria-label="Pick a date" max="${today}" value="${page.date || ""}"></label></span>`;
}
function timelineDaysHTML(page) {
  const d = page.days;
  if (!d) return `<div class="tl-days" aria-hidden="true"></div>`;
  const longest = Math.max(1, ...d.weeks.flatMap((w) => w.days)), about = d.about ? "About " : "";
  return `<div class="tl-days" role="group" aria-label="Days">${d.weeks.flatMap((w) => w.days.map((s, i) => {
    const name = tlStep(w.from, i), on = page.week ? w.from === page.date : name === page.date;
    const label = `<b>${tlDay(name).getDate()}</b><small>${esc(tlSaid(name, { weekday: "narrow" }))}</small>`, cls = `tl-day${i ? "" : " mon"}${on ? " on" : ""}`;
    if (s == null) return `<span class="${cls} ahead"><span class="tl-col"></span>${label}</span>`;
    const tip = `${tlSaid(name, { weekday: "short", day: "numeric", month: "short" })}: ${s ? about + listenTime(s) : "nothing"}`;
    return `<button class="${cls}" data-action="tl-day" data-date="${name}" data-tip="${esc(tip)}" aria-label="${esc(tip)}" aria-pressed="${on}"><span class="tl-col"><i${s ? ` style="--f:${(s / longest).toFixed(4)}"` : ""}></i></span>${label}</button>`;
  })).join("")}</div>`;
}

function timelineListsHTML(page) {
  const d = page.data, say = (title, text, button = "") => `<div class="empty"><div><h2>${title}</h2><p>${esc(text)}</p>${button}</div></div>`;
  if (page.error) return say("Couldn’t load that", page.error, `<button class="chip" data-action="tl-retry">Try again</button>`);
  if (!d) return `<div class="spinner"></div>`;
  if (!d.available) return say("The Timeline isn’t available", "It needs Deep Roon, which isn’t running.", `<button class="chip" data-action="tl-retry">Try again</button>`);
  const own = tlOwn(page);
  if (own && !d.tracks) return say(page.date === d.today ? "Nothing played yet today" : "Nothing played", page.week ? "Roon has no music in its history for this week." : "Roon has no music in its history for this day.");
  if (!d.tracks) return `<div class="spinner"></div>`;
  return `<div class="tl-lists${own ? "" : " old"}">
    <div class="panel-tabs tl-tabs">${TIMELINE.lists.map((l) => `<button class="ptab${l.id === Timeline.tab ? " on" : ""}" data-action="tl-tab" data-list="${l.id}" aria-pressed="${l.id === Timeline.tab}">${l.name}</button>`).join("")}</div>
    <div class="tl-cols">${TIMELINE.lists.map((l) => timelineListHTML(page, l)).join("")}</div></div>`;
}
function timelineListHTML(page, l) {
  const rows = page.data[l.id], longest = Math.max(1, ...rows.map((r) => r.seconds)), shown = page.all[l.id] ? rows : rows.slice(0, TIMELINE.first);
  const row = l.id === "genres" ? timelineGenreHTML : timelineRowHTML;
  const none = !page.data.details && (l.id === "genres" || l.id === "composers") ? "Deep Roon doesn’t give these. Restarting Roon Web’s connector may help, if it was just updated." : l.none;
  return `<section class="tl-list tl-${l.id}${l.id === Timeline.tab ? " on" : ""}" aria-label="${l.name}">
    <h2>${l.name}${rows.length ? `<small>${rows.length}</small>` : ""}</h2>
    ${rows.length ? `<div class="tl-rows${l.id === "genres" ? " gfy-grid" : ""}">${shown.map((r, i) => row(r, l.id, i, r.seconds / longest)).join("")}</div>` : `<p class="tl-none">${esc(none)}</p>`}
    ${shown.length < rows.length ? `<button class="chip tl-all" data-action="tl-all" data-list="${l.id}">Show all ${rows.length}</button>` : ""}</section>`;
}
const tlPlay = (name, at) => `<button class="tl-play" data-action="tl-play" ${at} aria-label="${esc(`Play ${name}`)}" title="${esc(`Play ${name}`)}">${icon("play")}</button>`;
function timelineGenreHTML(r, id, i, f) {
  const at = `data-list="${id}" data-n="${i}"`, img = genreImgs.get(r.name.toLowerCase());
  return `<div class="tile tl-genre">${img ? `<img loading="lazy" decoding="async" src="${esc(thumb(img.image_src, 640))}" alt="">` : ""}
    <button class="tl-name" data-action="tl-open" ${at}>${esc(r.name)}</button><span class="tl-time">${listenTime(r.seconds)}</span>${tlPlay(r.name, at)}<i style="--f:${f.toFixed(4)}"></i></div>`;
}
function timelineRowHTML(r, id, i, f) {
  const at = `data-list="${id}" data-n="${i}"`, album = id === "albums", name = clean(album ? r.title : r.name), by = clean(r.artist || "");
  const src = r.image_src || (album ? "" : Timeline.photos.get(r.name.toLowerCase()));
  return `<div class="tl-row"><span class="tl-pic"><button data-action="tl-open" ${at} tabindex="-1" aria-hidden="true">${artImg(thumb(src, 160), { round: !album, name })}</button>${tlPlay(name, at)}</span>
    <span class="tl-what"><button class="tl-name" data-action="tl-open" ${at} title="${esc(name)}">${esc(name)}</button>${by ? `<span class="tl-by">${artistLinks(by)}</span>` : ""}</span>
    <span class="tl-time">${listenTime(r.seconds)}</span><span class="tl-bar"><i style="--f:${f.toFixed(4)}"></i></span></div>`;
}

/* ---------- what its buttons do ---------- */

const timelineRow = (a) => { const page = cur(); return page && page.kind === "timeline" && page.data && page.data[a.dataset.list] ? page.data[a.dataset.list][Number(a.dataset.n)] : null; };
function playTimelineRow(r, list) {
  if (list === "genres") return playGenreByName(r.name);
  if (list === "albums" && r.key) return playFavourites({ kind: "album", key: r.key, mode: "now" }, `Playing ${clean(r.title)}`);
  if (list === "albums") return playAlbumByName(r.title, r.artist, "Play Now");
  return playPersonByName(list, r.name);
}
Object.assign(ACTIONS, {
  "tl-step": (a) => { const page = cur(); return goTimeline(tlStep(page.date, Number(a.dataset.by)), page.week); },
  // A day's week, or the week's last day with music
  "tl-span": (a) => {
    const page = cur(), week = a.dataset.span === "week";
    if (!page.date || week === page.week) return;
    if (week) return goTimeline(page.date, true);
    const w = page.days && page.days.weeks.find((x) => x.from === page.date), n = w ? w.days.findLastIndex((s) => s > 0) : -1;
    return goTimeline(tlStep(page.date, Math.max(0, n)), false);
  },
  "tl-day": (a) => goTimeline(a.dataset.date, cur().week),
  "tl-tab": (a) => { Timeline.tab = a.dataset.list; drawTimeline(cur()); },
  "tl-all": (a) => { const page = cur(); page.all[a.dataset.list] = true; drawTimeline(page); loadTimelinePictures(page, () => cur() === page); },
  "tl-retry": () => { const page = cur(); page.error = null; page.data = null; drawTimeline(page); return loadTimeline(page); },
  "tl-play": (a) => { const r = timelineRow(a); if (r) return playTimelineRow(r, a.dataset.list); },
  "tl-open": (a) => {
    const r = timelineRow(a);
    if (!r) return;
    if (a.dataset.list === "genres") return openGenreByName(r.name);
    if (a.dataset.list === "albums") return openAlbumByName(r.title, r.artist);
    return a.dataset.list === "composers" ? openComposerByName(r.name) : openArtistByName(r.name);
  },
  // From Home's Recent listening
  "listening-open": (a) => openTimeline(a.dataset.date, a.dataset.week === "1"),
});
view.addEventListener("change", (e) => { if (e.target.id === "tlDate" && /^\d{4}-/.test(e.target.value)) goTimeline(e.target.value, cur().week); });
// The whole button opens the calendar, not only the field's own small one
view.addEventListener("click", (e) => { if (e.target.id === "tlDate" && e.target.showPicker) try { e.target.showPicker(); } catch { /* the browser opens it itself */ } });
