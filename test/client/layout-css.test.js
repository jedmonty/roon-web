"use strict";
// Layout rules that live in app.css. The simulated browser does no layout, so
// these check the rules themselves: which columns join as tables widen and in
// what order, which pages use the full width, and the genre mosaic.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");

// Every "@container <name> (min-width: Npx) { … .f-xxx { display: block; } }" → [N, column]
function columnSteps(name) {
  const re = new RegExp(`@container ${name} \\(min-width: (\\d+)px\\) \\{([^\\n]*)\\}`, "g");
  return [...css.matchAll(re)].map((m) => [Number(m[1]), (/\.(f-\w+) \{ display: block; \}/.exec(m[2]) || [])[1]]);
}

for (const [table, page] of [["ftable", "My Tracks"], ["htable", "History"]]) {
  test(`${page}: Year, Plays, Last played and Format join in that order as the table widens`, () => {
    const steps = columnSteps(table);
    assert.deepEqual(steps.map((s) => s[1]), ["f-year", "f-plays", "f-last", "f-format", ...(table === "ftable" ? ["f-size"] : [])]);
    const widths = steps.map((s) => s[0]);
    assert.deepEqual(widths, [...widths].sort((a, b) => a - b), "each needs more room than the one before");
    assert.match(css, new RegExp(`\\.${table === "ftable" ? "ftable" : "htable"} \\{[^}]*container: ${table} / inline-size`), "measured from the table's own width (live on resize)");
  });
}

test("each step adds exactly one column width to the grid", () => {
  const re = /@container ftable \(min-width: \d+px\) \{ \.fhead, \.frow \{ --fx: ([^;]*); \}/g;
  const counts = [...css.matchAll(re)].map((m) => m[1].trim().split(/\s+/).length);
  assert.deepEqual(counts, [1, 2, 3, 4]);
  // Size, on the Tracks page only: other tables have no such cells, so they mustn't make room for one
  const size = /@container ftable \(min-width: \d+px\) \{ \.sized \.fhead, \.sized \.frow \{ --fx: ([^;]*); \} \.sized \.f-size \{ display: block; \} \}/.exec(css);
  assert.equal(size[1].trim().split(/\s+/).length, 5);
});

test("extra columns are hidden until there's room, and on phones", () => {
  assert.match(css, /\.f-x \{ display: none;/);
  assert.match(css, /@media \(max-width: 820px\) \{[\s\S]*?\.f-artist, \.f-album, \.f-len, \.frow \.f-x \{ display: none; \}/);
  assert.match(css, /\.h-when, \.h-pct, \.h-len, \.h-artist, \.h-album, \.hrow \.f-x \{ display: none; \}/);
});

test("Playlists and Folders use widths up to 2200px, as does History's table; Home, Discover, Genres, a genre's page, Albums, Artists, Composers and Tracks any width (Tracks' table less, on a wide window)", () => {
  assert.match(css, /\.page\.wide \{ max-width: 2200px; \}/);
  assert.match(css, /@media \(min-aspect-ratio: 16\/9\) \{ \.page\.full \.ftable \{ max-width: 1500px; \} \}/, "Tracks' table, on a wide window: every column, without gaps between them");
  assert.match(css, /\.page\.home, \.page\.genre-page, \.page\.full \{ max-width: none; padding-left: 24px; padding-right: 24px; \}/);
  assert.match(css, /\.page\.genre-page, \.page\.full \{ padding-left: 16px; padding-right: 16px; \}/, "phones");
  assert.match(css, /\.page\.full \.grid \{ grid-template-columns: repeat\(auto-fill, minmax\(max\(150px, 5\.2vw\), 1fr\)\); \}/, "more covers, and slowly bigger ones from about 2900px");
  assert.ok(css.indexOf(".page.full .grid {") > css.indexOf(".page.wide .grid {"), "a full page is also a wide one: the later rule counts");
  assert.match(css, /\.page\.wide\.discover \{ --g: 24px; max-width: none; padding: 4px var\(--g\) 48px; \}/);
  assert.match(css, /\.page\.wide\.genres \{ --g: 24px; max-width: none; padding: 4px var\(--g\) var\(--g\); \}/);
  assert.match(css, /\.page\.history \{ max-width: none; \}/, "its left edge is where the other pages' is");
  assert.match(css, /\.htable \{ max-width: 2200px;/);
  assert.match(css, /\.page\.wide \.grid \{ grid-template-columns: repeat\(auto-fill, minmax\(150px, 1fr\)\)/, "fixed-size covers: wider shows more");
});

test("a wide window: the page's title, buttons and filter box sit in the top bar, beside the search box and past the back and forward buttons", () => {
  const wide = /\n@media \(min-width: 1200px\) \{\n  \.topbar([\s\S]*?)\n\}/.exec(css)[1];
  assert.match(wide, /\.page > :is\(\.home-head, \.title-row, \.page-title\) \{\s*position: fixed; top: 0; left: calc\(var\(--side-w\) \+ 24px\); right: calc\(304px \+ var\(--dock-w\)\); height: 56px;/);
  assert.match(wide, /\.main:has\(\.back-btn:not\(\[hidden\]\)\) \.page > :is\([^{]*\{ left: calc\(var\(--side-w\) \+ 112px\); \}/);
  assert.match(wide, /\.lib-filter \{[^}]*flex: 0 1000 260px;/, "the filter box gives way before the title is cut short");
  assert.match(wide, /\.topbar-title \{ visibility: hidden; \}/, "the title isn't there twice");
});

test("in a wide window the name of an album or artist, with its buttons, is in the top bar too, in the page's own colours", () => {
  const wide = /\n@media \(min-width: 1200px\) \{\n  \.page:has\(\.hero\)([\s\S]*?)\n\}/.exec(css)[1];
  assert.match(wide, /^ \{ margin: 0; padding: 0 24px 48px; \}/, "the other pages' left edge");
  assert.match(wide, /\.hero \.hero-titlerow \{ position: fixed; top: 0; left: calc\(var\(--side-w\) \+ 24px\); right: calc\(304px \+ var\(--dock-w\)\); height: 56px;[^}]*color: var\(--text\);/);
  assert.match(wide, /\.main:has\(\.back-btn:not\(\[hidden\]\)\) \.hero \.hero-titlerow \{ left: calc\(var\(--side-w\) \+ 112px\); \}/);
  assert.match(wide, /\.hero-title \{[^}]*font-size: 38px; line-height: 56px;[^}]*text-shadow: none; white-space: nowrap;[^}]*text-overflow: ellipsis;/);
  assert.match(wide, /\.fav-toggle:not\(\.on\) \{ color: var\(--muted\); \}/, "not white on white");
  assert.match(wide, /\.topbar-title \{ visibility: hidden; \}/);
});

test("Home beyond a phone: the counts are a line of text, and its sections have no grey boxes", () => {
  const m = /@media \(min-width: 821px\) \{\n  \.stats \{ display: flex;([\s\S]*?)\n\}/.exec(css);
  assert.ok(m);
  assert.match(m[1], /\.home \.panel\.light \{ padding: 0; background: none; \}/);
});

test("the player bar takes dark mode's colours under Now Playing", () => {
  assert.match(css, /\nbody\.np-showing \.player, :root\[data-theme="dark"\] \{/);
});

test("the Genres mosaic has the columns and rows genre-tiles.js picks, and names grow with their tile", () => {
  assert.match(css, /\.genre-grid \{ display: grid; gap: var\(--g\); grid-template-columns: repeat\(var\(--n, 4\), minmax\(0, 1fr\)\); grid-auto-rows: var\(--row, 200px\); \}/);
  assert.match(css, /\.genre-grid \.tile \{ aspect-ratio: auto; container-type: size; \}/);
  assert.match(css, /\.genre-grid \.tile span \{[^}]*font-size: clamp\(16px, 12cqmin, 64px\);/);
});

test("scrolling across: the page as high as the window, a strip sized from outside, rows of covers and a wall sized from its height", () => {
  assert.match(css, /\.page:is\(\.full, \.genre-page\):has\(\.hstrip\) \{ height: 100%; min-height: 460px; display: flex; flex-direction: column;/);
  assert.match(css, /\.hstrip \{ --ct: 70px; --h: 100cqb; flex: 1; min-height: 260px; display: flex; [^}]*overflow: auto hidden; container-type: size;/, "its size never comes from what's in it");
  assert.match(css, /\.page\.full \.hstrip > \.grid \{[^}]*grid-auto-flow: column; grid-template-rows: repeat\(var\(--rows, 2\), minmax\(0, 1fr\)\);\s*grid-auto-columns: calc\(\(var\(--h\) - \(var\(--rows, 2\) - 1\) \* 22px\) \/ var\(--rows, 2\) - var\(--ct\)\); gap: 22px; \}/, "down the rows, then across; a column as wide as its covers");
  assert.match(css, /\.hstrip \.card-text \{ height: var\(--ct\); overflow: hidden; \}/, "names take the same room on every card");
  assert.match(css, /\.hstrip > :is\(\.wall, \.gmosaic\) > \* \{ --sq: calc\(\(var\(--h\) - \(var\(--n\) - 1\) \* var\(--g\)\) \/ var\(--n\)\); height: 100%; \}/);
  assert.match(css, /\.hstrip \.wblock \{ grid-template-columns: none; grid-template-rows: repeat\(var\(--n\), var\(--sq\)\); grid-auto-columns: var\(--sq\); \}/);
});

test("the image wall: squares as wide as --n of them fit, and blocks whose height is known before they're drawn", () => {
  assert.match(css, /\.wall \{ --g: 8px; container-type: inline-size; [^}]*overflow-anchor: none; \}/, "wall.js keeps your place itself");
  assert.match(css, /\.wall > \* \{ --sq: calc\(\(100cqi - \(var\(--n\) - 1\) \* var\(--g\)\) \/ var\(--n\)\); \}/);
  assert.match(css, /\.wblock \{[^}]*grid-template-columns: repeat\(var\(--n\), minmax\(0, 1fr\)\); grid-auto-rows: var\(--sq\); content-visibility: auto; \}/);
  assert.match(css, /\.wl \{[^}]*font: 600 calc\(var\(--sq\) \* \.56\)\/1 var\(--serif\);/, "a letter fits a square of any size");
  assert.match(css, /\n\.wl\.year \{ font-size: calc\(var\(--sq\) \* \.34\);/, "…and so does 1994");
  assert.match(css, /\.view:has\(\.wall\) \.fsortbar \{ box-shadow: 1px 0 var\(--bg\), -1px 0 var\(--bg\); \}/, "no pictures past the ends of the bar");
  assert.match(css, /\.view:has\(\.wall\) \{ scrollbar-gutter: stable; \}/, "the same width, and so the same wall, while it's redrawn");
  assert.match(css, /@media \(max-width: 820px\) \{ \.wall \{ --g: 4px; \} \}/);
  assert.match(css, /\n\.wt:focus-visible::after \{[^}]*inset: 0; border: 3px solid #fff;/, "the keyboard's place shows inside the picture: around it, it would be cut off");
});

test("Settings: the groups in as many columns as fit, none split over two; the versions side by side", () => {
  assert.match(css, /\.choice-groups \{ columns: 400px; /);
  assert.match(css, /\.choice-group \{ break-inside: avoid; /);
  assert.match(css, /\.set-list \{[^}]*grid-template-columns: repeat\(auto-fit, minmax\(280px, 1fr\)\);/);
});

test("the heart and image wall buttons stay together when a long title takes the whole row", () => {
  assert.match(css, /\.title-btns \{ display: flex; gap: 4px; flex: none; \}/);
});

test("genre photos: every look offered in Settings has its styles, and only Violet and Warm colour them", () => {
  const offered = [...fs.readFileSync(path.join(__dirname, "..", "..", "public", "js", "choices.js"), "utf8").match(/id: "genrephotos"[\s\S]*?list: \(\) => (\[\[.*?\]\])/)[1].matchAll(/\["(\w+)",/g)].map((m) => m[1]);
  const looks = Object.fromEntries([...css.matchAll(/:root\[data-genre-photos="(\w+)"\] :is\(\.gfy-grid, \.k-genre\) \{([^}]*)\}/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(Object.keys(looks).sort(), offered.filter((x) => x !== "bw").sort());
  const normal = /\n\.gfy-grid, \.k-genre \{([^}]*)\}/.exec(css)[1]; // black and white
  const of = (block, name) => (new RegExp(`--gp-${name}: ([^;]*);`).exec(block) || new RegExp(`--gp-${name}: ([^;]*);`).exec(normal))[1];
  for (const n of ["photo", "tint", "blend", "shade", "ink", "empty"]) {
    assert.ok(of(normal, n), `black and white sets ${n}`);
    assert.match(css, new RegExp(`var\\(--gp-${n}\\)`), `${n} is used`);
  }
  assert.match(of(normal, "photo"), /grayscale\(1\)/);
  assert.equal(of(normal, "tint"), "transparent");
  for (const grey of [normal, looks.colour]) { // greys only: no tint of its own
    for (const [, r, g, b] of grey.matchAll(/rgba\((\d+), (\d+), (\d+)/g)) assert.ok(r === g && g === b, `${r}, ${g}, ${b} is a grey`);
  }
  for (const look of ["faded", "colour"]) assert.doesNotMatch(of(looks[look], "photo"), /grayscale|sepia/, `${look} keeps the photo's colours`);
  assert.equal(of(looks.violet, "tint"), "rgba(122, 112, 210, .38)", "Violet is the look it always had");
});

test("genre photos: every place that shows them has the chosen look: the same photo and the same tint", () => {
  // the tiles (the Genres page, Genres for you) and Discover's genres
  assert.match(css, /\n\.tile img, \.k-genre \.dt-art \{ filter: var\(--gp-photo\); \}/);
  const tint = /\n\.tile::before, \.k-genre \.dt-pic::after \{([^}]*)\}/.exec(css)[1];
  assert.match(tint, /inset: 0;.*background: var\(--gp-tint\); mix-blend-mode: var\(--gp-blend\);/);
  assert.match(tint, /pointer-events: none;/, "the pictures under it can still be clicked");
  // no second recipe for one of them
  assert.equal(css.match(/filter: var\(--gp-/g).length, 1);
  assert.equal(css.match(/var\(--gp-tint\)/g).length, 1);
  for (const rule of [".tile img", ".dt-art"]) {
    for (const [, body] of css.matchAll(new RegExp(`\\n *${rule.replace(".", "\\.")} \\{([^}]*)\\}`, "g"))) assert.doesNotMatch(body, /filter:/, rule);
  }
});

test("a genre's title row: Play now goes to a line of its own on a phone instead of off the edge", () => {
  assert.match(css, /@media \(max-width: 820px\) \{ \.title-row:has\(\.split\) \{ flex-wrap: wrap;/);
  assert.doesNotMatch(css, /\.title-row \.split[^{]*\{[^}]*(background|color|height|padding|font)/, "and it looks like Play now on every other page");
});

test("a genre's shelves: the heading and its buttons on one line, artists round", () => {
  assert.match(css, /\n\.shelf-head \{ display: flex;/);
  assert.match(css, /\n\.strip-card\.round \.art \{ border-radius: 50%;/);
});

test("names on the image wall's pictures: hidden until you point at one, reach it with the keyboard, or its picture is missing", () => {
  assert.match(css, /\n\.wt-name \{ position: absolute; inset: auto 0 0;[^}]* opacity: 0;[^}]*linear-gradient\(transparent, rgba\(8, 8, 8, \.84\)\)/, "over a dark fade");
  assert.match(css, /\n\.wt:is\(:hover, :focus-visible, :not\(:has\(img\)\)\) > \.wt-name \{ opacity: 1; \}/);
  assert.match(css, /\n\.wt-name \{[^}]*color: #fff;/, "white in light mode too: it's on the picture");
  assert.match(css, /\n\.wt-name b \{[^}]*-webkit-line-clamp: 3; \}/, "a long title takes more lines");
});

test("cover strips (Home, genre pages) fit whole covers: 3 to 16 across", () => {
  const ns = [...css.matchAll(/\.home \.strip, \.genre-page \.strip \{ --n: (\d+);/g)].map((m) => Number(m[1]));
  assert.deepEqual(ns, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
});

test("the strips of Home and a genre's page show more covers on wider screens, and fewer than fit share the row", () => {
  const ns = [...css.matchAll(/@media \(min-width: (\d+)px\) \{ \.home \.strip, \.genre-page \.strip \{ --n: (\d+);/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.equal(ns.length, 14);
  assert.deepEqual(ns.map((n) => n[0]), ns.map((n) => n[0]).sort((a, b) => a - b), "wider shows more");
  assert.match(css, /\.home \.strip, \.genre-page \.strip \{ --fit: min\(var\(--n\), var\(--count, 99\)\);/);
});

test("Home puts Daily Mixes and Zones side by side when there's room, and its genres in one row on very wide screens", () => {
  const pair = /@media \(min-width: 1500px\) \{\s*\.page\.home \{ display: flex; flex-wrap: wrap;([\s\S]*?)\n\}/.exec(css);
  assert.ok(pair, "the sections wrap, so the two share a row only if both fit");
  assert.match(pair[1], /\.page\.home > \* \{ flex: 1 1 100%;/, "the others take a whole row");
  assert.match(pair[1], /#mixesSec \{ flex: var\(--count, 7\) 1 calc/);
  assert.match(pair[1], /#zonesSec \{ flex: var\(--half, 2\) 1 calc/);
  assert.match(css, /@media \(min-width: 2900px\) \{[^\n]*\n\s*\.home-gfy \{ grid-template-columns: none; grid-auto-flow: column;/);
});

test("less motion: transitions and animations stop, spinners keep turning slowly, no hover zoom", () => {
  const m = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css);
  assert.ok(m, "a reduced-motion block");
  assert.match(m[1], /transition-duration: \.01ms !important/);
  assert.match(m[1], /animation-duration: \.01ms !important/);
  assert.match(m[1], /\.spinner[^{]*\{ animation-duration: 1\.6s !important; animation-iteration-count: infinite !important; \}/);
  assert.match(m[1], /\.tile:hover img[^{]*\{ transform: none; \}/);
});

test("History's artist and album stop at two lines, so rows stay short at medium widths", () => {
  // The links are buttons, which wrap inside themselves: they're limited too
  assert.match(css, /\.h-artist, \.h-album, \.h-artist \.link, \.h-album \.link \{[^}]*-webkit-line-clamp: 2;/);
});

test("phones show the library counts as one slim row, without icons", () => {
  assert.match(css, /@media \(max-width: 820px\) \{[\s\S]*?\.stats \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);[\s\S]*?\.stat svg \{ display: none; \}/);
});

test("phones: the search box text is 16px (no zoom on tap in iOS), and while searching it takes the whole bar with Cancel", () => {
  const phone = [...css.matchAll(/@media \(max-width: 820px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.match(phone, /\.search input \{[^}]*font-size: 16px;/);
  assert.match(phone, /\.topbar\.searching #menuBtn, \.topbar\.searching \.back-btn, \.topbar\.searching \.topbar-title \{ display: none; \}/);
  assert.match(phone, /\.topbar\.searching \.search \{ max-width: none;/);
  assert.match(phone, /\.topbar\.searching \.search-cancel \{ display: block; \}/);
  assert.match(css, /\.search-cancel \{ display: none;/, "no Cancel on wider screens");
});

test("phones: the closed side menu casts no shadow along the screen's edge", () => {
  const phone = [...css.matchAll(/@media \(max-width: 820px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.doesNotMatch(/\.sidebar \{([^}]*)\}/.exec(phone)[1], /box-shadow/);
  assert.match(phone, /\.sidebar\.open \{[^}]*box-shadow: var\(--shadow\);/);
});

test("zones panel: volume and buttons go beside the zone where there's space, below it on phones; its Group and Sleep pages stay narrow", () => {
  const at = (px) => new RegExp(`@media \\(min-width: ${px}px\\) \\{\\n  \\.popover\\.zones([\\s\\S]*?)\\n\\}`).exec(css)[1];
  assert.match(at(700), /^:has\(\.room\) \{ width: min\(700px, calc\(100vw - 24px\)\); max-width: none; \}/);
  assert.match(at(700), /\.room \{ display: grid; grid-template-columns: minmax\(0, 1fr\) 300px;/);
  assert.match(at(1040), /^:has\(\.room\) \{ width: 960px; \}/);
  assert.match(at(1040), /\.room \{ grid-template-columns: minmax\(0, 1fr\) 260px 272px;/);
  assert.match(at(1040), /\.room-acts \{ grid-column: 3;/);
  assert.match(css, /\n\.popover\.zones \{ width: min\(380px, calc\(100vw - 24px\)\);/);
  assert.match(css, /\n\.room \{ padding: 4px 0 10px; \}/, "one under the other otherwise");
  assert.match(css, /\.zitem \.zname \{ display: flex; \}/, "a long zone name is cut short, not run over the play button");
});

test("DSP popup: the engine's parts go beside the presets where there's space; without parts it stays narrow", () => {
  const wide = /@media \(min-width: 700px\) \{\n  \.popover\.dsp([\s\S]*?)\n\}/.exec(css)[1];
  assert.match(wide, /^:has\(\.dsp-parts\) \{ width: 660px; max-width: none; \}/);
  assert.match(wide, /\.dsp-cols:has\(\.dsp-parts\) \{ display: grid; grid-template-columns: 280px minmax\(0, 1fr\); \}/);
  assert.match(css, /\n\.popover\.dsp \{ min-width: 260px; max-width: min\(340px, calc\(100vw - 24px\)\); \}/);
});

const phoneCss = [...css.matchAll(/@media \(max-width: 820px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");

test("phones: tabs along the bottom, and what covers the page stops above them and the player bar", () => {
  assert.match(css, /\n\.tabbar \{ display: none; \}/, "no tabs on wider screens");
  assert.match(phoneCss, /\.tabbar \{[^}]*display: grid;[^}]*env\(safe-area-inset-bottom\)/);
  assert.match(phoneCss, /\.app \{ grid-template-columns: minmax\(0, 1fr\); grid-template-rows: 1fr var\(--player-h\) var\(--tabs-h\);/);
  for (const sel of [/\.drawer \{([^}]*)\}/, /\.nowplaying \{ position([^}]*)\}/, /\.toast \{([^}]*)\}/]) {
    assert.match(sel.exec(css)[1], /var\(--player-h\) \+ var\(--tabs-h\)/, String(sel));
  }
});

test("phones: the slim bar keeps play, next and the zone; the rest shows with Now Playing, in buttons big enough for a finger", () => {
  const hidden = /body:not\(\.np-showing\) \.player :is\(([^{]*)\) \{ display: none; \}/.exec(phoneCss)[1];
  for (const gone of [".seek", ".crystal-btn", ".dsp-btn", "#radioBtn", "#volBtn", "shuffle", "loop", "previous", "queue"]) assert.ok(hidden.includes(gone), gone);
  for (const stays of ["playpause", "next", "zone-btn", "np-mini"]) assert.ok(!hidden.includes(stays), stays);
  assert.match(phoneCss, /\.tbtn, \.player \.icon-btn \{ width: 44px; height: 44px; \}/);
  // Every control hidden from the slim bar has a place in the full one (the queue is at the top of Now Playing)
  for (const placed of ['[data-ctl="shuffle"]', '[data-ctl="previous"]', '[data-ctl="loop"]', ".crystal-btn", ".dsp-btn", "#radioBtn", "#volBtn"]) {
    assert.ok(phoneCss.includes(`.player ${placed} { grid-area:`), placed);
  }
});

test("touch screens always show the … on a cover (they can't hover), big enough for a finger", () => {
  assert.match(css, /@media \(hover: none\) \{\s*:is\(\.card, \.dt\) \.hover-play \{ display: none; \}\s*\.cover-more \{[^}]*opacity: 1;/);
  assert.match(css, /\n\.cover-more \{[^}]*width: 44px; height: 44px;/);
});
