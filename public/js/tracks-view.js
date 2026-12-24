"use strict";
// Roon Web: the Tracks page's list (library.js draws the page around it). Plain script sharing one global
// scope with the others; index.html loads it after library.js.
//
// - Album groups: sorted by album, the tracks of each album come under its cover, shown once and large,
//   beside them. Sorted by artist too, when Roon keeps each album's tracks together there.
// - Headings where a letter starts (by name), a year (by year), a time (by last played) or a count of plays
//   (by plays). They stay at the top while their tracks pass under them.
// - In each row, beyond the columns: a bar for how often it's been played, a badge for a high-resolution
//   file, and a mark on the track playing now. Also used by an artist's tracks and a playlist's.
// - Play and Shuffle for the whole list, as sorted and filtered (features/library.js /api/favourites/play-list).
// - Shelves above the table. (The other way to show the page, the listening mosaic, is listening-mosaic.js.)

/* ---------- album groups ---------- */

// Which album a track is on, and whose album it is (two albums can share a name)
const trackGroupKey = (t) => `${clean(t.album || "")}\u0001${clean(t.album_artist || t.artist || "")}`.toLowerCase();
const GROUP_RUN = 2; // by artist: tracks of one album together, on average, at least this many in a row
// Grouped or not is decided once for a sort and filter, on the rows the list starts with, so rows
// coming in later always go the same way as the ones already there.
function isGrouped(page) {
  const sort = page.sort, items = page.items;
  if (page.favKind !== "tracks" || !sort || !items || !items.length || !["album", "artist"].includes(sort.by)) return false;
  if (sort.by === "album") return true;
  const sig = `${sort.by}:${sort.asc}:${page.q}:${JSON.stringify(page.only || {})}`;
  if (!page.grouping || page.grouping.sig !== sig) {
    let runs = 1;
    for (let i = 1; i < items.length; i++) if (trackGroupKey(items[i]) !== trackGroupKey(items[i - 1])) runs++;
    page.grouping = { sig, on: items.length / runs >= GROUP_RUN };
  }
  return page.grouping.on;
}
function trackGroupHTML(page, from, to) {
  const t = page.items[from], whose = t.album_artist || t.artist || "", src = t.image_src ? thumb(t.image_src, 300) : "";
  const cover = clean(t.album || "")
    ? `<button class="fg-art" ${albumAttrs(t.album, whose)} aria-label="Go to ${esc(clean(t.album))}" tabindex="-1">${src ? `<img loading="lazy" decoding="async" src="${esc(src)}" alt="">` : ""}</button>`
    : `<span class="fg-art"></span>`;
  return `<div class="fgroup" data-gkey="${esc(trackGroupKey(t))}">${cover}
    <div class="fg-head"><span class="fg-album">${albumLink(t.album, whose) || "No album"}</span><span class="fg-sub">${artistLinks(whose)}${t.year ? `<span class="sep"> · </span>${esc(t.year)}` : ""}</span></div>
    <div class="fg-rows">${page.items.slice(from, to).map((x, k) => favTrackRowHTML(x, from + k, true)).join("")}</div>
  </div>`;
}
// The groups for rows from…, each run of one album's tracks a group
function trackGroupsHTML(page, from) {
  let html = "";
  for (let i = from; i < page.items.length;) {
    const key = trackGroupKey(page.items[i]);
    let j = i + 1;
    while (j < page.items.length && trackGroupKey(page.items[j]) === key) j++;
    html += trackGroupHTML(page, i, j);
    i = j;
  }
  return html;
}

/* ---------- headings ---------- */

const PLAY_BANDS = [[100, "Played 100 times or more"], [50, "Played 50 to 99 times"], [20, "Played 20 to 49 times"], [10, "Played 10 to 19 times"], [5, "Played 5 to 9 times"], [2, "Played 2 to 4 times"], [1, "Played once"]];
const playsBand = (n) => (n > 0 ? PLAY_BANDS.find(([least]) => n >= least)[1] : "Never played");
// When it was last played, roughly: today, yesterday, this week, then by month for a year, then by year
function playedWhen(ms, now = new Date()) {
  if (!ms) return "Never played";
  const day = 864e5, today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), d = new Date(ms);
  if (ms >= today) return "Today";
  if (ms >= today - day) return "Yesterday";
  if (ms >= today - 6 * day) return "This week";
  const months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
  if (months < 12) return d.toLocaleDateString(undefined, { month: "long", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
  return String(d.getFullYear());
}
const TRACK_SECTION = {
  released: (t) => (t.year ? String(t.year) : "No year"),
  last_played: (t) => (t.plays == null ? null : playedWhen(t.last_played)), // (not counted yet: no heading)
  most_played: (t) => (t.plays == null ? null : playsBand(t.plays)),
};
// For each row, the heading that starts there (or null): where its letter, year, time or plays differ
// from the rows before it. By name, which letter a title is under is worked out from the titles
// around it (sort-letters.js), as the A–Z button does; each letter once.
function trackHeadings(page) {
  const items = page.items || [], by = page.sort && page.sort.by, out = items.map(() => null);
  if (!items.length || isGrouped(page)) return out;
  let keys;
  if (by === "title") {
    const ranks = SortLetters.ranks(items.map((t) => SortLetters.plain(clean(t.title))), page.sort.asc);
    keys = ranks.map((r) => (r === null ? null : SortLetters.LETTERS[r] || "…"));
  } else if (TRACK_SECTION[by]) keys = items.map(TRACK_SECTION[by]);
  else return out;
  const used = new Set();
  let now = null;
  keys.forEach((k, i) => {
    if (k === null || k === now || used.has(k)) return;
    out[i] = k;
    used.add(k);
    now = k;
  });
  return out;
}
const trackHeadingHTML = (label) => `<div class="fsec" role="heading" aria-level="2">${esc(label)}</div>`;

/* ---------- the list ---------- */

// The rows from `from` on, as the list draws them: in album groups, or with headings
function trackRowsHTML(page, from = 0) {
  if (isGrouped(page)) return trackGroupsHTML(page, from);
  const heads = trackHeadings(page);
  return page.items.slice(from).map((t, k) => (heads[from + k] ? trackHeadingHTML(heads[from + k]) : "") + favTrackRowHTML(t, from + k)).join("");
}
// The table's head. In album groups the Album column is the covers', and its sort button heads it.
function trackHeadHTML(page, az, sortHead) {
  const rest = `<span class="f-x f-year">${sortHead("released")}</span><span class="f-x f-plays">${sortHead("most_played")}</span><span class="f-x f-last">${sortHead("last_played")}</span><span class="f-x f-format">Format</span><span class="f-x f-size">Size</span><span class="f-len-head">Length</span><span></span>`;
  return isGrouped(page)
    ? `<div class="fhead"><span class="fh-covers">${az}${sortHead("album")}</span>${sortHead("title")}${sortHead("artist")}${rest}</div>`
    : `<div class="fhead">${az || "<span></span>"}${sortHead("title")}${sortHead("artist")}${sortHead("album")}${rest}</div>`;
}
const tracksTableHTML = (page, head, earlier) => `<div class="ftable sized${isGrouped(page) ? " grouped" : ""}">${head}${earlier}${trackRowsHTML(page)}</div>`;
// More rows at the end: the rest of the last album's tracks go into its group, the others as drawn.
function appendTracks(page, from, box) {
  if (isGrouped(page)) {
    const last = box.lastElementChild, key = trackGroupKey(page.items[from]);
    let i = from;
    if (last && last.matches(".fgroup") && last.dataset.gkey === key) {
      while (i < page.items.length && trackGroupKey(page.items[i]) === key) i++;
      last.querySelector(".fg-rows").insertAdjacentHTML("beforeend", page.items.slice(from, i).map((x, k) => favTrackRowHTML(x, from + k, true)).join(""));
    }
    box.insertAdjacentHTML("beforeend", trackGroupsHTML(page, i));
  } else box.insertAdjacentHTML("beforeend", trackRowsHTML(page, from));
  fitTrackHead(box);
  markPlayingTracks();
}
// The headings stay just under the table's head, as high as it is (it wraps on a phone)
function fitTrackHead(box = view.querySelector(".ftable")) {
  const head = box && box.querySelector(".fhead");
  if (head && head.offsetHeight) box.style.setProperty("--fhead-h", `${head.offsetHeight}px`);
}

/* ---------- what a row shows beyond its columns ---------- */

// A high-resolution file: its bits and kHz ("24/96"), or DSD. CD quality and lossy files get none.
function hiResBadge(format) {
  const f = String(format || "");
  if (/\bDS[DF]|\bDFF\b/i.test(f)) { // "DSD64", or from its rate: 2.8MHz is 64 times 44.1kHz
    const n = /DSD\s?(\d{2,4})\b/i.exec(f), mhz = /([\d.]+)\s*MHz/i.exec(f);
    return n ? `DSD${n[1]}` : mhz ? `DSD${2 ** Math.round(Math.log2((Number(mhz[1]) * 1000) / 44.1))}` : "DSD";
  }
  const khz = /([\d.]+)\s*kHz/i.exec(f), bits = /(\d+)\s*-?\s*bits?\b/i.exec(f);
  const k = khz ? Number(khz[1]) : 0, b = bits ? Number(bits[1]) : 0;
  if (!(k > 48 || b > 16)) return "";
  return b && k ? `${b}/${Number.isInteger(k) ? k : k.toFixed(1)}` : b ? `${b}-bit` : `${k}kHz`;
}
const hiResBadgeHTML = (format) => { const b = hiResBadge(format); return b ? `<span class="fbadge" title="High resolution: ${esc(format)}">${esc(b)}</span>` : ""; };
// How often, as a bar under the number: on a scale that tops out at PLAYS_FULL, so it means the same in
// every row however many have loaded, and the difference between 1 and 10 plays still shows.
const PLAYS_FULL = 200;
const playsBarHTML = (n) => (n > 0 ? `<span class="pbar" style="--p:${Math.min(1, Math.log10(n + 1) / Math.log10(PLAYS_FULL + 1)).toFixed(3)}" aria-hidden="true"></span>` : "");
// The track playing in this zone: its row's name in the accent colour, with moving bars before it.
// The name and the album say which one (a title alone is on many albums).
function playingTrack() {
  const z = zone(), np = z && z.now_playing && z.now_playing.three_line;
  return np ? { title: clean(np.line1 || ""), artist: clean(np.line2 || ""), album: clean(np.line3 || "") } : null;
}
const isPlayingTrack = (t, np = playingTrack()) => !!(np && np.title && clean(t.title || "") === np.title && (!np.album || !t.album || clean(t.album) === np.album));
function markPlayingTracks() {
  const np = playingTrack();
  markMosaicPlaying(); // listening-mosaic.js
  view.querySelectorAll(".frow").forEach((r) => {
    const name = r.querySelector(".f-name"), album = r.querySelector(".f-album");
    r.classList.toggle("playing", !!(np && name && isPlayingTrack({ title: name.textContent, album: album ? album.textContent : "" }, np)));
  });
}

/* ---------- plays not counted yet ----------
   After it starts, the connector reads Roon's whole play history before it knows any plays; Roon sorts by
   them all the same. Until then the page says so (page.uncounted), and the columns fill in once it's done. */

const uncountedText = (page) => (!page.uncounted ? "" : page.uncounted.error ? ` · couldn’t count your plays: ${page.uncounted.error}` : " · counting your plays…");
function waitForPlays(page) {
  if (!page.uncounted || page.recount) return;
  page.recount = setTimeout(async () => {
    const gen = page.gen || 0;
    try {
      if (cur() === page && page.items && !page.loading && !page.kept) await countRows(page);
    } catch { /* asked again */ }
    page.recount = null;
    if (cur() !== page) return; // (drawn when they're back, and waited for again)
    if (page.uncounted || gen !== (page.gen || 0)) return waitForPlays(page);
    keepScroll(() => renderFavourites(page));
  }, SHELF.recount);
}
// Read the rows shown again, for their plays
async function countRows(page) {
  const gen = page.gen || 0, now = new Map();
  for (let at = 0; at < page.items.length;) {
    const r = await api(`/api/favourites?${listQuery(page, { offset: page.start + at, ahead: "0" })}`);
    if (gen !== (page.gen || 0) || cur() !== page) return;
    if (r.counted === false) {
      page.uncounted = { error: r.counting === false ? r.count_error : null };
      return sayListed(page);
    }
    if (!r.rows.length) break;
    for (const x of r.rows) now.set(x.key, x);
    at += r.rows.length;
  }
  for (const t of page.items) { const x = now.get(t.key); if (x) Object.assign(t, { plays: x.plays, last_played: x.last_played, year: x.year }); }
  page.uncounted = null;
  if (!page.only && !page.q && !page.start) keepList("tracks", String(listQuery(page)), page.total, page.items.slice(0, 100));
}

/* ---------- Play and Shuffle ---------- */

const tracksPlayHTML = () => `<span class="tracks-play"><button class="on" data-action="tracks-play">${icon("play")}<span>Play</span></button><button data-action="tracks-shuffle">${icon("shuffle")}<span>Shuffle</span></button></span>`;
// The whole list as it's sorted and filtered (not only what has loaded): its first tracks in order,
// or a shuffle drawn from all of it. The connector says how many.
function playTrackList(shuffle) {
  const page = cur();
  if (!page || page.favKind !== "tracks" || !page.total) return toast("No tracks to play");
  return playVia(`/api/favourites/play-list?${listQuery(page)}`, { shuffle }, (r) =>
    toast(`${shuffle ? "Shuffling" : "Playing"} ${fmtNum(r.count)} track${r.count === 1 ? "" : "s"}`, r.undo));
}
ACTIONS["tracks-play"] = () => playTrackList(false);
ACTIONS["tracks-shuffle"] = () => playTrackList(true);

/* ---------- shelves above the table ----------
   Three short rows of covers at the top of the list: the tracks played most, ones played a lot but not
   for a while, and some never played (a new pick each day). They come from the list's own sorts, with
   its filters (favourites, an artist's tracks), so they need nothing more of the connector. Not shown
   while the filter box is in use, nor opened at a letter (A–Z). */

const SHELF = { size: 16, least: 4, lately: 90 * 864e5, top: 200, recount: 15000 } // recount: how soon to ask again while the connector is still counting plays (after it starts);
// The list's sort and filters, apart from its own sort and place in it
const shelvesSig = (page) => { const q = listQuery(page); q.delete("sort"); q.delete("asc"); return String(q); };
// Rows of the list in another sort: { rows, total }. ahead: nobody scrolls on through these, so the connector needn't read the next ones
const tracksSorted = (page, sort, asc, offset = 0) => api(`/api/favourites?${listQuery(page, { sort, asc: asc ? "1" : "0", offset, ahead: "0" })}`);
// The SHELF.top tracks played most (also the listening mosaic's), kept on the page for its filters
async function mostPlayed(page) {
  const sig = shelvesSig(page);
  if (!page.most || page.most.sig !== sig) {
    const most = page.most = { sig, all: [] }; // all: also those without a count yet
    most.read = Promise.all([0, 100].map((at) => tracksSorted(page, "most_played", false, at).catch(() => ({ rows: [] }))))
      .then((parts) => (most.all = parts.flatMap((p) => p.rows || [])).filter((t) => t.plays > 0).sort((a, b) => b.plays - a.plays));
  }
  return page.most.read;
}
const dayNumber = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
function pickShuffled(rows, n, seed) {
  const random = seededRandom(seed), a = rows.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
const TRACK_SHELVES = [
  { id: "most", title: "Your most played" },
  { id: "lately", title: "Not played lately", note: "Played often, but not in the last three months" },
  { id: "never", title: "Never played", note: "A new pick each day" },
];
// The shelves, or while the plays aren't counted yet, whether they will be: { counting, rows: the tracks read }
async function readShelves(page) {
  const reading = mostPlayed(page), read = page.most;
  const [most, least] = await Promise.all([reading, tracksSorted(page, "most_played", true).catch(() => ({ rows: [] }))]);
  if (least.counted === false) return { counting: least.counting !== false, rows: [...read.all, ...(least.rows || [])] };
  const old = Date.now() - SHELF.lately;
  const rows = {
    most: most.slice(0, SHELF.size),
    lately: most.slice(SHELF.size).filter((t) => t.last_played && t.last_played < old).slice(0, SHELF.size), // (not those on the shelf above)
    never: pickShuffled((least.rows || []).filter((t) => !t.plays), SHELF.size, dayNumber()),
  };
  return TRACK_SHELVES.map((s) => ({ ...s, rows: rows[s.id] })).filter((s) => s.rows.length >= SHELF.least);
}
const showsShelves = (page) => page.favKind === "tracks" && !page.q && !page.start && !(page.items && !page.items.length);
const trackShelvesBoxHTML = (page) => (showsShelves(page) ? `<div class="tshelves" id="tShelves" aria-label="Your listening"></div>` : "");
// Each shelf folds away to its heading (the arrow beside its name); this browser remembers which.
const shelfOpen = (id) => lsGet(`roonweb.tshelf.${id}`) !== "closed";
// empty: their places only
function trackShelvesHTML(shelves, empty = false) {
  return shelves.map((s) => {
    const open = shelfOpen(s.id);
    return `<section class="shelf tshelf${open ? "" : " closed"}" data-shelf="${s.id}">
    <div class="shelf-head">
      <h2><button class="fold-btn" data-action="tshelf-fold" data-shelf="${s.id}" aria-expanded="${open}" aria-controls="tshelf-${s.id}">${icon("down")}<span class="tshelf-label"><span class="tshelf-title">${esc(s.title)}</span>${s.note ? `<span class="tshelf-note">${esc(s.note)}</span>` : ""}</span></button></h2>
      <span class="shelf-nav">
        <button class="snav" data-action="shelf-scroll" data-target="tshelf-${s.id}" data-dir="-1" aria-label="Scroll left">${icon("back")}</button>
        <button class="snav" data-action="shelf-scroll" data-target="tshelf-${s.id}" data-dir="1" aria-label="Scroll right">${icon("chevron")}</button>
        <button class="more-btn" data-action="tshelf-play" data-shelf="${s.id}">${icon("play")} Play</button>
      </span>
    </div>
    <div class="strip tstrip" id="tshelf-${s.id}"${open ? "" : " hidden"}>${s.rows.map((t, i) => stripCard({
      src: thumb(t.image_src, 256), title: empty ? t.title : clean(t.title), links: empty ? esc(t.artist) : artistLinks(t.artist || ""),
      kicker: s.id === "never" ? null : `${fmtNum(t.plays)} play${t.plays === 1 ? "" : "s"}`,
      attrs: `data-action="tshelf-open" data-shelf="${s.id}" data-i="${i}"`,
      play: `data-action="tshelf-quick" data-shelf="${s.id}" data-i="${i}"`,
    })).join("")}</div>
  </section>`;
  }).join("");
}
// The shelves' places, as high as they'll be, for the whole list until it's known what goes on them
const emptyShelvesHTML = () => trackShelvesHTML(TRACK_SHELVES.map((s) => ({ ...s, rows: Array(SHELF.size).fill({ title: "\u2007", artist: "\u2007", plays: 0 }) })), true);
// Fill the shelves' box, so that the table under it needn't move: with what was on them last time for these
// filters (kept-lists.js) or their empty places, and then with what's read, after the table's own rows. What's
// in view stays still when they're of another height.
async function fillTrackShelves(page) {
  const box = () => (cur() === page ? view.querySelector("#tShelves") : null);
  if (!box()) return;
  const sig = shelvesSig(page), draw = (html, waiting) => {
    const el = box(), was = el.offsetHeight, scrolled = view.scrollTop > 0;
    el.classList.toggle("waiting", waiting);
    el.inert = waiting;
    if (patch(el, html) && scrolled) view.scrollTop += el.offsetHeight - was;
  };
  if (!page.shelves || page.shelves.sig !== sig) {
    const had = keptList("tshelves", sig);
    page.shelves = { sig, list: had && had.rows, kept: !!had, read: null };
  }
  const sh = page.shelves;
  if (sh.list) draw(trackShelvesHTML(sh.list), false);
  else if (page.all && !page.only && !sh.never) draw(emptyShelvesHTML(), true);
  if (page.kept) return; // the rows first: loadFavourites comes back here
  sh.read = sh.read || readShelves(page).catch(() => []);
  const shelves = await sh.read;
  if (page.shelves !== sh) return;
  if (!Array.isArray(shelves)) { // not counted yet: ask again
    sh.read = page.most = null;
    if (sh.kept) giveKeys(sh.list, shelves.rows);
    sh.keyed = true;
    sh.never = !shelves.counting; // they can't be, for now
    if (sh.never && !sh.list && box()) draw("", false);
    setTimeout(() => { if (page.shelves === sh && !sh.read) fillTrackShelves(page); }, SHELF.recount);
    return;
  }
  sh.list = shelves;
  sh.kept = false;
  if (!page.only) keepList("tshelves", sig, shelves.length, shelves.map((s) => ({ ...s, rows: withoutKeys(s.rows) })));
  if (box()) draw(trackShelvesHTML(shelves), false);
}
// Shelves as they were last time, while the plays aren't counted yet: their tracks can be played all the
// same, those that are among the ones read
function giveKeys(shelves, rows) {
  const name = (t) => JSON.stringify([t.title, t.artist, t.album]), keys = new Map(rows.map((t) => [name(t), t.key]));
  for (const s of shelves) for (const t of s.rows) t.key = keys.get(name(t));
}
const shelfRows = (page, id) => { const s = page && page.shelves && (page.shelves.list || []).find((x) => x.id === id); return s ? s.rows : []; };
const shelfOf = (a) => shelfRows(cur(), a.dataset.shelf);
// Do something with a shelf's tracks (fn(rows, i)), once their keys are there. t: the one it's about
async function withShelf(page, id, t, fn) {
  const sh = page.shelves;
  if (sh.kept && !sh.keyed) { // as it was last time: until it's been read
    setBusy(true);
    try {
      await page.kept;
      await sh.read;
    } finally { setBusy(false); }
    if (cur() !== page) return;
  }
  const rows = shelfRows(page, id).filter((x) => x.key !== undefined), i = t ? rows.findIndex(alikeRow(t)) : 0;
  if (i >= 0 && rows.length) return fn(rows, i);
  if (t && t.key !== undefined) return fn([t], 0); // (another shelf by now)
  if (t) goneFromList(t);
}
ACTIONS["tshelf-fold"] = (a) => {
  const id = a.dataset.shelf, open = !shelfOpen(id), section = a.closest(".tshelf");
  lsSet(`roonweb.tshelf.${id}`, open ? "open" : "closed");
  a.setAttribute("aria-expanded", String(open));
  section.classList.toggle("closed", !open);
  section.querySelector(".tstrip").hidden = !open;
};
// Its album's page, and that of each artist it credits
const goToEntries = (t) => [
  ...(clean(t.album || "") ? [{ title: "Go to Album", sub: clean(t.album), icon: "album", run: () => openAlbumByName(clean(t.album), albumBy(t.album_artist || t.artist || "")) }] : []),
  ...splitArtists(t.artist || "").filter((name) => !isVarious(name)).map((name) => ({ title: "Go to Artist", sub: name, icon: "artist", run: () => openArtistByName(name) })),
];
ACTIONS["tshelf-open"] = (a) => {
  const page = cur(), id = a.dataset.shelf, items = shelfOf(a), i = Number(a.dataset.i), t = items[i];
  if (t) showFavTrackActions({ items }, i, a, SHELF.size, goToEntries(t), (go) => withShelf(page, id, t, go));
};
ACTIONS["tshelf-quick"] = (a) => {
  const t = shelfOf(a)[Number(a.dataset.i)];
  if (t) withShelf(cur(), a.dataset.shelf, t, (rows, i) => playTracks([rows[i].key], "now", `Playing ${clean(t.title)}`));
};
ACTIONS["tshelf-play"] = (a) => {
  const title = a.closest(".shelf").querySelector(".tshelf-title").textContent;
  withShelf(cur(), a.dataset.shelf, null, (rows) => playTracks(rows.map((t) => t.key), "now", `Playing ${title}: ${rows.length} tracks`));
};
