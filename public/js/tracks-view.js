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
