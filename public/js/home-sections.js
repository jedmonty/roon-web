"use strict";
// Roon Web: Home's sections: which show and in what order (yours to arrange),
// Roon's Daily Mixes, and an album picked at random.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ---------- arranging Home ---------- */

// In their usual order. home.js draws them.
const HOME_SECTIONS = [
  { id: "stats", name: "Library counts" },
  { id: "activity", name: "Recent activity" },
  { id: "mixes", name: "Daily Mixes" },
  { id: "zones", name: "Zones" },
  { id: "genres", name: "Genres for you" },
  { id: "start", name: "Start somewhere" },
];
const HOME_KEY = "roonweb.home";
// Every section, as arranged in this browser: [{ id, name, shown }]. One that was added to
// Roon Web after you arranged them comes after the section it normally follows.
function homeLayout() {
  let saved = {};
  try { saved = JSON.parse(lsGet(HOME_KEY) || "{}") || {}; } catch {}
  const known = (ids) => (Array.isArray(ids) ? [...new Set(ids)].filter((id) => HOME_SECTIONS.some((s) => s.id === id)) : []);
  const order = known(saved.order), hidden = known(saved.hidden);
  HOME_SECTIONS.forEach((s, i) => {
    if (!order.includes(s.id)) order.splice(i ? order.indexOf(HOME_SECTIONS[i - 1].id) + 1 : 0, 0, s.id);
  });
  return order.map((id) => ({ ...HOME_SECTIONS.find((s) => s.id === id), shown: !hidden.includes(id) }));
}
const homeShows = (id) => homeLayout().some((s) => s.id === id && s.shown);
function saveHomeLayout(layout) {
  const usual = layout.every((s, i) => s.shown && s.id === HOME_SECTIONS[i].id);
  lsSet(HOME_KEY, usual ? "" : JSON.stringify({ order: layout.map((s) => s.id), hidden: layout.filter((s) => !s.shown).map((s) => s.id) }));
  if (cur() && cur().kind === "home") {
    const top = view.scrollTop;
    renderHome();
    view.scrollTop = top;
  }
  patchInPlace(popEl, arrangeHTML());
}

function arrangeHTML() {
  const layout = homeLayout();
  const move = (s, by, ic, what, off) => `<button class="icon-btn" data-home-move="${by}" data-home-id="${s.id}" aria-label="Move ${esc(s.name)} ${what}" title="Move ${what}" ${off ? "disabled" : ""}>${icon(ic)}</button>`;
  return `<div class="pop-title">Arrange Home</div>
    ${layout.map((s, i) => `<div class="arr-row${s.shown ? "" : " off"}">
      <label><input type="checkbox" data-home-show="${s.id}"${s.shown ? " checked" : ""}><span>${esc(s.name)}</span></label>
      ${move(s, -1, "up", "up", i === 0)}${move(s, 1, "down", "down", i === layout.length - 1)}
    </div>`).join("")}
    <button class="menu-item" data-home-reset ${lsGet(HOME_KEY) ? "" : "disabled"}>${icon("refresh")}<span>Show everything, in the usual order</span></button>`;
}
ACTIONS["arrange-home"] = (a) => (S.pop && S.pop.kind === "arrange" ? closePopover() : openPopover(a, "arrange", arrangeHTML()));

popEl.addEventListener("change", (e) => {
  const id = e.target.dataset.homeShow;
  if (id) saveHomeLayout(homeLayout().map((s) => (s.id === id ? { ...s, shown: e.target.checked } : s)));
});
popEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-home-move], [data-home-reset]");
  if (!b) return;
  if (b.dataset.homeReset !== undefined) return saveHomeLayout(HOME_SECTIONS.map((s) => ({ ...s, shown: true })));
  const layout = homeLayout(), i = layout.findIndex((s) => s.id === b.dataset.homeId), to = i + Number(b.dataset.homeMove);
  if (!layout[to]) return;
  layout.splice(to, 0, ...layout.splice(i, 1));
  saveHomeLayout(layout);
  // At the top or bottom that button is now off: carry on from the other one.
  if (!popEl.contains(document.activeElement)) popEl.querySelector(`[data-home-id="${b.dataset.homeId}"]:not([disabled])`).focus({ preventScroll: true });
});

/* ---------- Daily Mixes ---------- */

function renderMixes() {
  const sec = $("#mixesSec"), d = Home.mixes;
  if (!sec || !d || !d.mixes || !d.mixes.length) return;
  sec.hidden = false;
  sec.style.setProperty("--count", d.mixes.length); // they share the row (app.css)
  patch($("#mixStrip"), d.mixes.map((m) => stripCard({
    src: thumb(m.image_src, 320), title: m.name, sub: m.with.length ? `With ${m.with.join(", ")}` : "",
    attrs: `data-action="mix-menu" data-key="${esc(m.key)}" aria-haspopup="true"`,
    play: `data-action="play-mix" data-key="${esc(m.key)}"`,
  })).join(""));
}
async function playMix(key, mode, done) {
  if (!S.zoneId) return toast("Pick a zone first");
  setBusy(true);
  try {
    const r = await api("/api/mixes/play", { zone_id: S.zoneId, key, mode });
    toast(done, r.undo);
  } catch (e) { toast(e.message); loadMixes(); }
  finally { setBusy(false); }
}
function loadMixes() {
  api("/api/mixes").then((d) => { Home.mixes = { ...d, at: Date.now() }; renderMixes(); }).catch(() => {});
}
const mixOf = (a) => ((Home.mixes && Home.mixes.mixes) || []).find((m) => m.key === a.dataset.key);

Object.assign(ACTIONS, {
  "play-mix": (a) => { const m = mixOf(a); if (m) playMix(m.key, "now", `Playing ${m.name}`); },
  "mix-menu": (a) => {
    const m = mixOf(a);
    if (!m) return;
    actionMenu(a, m.name, [
      { title: "Play Now", run: () => playMix(m.key, "now", `Playing ${m.name}`) },
      { title: "Add Next", run: () => playMix(m.key, "next", `Add Next: ${m.name}`) },
      { title: "Queue", run: () => playMix(m.key, "queue", `Queued ${m.name}`) },
    ]);
  },
  "mix-scroll": (a) => scrollStrip($("#mixStrip"), a.dataset.dir),
  // An album on Recent activity: its cover's play button
  "play-album": (a) => playFavourites({ kind: "album", key: a.dataset.key, mode: "now" }, `Playing ${a.dataset.title}`),
  // Opens it, so you can see what it is before playing it
  "random-album": async (a) => {
    a.disabled = true;
    setBusy(true);
    try {
      const al = await api("/api/random-album");
      await openAlbumByName(al.title, al.artist);
    } catch (e) { toast(e.message); }
    finally { a.disabled = false; setBusy(false); }
  },
});
