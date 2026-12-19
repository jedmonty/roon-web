"use strict";
// Roon Web: Browse lists: list, grid and table views of Roon's lists, cards, rows and genre tiles.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Rendering: browse lists
   ====================================================================== */

const GRID_ROOTS = new Set(["albums", "artists", "composers", "playlists"]);

function pageTitle(page) {
  if (page.titleOverride) return page.titleOverride;
  if (S.stack.length === 1 && page.nav && page.nav.pageTitle) return page.nav.pageTitle;
  return clean(page.list.title);
}

// Album track titles: "3. Title", or "1-3 Title" on multi-disc albums.
const TRACK_NUM = /^(\d+\.|\d+-\d+)\s+(.*)$/;

function renderList(page) {
  if (isGenrePage(page)) return renderGenrePage(page);
  if (page.query && S.stack.indexOf(page) === 0) return renderSearchPage(page);
  const { list, items } = page;
  const isRoot = S.stack.length === 1;
  const playItem = items.find((i) => i.hint === "action_list" && /^play/i.test(i.title));
  const title = pageTitle(page);
  // The page's picture: Roon's image key, or a Deep Roon portrait the item carried (composers).
  const heroKey = !isRoot ? list.image_key || (page.from && page.from.image_key) : null;
  const heroSrc = (w) => (heroKey ? img(heroKey, w) : thumb(page.from && page.from.image_src, w));
  const hasHero = !!(heroKey || (!isRoot && page.from && page.from.image_src));
  // An album's tracks get Length (and Plays, Last played) columns; a
  // playlist's are shown as a table like Tracks (see itemMode). An album:
  // most of its tracks are numbered ("3. Title"); one song called
  // "867-5309 (Jenny)" doesn't make a playlist an album.
  page.isPlaylist = !isRoot && items.some((i) => i.hint === "action_list" && /^play playlist$/i.test(i.title));
  const tracks = items.filter((i) => i.hint === "action_list" && !PLAY_GROUP.test(i.title));
  const isAlbum = !page.isPlaylist && tracks.length > 0 && tracks.filter((i) => TRACK_NUM.test(clean(i.title))).length * 2 >= tracks.length;
  page.isAlbum = !isRoot && isAlbum;

  let header;
  if (hasHero) {
    const kicker = page.round ? "Artist" : page.hierarchy === "playlists" || page.isPlaylist ? "Playlist" : isAlbum ? "Album" : "";
    // Album and artist banners can be made smaller (artist-album.js); each kind keeps its own size.
    const sizeKind = page.isAlbum ? "album" : !isRoot && page.round ? "artist" : null;
    const size = sizeKind ? heroSize(sizeKind) : 0;
    header = `<section class="hero${page.round ? " artist" : ""}${size ? ` size-${size}` : ""}">
      <div class="hero-bg" style="background-image:url('${esc(heroSrc(500))}')"></div>
      <div class="hero-inner">
        ${sizeKind ? `<span class="hero-art-wrap"><img class="hero-art" src="${esc(heroSrc(460))}" alt="">${sideCoverBtnHTML(sizeKind)}</span>` : `<img class="hero-art" src="${esc(heroSrc(460))}" alt="">`}
        <div class="hero-text">
          ${kicker ? `<div class="hero-kicker">${kicker}</div>` : ""}
          <div class="hero-titlerow"><h1 class="hero-title">${esc(title)}</h1><span id="pageHeart"></span></div>
          ${list.subtitle ? `<div class="hero-sub">${isAlbum ? artistLinks(list.subtitle) : esc(clean(list.subtitle))}</div>` : ""}
          ${playItem ? playButtonsHTML() : ""}
        </div>
      </div>
      ${sizeKind ? heroSizeBtnHTML(sizeKind) : ""}
    </section>`;
  } else {
    const sub = page.subOverride || (isRoot && page.nav && page.nav.unit
      ? `${fmtNum(list.count)} ${page.nav.unit}`
      : clean(list.subtitle) || (list.count ? `${fmtNum(list.count)} items` : ""));
    const heart = isRoot && page.nav && FAV_PAGES[page.nav.id] ? favToggleHTML(page.nav.id) : "";
    header = `<div class="title-row"><h1 class="page-title">${esc(title)}</h1>${heart}<span id="pageHeart"></span></div>
      ${sub ? `<p class="page-sub">${esc(sub)}</p>` : ""}
      ${playItem ? `<div class="actions-row">${playButtonsHTML()}</div>` : ""}`;
  }

  const showFilter = items.length > 24;
  // Albums, Artists, Composers, Genres and Playlists use the full width like Home (more covers / tiles per row).
  // A single artist's page (its albums) and a playlist (its track table) get the same width.
  const wide = (isRoot && page.nav && ["albums", "artists", "composers", "genres", "playlists"].includes(page.nav.id))
    || (!isRoot && page.round) || page.isPlaylist;
  // An artist's page: biography, then "Main albums" (their own), then
  // Appearances and Similar artists (#deepMore, filled with the biography).
  const artistPage = !isRoot && page.round;
  const hasAlbums = page.items.some((i) => i !== playItem && i.hint !== "header");
  // The album's cover (or the artist's photo) can show faded behind the list (artist-album.js).
  const artKind = hasHero ? (page.isAlbum ? "album" : artistPage ? "artist" : null) : null;
  // On a wide screen the cover or photo can also show large beside everything else (artist-album.js).
  view.innerHTML = `<div class="page${wide ? " wide" : ""}${artKind ? sideCoverClass(artKind) : ""}">
    ${artKind ? `<div class="page-main">` : ""}
    ${header}
    <div id="deepInfo"></div>${page.isAlbum && page.featuring ? `
    <div id="featuring"></div>` : ""}
    <div class="list-wrap"${artKind ? listArtAttrs(artKind, heroSrc(1200)) : ""}>
      ${artistPage && hasAlbums ? `<h2 class="section-title">Main albums</h2>` : ""}
      ${showFilter ? `<div class="toolbar"><label class="filter">${icon("search")}<input id="filterInput" type="search" placeholder="Filter" value="${esc(page.filter)}" aria-label="Filter this list"></label></div>` : ""}
      <div id="listBody"></div>
      ${artistPage ? `<div id="deepMore"></div>` : ""}
      ${artKind && (hasAlbums || page.isAlbum) ? listArtBtnHTML(artKind) : ""}
    </div>
    ${artKind ? `</div>${sideCoverHTML(artKind, heroSrc(1500))}` : ""}
  </div>`;
  setTitle(title);
  if (hasHero) fitHeroArt();
  page.playItem = playItem;
  renderListBody(page);
  loadPageHeart(page);
  if (!isRoot && page.round) loadDeepInfo(page, "artist", { name: title }); // with or without a photo
  else if (page.isAlbum) {
    loadDeepInfo(page, "album", { title, artist: clean(list.subtitle) });
    if (page.featuring) { renderFeaturing(page); loadFeaturing(page); }
  }
  else if (page.isPlaylist) loadPlaylistInfo(page);
}

function itemMode(page, sectionItems, sectionTitle) {
  const isRoot = S.stack.length === 1;
  if (page.hierarchy === "genres" && isRoot) return "tiles";
  if (page.isPlaylist && sectionItems.some((i) => i.hint === "action_list")) return "tracks";
  if (page.isAlbum) return "album";
  const lists = sectionItems.filter((i) => i.hint === "list");
  const withArt = sectionItems.filter((i) => i.image_key || i.image_src);
  const listy = lists.length >= sectionItems.length / 2;
  if (listy && (withArt.length >= sectionItems.length * 0.3 || (isRoot && GRID_ROOTS.has(page.hierarchy)))) {
    const round = (isRoot && (page.hierarchy === "artists" || page.hierarchy === "composers"))
      || /artist|composer|performer/i.test(sectionTitle || "")
      || (!isRoot && /^artists?$|^composers?$/i.test(clean(page.list.title)));
    return round ? "round" : "grid";
  }
  return "rows";
}

function sectionsOf(page) {
  const q = page.filter.trim().toLowerCase();
  const sections = [];
  let s = { title: null, items: [] };
  page.items.forEach((item, i) => {
    if (item === page.playItem) return;
    if (item.hint === "header") {
      if (s.items.length || s.title) sections.push(s);
      s = { title: clean(item.title), items: [] };
      return;
    }
    if (q && !(clean(item.title) + " " + clean(item.subtitle)).toLowerCase().includes(q)) return;
    s.items.push({ item, i });
  });
  if (s.items.length || s.title) sections.push(s);
  const shown = sections.filter((x) => x.items.length);
  if (page.isPlaylist && page.sort) for (const sec of shown) sec.items = sortPlaylistItems(page, sec.items);
  return shown;
}

/* ---------- sorting a playlist's tracks ----------
   The header buttons sort the loaded rows by a column, as on Tracks (▲, then ▼, then back to the
   playlist's own order). Album, Year, Plays and Last played come from Deep Roon's details
   (loadPlaylistInfo); a track without one goes last, whichever way it's sorted. */
const sortCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
// `entries` in the order of key(entry): numbers as numbers, text in natural order (case ignored);
// ties keep their order, and an entry with no key goes last whichever way it's sorted.
function sortByKey(entries, key, asc) {
  const missing = (k) => k == null || k === "";
  return entries.map((e, n) => ({ e, n, k: key(e) })).sort((a, b) => {
    if (missing(a.k) || missing(b.k)) return missing(a.k) - missing(b.k) || a.n - b.n;
    const c = typeof a.k === "number" && typeof b.k === "number" ? a.k - b.k : sortCollator.compare(String(a.k), String(b.k));
    return (asc ? c : -c) || a.n - b.n;
  }).map((x) => x.e);
}
function sortPlaylistItems(page, entries) {
  const { by, asc } = page.sort;
  const key = ({ item, i }) => {
    const x = (page.trackInfo && page.trackInfo.get(i)) || {};
    if (by === "title") return clean(item.title);
    if (by === "artist") return x.artist || clean(item.subtitle);
    if (by === "album") return x.album;
    if (by === "released") return x.year;
    if (by === "most_played") return x.plays;
    return x.last_played;
  };
  return sortByKey(entries, key, asc);
}
async function sortPlaylist(page, by) {
  if (!LIB_SORTS.tracks[by]) return;
  page.sort = !page.sort || page.sort.by !== by ? { by, asc: true } : page.sort.asc ? { by, asc: false } : null;
  redrawListBody(page);
  // Only the rows loaded so far can be sorted: bring in the rest first.
  while (page.sort && hasMore(page) && cur() === page) {
    const n = page.items.length;
    await loadMore(page);
    if (page.items.length === n) break;
  }
}
// The tracks after this one as the page shows them now (a sorted playlist), for Play From Here.
function shownAfter(page, item) {
  if (!(page.isPlaylist && page.sort)) return null;
  const shown = sectionsOf(page).flatMap((s) => s.items);
  const at = shown.findIndex((x) => x.item === item);
  if (at < 0) return null;
  return shown.slice(at + 1).filter((x) => x.item.hint === "action_list" && !PLAY_GROUP.test(x.item.title)).map((x) => ({ index: x.i, title: x.item.title }));
}

function renderListBody(page) {
  const body = $("#listBody");
  if (!body) return;
  const sections = sectionsOf(page);
  windowing.reset();
  if (!sections.length) {
    body.innerHTML = `<div class="empty"><p>${page.filter ? "Nothing matches that filter." : page.list.note ? esc(page.list.note) : (page.nav && Library.favOn[page.nav.id] ? `No favourite ${page.nav.unit} yet. Heart some in Roon.` : "Nothing here.")}</p></div>`;
    return;
  }
  body.innerHTML = sections.map((sec, idx) => {
    const mode = itemMode(page, sec.items.map((x) => x.item), sec.title);
    if (idx === sections.length - 1) page.lastMode = mode;
    const head = sec.title ? `<h2 class="section-title">${esc(sec.title)}</h2>` : "";
    return head + itemsHTML(mode, sec.items, page);
  }).join("") + (hasMore(page) ? sentinelHTML("sentinel") : "");
  body.querySelectorAll(".ftable, .grid, .rows").forEach((c) => windowing.watch(c));
  pager.watch(page, "#sentinel", () => loadMore(page));
  if (body.querySelector(".genre-grid")) loadGenreImages(page);
}

// A section's items as tiles, cards, rows or a track table, in their container…
function itemsHTML(mode, entries, page) {
  if (mode === "tracks") return `<div class="ftable ptable">${trackTableHead(page)}${itemsInnerHTML(mode, entries, page)}</div>`;
  if (mode === "album") return `<div class="rows album">${ALBUM_ROWS_HEAD}${itemsInnerHTML(mode, entries, page)}</div>`;
  const box = mode === "tiles" ? "gfy-grid genre-grid" : mode === "grid" || mode === "round" ? "grid" : "rows";
  return `<div class="${box}">${itemsInnerHTML(mode, entries, page)}</div>`;
}
// …or without it (more of the same list, added to the end).
function itemsInnerHTML(mode, entries, page) {
  if (mode === "tiles") return entries.map(({ item, i }, k) => tileHTML(item, i, k)).join("");
  if (mode === "grid" || mode === "round") return entries.map(({ item, i }) => cardHTML(item, i, mode === "round")).join("");
  const info = (i) => (page && page.trackInfo && page.trackInfo.get(i)) || {};
  if (mode === "tracks") return entries.map(({ item, i }) => trackTableRowHTML(item, i, info(i))).join("");
  if (mode === "album") return entries.map(({ item, i }) => rowHTML(item, i, info(i))).join("");
  return entries.map(({ item, i }) => rowHTML(item, i)).join("");
}

/* ---------- a playlist's tracks: a table like Tracks ----------
   Roon's rows give the title and artists; the album, length, year, plays and
   last played come from Deep Roon (loadPlaylistInfo) and fill in when they
   arrive. A row opens Roon's own menu for the track (with Play From Here). */
function trackTableHead(page) {
  const b = (by) => sortButtonHTML(LIB_SORTS.tracks, by, page && page.sort, "data-pl-sort", true);
  return `<div class="fhead"><span></span>${b("title")}${b("artist")}${b("album")}`
    + `<span class="f-x f-year">${b("released")}</span><span class="f-x f-plays">${b("most_played")}</span><span class="f-x f-last">${b("last_played")}</span>`
    + `<span class="f-x f-format">Format</span><span class="f-len-head">Length</span><span></span></div>`;
}
function trackTableRowHTML(item, i, x) {
  const t = clean(item.title);
  const artist = x.artist || clean(item.subtitle); // Deep Roon's performers rather than every credit
  const art = item.image_key ? img(item.image_key, 128) : thumb(x.image_src, 128);
  return `<div class="frow" data-i="${i}" tabindex="0" role="button" aria-label="${esc(t)}">
    ${art ? `<img class="f-art" loading="lazy" decoding="async" src="${esc(art)}" alt="">` : `<span class="f-art"></span>`}
    <span class="f-title"><span class="f-name">${esc(t)}</span><span class="f-mobile">${trackLinksHTML(artist, x.album, x.album_artist)}</span></span>
    <span class="f-artist">${artistLinks(artist)}</span>
    <span class="f-album">${albumLink(x.album, x.album_artist || artist)}</span>
    ${extraCellsHTML(x)}
    <span class="f-len">${esc(x.length || "")}</span>
    <button class="h-more" data-more="${i}" aria-label="Actions for ${esc(t)}">${icon("more")}</button>
  </div>`;
}
// Deep Roon's details for a playlist's tracks, matched to Roon's rows by
// position and title (Deep Roon gives the first 300).
async function loadPlaylistInfo(page) {
  if (page.trackInfo || page.infoAsked) return;
  page.infoAsked = true;
  let d;
  try { d = await api(`/api/deep/playlist?${new URLSearchParams({ name: clean(page.list.title) })}`); } catch { return; }
  if (!d.found || !d.rows.length) return;
  const tracks = [];
  page.items.forEach((it, i) => { if (it !== page.playItem && it.hint === "action_list") tracks.push(i); });
  const info = new Map();
  let k = 0;
  for (const i of tracks) {
    // Usually row k; allow a little drift (a track Deep Roon left out)
    const at = [k, k + 1, k + 2, k - 1].find((j) => d.rows[j] && sameTitle(d.rows[j].title, page.items[i].title));
    if (at === undefined) continue;
    info.set(i, d.rows[at]);
    k = at + 1;
  }
  page.trackInfo = info;
  if (cur() === page) redrawListBody(page);
}

/* ---------- an album's tracks: Length, Plays and Last played ----------
   From the album details Deep Roon gives (loadDeepInfo); matched to Roon's
   rows by disc and track number ("3. Title", "2-3 Title"), else by title. */
const ALBUM_ROWS_HEAD = `<div class="rhead" aria-hidden="true"><span></span><span></span>`
  + `<span class="r-x r-plays">Plays</span><span class="r-x r-last">Last played</span><span class="r-len">Length</span><span></span></div>`;
function applyAlbumTracks(page) {
  const tracks = (page.deep && page.deep.tracks) || [];
  if (!tracks.length || page.trackInfo) return;
  const info = new Map();
  page.items.forEach((it, i) => {
    const m = clean(it.title).match(TRACK_NUM);
    if (!m) return;
    const [disc, n] = m[1].includes("-") ? m[1].split("-").map(Number) : [1, parseInt(m[1], 10)];
    const t = tracks.find((x) => (x.disc || 1) === disc && x.n === n) || tracks.find((x) => sameTitle(x.title, m[2]));
    if (t) info.set(i, t);
  });
  page.trackInfo = info;
  if (cur() === page) redrawListBody(page);
  if (page.featuring) renderFeaturing(page);
}
// Draw the list again where it is (new details for its rows).
function redrawListBody(page) {
  const top = view.scrollTop;
  renderListBody(page);
  view.scrollTop = top;
}

const cardHTML = (item, i, round) => coverCard({
  src: item.image_key ? img(item.image_key, 340) : thumb(item.image_src, 340), round, title: clean(item.title), sub: clean(item.subtitle),
  open: `data-i="${i}"${round ? ' data-round="1"' : ""}`, play: `data-play="${i}"`,
  more: !round && item.hint === "list" ? `data-more="${i}"` : "", // albums and playlists (a person has other actions: on their page)
});

// Genre tiles use the same mosaic as "Genres for you": every 6 tiles make two
// rows, with the 3rd and 5th wide. Photos arrive separately (see loadGenreImages).
const genreImgs = new Map(); // genre name (lower case) -> { image_src, artist } | null
function tileHTML(item, i, k = 0) {
  const name = clean(item.title);
  const wide = k % 6 === 2 || k % 6 === 4;
  const known = genreImgs.get(name.toLowerCase());
  const src = item.image_key ? img(item.image_key, 800) : known ? thumb(known.image_src, 640) : "";
  return `<button class="tile${wide ? " wide" : ""}" data-i="${i}" data-genre="${esc(name)}"${known ? ` title="${esc(`Photo: ${known.artist}`)}"` : ""}>
    ${src ? `<img loading="lazy" decoding="async" src="${esc(src)}" alt="" data-optional>` : ""}<span>${esc(name)}</span></button>`;
}

// Fetch artist photos for the genre tiles on screen, a few at a time, filling
// each tile in as its photo arrives. The connector caches them for a week.
async function loadGenreImages(page) {
  const names = [...new Set(page.items.filter((i) => i.hint === "list").map((i) => clean(i.title)))]
    .filter((n) => !genreImgs.has(n.toLowerCase()));
  for (let s = 0; s < names.length; s += 4) {
    if (cur() !== page) return;
    let r;
    try { r = await api("/api/genre-images", { names: names.slice(s, s + 4) }); } catch { return; }
    if (!r.available) return;
    for (const [name, v] of Object.entries(r.images || {})) {
      genreImgs.set(name.toLowerCase(), v);
      if (!v || cur() !== page) continue;
      const tile = view.querySelector(`.genre-grid .tile[data-genre="${CSS.escape(name)}"]`);
      if (tile && !tile.querySelector("img")) {
        const im = new Image();
        im.alt = "";
        im.decoding = "async";
        im.className = "fade-in";
        im.onerror = () => im.remove();
        im.src = thumb(v.image_src, 640);
        tile.prepend(im);
        tile.title = `Photo: ${v.artist}`;
      }
    }
  }
}

// A row in a list; x: an album track's details (Length, Plays, Last played columns).
function rowHTML(item, i, x) {
  const t = clean(item.title);
  const m = t.match(TRACK_NUM);
  const title = m ? m[2] : t;
  const lead = m
    ? `<span class="num">${m[1].replace(/\.$/, "")}</span>`
    : item.image_key ? `<img class="thumb" loading="lazy" src="${esc(img(item.image_key, 96))}" alt="">` : `<span></span>`;
  const tail = item.hint === "action_list"
    ? `<span class="more" data-more="${i}" aria-hidden="true">${icon("more")}</span>`
    : item.hint === "list" ? `<span class="chev">${icon("chevron")}</span>` : `<span></span>`;
  const np = zone() && zone().now_playing;
  const playing = np && m && np.three_line && np.three_line.line1 === title;
  // Album tracks: Plays and Last played (shown as the page gets wider), then Length
  const cols = x ? `<span class="r-x r-plays">${fmtPlays(x.plays)}</span>`
    + `<span class="r-x r-last" title="${esc(fullDate(x.last_played))}">${esc(fmtLast(x.last_played))}</span>`
    + `<span class="r-len">${esc(x.length || "")}</span>` : "";
  return `<div class="row${playing ? " playing" : ""}" role="button" tabindex="0" data-i="${i}">
    ${lead}
    <span class="row-main"><span class="row-title">${esc(title)}</span>${item.subtitle ? `<span class="row-sub">${item.hint === "action_list" ? artistLinks(item.subtitle) : esc(clean(item.subtitle))}</span>` : ""}</span>
    ${cols}
    ${tail}
  </div>`;
}
