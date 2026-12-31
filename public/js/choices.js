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
    { id: `side-${kind}`, name: album ? "Large cover" : "Large photo", note: "In the split view", needs: wideLayouts, options: [["left", "Left"], ["right", "Right"], ["off", "Off"]],
      get: () => sideCoverState(kind), set: (v) => lsSet(sideCoverKey(kind), v) },
    { id: `turns-${kind}`, name: album ? "Large cover changes" : "Large photo changes", needs: () => wideLayouts() && External.on, options: ON_OFF,
      note: album ? "Between the cover and a mosaic of the album's other pictures, looked up on MusicBrainz and TheAudioDB" : "Between Roon's photo and a mosaic of others",
      get: () => onOff(SidePhotos.on[kind]), set: (v) => { SidePhotos.on[kind] = v === "on"; lsSet(album ? "roonweb.albumpictures" : "roonweb.artistphotos", v); } },
    { id: `art-${kind}`, name: album ? "Cover behind the tracks" : "Photo behind the albums", options: ON_OFF,
      get: () => onOff(listArtOn(kind)), set: (v) => lsSet(listArtKey(kind), v) },
    { id: `blind-${kind}`, name: album ? "Review" : "Biography", options: [["open", "Shown"], ["closed", "Folded away"]],
      get: () => (blindOpen(kind) ? "open" : "closed"), set: (v) => lsSet(blindKey(kind), v) },
  ];
};
// What each list page (Albums, Artists, Composers, Tracks) keeps for itself.
const listChoices = (id) => {
  const sort = LIB_SORTS[id], save = (over) => lsSet(`roonweb.sort.${id}`, JSON.stringify({ ...libSort(id), ...over }));
  return [
    { id: `fav-${id}`, name: "Show", options: [["off", "All"], ["on", "Favourites only"]],
      get: () => onOff(Library.favOn[id]), set: (v) => { Library.favOn[id] = v === "on"; lsSet(`roonweb.fav.${id}`, v); } },
    ...(FULL_WIDTH.has(id) ? [{ id: `wall-${id}`, name: "Layout", options: [["off", id === "albums" ? "Covers and names" : "Photos and names"], ["on", "Image wall"], ...(PLAYS_MOSAIC.has(id) ? [["plays", "Listening mosaic"]] : [])],
      ...(PLAYS_MOSAIC.has(id) ? { note: id === "composers" ? "The mosaic sizes each composer by how often their music is played" : `The mosaic sizes each ${id === "albums" ? "album" : "artist"} by how often its tracks are played` } : {}),
      get: () => layoutOf(id), set: (v) => setLayout(id, v) },
    { id: `sideways-${id}`, name: "Scrolling", options: [["off", "Vertical"], ["on", "Horizontal"]],
      get: () => onOff(Sideways.on[id]), set: (v) => setSideways(id, v === "on") }] : []),
    ...(id === "tracks" ? [{ id: "wall-tracks", name: "Layout", options: [["off", "Table"], ["on", "Listening mosaic"]], note: "The mosaic shows your most played tracks",
      get: () => onOff(Mosaic.on), set: (v) => setTracksMosaic(v === "on") }] : []),
    ...(sort ? [
      { id: `sort-${id}`, name: "Sort by", list: () => Object.entries(sort), get: () => libSort(id).by, set: (by) => save({ by, ...(mostFirst(id, by) ? { asc: false } : {}) }) },
      { id: `order-${id}`, name: "Order", options: [["asc", "Ascending"], ["desc", "Descending"]], get: () => (libSort(id).asc ? "asc" : "desc"), set: (v) => save({ asc: v === "asc" }) },
    ] : []),
  ];
};

// options: shown side by side; list: a drop-down (its options can change);
// number: a field to type one in;
// needs: the choice is greyed out while this is false; button: an action instead.
// A group is everything about one part of the app; `head` starts a part of its own in it.
const CHOICES = [
  { title: "General", rows: [
    { id: "theme", name: "Light or dark mode", options: [["auto", "Same as device"], ["light", "Light"], ["dark", "Dark"]],
      get: () => document.documentElement.dataset.theme || "auto", set: (v) => setTheme(v) },
    { id: "albumcolour", name: "Colour from the playing album", note: "A little of its cover’s colour behind the top of the page and the player bar", options: ON_OFF,
      get: () => onOff(AlbumColour.on), set: (v) => setAlbumColour(v === "on") },
    { id: "wide", name: "Split view", note: "A large cover or photo beside the list on album and artist pages, in a window at least 1200 pixels wide. The button beside the name on those pages turns it on and off too.", options: ON_OFF,
      get: () => onOff(wideLayouts()), set: (v) => lsSet("roonweb.wide", v) },
    { id: "menu", name: "Menu at the left", note: "The button at its top folds it too. Phones have tabs instead.", options: [["full", "Full"], ["folded", "Icons only"]],
      get: () => (menuFolded() ? "folded" : "full"), set: (v) => setMenuFolded(v === "folded") },
    { id: "browsebtns", name: "Back and forward buttons", note: "Under the logo, or at the top on a phone. Automatic shows them in the installed app, and not in a browser, which has its own.", options: [["auto", "Automatic"], ["show", "Show"], ["hide", "Hide"]],
      get: browseBtnsChoice, set: (v) => setBrowseBtns(v) },
    { id: "queuedock", name: "Queue beside the page", note: "In a window at least 1800 pixels wide. The queue button in the player bar shows and hides it too.", needs: () => QueueDock.wide.matches, options: ON_OFF,
      get: () => onOff(QueueDock.on), set: (v) => setQueueOpen(v === "on") },
    { id: "zone", name: "Zone", note: "The one this browser controls", list: () => (S.zones.size ? zonesByName().map((z) => [z.zone_id, z.display_name]) : [["", "No zones"]]),
      get: () => S.zoneId || "", set: (v) => setZone(v) },
    { id: "recent", name: "Recent searches", noteId: "setRecent", button: ["clear-recent", "Clear"] },
  ] },
  { title: "Albums", rows: [{ head: "The list of albums" }, ...listChoices("albums"), { head: "An album’s page" }, ...pageChoices("album")] },
  { title: "Artists", rows: [{ head: "The list of artists" }, ...listChoices("artists"), { head: "An artist’s page" }, ...pageChoices("artist")] },
  { title: "Composers", rows: listChoices("composers") },
  { title: "Tracks", rows: listChoices("tracks") },
  { title: "Now Playing", rows: [
    { id: "npcover", name: "Cover size", options: [["0", "Full"], ["1", "Smaller"], ["2", "In the player bar"]], get: () => String(npCoverSize()), set: (v) => setNpCoverSize(Number(v)) },
    { id: "slideshow", name: "Photo slideshow", options: [["on", "Running"], ["off", "Paused"]], get: () => onOff(NowPlaying.slideshowOn), set: () => toggleSlideshow() },
    { id: "upnext", name: "Up next", note: "The list of what plays next, beside the cover in a window more than 1100 pixels wide. Lyrics take its place while they’re showing.", options: ON_OFF,
      get: () => onOff(NowPlaying.upNextOn), set: (v) => setUpNext(v === "on") },
    { id: "lyrics", name: "Lyrics", note: "Looked up on LRCLIB, which is sent each track’s title, artist, album and length", needs: () => External.on, options: ON_OFF, get: () => onOff(lsGet("roonweb.lyrics") === "on"), set: (v) => setLyrics(v === "on") },
    { id: "quiet", name: "Quiet mode", note: "Dims everything but the photos after 30 seconds", options: ON_OFF, get: () => onOff(NowPlaying.quietOn), set: () => toggleQuiet() },
  ] },
  { title: "Home and Genres", rows: [
    { id: "home", name: "Sections on Home", note: "Which show, and in what order", button: ["arrange-home", "Arrange"] },
    { id: "genreview", name: "A genre’s page", note: "The mosaic has its artists, large, among its albums", options: [["shelves", "Shelves"], ["mosaic", "Mosaic"]],
      get: () => (GenreView.mosaic ? "mosaic" : "shelves"), set: (v) => setGenreView(v) },
    { id: "sideways-genre", name: "A genre’s mosaic scrolls", options: [["off", "Vertically"], ["on", "Horizontally"]],
      get: () => onOff(Sideways.on.genre), set: (v) => setSideways("genre", v === "on") },
    { id: "genrephotos", name: "Genre photos", note: "On the Genres page, in Genres for you and on Discover",
      list: () => [["bw", "Black and white"], ["violet", "Violet"], ["warm", "Warm"], ["faded", "Faded colour"], ["colour", "Full colour"]],
      get: () => document.documentElement.dataset.genrePhotos || "bw",
      set: (v) => { const d = document.documentElement.dataset; if (v === "bw") delete d.genrePhotos; else d.genrePhotos = v; lsSet("roonweb.genrephotos", v); } },
  ] },
];
// Kept by the connector, so the same in every browser.
const SHARED = [
  { id: "external", name: "Enable external sources", options: ON_OFF,
    note: "Photos of artists and more pictures of albums, lyrics, and the check for a newer Deep Roon. Off, Roon Web uses only what Roon has, and works without the internet. The page loads again when you change this.",
    get: () => onOff(External.asked ?? External.on), set: (v) => setExternal(v === "on") },
  { id: "imagecache", name: "Space for saved images", number: { min: 0, max: ImageCache.most, step: 10, unit: "MB" }, needs: () => External.on, useId: "setImageUse",
    note: "Images from external sources are saved as they’re shown, so they come up again quickly, on every device. When the space is full, the ones not shown for longest go. 0 saves none.",
    get: () => (ImageCache.limit === null ? "" : String(ImageCache.limit)), set: setImageCache },
];
const choiceById = (id) => SHARED.find((r) => r.id === id) || CHOICES.flatMap((g) => g.rows).find((r) => r.id === id);

const listOptionsHTML = (c) => c.list().map(([v, label]) => `<option value="${esc(v)}">${esc(label)}</option>`).join("");
function choiceRowHTML(c, group) {
  if (c.head) return `<h4>${esc(c.head)}</h4>`;
  const id = `set-${c.id}`, named = `aria-labelledby="${group} ${id}"`; // "Albums, Sort by"
  const note = c.note || c.noteId ? `<small${c.noteId ? ` id="${c.noteId}"` : ""}>${esc(c.note || "")}</small>` : "";
  const use = c.useId ? `<small id="${c.useId}"></small>` : "";
  const control = c.button ? `<button class="set-btn" data-action="${c.button[0]}">${esc(c.button[1])}</button>`
    : c.list ? `<select data-choice="${c.id}" ${named}></select>`
    : c.number ? `<label class="num-field"><input type="number" inputmode="numeric" min="${c.number.min}" max="${c.number.max}" step="${c.number.step}" data-choice="${c.id}" aria-labelledby="${id}"><span>${esc(c.number.unit)}</span></label>`
    : `<div class="seg" role="radiogroup" ${named}>${c.options.map(([v, text]) =>
      `<label><input type="radio" name="${id}" value="${v}" data-choice="${c.id}"><span>${esc(text)}</span></label>`).join("")}</div>`;
  return `<div class="choice"><div class="choice-name"><span id="${id}">${esc(c.name)}</span>${note}${use}</div>${control}</div>`;
}
function choicesHTML() {
  return `<h2 class="section-title" id="set-shared">For every device</h2>
    <p class="set-intro">Kept by Roon Web itself, so the same in all your browsers.</p>
    <div class="set-shared">${SHARED.map((c) => choiceRowHTML(c, "set-shared")).join("")}</div>
    ${volPresetsHTML()}
    <h2 class="section-title">Your choices</h2>
    <p class="set-intro">Remembered in this browser. Your other devices keep their own.</p>
    <div class="choice-groups">${CHOICES.map((g, i) =>
      `<section class="choice-group" aria-labelledby="set-g${i}"><h3 id="set-g${i}">${esc(g.title)}</h3>${g.rows.map((c) => choiceRowHTML(c, `set-g${i}`)).join("")}</section>`).join("")}</div>
    ${shortcutsHTML()}`;
}

// The keyboard shortcuts (ui.js), listed at the end of the page
const SHORTCUTS = [
  ["Play or pause", "Space"], ["Next track", "Ctrl+K", "Shift+→"], ["Previous track", "Ctrl+J", "Shift+←"],
  ["Volume up", "Ctrl+↑"], ["Volume down", "Ctrl+↓"], ["Mute or unmute", "Ctrl+M", "M"],
  ["Now Playing, open or close", "Ctrl+E"], ["History", "Ctrl+Y"], ["Search", "/"],
  ["Back", "Ctrl+←", "Alt+←", "Backspace"], ["Forward", "Ctrl+→", "Alt+→"],
  ["Undo, while it’s offered", "Ctrl+Z"], ["Close what’s open", "Esc"],
];
const shortcutsHTML = () => `<section class="shortcuts"><h2 class="section-title">Keyboard shortcuts</h2>
    <p class="set-intro">Those with Ctrl are Roon’s own, but for Undo. They work while this page is in front. On a Mac, macOS may keep Ctrl with an arrow for itself.</p>
    <dl class="keys-list">${SHORTCUTS.map(([what, ...keys]) =>
      `<div><dt>${esc(what)}</dt><dd>${keys.map((k) => k.split("+").map((p) => `<kbd>${esc(p)}</kbd>`).join("+")).join(" or ")}</dd></div>`).join("")}</dl></section>`;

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
    if (c.number) { if (!el.dataset.typing) el.value = c.get(); }
    else el.checked = c.get() === el.value;
    el.disabled = !!c.needs && !c.needs();
  }
  $("#setImageUse").textContent = imageCacheUse();
  const n = recentSearches().length;
  $("#setRecent").textContent = n ? `${n} remembered` : "None remembered";
  view.querySelector('[data-action="clear-recent"]').disabled = !n;
}

view.addEventListener("input", (e) => { if (e.target.matches('input[type="number"][data-choice]')) e.target.dataset.typing = "1"; });
view.addEventListener("change", (e) => {
  const id = e.target.dataset && e.target.dataset.choice;
  const c = id && choiceById(id);
  if (!c) return;
  delete e.target.dataset.typing;
  if (e.target.value && e.target.value !== c.get()) c.set(e.target.value);
  showChoices();
});
ACTIONS["clear-recent"] = () => lsSet(RECENT_KEY, "[]");
