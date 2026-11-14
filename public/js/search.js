"use strict";
// Roon Web: Search results.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ---------- search results ---------- */

const SR_ROUND = /^(artists|composers)$/i;
const srKind = (t) => /\d+ albums?$/i.test(t.subtitle || "") ? "Artist" : t.hint === "action_list" ? "Track" : "Album";

function renderSearchPage(page) {
  const q = page.query;
  view.innerHTML = `<div class="page search-page">
    <div class="sr-head">
      <h1 class="sr-title">Search results for “${esc(q)}”</h1>
      <label class="filter">${icon("search")}<input id="srFilter" type="search" placeholder="Filter" value="${esc(page.srFilter || "")}" aria-label="Filter these results"></label>
    </div>
    <div id="srBody">${page.overview ? "" : `<div class="spinner"></div>`}</div>
  </div>`;
  setTitle(`“${q}”`);
  if (page.overview) return renderSearchBody(page);
  // Roon's results first (quick), then each track's album and length from
  // Deep Roon, which can be slower, filled in when they arrive.
  api("/api/search-overview", { session: S.session, zone_id: S.zoneId || undefined, query: q, details: false })
    .then((d) => { page.overview = d; if (cur() === page) renderSearchBody(page); fillTrackDetails(page); })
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

function renderSearchBody(page) {
  const el = $("#srBody");
  const ov = page.overview;
  if (!el || !ov) return;
  const f = (page.srFilter || "").trim().toLowerCase();
  const match = (i) => !f || `${clean(i.title)} ${clean(i.subtitle)} ${i.album || ""}`.toLowerCase().includes(f);
  let html = "";

  if (ov.top && match(ov.top)) {
    const kind = srKind(ov.top);
    const t = clean(ov.top.title);
    html += `<section class="sr-top">
      <button class="sr-top-art${kind === "Artist" ? " round" : ""}${ov.top.image_key ? "" : " placeholder"}" data-action="sr-top" aria-label="${esc(t)}">
        ${artImg(img(ov.top.image_key, 500), { round: kind === "Artist", name: t, lazy: false })}
      </button>
      <div class="sr-top-text">
        <div class="sr-top-label">Top result</div>
        <div class="sr-kind">${kind}</div>
        <button class="sr-top-name" data-action="sr-top">${esc(t)}</button>
        ${kind !== "Artist" && ov.top.subtitle ? `<div class="sr-top-sub">${esc(clean(ov.top.subtitle))}</div>` : ""}
      </div>
    </section>`;
  }

  for (const s of ov.sections) {
    const entries = s.items.map((it, index) => ({ it, index })).filter(({ it }) => match(it)).slice(0, 6);
    if (!entries.length) continue;
    const more = s.total > entries.length ? `<button class="more-btn" data-action="sr-more" data-section="${esc(s.title)}">More${s.total > 6 ? ` (${fmtNum(s.total)})` : ""}</button>` : "";
    html += `<section class="shelf sr-section"><div class="shelf-head"><h2>${esc(s.title)}</h2>${more}</div><div class="sr-grid">`;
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
    } else if (/^albums$/i.test(s.title)) {
      // Albums: the cover and name open the album; each artist under it opens
      // the artist's page (a link can't sit inside a button, so the card isn't one)
      html += entries.map(({ it, index }) => {
        const t = clean(it.title);
        const open = `data-action="sr-open" data-section="${esc(s.title)}" data-title="${esc(it.title)}" data-index="${index}"`;
        return `<div class="sr-item">
          <button class="sr-art${it.image_key ? "" : " placeholder"}" ${open} tabindex="-1" aria-hidden="true">${artImg(img(it.image_key, 200), { name: t })}</button>
          <span class="sr-text"><button class="sr-name" ${open}>${esc(t)}</button>${it.subtitle ? `<span class="sr-sub">${artistLinks(it.subtitle)}</span>` : ""}</span>
        </div>`;
      }).join("");
    } else {
      const round = SR_ROUND.test(s.title);
      html += entries.map(({ it, index }) => {
        const t = clean(it.title);
        const art = artImg(img(it.image_key, 200), { round, name: t });
        const sub = !round && it.subtitle ? `<span class="sr-sub">${esc(clean(it.subtitle))}</span>` : "";
        return `<button class="sr-item${round ? " round" : ""}" data-action="sr-open" data-section="${esc(s.title)}" data-title="${esc(it.title)}" data-index="${index}">
          <span class="sr-art${it.image_key ? "" : " placeholder"}">${art}</span>
          <span class="sr-text"><span class="sr-name">${esc(t)}</span>${sub}</span>
        </button>`;
      }).join("");
    }
    html += `</div></section>`;
  }
  el.innerHTML = html || `<div class="empty"><p>${f ? "Nothing matches that filter." : "No results."}</p></div>`;
}

Object.assign(ACTIONS, {
  "sr-top": () => openSearchTop(),
  "sr-more": (a) => openSearchChild(a.dataset.section),
  "sr-open": (a) => openSearchChild(a.dataset.section, a.dataset.title, Number(a.dataset.index)),
  "sr-track": (a) => showSearchTrackActions(a.dataset.section, Number(a.dataset.index), a),
});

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
  const it = page.items.find((i) => i.title === top.title && !isCategory(i));
  if (!it) return;
  const round = srKind(top) === "Artist";
  if (it.hint === "action_list") return showActions(it, $(".sr-top-name"));
  await walk([{ item: it, round, versions: !round }]);
}

function showSearchTrackActions(section, index, anchor) {
  const page = cur();
  const sec = page.overview.sections.find((s) => s.title === section);
  const track = sec && sec.items[index];
  if (!track) return;
  const play = (action) => async () => {
    if (!S.zoneId) return toast("Pick a zone first");
    setBusy(true);
    try {
      const res = await api("/api/search-action", {
        session: S.session, zone_id: S.zoneId, query: page.query, section, index, title: track.title, action,
      });
      feedback(res, `${action}: ${clean(track.title)}`);
    } catch (e) { toast(e.message); }
    finally { setBusy(false); }
  };
  actionMenu(anchor, clean(track.title), PLAY_ACTIONS.map((a) => ({ title: a, run: play(a) })));
}
