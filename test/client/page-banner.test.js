"use strict";
// Album and artist pages: the biography / review behind a blind (closed until
// its button, first in the genre row, is pressed; remembered), and the
// banner's size button (full, 35% smaller, half that). Albums and artists
// each remember their own.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { bootClient, makeZone } = require("../helpers/client");

const artistPage = `S.stack = [{ kind: "home" }, makePage({ list: { title: "X", subtitle: "1 Album", count: 1, level: 3, image_key: "b" }, items: [{ title: "A", hint: "list", item_key: "z", image_key: "p" }] }, { hierarchy: "browse", round: true })]; render();`;
const albumPage = `S.stack = [{ kind: "home" }, makePage({ list: { title: "Rumours", subtitle: "Fleetwood Mac", count: 2, level: 3, image_key: "r" }, items: [
  { title: "1. Dreams", hint: "action_list", item_key: "t1" }, { title: "2. Songbird", hint: "action_list", item_key: "t2" }] }, { hierarchy: "browse" })]; render();`;
const deepArtist = { found: true, name: "X", genres: ["Pop"], from: "London", bio: { text: "A long story.", author: "Ann" }, appearances: [], similar: [] };
const deepAlbum = { found: true, year: 1977, label: "Warner", genres: ["Rock"], review: { text: "A classic.", author: "Bo" } };
const routes = { "/api/deep/artist": () => deepArtist, "/api/deep/album": () => deepAlbum };

const blindBtn = (c) => c.$("#deepInfo .blind-btn");
const blindBody = (c) => c.$("#deepBlind");

test("an artist's biography is behind a closed blind; its button, first in the genre row, opens and closes it", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(artistPage);
  await c.until(() => blindBtn(c));
  assert.equal(blindBody(c).hidden, true, "closed by default");
  assert.equal(blindBtn(c).getAttribute("aria-expanded"), "false");
  assert.equal(c.text("#deepInfo .blind-btn"), "Biography");
  // The button and the genre pills share one row, the button first.
  const row = c.$("#deepInfo .deep-row");
  assert.equal(row.firstElementChild, blindBtn(c));
  assert.ok(row.querySelector(".gchip"), "the pills follow it in the same row");
  assert.ok(blindBody(c).querySelector(".lt-body"), "the biography is behind the blind");
  assert.ok(blindBody(c).querySelector(".facts"), "so are From / Active since");
  c.click(blindBtn(c));
  assert.equal(blindBody(c).hidden, false);
  assert.equal(blindBtn(c).getAttribute("aria-expanded"), "true");
  c.click(blindBtn(c));
  assert.equal(blindBody(c).hidden, true);
});

test("the blind's open state is remembered, separately for artists and albums", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(artistPage);
  await c.until(() => blindBtn(c));
  c.click(blindBtn(c));
  assert.equal(c.window.localStorage.getItem("roonweb.blind.artist"), "open");
  c.run("render()"); // the next artist page opens with it open
  await c.until(() => blindBody(c) && !blindBody(c).hidden);
  c.run(albumPage); // albums keep their own: still closed
  await c.until(() => c.text("#deepInfo .blind-btn") === "Review");
  assert.equal(blindBody(c).hidden, true);
  c.click(blindBtn(c));
  assert.equal(c.window.localStorage.getItem("roonweb.blind.album"), "open");
  c.click(blindBtn(c));
  assert.equal(c.window.localStorage.getItem("roonweb.blind.album"), "closed");
  assert.equal(c.window.localStorage.getItem("roonweb.blind.artist"), "open");
});

test("an album's review is behind a blind too; year, label and genres stay visible", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(albumPage);
  await c.until(() => blindBtn(c));
  assert.equal(c.text("#deepInfo .blind-btn"), "Review");
  assert.equal(blindBody(c).hidden, true);
  assert.match(c.text("#deepInfo .album-meta"), /1977/);
  assert.ok(c.$("#deepInfo .deep-row .gchip"));
  assert.match(c.text("#deepBlind"), /A classic\./);
});

test("a long text is set in columns, as many as it fills; an artist's facts are on a line above it", async (t) => {
  const c = await bootClient({ routes: { ...routes, "/api/deep/artist": () => ({ ...deepArtist, active_since: 1994 }) } });
  t.after(c.close);
  // A very long one: blocks of about a screen, each in as many columns; nothing is left out
  c.run('document.body.insertAdjacentHTML("beforeend", `<div id="lt">${longTextHTML({ text: Array.from({ length: 22 }, (_, i) => `${i} ${"y".repeat(990)}`).join("\\n\\n") }, "Biography")}</div>`)');
  const blocks = c.$$("#lt .lt-body");
  assert.deepEqual(blocks.map((b) => b.children.length), [3, 3, 3, 3, 3, 3, 4], "one paragraph left over joins the last");
  assert.deepEqual(c.$$("#lt .lt-body p").map((p) => parseInt(p.textContent, 10)), Array.from({ length: 22 }, (_, i) => i), "in order");
  assert.ok(blocks.every((b) => b.getAttribute("style") === "--cols:5"));
  c.$("#lt").remove();
  const cols = (n) => c.run(`longTextHTML({ text: "x".repeat(${n}) }, "Review")`).match(/--cols:(\d+)"/)[1];
  assert.deepEqual([1, 700, 701, 2100, 6000].map(cols), ["1", "1", "2", "3", "5"], "a short one isn't spread thin");
  c.run(artistPage);
  await c.until(() => c.$("#deepBlind .facts"));
  assert.deepEqual([...c.$("#deepBlind").children].map((e) => e.className), ["facts", "longtext"]);
  assert.deepEqual(c.$$(".facts div").map((e) => [e.querySelector("dt").textContent, e.querySelector("dd").textContent]), [["From", "London"], ["Active since", "1994"]]);
  const css = fs.readFileSync(path.join(__dirname, "../../public/app.css"), "utf8");
  assert.match(css, /\.lt-body \{ max-width: max\(820px, var\(--cols, 1\) \* 560px\); columns: 400px var\(--cols, 1\);/);
});

test("no biography: the note shows without a blind; the genres keep their row", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": () => ({ ...deepArtist, bio: null }) } });
  t.after(c.close);
  c.run(artistPage);
  await c.until(() => c.$("#deepInfo .deep-none"));
  assert.equal(c.$("#deepInfo .blind-btn"), null);
  assert.ok(c.$("#deepInfo .deep-row .gchip"));
});

test("the banner's size button cycles full → 35% smaller → half that → full, remembered", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(albumPage);
  await c.until(() => c.$(".hero .hero-size"));
  const hero = () => c.$(".hero");
  assert.equal(hero().className, "hero", "full size by default");
  c.click(".hero-size");
  assert.ok(hero().classList.contains("size-1"));
  assert.equal(c.window.localStorage.getItem("roonweb.hero.album"), "1");
  c.click(".hero-size");
  assert.ok(hero().classList.contains("size-2") && !hero().classList.contains("size-1"));
  assert.equal(c.$(".hero-size").title, "Make the banner full size");
  c.click(".hero-size");
  assert.equal(hero().className, "hero");
  assert.equal(c.window.localStorage.getItem("roonweb.hero.album"), "0");
  c.click(".hero-size");
  c.run("render()"); // the next album page opens at the size last chosen
  assert.ok(hero().classList.contains("size-1"));
});

test("albums and artists keep their own banner size", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.window.localStorage.setItem("roonweb.hero.album", "2");
  c.run(artistPage);
  await c.until(() => c.$(".hero .hero-size"));
  assert.equal(c.$(".hero").className, "hero artist", "artists still full size");
  c.click(".hero-size");
  assert.equal(c.window.localStorage.getItem("roonweb.hero.artist"), "1");
  assert.equal(c.window.localStorage.getItem("roonweb.hero.album"), "2");
  c.run(albumPage);
  assert.ok(c.$(".hero").classList.contains("size-2"));
});

test("banner sizes are 100%, 65% and 32.5%; the blind's row lets the pills flow after its button (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.hero \{\s*--hs: 1;/);
  assert.match(css, /\.hero\.size-1 \{ --hs: \.65; \}/);
  assert.match(css, /\.deep-row \{ display: flex; flex-wrap: wrap;/);
  assert.match(css, /\.deep-row \.chips \{ display: contents; \}/);
  assert.match(css, /min-height: calc\(340px \* var\(--hs\)\)/);
  assert.match(css, /\.hero-art \{ width: var\(--art-size, calc\(260px \* var\(--hs\)\)\); height: var\(--art-size, calc\(260px \* var\(--hs\)\)\);/);
  assert.match(css, /\.hero\.size-2 \.hero-kicker \{ display: none; \}/, "no ALBUM / ARTIST label at the smallest size");
  // The same gap above, below and left of the cover, at every size; the cover centred.
  assert.match(css, /--hero-gap: calc\(40px \* var\(--hs\)\)/);
  assert.match(css, /padding: var\(--hero-gap\) 48px var\(--hero-gap\) var\(--hero-gap\);/);
  assert.match(css, /\.hero-art \{[^}]*align-self: center;/);
  // The smallest size keeps the middle size's title font; the subtitle (album's artist, artist's
  // album count) moves to the right of the Play button, centred on it.
  assert.match(css, /\.hero\.size-2 \{ --hs: \.325; --ht: \.65; \}/);
  assert.match(css, /\.hero-title \{ font: 600 clamp\(max\(20px, 32px \* var\(--ht\)\), 4\.5vw \* var\(--ht\), 60px \* var\(--ht\)\)/);
  assert.match(css, /\.hero\.size-2 \.hero-text \{ display: grid;[^}]*align-items: center;/);
  assert.match(css, /\.hero\.size-2 \.hero-titlerow \{ grid-row: 1; grid-column: 1 \/ -1;/);
  assert.match(css, /\.hero\.size-2 \.hero-text > \.split \{ grid-row: 2; grid-column: 1; \}/);
  assert.match(css, /\.hero\.size-2 \.hero-text \.hero-sub \{ grid-row: 2; grid-column: 2;/);
});

test("the cover is sized to fill the banner's height at each size", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(albumPage);
  await c.until(() => c.$(".hero .hero-size"));
  // (The simulated browser lays nothing out, so the text beside it measures 0
  // and the cover gets the banner's height less its padding.)
  const size = () => c.$(".hero").style.getPropertyValue("--art-size");
  c.run("document.querySelector('.hero').style.setProperty('--hs', '1'); fitHeroArt()");
  assert.equal(size(), "260px");
  c.run("document.querySelector('.hero').style.setProperty('--hs', '.65'); fitHeroArt()");
  assert.equal(size(), "169px");
  // Taller text beside it wins.
  c.run("Object.defineProperty(document.querySelector('.hero-text'), 'offsetHeight', { value: 120, configurable: true }); document.querySelector('.hero').style.setProperty('--hs', '.325'); fitHeroArt()");
  assert.equal(size(), "120px");
});

test("on a phone the cover is beside the text, at a set size (CSS and fitHeroArt)", async (t) => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  const phone = css.slice(css.indexOf("--art-fixed: 1") - 400);
  assert.match(phone, /\.hero-inner \{[^}]*align-items: center;/);
  assert.doesNotMatch(css, /\.hero-inner \{[^}]*flex-direction: column/, "never above it");
  assert.match(phone, /\.hero\.size-2 \.hero-text \{ display: block; \}/, "smallest: the artist under the title");
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(albumPage);
  const size = () => c.$(".hero").style.getPropertyValue("--art-size");
  c.run("fitHeroArt()");
  assert.notEqual(size(), "");
  c.run("document.querySelector('.hero').style.setProperty('--art-fixed', '1'); fitHeroArt()");
  assert.equal(size(), "", "the picture doesn't grow with the text and squeeze it");
});

test("the cover behind an album's tracks: off at first; the corner button turns it on and off, remembered", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(albumPage);
  await c.until(() => c.$(".list-art-btn"));
  const wrap = () => c.$(".list-wrap");
  const on = () => wrap().hasAttribute("data-art-on");
  assert.equal(wrap().dataset.art, "album");
  assert.ok(wrap().contains(c.$("#listBody")), "behind the track list");
  assert.equal(on(), false, "off by default");
  assert.match(wrap().getAttribute("style"), /--list-art: url\('[^']*r[^']*'\)/, "the album's cover");
  assert.equal(c.$(".list-art-btn").title, "Show the cover behind the tracks");
  c.click(".list-art-btn");
  assert.ok(on());
  assert.equal(c.$(".list-art-btn").getAttribute("aria-pressed"), "true");
  assert.equal(c.$(".list-art-btn").title, "Hide the cover behind the tracks");
  assert.equal(c.window.localStorage.getItem("roonweb.listart.album"), "on");
  c.run("render()"); // every album page opens with it on
  assert.ok(on());
  c.click(".list-art-btn");
  assert.equal(on(), false);
  assert.equal(c.window.localStorage.getItem("roonweb.listart.album"), "off");
});

for (const [kind, html, what] of [["album", albumPage, "cover"], ["artist", artistPage, "photo"]]) {
  test(`a large ${what} beside an ${kind}'s page: the button in its corner steps through right, left and off, remembered`, async (t) => {
    const c = await bootClient({ zones: [makeZone()], routes });
    t.after(c.close);
    c.run(html);
    await c.until(() => c.$(".side-cover"));
    const state = () => { const l = c.$(".page").classList; return !l.contains("side-cover-on") ? "off" : l.contains("side-cover-left") ? "left" : "right"; };
    const big = ".side-cover .side-cover-btn", small = ".hero .side-cover-btn";
    const saved = () => c.window.localStorage.getItem(`roonweb.sidecover.${kind}`);
    assert.equal(state(), "right", "on the right at first");
    const main = c.$(".page-main");
    for (const s of [".hero", "#deepInfo", "#listBody"]) assert.ok(main.contains(c.$(s)), `${s} in the other half`);
    if (kind === "artist") assert.ok(main.contains(c.$("#deepMore")), "Appearances and Similar artists too");
    assert.match(c.$(".side-cover img").getAttribute("src"), /\/api\/image\/[rb]\?w=1500/);
    assert.equal(c.$(big).title, `Move the large ${what} to the left`);
    c.click(big);
    assert.equal(state(), "left");
    assert.equal(saved(), "left");
    assert.equal(c.$(big).title, `Hide the large ${what}`);
    assert.equal(c.document.activeElement, c.$(big));
    c.run("render()");
    assert.equal(state(), "left", "remembered");
    c.click(big);
    assert.equal(state(), "off");
    assert.equal(saved(), "off");
    assert.equal(c.$(small).title, `Show a large ${what} on the right`);
    assert.equal(c.document.activeElement, c.$(small), "focus moves to the button that brings it back");
    c.run(kind === "album" ? artistPage : albumPage);
    assert.equal(state(), "right", "the other kind of page keeps its own setting");
    c.run(html);
    assert.equal(state(), "off");
    c.click(small);
    assert.equal(state(), "right");
  });
}

test("with wide screen layouts turned off in Settings, pages have no large picture and no button for it", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes, storage: { "roonweb.wide": "off", "roonweb.sidecover.album": "left" } });
  t.after(c.close);
  for (const html of [albumPage, artistPage]) {
    c.run(html);
    assert.ok(c.$(".hero-art"), "the banner keeps its own picture");
    assert.equal(c.$(".side-cover, .side-cover-btn, .side-cover-on"), null);
  }
  c.run('lsSet("roonweb.wide", "on")');
  c.run(albumPage);
  assert.ok(c.$(".side-cover-on.side-cover-left"), "back on: where it was");
});

test("the large picture's frame takes the picture's own shape; a page without a picture has none", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(artistPage);
  c.run(`{ const im = document.querySelector(".side-cover img");
    Object.defineProperty(im, "naturalWidth", { value: 1500 }); Object.defineProperty(im, "naturalHeight", { value: 1000 });
    im.dispatchEvent(new Event("load")); }`);
  assert.equal(c.$(".side-cover-box").style.getPropertyValue("--ar"), "1.5000");
  assert.equal(c.$(".page").style.getPropertyValue("--shape"), "1.5000", "a wide one gets more of the page");
  c.run(artistPage.replace('image_key: "b"', "image_key: null"));
  assert.equal(c.$(".side-cover"), null);
  assert.equal(c.$(".side-cover-btn"), null);
});

/* ---------- the artist's large photo takes turns with a mosaic of others ---------- */

// Pictures "load" at once here (jsdom doesn't load any), except ones named dead, or slow and how many ms. Roon's is square.
const loadPictures = `window.Image = function () {
  const im = document.createElement("img");
  Object.defineProperty(im, "naturalWidth", { value: 1600 }); Object.defineProperty(im, "naturalHeight", { get: () => (im.src.includes("wide") ? 800 : 1600) });
  setTimeout(() => im.src && setTimeout(() => im.dispatchEvent(new Event(im.src.includes("dead") ? "error" : "load")), Number((/slow([0-9]+)/.exec(im.src) || [])[1]) || 0));
  return im;
}; SidePhotos.after = { artist: 0, album: 0 }; SidePhotos.every = 1e6;`; // the tests take the turns themselves
const others = { photos: [
  { url: "https://p/one.jpg", credit: "Photo: Ann <b> · CC BY 4.0 · Wikimedia Commons", page: "https://p/about", width: 3000, height: 2000 },
  { url: "https://p/dead.jpg", credit: "TheAudioDB", page: null, width: 2500, height: 2000 },
  { url: "https://p/tall.jpg", credit: "Deezer", page: "javascript:alert(1)", width: 1000, height: 1500 },
  { url: "https://p/wide.jpg", credit: "", page: null, width: null, height: null },
  { url: "https://p/square.jpg", credit: "Deezer", page: null, width: 900, height: 900 },
] };
const asksFor = (c) => c.callsTo("/api/artist-images/largest");
const box = (c) => c.$(".side-cover-box:not(.off)");
const tiles = (c) => [...box(c).querySelectorAll(".photo-mosaic a")];
const isRoon = (c) => !tiles(c).length && /^\/api\/image\/b\?w=1500/.test(box(c).querySelector("img").getAttribute("src"));
// The next picture. A mosaic that happens to get the photos of the one showing is left out, and the turn after
// brings another (nextPhoto, in side-photos.js): so this asks again, as its timer does.
const turn = async (c) => {
  const was = box(c), end = Date.now() + 5000;
  while (box(c) === was) {
    if (Date.now() > end) throw new Error("The picture doesn't change");
    await c.run("nextPhoto(cur())");
    if (box(c) === was) await settle(5);
  }
};

test("an artist's large photo takes turns: Roon's own, then a mosaic of the others, and back", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { ...routes, "/api/artist-images/largest": () => others } });
  t.after(c.close);
  c.run(loadPictures);
  c.run(artistPage);
  assert.ok(isRoon(c), "Roon's own to start with");
  await c.until(() => c.run("!!cur().mosaic"));
  const q = asksFor(c);
  assert.equal(q.length, 1);
  for (let i = 0; i < 3; i++) {
    await turn(c);
    const all = tiles(c), src = all.map((a) => a.querySelector("img").getAttribute("src"));
    assert.ok(all.length >= 2 && all.length <= 4, "two or more");
    assert.equal(new Set(src).size, src.length, "none twice");
    assert.ok(!src.some((s) => /dead|api\/image/.test(s)), "neither one that won't load nor Roon's own");
    const area = all.reduce((n, a) => n + parseFloat(a.style.width) * parseFloat(a.style.height), 0);
    assert.ok(Math.abs(area - 10000) < 5, "together they fill the frame");
    for (const a of all) {
      const name = a.querySelector("img").getAttribute("src");
      assert.equal(a.getAttribute("href"), name.includes("one") ? "https://p/about" : null, "opens where it came from, if that's a web page");
      if (name.includes("one")) assert.equal(a.querySelector(".side-credit").textContent, "Photo: Ann <b> · CC BY 4.0 · Wikimedia Commons");
      if (name.includes("wide")) assert.match(a.title, /1600×800/, "measured here when the connector couldn't");
    }
    assert.ok(box(c).querySelector(".side-cover-btn"), "the button is still there");
    await turn(c);
    assert.ok(isRoon(c));
    assert.equal(box(c).style.getPropertyValue("--ar"), "1.0000");
  }
  c.run("render()");
  assert.ok(isRoon(c));
  assert.equal(asksFor(c).length, 1, "asked once for each visit");
});

// What showed when: [milliseconds since the one before, "roon" or the number in the mosaic]
const watchTurns = `window.turns = []; { let last = null, at = performance.now();
  setInterval(() => { const b = document.querySelector(".side-cover-box:not(.off)"); if (!b || b === last) return;
    const now = b.shownAt || performance.now(); turns.push([Math.round(now - at), b.querySelectorAll(".photo-mosaic a").length || "roon"]); last = b; at = now; }, 5); }`;

test("each picture gets its full time from when it appears, also after one that came late", async (t) => {
  // The others take 500 ms to find; a turn is 300
  const c = await bootClient({ zones: [makeZone()], routes: { ...routes, "/api/artist-images/largest": async () => { await new Promise((r) => setTimeout(r, 500)); return { photos: others.photos.slice(2) }; } } });
  t.after(c.close);
  c.run(loadPictures);
  c.run("SidePhotos.every = 300");
  c.run(watchTurns);
  c.run(artistPage);
  c.run('document.querySelector(".side-cover-box img").dispatchEvent(new Event("load"))');
  await c.until(() => c.run("turns.length") >= 4);
  const [, late, roon, again] = JSON.parse(c.run("JSON.stringify(turns)"));
  assert.ok(late[0] >= 480 && late[1] !== "roon", `the first mosaic as soon as it's ready: ${late}`);
  assert.ok(roon[0] >= 290 && roon[1] === "roon", `it isn't cut short for being late: ${roon}`);
  assert.ok(again[0] >= 290 && again[1] !== "roon", `${again}`);
});

test("a mosaic doesn't wait for slow photos when it has enough others, and waits while you're pointing at it", async (t) => {
  const quick = [1, 2, 3].map((n) => ({ url: `https://p/${n}.jpg`, credit: "Deezer", page: `https://p/${n}`, width: 1000, height: 1000 }));
  const c = await bootClient({ zones: [makeZone()], routes: { ...routes, "/api/artist-images/largest": () => ({ photos: [{ url: "https://p/slow60000.jpg", credit: "", width: 3000, height: 3000 }, ...quick] }) } });
  t.after(c.close);
  c.run(loadPictures);
  c.run("SidePhotos.patience = 50; SidePhotos.linger = 100");
  c.run(artistPage);
  await c.until(() => c.run("!!cur().mosaic"));
  await turn(c);
  assert.ok(tiles(c).length >= 2 && !tiles(c).some((a) => a.innerHTML.includes("slow")));
  for (const a of tiles(c)) {
    assert.deepEqual([a.target, a.rel], ["_blank", "noopener noreferrer"], "a click opens where it came from in a tab of its own");
    assert.ok(a.querySelector(".side-credit svg"), "and it says so");
  }
  // Pointing (jsdom has no mouse)
  c.run('{ const stack = document.querySelector(".side-cover-stack"), was = stack.matches.bind(stack); stack.matches = (q) => (q === ":hover" ? window.pointing : was(q)); window.pointing = true; nextPhoto(cur()); }');
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(tiles(c).length, "stays");
  c.run("window.pointing = false");
  await c.until(() => isRoon(c));
  // Pointing at Roon's own photo holds nothing up
  c.run("window.pointing = true");
  await turn(c);
  assert.ok(tiles(c).length);
});

test("the mosaic is about the shape of Roon's photo, its pictures hardly trimmed, whatever there is to choose from", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  const shapes = { L: [1920, 1280], W: [1920, 1080], P: [1000, 1500], Q: [1000, 1000] };
  const photos = (s) => [...s].map((k, i) => ({ url: `https://p/${i}`, width: shapes[k][0], height: shapes[k][1] }));
  const arrange = (s, want) => JSON.parse(c.run(`JSON.stringify(arrangePhotos(${JSON.stringify(photos(s))}, ${want}))`));
  const trimmed = (r) => Math.max(...r.tiles.map(({ photo, w, h }) => { const a = (w * r.shape) / h, b = photo.width / photo.height; return 1 - Math.min(a / b, b / a); }));
  for (const want of [0.7, 1, 1.5]) {
    for (const s of ["LLPQ", "WWWWWW", "WWWPLLQQLLP"]) {
      for (let i = 0; i < 10; i++) {
        const r = arrange(s, want);
        assert.ok(r.tiles.length >= 2 && r.tiles.length <= 7);
        assert.ok(r.shape / want < 1.13 && want / r.shape < 1.13, `${s} for ${want}: ${r.shape}`);
        assert.ok(trimmed(r) < 0.151, `${s} for ${want}: ${trimmed(r)}`);
      }
    }
    for (const s of ["LP", "WW", "PP"]) assert.ok(trimmed(arrange(s, want)) < 0.151, "two that don't go together get another frame rather than a cut");
  }
  const one = arrange("W", 1);
  assert.deepEqual([one.tiles.length, one.shape.toFixed(3)], [1, "1.778"], "only one: whole, in its own shape");
});

test("an album's large cover takes turns with a mosaic of its other pictures", async (t) => {
  let asked;
  const c = await bootClient({ zones: [makeZone()], routes: { ...routes, "/api/album-images": (req) => { asked = { ...req.query }; return { photos: [
    { url: "https://p/back.jpg", credit: "Back · 2011 JP · Cover Art Archive", page: "https://p/release", width: 250, height: 200 }, { url: "https://p/disc.jpg", credit: "Disc · TheAudioDB", page: null, width: 250, height: 250 }] }; } } });
  t.after(c.close);
  c.run(loadPictures);
  c.run(albumPage);
  await c.until(() => c.run("!!cur().mosaic"));
  assert.deepEqual(asked, { title: "Rumours", artist: "Fleetwood Mac", key: "r" });
  assert.equal(asksFor(c).length, 0, "not the artist's photos");
  await turn(c);
  assert.equal(tiles(c).length, 2);
  const back = tiles(c).find((a) => a.innerHTML.includes("back"));
  assert.equal(back.getAttribute("href"), "https://p/release");
  assert.match(back.title, /^Back · 2011 JP · Cover Art Archive · 1600×1600$/, "the size of the picture itself, not of the copy that was measured");
  assert.equal(box(c).querySelector(".side-cover-btn").title, "Move the large cover to the left");
  await turn(c);
  assert.match(box(c).querySelector("img").getAttribute("src"), /^\/api\/image\/r\?/);
});

// An album with these artists on its tracks
const albumBySeveral = (by, artists) => `S.stack = [{ kind: "home" }, makePage({ list: { title: "Night Songs", subtitle: ${JSON.stringify(by)}, count: ${artists.length}, level: 3, image_key: "r" },
  items: ${JSON.stringify(artists.map((a, i) => ({ title: `${i + 1}. Song`, subtitle: a, hint: "action_list", item_key: `t${i}` })))} }, { hierarchy: "browse" })]; render();`;
const theirRoutes = (calls) => ({ ...routes,
  "/api/deep/artist-photos": (req) => { const names = req.all("name"); calls.push(names); return { artists: names.map((name) => (name === "Nobody" ? { name, found: false, image_src: null } : { name, found: true, image_src: `/api/dimage/${name.toLowerCase()}` })) }; },
  "/api/artist-images/largest": (req) => ({ photos: [1, 2, 3].map((n) => ({ url: `https://p/${req.query.name}${n}.jpg`, credit: "Deezer", page: "https://p/about", width: 900, height: 900 })) }) });

test("a compilation's mosaic has photos of its artists: Roon's own, then two each from outside, and everyone gets a turn", async (t) => {
  const calls = [];
  const c = await bootClient({ zones: [makeZone()], routes: { ...theirRoutes(calls), "/api/album-images": () => ({ photos: [{ url: "https://p/back.jpg", credit: "Back", page: null, width: 900, height: 900 }] }) } });
  t.after(c.close);
  c.run(loadPictures);
  const all = ["Ann", "Bo", "Cy", "Di", "Ed", "Flo", "Gus", "Hal", "Ida", "Jo"];
  c.run(albumBySeveral("Various Artists", [...all, "Ann / Bo", "Nobody"]));
  await c.until(() => c.run("cur().photos && cur().photos.length") === 1 + all.length * 3);
  assert.deepEqual(calls.map((x) => x.length), [6, 5], "each once, a few at a time");
  assert.equal(calls[0][0], "Ann", "those on most tracks first");
  assert.deepEqual(asksFor(c).map((x) => x.query.name || new URL(x.path, "http://x").searchParams.get("name")).sort(), all, "not one Roon doesn't know");
  const seen = new Set();
  for (let i = 0; i < 12 && seen.size < all.length; i++) {
    await turn(c);
    const here = c.run("cur().showing && cur().showing.tiles.map((x) => x.photo.artist || '').join()");
    if (here) { const who = here.split(","); assert.equal(new Set(who).size, who.length, "no one twice in a mosaic"); who.forEach((n) => n && seen.add(n)); }
  }
  assert.deepEqual([...seen].sort(), all);
  c.run("cur().photos = cur().photos.filter((p) => p.roon); cur().mosaic = null");
  await turn(c);
  if (!tiles(c).length && !c.$(".side-cover-box:not(.off) .photo-mosaic")) await turn(c);
  const btn = c.$(".side-cover-box:not(.off) .photo-mosaic button");
  assert.equal(btn.dataset.action, "open-artist");
  assert.match(btn.querySelector(".side-credit").textContent, new RegExp(`^${btn.dataset.name} · credited on “Song”`), "and why they're there");
});

test("a photo of someone on the album says which tracks credit them", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: theirRoutes([]) });
  t.after(c.close);
  c.run(loadPictures);
  c.run(albumBySeveral("Eagles", ["Eagles", "Eagles / <i>Patti</i>", "Eagles / Bo", "Bo"]));
  const why = (name) => c.run(`whyOnAlbum(cur(), ${JSON.stringify(name)})`);
  c.run("cur().items.forEach((it, i) => { it.title = `${i + 1}. Song ${i + 1}`; })");
  assert.equal(why("Eagles"), "Eagles · credited on 3 tracks");
  assert.equal(why("bo"), "bo · credited on “Song 3” and “Song 4”");
  assert.equal(why("Someone"), "Someone", "no reason made up");
  c.run("cur().deep = { tracks: [1, 2, 3, 4, 5].map((n) => ({ title: `Song ${n}`, artist: n > 2 ? 'Bo' : 'Eagles' })) }");
  assert.equal(why("Bo"), "Bo · credited on 3 tracks", "also those of rows not loaded yet");
  assert.equal(why("Eagles"), "Eagles · credited on 3 tracks");
  const a = c.run(`mosaicElement({ tiles: [{ photo: { url: "https://p/x.jpg", artist: "<i>Patti</i>", credit: "Photo: Jo · Wikimedia Commons", page: "https://p/about", im: new Image() }, x: 0, y: 0, w: 1, h: 1 }] }, cur()).firstChild`);
  assert.equal(a.querySelector(".side-credit > span").innerHTML, "&lt;i&gt;Patti&lt;/i&gt; · credited on “Song 2”<br>Photo: Jo · Wikimedia Commons");
  assert.equal(a.title, "<i>Patti</i> · credited on “Song 2” · Photo: Jo · Wikimedia Commons · 1600×1600");
});

test("a compilation with many photos shows its own cover every fifth time only, also as a part of the mosaics", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: theirRoutes([]) });
  t.after(c.close);
  c.run(loadPictures);
  c.run(albumBySeveral("Various Artists", ["Ann", "Bo", "Cy", "Di"]));
  await c.until(() => c.run("cur().photos && cur().photos.length") === 12);
  const covers = async (n) => { let s = ""; for (let i = 0; i < n; i++) { await turn(c); s += box(c).querySelector('img[src*="/api/image/r"]') ? "C" : "m"; } return s; };
  assert.equal(await covers(10), "mmmmCmmmmC");
  c.run(room(500, 1200));
  c.run("cur().mosaic = null");
  assert.equal(await covers(10), "mmmmCmmmmC", "in a narrow space");
  assert.ok(box(c).querySelectorAll(".photo-mosaic > *").length > 1); // (Roon's photos of its artists are buttons, the others links)
  c.run("cur().photos = cur().photos.slice(0, 6); cur().mosaic = null");
  assert.equal(await covers(2), "CC", "with few photos it's in each");
});

test("an album's artists' photos: from three artists on, and not when the large cover doesn't change", async (t) => {
  const calls = [];
  const c = await bootClient({ zones: [makeZone()], routes: theirRoutes(calls) });
  t.after(c.close);
  c.run(loadPictures);
  c.run(albumBySeveral("Ann", ["Ann", "Ann / Bo", "Ann"]));
  await settle(60);
  c.run("SidePhotos.on = { artist: true, album: false }");
  c.run(albumBySeveral("Ann", ["Ann", "Ann / Bo", "Ann / Cy"]));
  await settle(60);
  assert.deepEqual(calls, []);
  c.run("SidePhotos.on = { artist: true, album: true }");
  c.run(albumBySeveral("Ann", ["Ann", "Ann / Bo", "Ann / Cy"]));
  await c.until(() => calls.length);
  assert.deepEqual(calls, [["Ann", "Bo", "Cy"]]);
  await c.until(() => c.run("!!cur().mosaic"), "a mosaic without any pictures of the album itself");
});

// jsdom has no layout: the room beside the list is given
const room = (w, h) => `photoRoom = () => ({ w: ${w}, h: ${h} }); document.querySelector(".page").style.setProperty("--shape", "1"); document.querySelector(".side-cover-box img").dispatchEvent(new Event("load"));`;
const hasRoon = (c) => tiles(c).some((a) => /^\/api\/image\/b\?w=1500/.test(a.querySelector("img").getAttribute("src")));
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

test("in a narrow space Roon's picture shows among the others at once when they're known, in a mosaic the shape of the space", async (t) => {
  const asked = [];
  const c = await bootClient({ zones: [makeZone()], routes: { ...routes, "/api/artist-images/largest": (req) => { asked.push(req.query.known); return others; } } });
  t.after(c.close);
  c.run(loadPictures);
  c.run("photoRoom = () => ({ w: 400, h: 800 })");
  c.run(artistPage);
  c.run(room(400, 800));
  await c.until(() => tiles(c).length);
  assert.deepEqual(asked, ["1"], "only what's known already is asked for");
  for (let i = 0; i < 4; i++) {
    assert.ok(hasRoon(c), "Roon's is always there");
    const ar = Number(box(c).style.getPropertyValue("--ar"));
    assert.ok(ar > 0.4 && ar < 0.62, `about 400 by 800: ${ar}`);
    if (i < 3) { c.run("nextPhoto(cur(), true)"); await settle(60); }
  }
  // The space grows: Roon's alone is high enough again, and shows at once
  c.run('photoRoom = () => ({ w: 700, h: 800 }); window.dispatchEvent(new Event("resize"))');
  await c.until(() => isRoon(c));
  await turn(c);
  assert.ok(tiles(c).length && !hasRoon(c), "and takes turns with the others as usual");
  // and shrinks
  c.run('photoRoom = () => ({ w: 300, h: 800 }); window.dispatchEvent(new Event("resize"))');
  await c.until(() => hasRoon(c));
});

test("in a narrow space, others that aren't known yet are looked up while Roon's picture has its usual time alone", async (t) => {
  const asked = [];
  const c = await bootClient({ zones: [makeZone()], routes: { ...routes, "/api/artist-images/largest": (req) => { asked.push(req.query.known || "all"); return req.query.known ? { photos: null } : others; } } });
  t.after(c.close);
  c.run(loadPictures);
  c.run("SidePhotos.every = 400; photoRoom = () => ({ w: 400, h: 800 })");
  c.run(artistPage);
  c.run(room(400, 800));
  await c.until(() => c.run("!!cur().mosaic"));
  await settle(100);
  assert.deepEqual(asked, ["1", "all"]);
  assert.ok(isRoon(c), "by itself at first");
  await c.until(() => tiles(c).length);
  assert.ok(hasRoon(c));
});

test("a mosaic with Roon's picture fills the space, whatever its shape, and doesn't change when there's nothing else to show", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  const r = JSON.parse(c.run(`JSON.stringify((() => { const roon = { url: "roon", width: 1000, height: 1000 }, all = [roon, ...[1, 2, 3, 4, 5, 6].map((n) => ({ url: String(n), width: 1000, height: 1000 }))];
    return [0.3, 0.45, 0.6].flatMap((want) => Array.from({ length: 10 }, () => { const m = arrangePhotos(all, want, { must: roon }); return { want, shape: m.shape, n: m.tiles.length, roon: m.tiles.filter((x) => x.photo === roon).length }; })); })())`));
  for (const m of r) { assert.ok(Math.abs(m.shape - m.want) < 0.02, `${m.shape} for ${m.want}`); assert.equal(m.roon, 1); assert.ok(m.n >= 2 && m.n <= 7); }
  assert.equal(c.run('samePhotos({ tiles: [{ photo: S }, { photo: cur }] }, { tiles: [{ photo: cur }, { photo: S }] })'), true);
});

test("the large picture stays put with the setting off, and when no others are found", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { ...routes, "/api/artist-images/largest": () => ({ photos: [] }) } });
  t.after(c.close);
  c.run(loadPictures);
  c.run("SidePhotos.on = { artist: false, album: false }");
  c.run(albumPage);
  c.run(artistPage);
  c.run('lsSet("roonweb.sidecover.artist", "off"); lsSet("roonweb.wide", "off"); SidePhotos.on = { artist: true, album: true }');
  c.run(artistPage); // no large photo at all
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(asksFor(c).length + c.callsTo("/api/album-images").length, 0, "nothing is looked up for any of them");
  c.run('lsSet("roonweb.wide", "on")');
  c.run(artistPage);
  await c.until(() => c.run("!!cur().photos"));
  c.run("nextPhoto(cur())");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(c.$$(".side-cover-box").length, 1);
  assert.ok(isRoon(c));
});

test("the large cover shows only in a window with room for it, as high as the page, and the list has the rest (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\n\.side-cover, \.side-cover-btn \{ display: none; \}/, "hidden elsewhere");
  assert.match(css, /\.side-cover-left \.side-cover \{ order: -1; \}/);
  assert.match(css, /\n  \.side-cover-on \.hero-art-wrap \{ display: none; \}/, "the banner leaves out its small copy, in the wide layout only");
  assert.match(css, /@media \(min-aspect-ratio: 4\/3\) and \(min-width: 1200px\) \{\s*\.page\.side-cover-on \{ max-width: none; padding-left: 24px; padding-right: 24px; display: grid; grid-template-columns: minmax\(0, 1fr\) var\(--pic-w\);/);
  assert.match(css, /--pic-h: calc\(100dvh - 56px - var\(--player-h\) - var\(--tabs-h\) - 24px\);/);
  assert.match(css, /--pic-w: min\(var\(--pic-h\) \* max\(1, var\(--shape, 1\)\), max\(100% - 32px - 560px, 50% - 16px\)\);/, "the list keeps room for Plays");
  assert.match(css, /\.page\.side-cover-left \{ grid-template-columns: var\(--pic-w\) minmax\(0, 1fr\); \}/);
});

test("in the wide layout the banner is only its text: no picture behind it, in the page's own colours (CSS)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  const at = css.search(/@media \(min-aspect-ratio: 4\/3\) and \(min-width: 1200px\) \{/);
  const wide = css.slice(at, at + css.slice(at).search(/\n\}/));
  assert.match(wide, /\.side-cover-on \.hero-bg, \.side-cover-on \.hero::after \{ display: none; \}/, "neither the blurred picture nor the shade over it");
  assert.match(wide, /\.side-cover-on \.hero \{ min-height: 0; margin-bottom: 12px; overflow: visible; color: var\(--text\); background: none; \}/, "as high as its text, which reads on the page in both themes");
  assert.match(wide, /\.side-cover-on \.hero-size \{ display: none; \}/, "nothing left to make smaller");
  // Only there: everywhere else the banner keeps its picture.
  const elsewhere = css.slice(0, at) + css.slice(at + wide.length);
  assert.doesNotMatch(elsewhere, /\.hero-bg[^{]*\{[^}]*display: none/);
  assert.match(elsewhere, /\n\.hero \{[^}]*color: #fff; background: #222;/);
});

test("the artist's photo goes behind their albums and every section below; a separate setting from albums'", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.window.localStorage.setItem("roonweb.listart.album", "on");
  c.run(artistPage);
  await c.until(() => c.$(".list-art-btn"));
  const wrap = c.$(".list-wrap");
  assert.equal(wrap.dataset.art, "artist");
  assert.ok(wrap.contains(c.$("#listBody")) && wrap.contains(c.$("#deepMore")), "Main albums, then Appearances and Similar artists");
  assert.equal(wrap.hasAttribute("data-art-on"), false, "artists still off");
  assert.equal(c.$(".list-art-btn").title, "Show the photo behind the albums");
  c.click(".list-art-btn");
  assert.equal(c.window.localStorage.getItem("roonweb.listart.artist"), "on");
  c.click(".list-art-btn");
  assert.equal(c.window.localStorage.getItem("roonweb.listart.artist"), "off");
  assert.equal(c.window.localStorage.getItem("roonweb.listart.album"), "on");
  c.run(albumPage);
  assert.ok(c.$(".list-wrap").hasAttribute("data-art-on"));
});

test("no picture, no backdrop: a page without one has no button (and the CSS fades it)", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  c.run(artistPage.replace('image_key: "b"', "image_key: null"));
  await c.until(() => c.$("#listBody .card") || c.$("#listBody .row") || c.$("#listBody > *"));
  assert.equal(c.$(".list-art-btn"), null);
  assert.equal(c.$(".list-wrap").hasAttribute("data-art"), false);
  const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
  assert.match(css, /\.list-wrap\[data-art-on\]::before \{[^}]*background: var\(--list-art\) center top \/ 100% auto no-repeat; opacity: \.16;/);
});

/* ---------- the artist link ---------- */
// An album credited to "Destiny's Child" (straight apostrophe) when Roon's artist is
// "Destiny’s Child" (curly): the link opens the artist, not a search.
for (const strict of [false, true]) {
  test(`an album's artist link opens the artist though Roon spells the name with the other apostrophe${strict ? ", even if its search only finds that spelling" : ""}`, async (t) => {
    const list = (title, items) => ({ action: "list", list: { title, count: items.length, level: 1 }, items });
    const c = await bootClient({ zones: [makeZone()], routes: { ...routes, "/api/browse": ({ body }) => {
      if (body.item_key === "cat") return list("Artists", [{ title: "Child", hint: "list", item_key: "no" }, { title: "Destiny’s Child", hint: "list", item_key: "dc" }]);
      if (body.item_key === "dc") return list("Destiny’s Child", [{ title: "#1's", hint: "list", item_key: "al" }]);
      if (strict && body.input !== "Destiny’s Child") return list("Search", []);
      return list("Search", [{ title: "Artists", subtitle: "2 Results", hint: "list", item_key: "cat" }]);
    } } });
    t.after(c.close);
    c.run(albumPage.replace("Fleetwood Mac", "Destiny's Child").replace("Rumours", "#1's"));
    c.click('.hero-sub [data-action="open-artist"]');
    await c.until(() => c.text(".hero-title, .page-title") === "Destiny’s Child");
    assert.ok(c.run("cur().round"), "the artist's own page");
    assert.equal(c.callsTo("/api/search-overview").length, 0, "no search page");
  });
}

test("an artist's page has the class that lets it use the whole width, with or without a photo; an album's doesn't", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  const has = () => c.$(".page").classList.contains("artist-page");
  c.run(artistPage);
  assert.ok(has());
  c.run(artistPage.replace('image_key: "b"', "image_key: null"));
  assert.ok(has());
  c.run(albumPage);
  assert.ok(!has());
});
