"use strict";
// Roon Web: Your choices, on the Settings page: every choice this browser
// remembers, as it is now, to change in one place. Each choice still has its
// own button where it's used; both read and write the same saved value.
// Plain script sharing one global scope with the others; index.html loads them in order.

const ON_OFF = [["on", "On"], ["off", "Off"]];
const onOff = (v) => (v ? "on" : "off");

// The choices album and artist pages each keep for themselves.
const pageChoices = (kind) => {
  const album = kind === "album";
  return [
    { id: `hero-${kind}`, name: "Banner size", options: [["0", "Full"], ["1", "Smaller"], ["2", "Smallest"]],
      get: () => String(heroSize(kind)), set: (v) => lsSet(heroSizeKey(kind), v) },
    { id: `side-${kind}`, name: album ? "Large cover" : "Large photo", note: "In the wide screen layout", needs: wideLayouts, options: [["left", "Left"], ["right", "Right"], ["off", "Off"]],
      get: () => sideCoverState(kind), set: (v) => lsSet(sideCoverKey(kind), v) },
    { id: `art-${kind}`, name: album ? "Cover behind the tracks" : "Photo behind the albums", options: ON_OFF,
      get: () => onOff(listArtOn(kind)), set: (v) => lsSet(listArtKey(kind), v) },
    { id: `blind-${kind}`, name: album ? "Review" : "Biography", options: [["open", "Shown"], ["closed", "Folded away"]],
      get: () => (blindOpen(kind) ? "open" : "closed"), set: (v) => lsSet(blindKey(kind), v) },
  ];
};
const favChoice = (id) => ({
  id: `fav-${id}`, name: FAV_PAGES[id][0].toUpperCase() + FAV_PAGES[id].slice(1), options: [["off", "All"], ["on", "Favourites only"]],
  get: () => onOff(Library.favOn[id]), set: (v) => { Library.favOn[id] = v === "on"; lsSet(`roonweb.fav.${id}`, v); },
});
const wallChoice = (id) => ({
  id: `wall-${id}`, name: `${FAV_PAGES[id][0].toUpperCase()}${FAV_PAGES[id].slice(1)} shown as`, options: [["off", id === "albums" ? "Covers and names" : "Photos and names"], ["on", "Image wall"]],
  get: () => onOff(Wall.on[id]), set: (v) => setWall(id, v === "on"),
});
const sortChoices = (kind, name) => {
  const save = (over) => lsSet(`roonweb.sort.${kind}`, JSON.stringify({ ...libSort(kind), ...over }));
  return [
    { id: `sort-${kind}`, name: `Sort ${name} by`, list: () => Object.entries(LIB_SORTS[kind]), get: () => libSort(kind).by, set: (by) => save({ by, ...(mostFirst(kind, by) ? { asc: false } : {}) }) },
    { id: `order-${kind}`, name: `Order of ${name}`, options: [["asc", "Ascending"], ["desc", "Descending"]], get: () => (libSort(kind).asc ? "asc" : "desc"), set: (v) => save({ asc: v === "asc" }) },
  ];
};

// options: shown side by side; list: a drop-down (its options can change);
// needs: the choice is greyed out while this is false
const CHOICES = [
  { title: "General", rows: [
    { id: "theme", name: "Light or dark mode", options: [["auto", "Same as device"], ["light", "Light"], ["dark", "Dark"]],
      get: () => document.documentElement.dataset.theme || "auto", set: (v) => setTheme(v) },
    { id: "wide", name: "Allow wide screen layouts", note: "A large cover or photo beside the list on album and artist pages. A window that’s too narrow for it has the normal layout.", options: ON_OFF,
      get: () => onOff(wideLayouts()), set: (v) => lsSet("roonweb.wide", v) },
    { id: "genrephotos", name: "Genre photos", note: "On the Genres page, in Genres for you, on Discover, and at the top of a genre’s page",
      list: () => [["bw", "Black and white"], ["violet", "Violet"], ["warm", "Warm"], ["faded", "Faded colour"], ["colour", "Full colour"]],
      get: () => document.documentElement.dataset.genrePhotos || "bw",
      set: (v) => { const d = document.documentElement.dataset; if (v === "bw") delete d.genrePhotos; else d.genrePhotos = v; lsSet("roonweb.genrephotos", v); } },
    { id: "zone", name: "Zone", note: "The one this browser controls", list: () => (S.zones.size ? zonesByName().map((z) => [z.zone_id, z.display_name]) : [["", "No zones"]]),
      get: () => S.zoneId || "", set: (v) => setZone(v) },
  ] },
  { title: "Album pages", rows: pageChoices("album") },
  { title: "Artist pages", rows: pageChoices("artist") },
  { title: "Now Playing", rows: [
    { id: "npcover", name: "Cover size", options: [["0", "Full"], ["1", "Smaller"], ["2", "In the player bar"]], get: () => String(npCoverSize()), set: (v) => setNpCoverSize(Number(v)) },
    { id: "slideshow", name: "Photo slideshow", options: [["on", "Running"], ["off", "Paused"]], get: () => onOff(NowPlaying.slideshowOn), set: () => toggleSlideshow() },
    { id: "lyrics", name: "Lyrics", note: "Looked up on LRCLIB, which is sent each track’s title, artist, album and length", options: ON_OFF, get: () => onOff(Lyrics.on), set: (v) => setLyrics(v === "on") },
    { id: "quiet", name: "Quiet mode", note: "Dims everything but the photos after 30 seconds", options: ON_OFF, get: () => onOff(NowPlaying.quietOn), set: () => toggleQuiet() },
  ] },
  { title: "Library lists", rows: [
    ...Object.keys(FAV_PAGES).map(favChoice), ...[...FULL_WIDTH].map(wallChoice),
    ...sortChoices("albums", "albums"), ...sortChoices("artists", "artists"), ...sortChoices("tracks", "tracks"),
  ] },
];
const choiceById = (id) => CHOICES.flatMap((g) => g.rows).find((r) => r.id === id);

const listOptionsHTML = (c) => c.list().map(([v, label]) => `<option value="${esc(v)}">${esc(label)}</option>`).join("");
function choiceRowHTML(c) {
  const id = `set-${c.id}`;
  const label = `<span id="${id}">${esc(c.name)}</span>${c.note ? `<small>${esc(c.note)}</small>` : ""}`;
  const control = c.list
    ? `<select data-choice="${c.id}" aria-labelledby="${id}"></select>`
    : `<div class="seg" role="radiogroup" aria-labelledby="${id}">${c.options.map(([v, text]) =>
      `<label><input type="radio" name="${id}" value="${v}" data-choice="${c.id}"><span>${esc(text)}</span></label>`).join("")}</div>`;
  return `<div class="choice"><div class="choice-name">${label}</div>${control}</div>`;
}
function choicesHTML() {
  return `<h2 class="section-title">Your choices</h2>
    <p class="set-intro">Remembered in this browser. Your other devices keep their own.</p>
    ${CHOICES.map((g) => `<section class="choice-group"><h3>${esc(g.title)}</h3>${g.rows.map(choiceRowHTML).join("")}</section>`).join("")}
    <section class="choice-group"><h3>Home</h3><div class="choice"><div class="choice-name">Sections on Home<small>Which show, and in what order</small></div>
      <button class="set-btn" data-action="arrange-home">Arrange</button></div></section>
    <section class="choice-group"><h3>Search</h3><div class="choice"><div class="choice-name">Recent searches<small id="setRecent"></small></div>
      <button class="set-btn" data-action="clear-recent">Clear</button></div></section>`;
}

// Show every choice as it is now. The controls stay in place (only what's
// picked changes), so the keyboard's place and an open drop-down survive.
// Called when the page is drawn, and whenever a choice is saved (lsSet) or the
// zones change: the light/dark switch, the zone picker and Now Playing can all
// be used while Settings is showing.
function showChoices() {
  if (!view.querySelector("[data-choice]")) return;
  for (const el of view.querySelectorAll("select[data-choice]")) {
    const c = choiceById(el.dataset.choice);
    patch(el, listOptionsHTML(c));
    if (el.value !== c.get()) el.value = c.get();
  }
  for (const el of view.querySelectorAll("input[data-choice]")) {
    const c = choiceById(el.dataset.choice);
    el.checked = c.get() === el.value;
    el.disabled = !!c.needs && !c.needs();
  }
  const n = recentSearches().length;
  $("#setRecent").textContent = n ? `${n} remembered` : "None remembered";
  view.querySelector('[data-action="clear-recent"]').disabled = !n;
}

view.addEventListener("change", (e) => {
  const id = e.target.dataset && e.target.dataset.choice;
  const c = id && choiceById(id);
  if (!c) return;
  if (e.target.value && e.target.value !== c.get()) c.set(e.target.value);
  showChoices();
});
ACTIONS["clear-recent"] = () => lsSet(RECENT_KEY, "[]");
