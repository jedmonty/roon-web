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
  last_played: (t) => playedWhen(t.last_played),
  most_played: (t) => playsBand(t.plays),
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
  return np ? { title: clean(np.line1 || ""), album: clean(np.line3 || "") } : null;
}
const isPlayingTrack = (t, np = playingTrack()) => !!(np && np.title && clean(t.title || "") === np.title && (!np.album || !t.album || clean(t.album) === np.album));
function markPlayingTracks() {
  const np = playingTrack();
  view.querySelectorAll(".lm-tile").forEach((x) => x.classList.toggle("playing", isPlayingTrack({ title: x.dataset.title, album: x.dataset.album }, np)));
  view.querySelectorAll(".frow").forEach((r) => {
    const name = r.querySelector(".f-name"), album = r.querySelector(".f-album");
    r.classList.toggle("playing", !!(np && name && isPlayingTrack({ title: name.textContent, album: album ? album.textContent : "" }, np)));
  });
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

const SHELF = { size: 16, least: 4, lately: 90 * 864e5, top: 200 };
// The list's sort and filters, apart from its own sort and place in it
const shelvesSig = (page) => { const q = listQuery(page); q.delete("sort"); q.delete("asc"); return String(q); };
// Rows of the list in another sort: { rows, total }
const tracksSorted = (page, sort, asc, offset = 0) => api(`/api/favourites?${listQuery(page, { sort, asc: asc ? "1" : "0", offset })}`);
// The SHELF.top tracks played most (also the listening mosaic's), kept on the page for its filters
async function mostPlayed(page) {
  const sig = shelvesSig(page);
  if (!page.most || page.most.sig !== sig) {
    const read = Promise.all([0, 100].map((at) => tracksSorted(page, "most_played", false, at).catch(() => ({ rows: [] }))))
      .then((parts) => parts.flatMap((p) => p.rows || []).filter((t) => t.plays > 0).sort((a, b) => b.plays - a.plays));
    page.most = { sig, read };
  }
  return page.most.read;
}
const dayNumber = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
function pickShuffled(rows, n, seed) {
  const random = seededRandom(seed), a = rows.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
async function readShelves(page) {
  const [most, least] = await Promise.all([mostPlayed(page), tracksSorted(page, "most_played", true).catch(() => ({ rows: [] }))]);
  const old = Date.now() - SHELF.lately;
  return [
    { id: "most", title: "Your most played", rows: most.slice(0, SHELF.size) },
    { id: "lately", title: "Not played lately", note: "Played often, but not in the last three months",
      rows: most.slice(SHELF.size).filter((t) => t.last_played && t.last_played < old).slice(0, SHELF.size) }, // (not those on the shelf above)
    { id: "never", title: "Never played", note: "A new pick each day",
      rows: pickShuffled((least.rows || []).filter((t) => !t.plays), SHELF.size, dayNumber()) },
  ].filter((s) => s.rows.length >= SHELF.least);
}
const showsShelves = (page) => page.favKind === "tracks" && !page.q && !page.start && !(page.items && !page.items.length);
const trackShelvesBoxHTML = (page) => (showsShelves(page) ? `<div class="tshelves" id="tShelves" aria-label="Your listening"></div>` : "");
// Each shelf folds away to its heading (the arrow beside its name); this browser remembers which.
const shelfOpen = (id) => lsGet(`roonweb.tshelf.${id}`) !== "closed";
function trackShelvesHTML(shelves) {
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
      src: thumb(t.image_src, 256), title: clean(t.title), sub: clean(t.artist || ""),
      kicker: s.id === "never" ? null : `${fmtNum(t.plays)} play${t.plays === 1 ? "" : "s"}`,
      attrs: `data-action="tshelf-open" data-shelf="${s.id}" data-i="${i}"`,
      play: `data-action="tshelf-quick" data-shelf="${s.id}" data-i="${i}"`,
    })).join("")}</div>
  </section>`;
  }).join("");
}
// Fill the shelves' box: straight away when they're known for these filters, else once they're read.
// What's in view stays still when they come in above it.
async function fillTrackShelves(page) {
  const box = () => (cur() === page ? view.querySelector("#tShelves") : null);
  if (!box()) return;
  const sig = shelvesSig(page);
  if (!page.shelves || page.shelves.sig !== sig) page.shelves = { sig, read: readShelves(page).catch(() => []) };
  const shelves = await page.shelves.read, el = box();
  if (!el || page.shelves.sig !== sig) return;
  page.shelves.list = shelves;
  const was = el.offsetHeight, scrolled = view.scrollTop > 0;
  el.innerHTML = trackShelvesHTML(shelves);
  if (scrolled) view.scrollTop += el.offsetHeight - was;
}
const shelfOf = (a) => { const page = cur(), s = page && page.shelves && (page.shelves.list || []).find((x) => x.id === a.dataset.shelf); return s ? s.rows : []; };
ACTIONS["tshelf-fold"] = (a) => {
  const id = a.dataset.shelf, open = !shelfOpen(id), section = a.closest(".tshelf");
  lsSet(`roonweb.tshelf.${id}`, open ? "open" : "closed");
  a.setAttribute("aria-expanded", String(open));
  section.classList.toggle("closed", !open);
  section.querySelector(".tstrip").hidden = !open;
};
ACTIONS["tshelf-open"] = (a) => showFavTrackActions({ items: shelfOf(a) }, Number(a.dataset.i), a, SHELF.size);
ACTIONS["tshelf-quick"] = (a) => { const t = shelfOf(a)[Number(a.dataset.i)]; if (t) playTracks([t.key], "now", `Playing ${clean(t.title)}`); };
ACTIONS["tshelf-play"] = (a) => {
  const rows = shelfOf(a), title = a.closest(".shelf").querySelector(".tshelf-title").textContent;
  if (rows.length) playTracks(rows.map((t) => t.key), "now", `Playing ${title}: ${rows.length} tracks`);
};

/* ---------- the listening mosaic ----------
   The other way to show Tracks (the button beside its title, or Settings): the tracks you've played most,
   SHELF.top of them, as a mosaic of light-coloured tiles with their names, larger the more you've played them. They keep the
   order of their plays, left to right and down, as near as the sizes allow (the grid fills its gaps
   with the smaller ones that come next). Each says its artist and plays too (a small one, when pointed
   at); click for its menu. With the list's filters: favourites only, or one artist's tracks. */

const Mosaic = { on: lsGet("roonweb.wall.tracks") === "on" };
const tracksMosaicOn = (page) => Mosaic.on && page && page.favKind === "tracks";
function setTracksMosaic(on) { Mosaic.on = on; lsSet("roonweb.wall.tracks", onOff(on)); }
function tracksMosaicToggleHTML() {
  const on = Mosaic.on, label = on ? "Listening mosaic; show the table again" : "Show your most played as a mosaic";
  return `<button class="fav-toggle wall-toggle${on ? " on" : ""}" data-action="tracks-mosaic" aria-pressed="${on}" aria-label="${label}" title="${label}">${icon("wall")}</button>`;
}
ACTIONS["tracks-mosaic"] = () => {
  const page = cur();
  if (!page || page.favKind !== "tracks") return;
  setTracksMosaic(!Mosaic.on);
  Library.frame = null; // the title row too, for its button
  render();
  view.scrollTop = 0;
  const btn = view.querySelector('[data-action="tracks-mosaic"]');
  if (btn) btn.focus({ preventScroll: true });
};
// How many squares a track's picture takes across (and down): the most played few the most
const mosaicSpan = (rank, n) => (rank < Math.max(1, Math.round(n * .012)) ? 3 : rank < Math.round(n * .12) ? 2 : 1);
const mosaicBoxHTML = `<div class="lmosaic-wrap"><div class="lmosaic" aria-label="Your most played tracks"><div class="spinner"></div></div></div>`;
// A tile's colour: light, of a hue picked at random but always the same for the same track (from its
// key), so the mosaic looks the same each time. Covers aren't used: the tracks of one album share one.
function mosaicColour(key) {
  let h = 2166136261;
  for (const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return `hsl(${h % 360} ${52 + ((h >>> 9) % 28)}% ${78 + ((h >>> 17) % 9)}%)`;
}
function mosaicTileHTML(t, i, n) {
  const span = mosaicSpan(i, n), name = clean(t.title), by = clean(t.artist || ""), plays = `${fmtNum(t.plays)} play${t.plays === 1 ? "" : "s"}`;
  return `<button class="lm-tile lm-s${span}${isPlayingTrack(t) ? " playing" : ""}" style="--c:${mosaicColour(t.key || name)}" data-action="lm-open" data-i="${i}" data-title="${esc(name)}" data-album="${esc(clean(t.album || ""))}" aria-label="${esc(name)}, ${esc(by)}, ${plays}" title="${esc(name)} · ${esc(by)} · ${plays}">
    <span class="lm-name">${esc(name)}</span>
    <span class="lm-meta"><span class="lm-by">${esc(by)}</span><span class="lm-plays">${plays}</span></span>
  </button>`;
}
async function drawTracksMosaic(page) {
  const box = () => (cur() === page ? view.querySelector(".lmosaic") : null);
  const sig = shelvesSig(page), rows = await mostPlayed(page).catch(() => []), el = box();
  if (!el || shelvesSig(page) !== sig) return;
  page.mosaic = rows;
  el.innerHTML = rows.length ? rows.map((t, i) => mosaicTileHTML(t, i, rows.length)).join("")
    : `<div class="empty"><p>Nothing played yet${page.only || !page.all ? " here" : ""}. Play some tracks and they’ll show up here, larger the more you play them.</p></div>`;
  el.classList.toggle("none", !rows.length);
  const sub = view.querySelector(".page-sub");
  if (sub && rows.length) sub.textContent = `Your ${fmtNum(rows.length)} most played ${rows.length === 1 ? "track" : "tracks"}${page.all ? "" : " among your favourites"}, larger the more you’ve played them`;
}
ACTIONS["lm-open"] = (a) => { const page = cur(); if (page && page.mosaic) showFavTrackActions({ items: page.mosaic }, Number(a.dataset.i), a, SHELF.top); };
