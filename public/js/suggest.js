"use strict";
// Roon Web: Results as you type, and recent searches, under the search box.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ---------- results as you type ----------
   After a short pause in typing (2 letters or more), the list under the
   search box shows Roon's top result and the first few artists, albums and
   tracks, then "All results for …". An artist or album opens its page; a
   track opens its Play Now / Add Next / Queue menu beside the list, which
   stays open for another pick; Enter with nothing
   picked searches as before. ↓ / ↑ move through the list, Esc closes it.
   With the box empty, it lists recent searches (kept per browser).
   One request at a time: what's typed meanwhile is asked for when it's
   back, and until then the older suggestions stay, dimmed. */

const SUGGEST_MIN = 2;      // letters before suggestions are asked for
const SUGGEST_DELAY = 250;  // ms of quiet typing before asking
const RECENT_KEY = "roonweb.recentSearches";
const RECENT_MAX = 8;
// off: the connector has no suggestions (an older one): just All results and recent searches.
// failed: the words whose request failed (nothing to wait for).
// keep: a track's menu was opened from the list, so it stays open when the box loses focus
// (to the menu), until Esc, a click elsewhere or another pick.
const Suggest = { data: null, rows: [], active: -1, timer: null, busy: false, open: false, off: false, failed: null, keep: false };

const sInput = $("#searchInput");
const sBox = $("#suggest");

function recentSearches() {
  try {
    const list = JSON.parse(lsGet(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list.filter((q) => typeof q === "string" && q.trim()) : [];
  } catch { return []; }
}
function rememberSearch(q) {
  q = String(q || "").trim();
  if (!q) return;
  lsSet(RECENT_KEY, JSON.stringify([q, ...recentSearches().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, RECENT_MAX)));
}

const typed = () => sInput.value.trim();
const sameQuery = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

function closeSuggest() {
  clearTimeout(Suggest.timer);
  Suggest.open = false;
  Suggest.keep = false;
  Suggest.active = -1;
  sBox.hidden = true;
  sInput.setAttribute("aria-expanded", "false");
  sInput.removeAttribute("aria-activedescendant");
}

function renderSuggest() {
  const q = typed();
  const rows = [];
  const opt = (row, inner, cls = "") => {
    const i = rows.push(row) - 1;
    return `<div class="sg-opt${cls}${i === Suggest.active ? " active" : ""}" id="sg-${i}" role="option" aria-selected="${i === Suggest.active}" data-sg="${i}">${inner}</div>`;
  };
  const text = (name, sub) => `<span class="sg-text"><span class="sg-name">${esc(name)}</span>${sub ? `<span class="sg-sub">${esc(sub)}</span>` : ""}</span>`;
  const art = (key, round, name) => `<span class="sg-art${round ? " round" : ""}">${artImg(img(key, 100), { round, name })}</span>`;
  let html = "";

  if (q.length < SUGGEST_MIN) {
    const recent = recentSearches();
    if (!recent.length) return closeSuggest();
    html += `<div class="sg-head"><span>Recent searches</span><button type="button" class="sg-clear" data-sg-clear>Clear</button></div>`;
    html += recent.map((r) => opt({ kind: "search", q: r }, `${icon("history")}${text(r)}`)).join("");
  } else {
    const d = Suggest.data;
    if (d) {
      const shown = new Set();
      for (const s of d.sections) for (const it of s.items) shown.add(`${clean(it.title)}\u0001${clean(it.subtitle)}`);
      const top = d.top && !shown.has(`${clean(d.top.title)}\u0001${clean(d.top.subtitle)}`) ? d.top : null;
      if (top) {
        const kind = srKind(top);
        html += `<div class="sg-head"><span>Top result</span></div>`;
        html += opt({ kind: "top", it: top, q: d.query }, `${art(top.image_key, srRound(kind), clean(top.title))}${text(clean(top.title), srRound(kind) ? kind : `${kind} · ${clean(top.subtitle)}`)}`);
      }
      for (const s of d.sections) {
        if (!s.items.length) continue;
        const kind = s.title.toLowerCase();
        html += `<div class="sg-head"><span>${esc(s.title)}</span></div>`;
        html += s.items.map((it, index) => {
          const t = clean(it.title);
          const row = { kind: kind.replace(/s$/, ""), it, index, section: s.title, q: d.query };
          if (kind === "artists") return opt(row, `${art(it.image_key, true, t)}${text(t)}`);
          return opt(row, `${art(it.image_key, false, t)}${text(t, clean(it.subtitle))}`);
        }).join("");
      }
      if (!d.top && !d.sections.some((s) => s.items.length)) html += `<div class="sg-note">Nothing found for “${esc(d.query)}”</div>`;
    } else if (!Suggest.off && !sameQuery(Suggest.failed, q)) {
      html += `<div class="sg-note">Searching…</div>`;
    }
    html += opt({ kind: "search", q }, `${icon("search")}${text(`All results for “${q}”`)}`, " sg-all");
  }

  Suggest.rows = rows;
  if (Suggest.active >= rows.length) Suggest.active = rows.length - 1;
  sBox.innerHTML = html;
  sBox.classList.toggle("stale", !!(Suggest.data && q.length >= SUGGEST_MIN && !sameQuery(Suggest.data.query, q)));
  sBox.hidden = false;
  Suggest.open = true;
  sInput.setAttribute("aria-expanded", "true");
  if (Suggest.active >= 0) sInput.setAttribute("aria-activedescendant", `sg-${Suggest.active}`);
  else sInput.removeAttribute("aria-activedescendant");
}

async function fetchSuggest(q) {
  if (Suggest.busy) return; // asked again for the newest words when this one's back
  Suggest.busy = true;
  try {
    const d = await api("/api/search-suggest", { session: S.session, query: q });
    if (d && Array.isArray(d.sections)) { Suggest.data = d; Suggest.failed = null; }
  } catch (e) {
    Suggest.failed = q; // keep what's shown
    if (e.status === 404) Suggest.off = true; // an older connector: don't ask again
  }
  finally { Suggest.busy = false; }
  if (!Suggest.open) return;
  renderSuggest(); // dimmed if more has been typed since…
  const now = typed();
  if (!Suggest.off && now.length >= SUGGEST_MIN && !sameQuery(now, Suggest.data && Suggest.data.query) && !sameQuery(now, Suggest.failed)) fetchSuggest(now); // …and the newest asked for
}

function scheduleSuggest() {
  clearTimeout(Suggest.timer);
  Suggest.active = -1;
  renderSuggest();
  const q = typed();
  if (Suggest.off || q.length < SUGGEST_MIN || (Suggest.data && sameQuery(Suggest.data.query, q))) return;
  Suggest.timer = setTimeout(() => fetchSuggest(typed()), SUGGEST_DELAY);
}

// Act on a row: search, open an artist or album, or a track's play menu.
function chooseSuggestion(row) {
  if (!row) return;
  const leave = () => { closeSuggest(); sInput.blur(); };
  if (row.kind === "search") {
    sInput.value = row.q;
    rememberSearch(row.q);
    leave();
    return openSearch(row.q);
  }
  rememberSearch(row.q);
  const it = row.it;
  const kind = row.kind === "top" ? srKind(it).toLowerCase() : row.kind;
  if (kind === "artist") { leave(); return openArtistByName(clean(it.title)); }
  if (kind === "composer") { leave(); return openComposerByName(clean(it.title)); }
  if (kind === "album") { leave(); return openAlbumByName(clean(it.title), clean(it.subtitle)); }
  if (kind === "track") return suggestTrackActions(row);
  // Anything else: the full results
  sInput.value = row.q;
  leave();
  openSearch(row.q);
}

// A track's Play Now / Add Next / Queue / Start Radio, as on the results page.
// The menu opens beside the list, which stays, with the track marked, so more
// than one can be played or queued.
function suggestTrackActions(row) {
  const t = clean(row.it.title);
  const which = row.section ? { section: row.section, index: row.index } : { top: true };
  // Back to the box, for the arrow keys; not on phones, where the keyboard would pop up.
  const back = () => { if (Suggest.open && !(window.matchMedia && matchMedia("(pointer: coarse)").matches)) sInput.focus({ preventScroll: true }); };
  const play = (action) => async () => {
    if (!S.zoneId) return toast("Pick a zone first");
    setBusy(true);
    try {
      const res = await api("/api/search-action", { session: S.session, zone_id: S.zoneId, query: row.q, ...which, title: row.it.title, action });
      feedback(res, `${action}: ${t}`);
    } catch (e) { toast(e.message); }
    finally { setBusy(false); }
  };
  Suggest.keep = true;
  Suggest.active = Suggest.rows.indexOf(row);
  sBox.querySelectorAll(".sg-opt").forEach((o, i) => {
    o.classList.toggle("active", i === Suggest.active);
    o.setAttribute("aria-selected", String(i === Suggest.active));
  });
  sInput.setAttribute("aria-activedescendant", `sg-${Suggest.active}`);
  const entries = PLAY_ACTIONS.map((a) => ({ title: a, run: () => { back(); play(a)(); } }));
  entries.push(toPlaylistEntry({ title: t, artist: clean(row.it.subtitle) }));
  actionMenu($(`#sg-${Suggest.active}`), t, entries, { beside: sBox, onDismiss: back });
}

sInput.addEventListener("input", scheduleSuggest);
sInput.addEventListener("focus", () => { if (!Suggest.open) scheduleSuggest(); });
// Phones: while the box is in use it takes the whole top bar (the menu button
// and title step aside; CSS) and Cancel shows, which clears it and puts the
// bar back. On wider screens the class changes nothing.
const topbar = $(".topbar");
function setSearching(on) { topbar.classList.toggle("searching", on); renderTabs(); }
sInput.addEventListener("focus", () => setSearching(true));
// Closed a moment after the box loses focus, so a tap on a row or Cancel (phones) lands first
sInput.addEventListener("blur", () => setTimeout(() => {
  if (document.activeElement === sInput || Suggest.keep) return;
  closeSuggest();
  setSearching(false);
}, 150));
// Kept open for a track's menu: a click outside the list, the box and the menu closes it
document.addEventListener("pointerdown", (e) => {
  if (!Suggest.keep || $("#searchForm").contains(e.target) || popEl.contains(e.target)) return;
  closeSuggest();
  if (document.activeElement !== sInput) setSearching(false);
});
const sCancel = $("#searchCancel");
sCancel.addEventListener("mousedown", (e) => e.preventDefault()); // keep the box focused until the click
sCancel.addEventListener("click", () => {
  sInput.value = "";
  closeSuggest();
  sInput.blur();
  setSearching(false);
});
sInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!Suggest.open) { scheduleSuggest(); if (!Suggest.open) return; }
    e.preventDefault();
    const n = Suggest.rows.length;
    if (!n) return;
    Suggest.active = e.key === "ArrowDown" ? (Suggest.active + 1) % n : Suggest.active <= 0 ? n - 1 : Suggest.active - 1;
    renderSuggest();
    const el = $(`#sg-${Suggest.active}`);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter" && Suggest.open && Suggest.active >= 0) {
    e.preventDefault();
    chooseSuggestion(Suggest.rows[Suggest.active]);
  } else if (e.key === "Escape" && Suggest.open) {
    e.preventDefault();
    e.stopPropagation(); // only the list closes, not other panels
    closeSuggest();
  } else if (e.key === "Tab") closeSuggest();
});
// Clicks in the list keep the box focused (no blur, so the list stays until a row is picked)
sBox.addEventListener("mousedown", (e) => e.preventDefault());
sBox.addEventListener("click", (e) => {
  if (e.target.closest("[data-sg-clear]")) { lsSet(RECENT_KEY, "[]"); return closeSuggest(); }
  const o = e.target.closest("[data-sg]");
  if (o) chooseSuggestion(Suggest.rows[Number(o.dataset.sg)]);
});
