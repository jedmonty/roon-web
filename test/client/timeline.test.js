"use strict";
// The Timeline page: a day or a week by genre, artist, album and composer, and getting there from Home.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");

const TODAY = "2026-12-25";
const step = (name, by) => { const [y, m, d] = name.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10); };
const weeksFrom = (from) => ({ available: true, seconds: 100, about: false, weeks: [0, 1, 2, 3].map((w) => ({ from: step(from, 7 * w), seconds: 600,
  days: [0, 1, 2, 3, 4, 5, 6].map((i) => (step(from, 7 * w + i) > TODAY ? null : i === 3 ? 600 : 0)) })) });
const day = (over = {}) => ({ available: true, date: "2026-12-17", week: false, today: TODAY, seconds: 4920, tracks: 21, about: false, details: true,
  genres: [{ name: "Folk", seconds: 1200 }, { name: "Jazz <b>", seconds: 600 }],
  artists: [{ name: "Ida Marsh", image_src: "/api/dimage/ida", seconds: 840 }, { name: "Olin Reyes", image_src: null, seconds: 420 }],
  albums: [{ key: "9a", title: "Harbour", artist: "Ida Marsh", image_src: "/api/dimage/h", seconds: 840 }, { key: null, title: "Hits", artist: "Various Artists", image_src: null, seconds: 60 }],
  composers: [{ name: "Mara Quill", image_src: null, seconds: 900 }], ...over });
const answers = (req) => { const date = req.query.date || "2026-12-24", week = req.query.week === "1"; return day({ date, week }); };

const opened = [];
test.afterEach(() => Promise.all(opened.splice(0).map((c) => c.close())));
async function boot(o = {}) {
  const c = await bootClient({ zones: [makeZone()], ...o, routes: {
    "/api/timeline": answers, "/api/listening": (req) => weeksFrom((req.query.of || TODAY) < "2026-11-30" ? "2026-11-02" : "2026-11-30"),
    "/api/genre-images": () => ({ available: true, images: { Folk: { image_src: "/api/dimage/folk", artist: "Ida Marsh" } } }),
    "/api/deep/artist-photos": (req) => ({ artists: req.all("name").map((name) => ({ name, found: true, image_src: name === "Olin Reyes" ? "/api/dimage/olin" : null })) }),
    ...o.routes } });
  opened.push(c);
  return c;
}
const at = (c) => c.window.location.hash;
const ready = (c, title) => c.until(() => c.$(".tl-lists:not(.old)") && c.$(".tl-day.on") && (!title || c.text(".timeline h1") === title));

test("a dot on Home's Recent listening opens that day, a week's bar that week, and Back returns to Home", async () => {
  const c = await boot();
  await c.until(() => c.$("#listening .ls-day"));
  c.click('.ls-day[data-date="2026-12-17"]');
  await ready(c);
  assert.equal(at(c), "#/nav/timeline/2026-12-17");
  assert.equal(c.text(".nav-item.active"), "Timeline");
  assert.match(c.text(".tl-total"), /1h 22m · 21 tracks/);
  c.window.history.back();
  await c.until(() => c.$("#listening .ls-week"));
  c.click(c.$$(".ls-week")[2]);
  await ready(c);
  assert.equal(at(c), "#/nav/timeline/week/2026-12-14");
  assert.equal(c.$$(".tl-day.on").length, 7);
});

test("the four lists: time, a bar against the longest, and photos that come later", async () => {
  const c = await boot({ url: "http://192.168.5.133:3000/#/nav/timeline/2026-12-17" });
  await ready(c);
  const rows = (id) => c.$$(`.tl-${id} :is(.tl-row, .tl-genre)`).map((r) => [r.querySelector(".tl-name").textContent, r.querySelector(".tl-time").textContent]);
  assert.deepEqual(rows("genres"), [["Folk", "20m"], ["Jazz <b>", "10m"]]);
  assert.deepEqual(rows("artists"), [["Ida Marsh", "14m"], ["Olin Reyes", "7m"]]);
  assert.deepEqual(rows("albums"), [["Harbour", "14m"], ["Hits", "1m"]]);
  assert.deepEqual(rows("composers"), [["Mara Quill", "15m"]]);
  assert.deepEqual(c.$$(".tl-artists .tl-bar i").map((i) => i.getAttribute("style")), ["--f:1.0000", "--f:0.5000"]);
  await c.until(() => c.$('.tl-artists img[src^="/api/dimage/olin"]') && c.$('.tl-genres img[src^="/api/dimage/folk"]'));
  assert.equal(c.text(".tl-composers .initials"), "MQ", "none known: initials");
  assert.deepEqual(c.callsTo("/api/deep/artist-photos").length, 1, "only for those without one");
  assert.equal(c.$(".tl-albums .tl-by .artist-link").dataset.name, "Ida Marsh");
});

test("another day: by the arrows, the days along the top and the date field, without filling the browser's history", async () => {
  const c = await boot({ url: "http://192.168.5.133:3000/#/nav/timeline/2026-12-17" });
  await ready(c);
  const entries = c.window.history.length;
  c.click('[data-action="tl-step"][data-by="-1"]');
  await c.until(() => at(c).endsWith("/2026-12-16") && c.$(".tl-lists:not(.old)"));
  c.click('.tl-day[data-date="2026-12-25"]');
  await c.until(() => at(c).endsWith("/2026-12-25") && c.$(".tl-lists:not(.old)"));
  assert.equal(c.$('[data-action="tl-step"][data-by="1"]').disabled, true, "nothing after today");
  assert.equal(c.$$(".tl-day.ahead").length, 2, "days still to come can't be picked");
  assert.equal(c.callsTo("/api/listening").length, 1, "the same four weeks");
  const field = c.$("#tlDate");
  field.value = "2026-11-05";
  field.dispatchEvent(new c.window.Event("change", { bubbles: true }));
  await c.until(() => c.$('.tl-day.on[data-date="2026-11-05"]') && c.$(".tl-lists:not(.old)"));
  assert.equal(c.window.history.length, entries);
});

test("Day and Week: a day's week, and back to its last day with music", async () => {
  const c = await boot({ url: "http://192.168.5.133:3000/#/nav/timeline/2026-12-18" });
  await ready(c);
  c.click('[data-span="week"]');
  await c.until(() => at(c).endsWith("/week/2026-12-14") && c.$(".tl-lists:not(.old)"));
  assert.equal(c.callsTo("/api/timeline").at(-1).query.week, "1");
  c.click('[data-span="day"]');
  await c.until(() => at(c).endsWith("/timeline/2026-12-17"));
});

test("names open the page, the blue buttons play", async () => {
  const c = await boot({ url: "http://192.168.5.133:3000/#/nav/timeline/2026-12-17", routes: { "/api/favourites/play": () => ({ ok: true }),
    "/api/genre-path": () => ({ name: "Folk", path: ["Folk"] }), "/api/quickplay": () => ({ action: "none" }),
    "/api/browse": (req) => ({ action: "list", list: { title: "Folk", level: 1 }, items: [{ title: "Play Genre", hint: "action_list", item_key: `k:${req.body.path}` }] }) } });
  await ready(c);
  c.run("window.went = []; for (const n of ['openGenreByName', 'openArtistByName', 'openAlbumByName', 'openComposerByName', 'playAlbumByName', 'playPersonByName']) { try { eval(`${n} = (...a) => { went.push([n, ...a]); }`); } catch {} }");
  for (const id of ["genres", "artists", "albums", "composers"]) c.click(`.tl-${id} .tl-name`);
  assert.deepEqual(JSON.parse(c.run("JSON.stringify(went)")), [["openGenreByName", "Folk"], ["openArtistByName", "Ida Marsh"], ["openAlbumByName", "Harbour", "Ida Marsh"], ["openComposerByName", "Mara Quill"]]);
  c.click(".tl-albums .tl-play");
  await c.until(() => c.callsTo("/api/favourites/play").length);
  assert.equal(c.callsTo("/api/favourites/play")[0].body.key, "9a");
  c.click(".tl-genres .tl-play");
  await c.until(() => c.callsTo("/api/quickplay").length);
  const { hierarchy, item_key, action } = c.callsTo("/api/quickplay")[0].body;
  assert.deepEqual([hierarchy, item_key, action], ["genres", "k:Folk", undefined], "the way Roon offers to play a genre");
});

test("a long list starts with 50 and shows the rest when asked", async () => {
  const many = Array.from({ length: 120 }, (_, i) => ({ name: `A ${i}`, image_src: "/api/dimage/a", seconds: 500 - i }));
  const c = await boot({ url: "http://192.168.5.133:3000/#/nav/timeline/2026-12-17", routes: { "/api/timeline": () => day({ artists: many }) } });
  await ready(c);
  assert.equal(c.$$(".tl-artists .tl-row").length, 50);
  c.click('.tl-artists [data-action="tl-all"]');
  assert.equal(c.$$(".tl-artists .tl-row").length, 120);
});

test("nothing played, no Deep Roon, no details and a failure each say so", async () => {
  const say = async (answer) => {
    const c = await boot({ url: "http://192.168.5.133:3000/#/nav/timeline/2026-12-17", routes: { "/api/timeline": answer } });
    await c.until(() => c.$("#tlLists") && !c.$("#tlLists .spinner") && c.text("#tlLists"));
    return c.text("#tlLists");
  };
  assert.match(await say(() => day({ tracks: 0, seconds: 0 })), /Nothing played/);
  assert.match(await say(() => ({ available: false })), /needs Deep Roon/);
  assert.match(await say(() => day({ details: false, genres: [], composers: [] })), /Restarting Roon Web’s connector/);
  assert.match(await say(() => ({ __status: 500, body: { error: "history is down" } })), /history is down.*Try again/s);
});

test("something is played: a page with today on it follows, an older day doesn't", async () => {
  const c = await boot({ url: "http://192.168.5.133:3000/#/nav/timeline/2026-12-17" });
  await ready(c);
  await tick(20);
  const asked = () => c.callsTo("/api/timeline").length, before = asked();
  c.push({ type: "history" });
  await tick(20);
  assert.equal(asked(), before);
  c.click('.tl-day[data-date="2026-12-25"]');
  await c.until(() => asked() === before + 1 && c.$(".tl-lists:not(.old)"));
  c.push({ type: "history" });
  await c.until(() => asked() === before + 2);
});
