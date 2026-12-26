"use strict";
// Roon Web: Search results.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ---------- search results ---------- */

const SR_ROUND = /^(artists|composers)$/i;
// What a result is: the connector says for the top result (from the section
// it's also in); otherwise a guess from its subtitle ("7 Albums" is an
// artist, "59 Compositions" a composer) and whether it plays as a track.
const srKind = (t) => t.kind
  || (/\d+ albums?$/i.test(t.subtitle || "") ? "Artist"
    : /\d+ compositions?$/i.test(t.subtitle || "") ? "Composer"
      : t.hint === "action_list" ? "Track" : "Album");
const srRound = (kind) => kind === "Artist" || kind === "Composer";

/* The results use the whole width: the page is so many columns of at least SR_COL.min, the top result has two of
   them, and a section as many as its results need. What fits beside the one before shares its line. */
const SR_COL = { min: 260, gap: 32 }; // the gap is app.css's
const srColumns = (width) => Math.max(1, Math.floor((width + SR_COL.gap) / (SR_COL.min + SR_COL.gap)));
/** Where each section goes and how many results it shows: [{ at, span, show }]. sections: [{ have, total, rows }] */
function srLayout(cols, top, sections) {
  // A narrow page: one section below another, six of each (or two full rows)
  if (cols < 4) return sections.map((s) => ({ at: 1, span: cols, show: Math.min(s.have, Math.max(6, cols * 2)) }));
  let at = top ? 3 : 1;
  return sections.map((s, i) => {
    const room = cols - at + 1;
    // It starts a new line if there are too many for what's left of this one, and that's narrow
    // (beside the top result, which leaves two columns at least, that's better than nothing)
    if (room < Math.min(s.have, top && i === 0 ? 2 : 3)) at = 1;
    const start = at, span = Math.min(s.have, cols - at + 1);
    at += span;
    const rows = span === cols ? s.rows : 2; // beside something else: about as high as that
    let show = Math.min(s.have, span * rows);
    if (show < s.total) show -= show % span; // there are more: whole rows only
    return { at: start, span, show };
  });
}
// Lay out what's on the page for its width: when it's drawn, and when the width changes.
let srSizes = null;
function fitSearch(page) {
  const el = $("#srBody");
  if (cur() !== page || !el || !page.overview) return;
  const cols = srColumns(el.clientWidth), sections = [...el.querySelectorAll(".sr-section")];
  el.style.setProperty("--cols", cols);
  el.classList.toggle("wide", cols >= 4);
  const places = srLayout(cols, !!page.overview.top, sections.map((s) => ({ have: s.querySelector(".sr-grid").children.length, total: Number(s.dataset.total), rows: Number(s.dataset.rows) })));
  sections.forEach((s, i) => {
    const { at, span, show } = places[i];
    s.style.gridColumn = `${at} / span ${span}`;
    s.style.setProperty("--span", span);
    [...s.querySelector(".sr-grid").children].forEach((x, n) => { x.hidden = n >= show; });
    s.querySelector(".more-btn").hidden = show >= Number(s.dataset.total);
  });
}

function renderSearchPage(page) {
  const q = page.query;
  view.innerHTML = `<div class="page search-page">
    <h1 class="page-title sr-title">Search results for “${esc(q)}”</h1>
    <div id="srBody">${page.overview ? "" : `<div class="spinner"></div>`}</div>
  </div>`;
  setTitle(`“${q}”`);
  if (srSizes) srSizes.disconnect();
  srSizes = new ResizeObserver(() => fitSearch(page));
  srSizes.observe($("#srBody"));
  if (page.overview) return renderSearchBody(page);
  // Roon's results first (quick), then each track's album and length from
  // Deep Roon, which can be slower, filled in when they arrive.
  api("/api/search-overview", { session: S.session, zone_id: S.zoneId || undefined, query: q, details: false })
    .then((d) => { page.overview = d; if (cur() === page) renderSearchBody(page); fillTrackDetails(page); fillBestVersion(page); })
    .catch((e) => { const b = $("#srBody"); if (b && cur() === page) b.innerHTML = `<div class="empty"><p>${esc(e.message)}</p></div>`; });
}
async function fillTrackDetails(page) {
  const sec = page.overview.sections.find((s) => /^tracks$/i.test(s.title));
  if (!sec || !sec.items.length || sec.items.every((t) => t.album)) return;
  try {
    const r = await api("/api/search-track-details", { query: page.query, tracks: sec.items.map((t) => ({ title: t.title, subtitle: t.subtitle })) });
    (r.tracks || []).forEach((d, i) => { if (d && sec.items[i]) Object.assign(sec.items[i], d); });
    if (cur() === page) renderSearchBody(page);
  } catch { /* an older connector, or Deep Roon isn't running: tracks show without album and length */ }
}
// A track as the top result: the album its best version is on
async function fillBestVersion(page) {
  const { top } = page.overview;
  if (!top || srKind(top) !== "Track") return;
  top.asked = api("/api/search-best-version", { title: clean(top.title), subtitle: clean(top.subtitle) }).then((r) => { top.best = r.best; }).catch(() => {}); // it shows without
  await top.asked;
  const el = $(".sr-top-subs");
  if (!top.best || !el || cur() !== page) return;
  el.innerHTML = srTopSubHTML(top, "Track");
  if (top.best.image_src) { $(".sr-top-art").classList.remove("placeholder"); $(".sr-top-art").innerHTML = srTopArtHTML(top, "Track"); }
}
const srTopArtHTML = (top, kind) => artImg((kind === "Track" && top.best && thumb(top.best.image_src, 500)) || img(top.image_key, 500), { round: srRound(kind), name: clean(top.title), lazy: false });
function srTopSubHTML(top, kind) {
  if (srRound(kind)) return "";
  const linked = kind === "Track" || top.kind === "Album", b = kind === "Track" && top.best;
  return `${top.subtitle ? `<div class="sr-top-sub">${linked ? artistLinks(top.subtitle) : esc(clean(top.subtitle))}</div>` : ""}${
    b ? `<div class="sr-top-sub sr-top-best">${b.versions > 1 ? "Best quality on" : "on"} ${albumLink(b.album, b.album_artist || top.subtitle)}${b.format ? `<small>${esc(b.format)}</small>` : ""}</div>` : ""}`;
}

function renderSearchBody(page) {
  const el = $("#srBody");
  const ov = page.overview;
  if (!el || !ov) return;
  let html = "";

  if (ov.top) {
    const kind = srKind(ov.top);
    const round = srRound(kind);
    const t = clean(ov.top.title);
    html += `<section class="sr-top">
      <button class="sr-top-art${round ? " round" : ""}${ov.top.image_key ? "" : " placeholder"}" data-action="sr-top" aria-label="${esc(t)}">
        ${srTopArtHTML(ov.top, kind)}
      </button>
      <div class="sr-top-text">
        <div class="sr-top-label">Top result</div>
        <div class="sr-kind">${esc(kind)}</div>
        <button class="sr-top-name" data-action="sr-top">${esc(t)}</button>
        <div class="sr-top-subs">${srTopSubHTML(ov.top, kind)}</div>
        <div class="split sr-top-play">
          <button data-action="sr-top-play">${icon("play")}<span>Play now</span></button>
          <button data-action="sr-top-menu" aria-label="More play options">${icon("down")}</button>
        </div>
      </div>
    </section>`;
  }

  for (const s of ov.sections) {
    const entries = s.items.map((it, index) => ({ it, index }));
    if (!entries.length) continue;
    // (how many of them show, and so whether there's more, depends on the width: fitSearch)
    const total = Math.max(s.total || 0, entries.length);
    const more = `<button class="more-btn" data-action="sr-more" data-section="${esc(s.title)}">More${total > 6 ? ` (${fmtNum(total)})` : ""}</button>`;
    html += `<section class="shelf sr-section" data-total="${total}" data-rows="${/^tracks$/i.test(s.title) ? 3 : 2}"><div class="shelf-head"><h2>${esc(s.title)}</h2>${more}</div><div class="sr-grid">`;
    if (/^tracks$/i.test(s.title)) {
      html += entries.map(({ it, index }) => {
        const t = clean(it.title);
        return `<div class="sr-track">
          <div class="sr-track-top">
            <button class="sr-track-title" data-action="sr-track" data-section="${esc(s.title)}" data-index="${index}">${esc(t)}</button>
            ${it.length ? `<span class="sr-len">${esc(it.length)}</span>` : ""}
          </div>
          <div class="sr-track-meta">
            ${it.image_key ? `<img loading="lazy" decoding="async" src="${esc(img(it.image_key, 100))}" alt="">` : `<span class="sr-thumb"></span>`}
            <div class="sr-track-lines">
              ${it.album ? `<div><span>on</span> ${albumLink(it.album, it.album_artist || it.subtitle)}</div>` : ""}
              ${it.subtitle ? `<div><span>by</span> ${artistLinks(it.subtitle)}</div>` : ""}
            </div>
            <button class="row-more" data-action="sr-track" data-section="${esc(s.title)}" data-index="${index}" aria-label="Actions for ${esc(t)}">${icon("more")}</button>
          </div>
        </div>`;
      }).join("");
    } else {
      // Albums, artists, composers …: a card of buttons. The cover and name
      // open it, the round button on the cover plays it, and an album's
      // artists are links (a link can't sit inside a button, so the card isn't one).
      const round = SR_ROUND.test(s.title);
      html += entries.map(({ it, index }) => {
        const t = clean(it.title);
        const ref = `data-section="${esc(s.title)}" data-title="${esc(it.title)}" data-index="${index}"`;
        const open = `data-action="sr-open" ${ref}`;
        const sub = round || !it.subtitle ? ""
          : `<span class="sr-sub">${/^albums$/i.test(s.title) ? artistLinks(it.subtitle) : esc(clean(it.subtitle))}</span>`;
        return `<div class="sr-item${round ? " round" : ""}">
          <span class="sr-art-wrap">
            <button class="sr-art${it.image_key ? "" : " placeholder"}" ${open} tabindex="-1" aria-hidden="true">${artImg(img(it.image_key, 200), { round, name: t })}</button>
            <button class="sr-play" data-action="sr-play" ${ref} aria-label="Play ${esc(t)}">${icon("play")}</button>
          </span>
          <span class="sr-text"><button class="sr-name" ${open}>${esc(t)}</button>${sub}</span>
        </div>`;
      }).join("");
    }
    html += `</div></section>`;
  }
  el.innerHTML = html || `<div class="empty"><p>No results.</p></div>`;
  fitSearch(page);
}

Object.assign(ACTIONS, {
  "sr-top": () => openSearchTop(),
  "sr-more": (a) => openSearchChild(a.dataset.section),
  "sr-open": (a) => openSearchChild(a.dataset.section, a.dataset.title, Number(a.dataset.index)),
  "sr-track": (a) => showSearchTrackActions(a.dataset.section, Number(a.dataset.index), a),
  // Play buttons: on a result's cover, and the top result's Play now and its menu
  "sr-play": (a) => searchAction({ section: a.dataset.section, index: Number(a.dataset.index), title: a.dataset.title }),
  "sr-top-play": () => playSearchTop(cur()),
  "sr-top-menu": (a) => searchTopMenu(a),
});

function searchTopMenu(anchor) {
  const page = cur(), { top } = page.overview, best = top.best && top.best.key ? { key: top.best.key, album: top.best.album } : {};
  actionMenu(anchor, clean(top.title), [
    ...PLAY_ACTIONS.map((action) => ({ title: action, run: () => playSearchTop(page, action) })),
    ...(srKind(top) === "Track" ? keepEntries({ title: clean(top.title), artist: clean(top.subtitle), ...best })
      : srKind(top) === "Album" ? [laterEntry("album", { title: clean(top.title), artist: clean(top.subtitle) })]
      : srRound(srKind(top)) ? [laterEntry("artist", { title: clean(top.title) })] : []),
  ]);
}
// Play the top result: a track's best version, by Roon's key for it; anything else (or a track that isn't in the
// library, or whose best version isn't known within a few seconds, and Start Radio) as Roon plays it.
const TOP_MODES = { "Play Now": "now", "Add Next": "next", Queue: "queue" };
async function playSearchTop(page, action) {
  const { top } = page.overview, mode = TOP_MODES[action || "Play Now"];
  if (mode && top.asked && !top.best && S.zoneId) {
    setBusy(true);
    await Promise.race([top.asked, new Promise((r) => setTimeout(r, 4000))]);
    setBusy(false);
  }
  if (!mode || !top.best || !top.best.key) return searchAction({ top: true, title: top.title }, action, page.query);
  await playVia("/api/favourites/play", { kind: "tracks", keys: [top.best.key], mode }, (r) => feedback(r, `${action || "Playing"}: ${clean(top.title)}`));
}

// Play a search result (or Add Next, Queue …). No action: Play Now, or the
// first way to play it there is (an artist offers Shuffle).
async function searchAction(target, action, query = cur().query) {
  await playVia("/api/search-action", { session: S.session, query, ...target, action }, (r) => feedback(r, `${action || "Playing"}: ${clean(target.title)}`));
}

// From the search root, open a section list and optionally one item in it.
// Back from the item returns to the search results, not the section list;
// albums found by search sit behind a page listing their versions, which is
// stepped through too.
async function openSearchChild(section, title, index) {
  const round = SR_ROUND.test(section);
  await walk([
    { title: section, list: true },
    ...(title === undefined ? [] : [{ title, index, round, through: true, versions: !round }]),
  ]);
}

async function openSearchTop() {
  const page = cur();
  const top = page.overview && page.overview.top;
  if (!top) return;
  const kind = srKind(top);
  if (kind === "Track") return searchTopMenu($(".sr-top-name"));
  const it = page.items.find((i) => i.title === top.title && !isCategory(i));
  if (!it) return;
  if (it.hint === "action_list") return showActions(it, $(".sr-top-name"));
  // A person (artist or composer) opens as their page, as from the Artists or Composers section
  await walk([{ item: it, round: srRound(kind), versions: kind === "Album" }]);
}

function showSearchTrackActions(section, index, anchor) {
  const page = cur();
  const sec = page.overview.sections.find((s) => s.title === section);
  const track = sec && sec.items[index];
  if (!track) return;
  actionMenu(anchor, clean(track.title), [
    ...PLAY_ACTIONS.map((a) => ({ title: a, run: () => searchAction({ section, index, title: track.title }, a) })),
    ...(/^tracks$/i.test(section) ? keepEntries({ title: clean(track.title), artist: clean(track.subtitle), album: clean(track.album) }) : []),
  ]);
}
