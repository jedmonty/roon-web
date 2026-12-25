"use strict";
// An album's page (a Roon browse list): the hero, the track rows, the "Play now"
// button, and each track's menu: Play Now / Play From Here / Add Next / Queue /
// Start Radio, where it opens, and what each choice asks Roon to do.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");
const { startServer, stopServer } = require("../helpers/server");

let env;
test.before(async () => { env = await startServer({ zones: [makeZone()] }); });
test.after(stopServer);
test.beforeEach(() => { env.browse.actionsRun.length = 0; });

// Open Library → Albums → Rumours, as the user would.
async function openRumours(c) {
  await c.run(`(async () => { S.navId = null; const r = await api("/api/browse", { ...bbase("browse"), path: ["Library", "Albums"] });
    S.stack = [makePage(r, { hierarchy: "browse" })]; render(); })()`);
  await c.until(() => c.$$(".card").length === 3);
  c.click(c.$$(".card .art[data-i]")[0]);
  await c.until(() => c.$$(".row").length === 4);
  Object.defineProperty(c.$("#popover"), "offsetWidth", { value: 240, configurable: true });
  Object.defineProperty(c.$("#popover"), "offsetHeight", { value: 220, configurable: true });
}
const row = (c, n) => c.$$(".row")[n - 1];
const menu = (c) => c.$$("#popover .menu-item span").map((s) => s.textContent);
async function pick(c, label) {
  const b = c.$$("#popover .menu-item").find((m) => m.textContent.trim() === label);
  assert.ok(b, `menu has ${label}`);
  c.click(b);
  await tick(5);
}

test("the album page shows a hero, numbered tracks and a Play now button", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  assert.equal(c.text(".hero-title"), "Rumours");
  assert.equal(c.text(".hero-sub"), "Fleetwood Mac");
  assert.equal(c.text(".hero-kicker"), "Album");
  assert.deepEqual(c.$$(".row .num").map((n) => n.textContent), ["1", "2", "3", "4"]);
  assert.deepEqual(c.$$(".row .row-title").map((n) => n.textContent), ["Second Hand News", "Dreams", "Never Going Back Again", "Don't Stop"]);
  // "Play Album" isn't a row; it's the Play now button
  assert.ok(c.$('[data-action="page-play"]'));
  c.click('[data-action="page-play"]');
  await c.until(() => env.browse.actionsRun.length === 1);
  assert.deepEqual(env.browse.actionsRun[0], { action: "Play Now", target: "Rumours", zone: "z1" });
});

test("a track's menu offers Play From Here after Play Now, except on the last track", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  c.click(row(c, 2));
  await c.until(() => !c.$("#popover").hidden);
  assert.equal(c.text("#popover .pop-title"), "2. Dreams");
  assert.deepEqual(menu(c), ["Play Now", "Play From Here", "Add Next", "Queue", "Start Radio", "Add to playlist", "Add to Listen Later"]);
  c.run("closePopover()");
  await tick(20);
  c.click(row(c, 4));
  await c.until(() => !c.$("#popover").hidden);
  assert.deepEqual(menu(c), ["Play Now", "Add Next", "Queue", "Start Radio", "Add to playlist", "Add to Listen Later"]);
});

test("Play Now plays the track; playing a second track afterwards still works (no InvalidItemKey)", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  c.click(row(c, 2));
  await c.until(() => !c.$("#popover").hidden);
  await pick(c, "Play Now");
  await c.until(() => env.browse.actionsRun.length === 1);
  await tick(30);
  // Roon re-keyed every item after that action; the page must have the new keys.
  c.click(row(c, 3));
  await c.until(() => !c.$("#popover").hidden && c.text("#popover .pop-title") === "3. Never Going Back Again");
  await pick(c, "Queue");
  await c.until(() => env.browse.actionsRun.length === 2);
  assert.deepEqual(env.browse.actionsRun.map((a) => `${a.action}: ${a.target}`), ["Play Now: 2. Dreams", "Queue: 3. Never Going Back Again"]);
  await c.until(() => /Queue: 3\. Never Going Back Again/.test(c.text("#toast")), 5000); // shown when the page has Roon's answer
});

test("Play From Here plays the track, then adds the later tracks in album order", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  c.click(row(c, 2));
  await c.until(() => !c.$("#popover").hidden);
  await pick(c, "Play From Here");
  await c.until(() => env.browse.actionsRun.length === 3, 3000);
  // Play Now on the track, then Add Next on the later ones last-first, so they end up in order.
  assert.deepEqual(env.browse.actionsRun.map((a) => `${a.action}: ${a.target}`),
    ["Play Now: 2. Dreams", "Add Next: 4. Don't Stop", "Add Next: 3. Never Going Back Again"]);
  await c.until(() => /2 more tracks queued/.test(c.text("#toast")));
});

test("without a zone, Play From Here asks for one and plays nothing", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  c.click(row(c, 1));
  await c.until(() => !c.$("#popover").hidden);
  c.run("S.zoneId = null");
  await pick(c, "Play From Here");
  await c.until(() => /Pick a zone first/.test(c.text("#toast")));
  await tick(30);
  assert.equal(env.browse.actionsRun.length, 0);
});

test("clicking a row opens its menu where you clicked, top level with the row", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  const r = c.place(row(c, 2), { left: 200, top: 300, width: 700, height: 56 });
  c.click(r.querySelector(".row-title"), { x: 450, y: 320 });
  await c.until(() => !c.$("#popover").hidden);
  assert.equal(c.$("#popover").style.top, "300px");
  assert.equal(c.$("#popover").style.left, "434px"); // 16px left of the click
});

test("near the bottom of the screen the menu lines up with the row's bottom instead", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  const h = c.window.innerHeight;
  const r = c.place(row(c, 2), { left: 200, top: h - 70, width: 700, height: 56 });
  c.click(r.querySelector(".row-title"), { x: 450, y: h - 50 });
  await c.until(() => !c.$("#popover").hidden);
  assert.equal(c.$("#popover").style.top, `${h - 70 + 56 - 220}px`);
});

test("the … button keeps its menu just below the button", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  const more = c.place(row(c, 2).querySelector("[data-more]"), { left: 860, top: 310, width: 34, height: 34 });
  c.click(more, { x: 870, y: 320 });
  await c.until(() => !c.$("#popover").hidden);
  assert.equal(c.$("#popover").style.top, `${310 + 34 + 8}px`);
  assert.equal(c.$("#popover").style.left, `${860 + 34 - 240}px`); // right edges line up
});

test("a keyboard-opened menu (Enter) uses the button-style placement", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  const r = c.place(row(c, 2), { left: 200, top: 300, width: 700, height: 56 });
  c.click(r, { keyboard: true });
  await c.until(() => !c.$("#popover").hidden);
  assert.equal(c.$("#popover").style.top, `${300 + 56 + 8}px`);
});

/* ---------- artist links ---------- */

// An album page as Roon sends it: album artist as the list's subtitle, track
// credits (performers, then composers) as each track's subtitle.
function albumRoutes(albumArtist, credits) {
  return {
    "/api/browse": (req) => req.body.input
      ? { action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] } // the artist lookup
      : { action: "list", list: { title: "Some Album", subtitle: albumArtist, count: credits.length + 1, level: 2, image_key: "a1" },
        items: [{ title: "Play Album", hint: "action_list", item_key: "p" }, ...credits.map((cr, i) => ({ title: `${i + 1}. Track ${i + 1}`, subtitle: cr, hint: "action_list", item_key: `k${i}` }))] },
    "/api/search-overview": () => ({ sections: [] }),
  };
}
async function openAlbum(c) {
  await c.run(`(async () => { const r = await api("/api/browse", { ...bbase("browse"), item_key: "x" }); S.stack = [S.stack[0], makePage(r, { hierarchy: "browse" })]; render(); navigated(cur(), "/album/Some%20Album/x"); })()`);
  await c.until(() => c.$(".hero-title"));
}

test("the album's artist in the header is a link to the artist's page", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: albumRoutes("Fleetwood Mac", ["Fleetwood Mac"]) });
  t.after(c.close);
  await openAlbum(c);
  const link = c.$(".hero-sub .artist-link");
  assert.equal(link.textContent, "Fleetwood Mac");
  assert.equal(link.title, "Go to Fleetwood Mac");
  c.click(link);
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Fleetwood Mac"));
});

test("each artist credited on a track is its own link, and clicking one doesn't open the track's menu", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: albumRoutes("Various Artists", ["Deep Forest, Traditional, Michel Sanchez", "Earth, Wind & Fire", "Crosby, Stills, Nash & Young, Neil Young"]) });
  t.after(c.close);
  await openAlbum(c);
  const names = (r) => [...c.$$(".row")[r].querySelectorAll(".artist-link")].map((b) => b.dataset.name);
  assert.deepEqual(names(0), ["Deep Forest", "Traditional", "Michel Sanchez"]);
  assert.deepEqual(names(1), ["Earth, Wind & Fire"], "band names with a comma stay whole");
  assert.deepEqual(names(2), ["Crosby, Stills, Nash & Young", "Neil Young"]);
  assert.equal(c.$$(".row")[0].querySelector(".row-sub").textContent, "Deep Forest, Traditional, Michel Sanchez", "reads as before");
  c.click(c.$$(".row")[0].querySelectorAll(".artist-link")[1]);
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Traditional"));
  await tick(20);
  assert.equal(c.$("#popover").hidden, true, "no track menu");
});

test("Various Artists isn't a link; the album header of an artist page isn't either", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: albumRoutes("Various Artists", ["Enigma"]) });
  t.after(c.close);
  await openAlbum(c);
  assert.equal(c.text(".hero-sub"), "Various Artists");
  assert.equal(c.$(".hero-sub .artist-link"), null);
  // An artist's own page ("12 Albums" under the name) has no artist link
  c.run(`S.stack.push(makePage({ list: { title: "Enigma", subtitle: "12 Albums", count: 1, level: 3, image_key: "e" }, items: [{ title: "MCMXC a.D.", subtitle: "Enigma", hint: "list", item_key: "z" }] }, { hierarchy: "browse", round: true })); render(); navigated(cur(), "/artist/Enigma");`);
  assert.equal(c.text(".hero-sub"), "12 Albums");
  assert.equal(c.$(".hero-sub .artist-link"), null);
  assert.ok(c.$(".page.wide"), "an artist's page uses the full width, like My Artists");
  c.window.history.back();
  await c.until(() => c.text(".hero-title") === "Some Album");
  assert.equal(c.$(".page.wide"), null, "an album page keeps its normal width");
});

test("an artist's page shows Appearances above Similar artists; a cover opens that album", async (t) => {
  const deepArtist = {
    found: true, name: "Benny Andersson", genres: [], bio: null,
    appearances: [{ title: "Voyage", artist: "ABBA", year: 2021, image_src: "/api/dimage/v" }, { title: "Chess", artist: "Various Artists", year: 1984, image_src: null }],
    similar: [{ name: "Björn Ulvaeus", image_src: null }],
  };
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/deep/artist": () => deepArtist,
    "/api/browse": () => ({ action: "list", list: { title: "Search", count: 0, level: 0 }, items: [] }),
    "/api/search-overview": () => ({ sections: [] }),
  } });
  t.after(c.close);
  c.run(`S.stack = [{ kind: "home" }, makePage({ list: { title: "Benny Andersson", subtitle: "2 Albums", count: 1, level: 3, image_key: "b" }, items: [{ title: "Piano", subtitle: "Benny Andersson", hint: "list", item_key: "z", image_key: "p" }] }, { hierarchy: "browse", round: true })]; render();`);
  await c.until(() => c.$(".appears .app-card"));
  // top to bottom: Main albums (the artist's own), then Appearances, then Similar artists
  assert.deepEqual(c.$$(".page .section-title").map((h) => h.textContent), ["Main albums", "Tracks Top 10", "Appearances", "Similar artists"]);
  const pos = (el) => [...c.$(".page").querySelectorAll("*")].indexOf(el);
  assert.ok(pos(c.$("#listBody .card")) < pos(c.$(".appears")), "the albums come before Appearances");
  assert.ok(pos(c.$("#deepInfo")) < pos(c.$("#listBody")), "the biography stays above the albums");
  const cards = c.$$(".appears .app-card");
  assert.deepEqual(cards.map((b) => `${b.querySelector(".app-title").textContent} — ${b.querySelector(".app-sub").textContent}`), ["Voyage — ABBA · 2021", "Chess — Various Artists · 1984"]);
  assert.equal(cards[0].querySelector("img").getAttribute("src"), "/api/dimage/v?w=320", "a small cover");
  c.click(cards[0]);
  await c.until(() => c.callsTo("/api/browse").some((x) => x.body.input === "Voyage"));
});

const artistPage = (image) => `S.stack = [{ kind: "home" }, makePage({ list: { title: "X", subtitle: "1 Album", count: 1, level: 3, image_key: ${image ? '"b"' : "null"} }, items: [{ title: "A", hint: "list", item_key: "z", image_key: "p" }] }, { hierarchy: "browse", round: true })]; render();`;

test("artist info shows 'Loading…' while it's on its way, then the info", async (t) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": async () => { await gate; return { found: true, name: "X", genres: [], bio: { text: "A long story." }, appearances: [], similar: [] }; } } });
  t.after(c.close);
  c.run(artistPage(true));
  await c.until(() => c.$("#deepInfo .deep-loading"));
  assert.equal(c.text("#deepInfo"), "Loading artist info…");
  c.run("render()"); // a redraw meanwhile keeps the note and doesn't ask twice
  assert.equal(c.text("#deepInfo"), "Loading artist info…");
  release();
  await c.until(() => c.$("#deepInfo .longtext"));
  assert.match(c.text("#deepInfo .lt-body"), /A long story\./);
  assert.equal(c.callsTo("/api/deep/artist").length, 1);
});

test("an artist page with no albums of their own has no Main albums heading", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": () => ({ found: true, name: "X", genres: [], bio: null, appearances: [{ title: "Chess", artist: "Various Artists" }], similar: [] }) } });
  t.after(c.close);
  c.run(`S.stack = [{ kind: "home" }, makePage({ list: { title: "X", subtitle: "0 Albums", count: 0, level: 3, image_key: "b" }, items: [] }, { hierarchy: "browse", round: true })]; render();`);
  await c.until(() => c.$("#deepMore .appears"));
  assert.deepEqual(c.$$(".page .section-title").map((h) => h.textContent), ["Appearances"]);
});

test("an artist without a photo gets their info too; no biography says so", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": () => ({ found: true, name: "X", genres: [], bio: null, appearances: [], similar: [] }) } });
  t.after(c.close);
  c.run(artistPage(false));
  assert.equal(c.$(".hero"), null, "no photo: plain header");
  await c.until(() => c.$("#deepInfo .deep-none"));
  assert.equal(c.text("#deepInfo .deep-none"), "Roon has no biography for this artist.");
});

test("if the artist info request fails, it's tried again", async (t) => {
  let n = 0;
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": () => (++n === 1 ? { __status: 500, body: { error: "connector restarting" } } : { found: true, name: "X", genres: [], bio: { text: "Back again." }, appearances: [], similar: [] }) } });
  t.after(c.close);
  c.run(artistPage(true));
  await c.until(() => c.$("#deepInfo .longtext"), 5000);
  assert.equal(n, 2);
});

// jsdom has no layout: heights that follow from the sizes the page is given stand in
const fitPage = async (t, height, o = {}) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": () => ({ found: true, name: "X", genres: ["Folk"], bio: { text: "Long." }, appearances: [{ title: "Chess", artist: "Y" }], similar: [{ name: "Z" }] }) } });
  t.after(c.close);
  c.run(`window.room = ${height}; window.rows = ${o.rows || 1}; {
    const size = (v, d) => parseFloat(document.querySelector(".page-main").style.getPropertyValue(v)) || d;
    const px = { cover: () => size("--fit-cover", 200), app: () => size("--fit-app", 150), sim: () => size("--fit-sim", 120) };
    const tight = () => document.querySelector(".page-main").classList.contains("fits");
    Object.defineProperty(view, "clientHeight", { get: () => room });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { get() { return this.id === "deepBlind" ? 300 : 0; } });
    Object.defineProperty(HTMLElement.prototype, "offsetTop", { get() { return this.matches(".card") && this === this.parentElement.lastElementChild ? (rows - 1) * 250 : 0; } });
    Element.prototype.getBoundingClientRect = function () {
      const bio = document.querySelector("#deepBlind"), h = (tight() ? 400 : 520) + px.cover() + px.app() + px.sim() + (bio && !bio.hidden ? 300 : 0);
      const width = this.matches(".art") ? px.cover() : this.matches(".app-art") ? px.app() : this.matches(".sim-art") ? px.sim() : 0;
      return { top: 0, left: 0, width, height: 0, bottom: this.id === "deepMore" ? h : 0 };
    };
  }`);
  c.run(`S.stack = [{ kind: "home" }, makePage({ list: { title: "X", subtitle: "2 Albums", image_key: "k", level: 3 }, items: [1, 2].map((n) => ({ title: "Album " + n, subtitle: "X", hint: "list", image_key: "c" + n, item_key: "i" + n })) }, { hierarchy: "browse", round: true })]; render()`);
  await c.until(() => c.$(".similar"));
  const main = c.$(".page-main");
  return { c, main, sizes: () => ["cover", "app", "sim"].map((k) => parseFloat(main.style.getPropertyValue(`--fit-${k}`)) || null) };
};

test("an artist's page with one row of albums is fitted to the window's height, the albums' covers giving way last", async (t) => {
  const { c, main, sizes } = await fitPage(t, 1100);
  assert.deepEqual([main.classList.contains("fits"), sizes()], [false, [null, null, null]], "there's room: as it was");
  const at = async (h) => { c.run(`room = ${h}; window.dispatchEvent(new Event("resize"))`); await new Promise((r) => setTimeout(r, 50)); return sizes(); };
  assert.deepEqual(await at(900), [null, null, null]);
  assert.ok(main.classList.contains("fits"), "the space around the headings is enough");
  const [cover, app, sim] = await at(830);
  assert.ok(cover === null && app < 150 && app >= 100 && sim < 120 && sim >= 80, `${[cover, app, sim]}`);
  const low = await at(740);
  assert.ok(low[0] >= 120 && low[0] < 200 && low[1] < 100 && low[2] < 80, `${low}`);
  assert.ok(400 + low[0] + low[1] + low[2] + 8 <= 740, "it all fits");
  // The biography opens below the genres: nothing changes size
  c.run('document.querySelector("#deepBlind").hidden = false');
  assert.deepEqual(await at(740), low);
  // Too low for even the smallest
  assert.deepEqual([await at(600), main.classList.contains("fits")], [[null, null, null], false]);
});

test("with more rows of albums an artist's page keeps its sizes", async (t) => {
  const { main, sizes } = await fitPage(t, 800, { rows: 2 });
  assert.deepEqual([main.classList.contains("fits"), sizes()], [false, [null, null, null]]);
});

test("an artist with no appearances has no Appearances section", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": () => ({ found: true, name: "X", genres: [], bio: null, appearances: [], similar: [{ name: "Y" }] }) } });
  t.after(c.close);
  c.run(`S.stack = [{ kind: "home" }, makePage({ list: { title: "X", subtitle: "1 Album", count: 1, level: 3, image_key: "b" }, items: [{ title: "A", hint: "list", item_key: "z", image_key: "p" }] }, { hierarchy: "browse", round: true })]; render();`);
  await c.until(() => c.$("#deepMore .section-title"));
  assert.deepEqual(c.$$(".page .section-title").map((h) => h.textContent), ["Main albums", "Tracks Top 10", "Similar artists"]);
});

test("closing a menu without choosing puts Roon's browse position back", async (t) => {
  const c = await bootClient({ server: env.base, zones: [makeZone()] });
  t.after(c.close);
  await openRumours(c);
  c.click(row(c, 1));
  await c.until(() => !c.$("#popover").hidden);
  const before = c.callsTo("/api/action").length;
  c.document.body.dispatchEvent(new c.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await c.until(() => c.callsTo("/api/action").length === before + 1);
  assert.equal(c.$("#popover").hidden, true);
  assert.equal(c.callsTo("/api/action").at(-1).body.restore_level, 3);
  assert.equal(env.browse.actionsRun.length, 0);
});

test("an artist page has a heart: shown once Roon knows them, and a click hearts them", async (t) => {
  let favorite = false; const posts = [];
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/deep/artist": () => ({ found: false }),
    "GET /api/favourite": () => ({ found: true, favorite }),
    "POST /api/favourite": (req) => { posts.push(req.body); favorite = req.body.on; return { ok: true, favorite }; },
  } });
  t.after(c.close);
  c.run(artistPage(true));
  await c.until(() => c.$("#pageHeart .page-heart"));
  assert.equal(c.$("#pageHeart .page-heart").getAttribute("aria-pressed"), "false");
  assert.equal(c.callsTo("/api/favourite", "GET")[0].query.kind, "artist");
  c.click("#pageHeart .page-heart");
  await c.until(() => c.$("#pageHeart .page-heart").getAttribute("aria-pressed") === "true" && posts.length === 1);
  assert.deepEqual(posts[0], { kind: "artist", title: "X", on: true });
  await c.until(() => !c.run("cur().heart.busy"));
  c.click("#pageHeart .page-heart");
  await c.until(() => posts.length === 2 && c.$("#pageHeart .page-heart").getAttribute("aria-pressed") === "false");
});

test("no heart on an artist page when Roon doesn't know them", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/deep/artist": () => ({ found: false }), "GET /api/favourite": () => ({ found: false }) } });
  t.after(c.close);
  c.run(artistPage(true));
  await c.until(() => c.callsTo("/api/favourite").length === 1);
  await tick(20);
  assert.equal(c.$("#pageHeart .page-heart"), null);
});

/* ---------- opened from an artist's Appearances ---------- */
const featRoutes = (over = {}) => {
  const list = (title, items, subtitle) => ({ action: "list", list: { title, subtitle, count: items.length, level: 1, image_key: "k" }, items });
  return {
    "/api/browse": ({ body }) => {
      if (body.item_key === "cat") return list("Albums", [{ title: "Arrival", subtitle: "ABBA", hint: "list", item_key: "al" }]);
      if (body.item_key === "al") return list("Arrival", [{ title: "Play Album", hint: "action_list", item_key: "p" },
        ...["Dancing Queen", "Arrival", "Tiger"].map((x, i) => ({ title: `${i + 1}. ${x}`, subtitle: "ABBA", hint: "action_list", item_key: `t${i}` }))], "ABBA");
      return list("Search", [{ title: "Albums", subtitle: "1 Results", hint: "list", item_key: "cat" }]);
    },
    "/api/deep/artist": () => ({ found: true, name: "Benny Andersson", genres: [], similar: [], appearances: [{ title: "Arrival", artist: "ABBA", year: 1976 }] }),
    "/api/deep/album": () => ({ found: true, genres: [], tracks: [1, 2, 3].map((n) => ({ key: `k${n}`, n, title: "t", length: `${n}:00`, plays: n })) }),
    "/api/deep/featuring": () => ({ found: true, artist: "Benny Andersson", image_src: "/api/dimage/ben", tracks: [{ key: "k2", title: "Arrival" }, { key: "k3", title: "Tiger" }] }),
    ...over,
  };
};
const bennyPage = `S.stack = [{ kind: "home" }, makePage({ list: { title: "Benny Andersson", count: 1, level: 3, image_key: "b" }, items: [{ title: "Piano", hint: "list", item_key: "z", image_key: "p" }] }, { hierarchy: "browse", round: true })]; render();`;
const rowTitles = (c, sel) => c.$$(`${sel} .row .row-title`).map((x) => x.textContent);
async function openAppearance(t, over) {
  const c = await bootClient({ zones: [makeZone()], routes: featRoutes(over) });
  t.after(c.close);
  c.run(bennyPage);
  await c.until(() => c.$(".app-card"));
  c.click(".app-card");
  await c.until(() => c.text(".hero-title") === "Arrival" && c.$("#listBody .r-len") && c.text("#listBody .row .r-len"));
  return c;
}

test("an album opened from Appearances starts with the artist and their tracks on it; the full list is unchanged", async (t) => {
  const c = await openAppearance(t);
  await c.until(() => rowTitles(c, "#featuring").length);
  assert.deepEqual(c.callsTo("/api/deep/featuring")[0].query, { artist: "Benny Andersson", title: "Arrival", by: "ABBA" });
  assert.equal(c.text("#featHead"), "Tracks featuring Benny Andersson");
  assert.equal(c.text(".feat-head p"), "2 of 3 tracks");
  assert.match(c.$(".feat-art img").getAttribute("src"), /dimage\/ben/);
  assert.equal(c.$("#featHead [data-action='open-artist']").dataset.name, "Benny Andersson");
  assert.deepEqual(rowTitles(c, "#featuring"), ["Arrival", "Tiger"]);
  assert.equal(c.text("#featuring .row .r-len"), "2:00");
  assert.deepEqual(rowTitles(c, "#listBody"), ["Dancing Queen", "Arrival", "Tiger"]);
  assert.ok(c.$("#featuring").compareDocumentPosition(c.$("#listBody")) & 4, "above the tracks");
  assert.equal(c.$("#featuring .row").dataset.i, c.$$("#listBody .row")[1].dataset.i, "the same row: same menu and play");
  // The address brings the section back (reload, Forward)
  const at = c.run("cur().route");
  assert.equal(at, "/album/Arrival/ABBA~~Benny%20Andersson");
  await c.run(`openRoute(${JSON.stringify(at)})`);
  await c.until(() => rowTitles(c, "#featuring").length === 2);
  // Opened any other way, there's no such section
  await c.run('openAlbumByName("Arrival", "ABBA")');
  assert.equal(c.text(".hero-title"), "Arrival");
  assert.equal(c.$("#featuring"), null);
  assert.equal(c.run("cur().route"), "/album/Arrival/ABBA");
});

test("featured tracks of another version match by title; with no track credits it says so; without Deep Roon there's no section", async (t) => {
  const other = await openAppearance(t, { "/api/deep/featuring": () => ({ found: true, tracks: [{ key: "zz", title: "tiger" }] }) });
  await other.until(() => rowTitles(other, "#featuring").length);
  assert.deepEqual(rowTitles(other, "#featuring"), ["Tiger"]);
  assert.equal(other.text(".feat-art .initials"), "BA", "no photo: initials");
  const none = await openAppearance(t, { "/api/deep/featuring": () => ({ found: true, tracks: [] }) });
  await none.until(() => /not on particular tracks/.test(none.text(".feat-head p")));
  assert.equal(none.$("#featuring .row"), null);
  const off = await openAppearance(t, { "/api/deep/featuring": () => ({ found: false }) });
  await off.until(() => off.$("#featuring").innerHTML === "");
  assert.equal(rowTitles(off, "#listBody").length, 3);
});
