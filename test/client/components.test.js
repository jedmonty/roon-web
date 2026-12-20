"use strict";
// The shared building blocks: rules the site and the connector share
// (shared.js), a long browse list loading more as you scroll (the pager), and
// opening a search result by walking through Roon's lists (walk), past the
// section list and an album's versions page.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");
const shared = require("../../public/js/shared");
const History = require("../../history");

test("the site and the connector use the same rules (shared.js)", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  const np = makeZone().now_playing;
  assert.equal(c.run(`trackKey(${JSON.stringify(np)})`), History.trackKey(np));
  assert.equal(c.run(`primaryArtist("Willy DeVille / Mike Deville")`), shared.primaryArtist("Willy DeVille / Mike Deville"));
  assert.equal(c.run(`PLAY_GROUP.test("Play Album")`), true);
  assert.equal(c.run(`isCategory({ hint: "list", subtitle: "12 Results" })`), true);
});

test("a zone update that changes nothing shown leaves the player bar and the queue alone", async (t) => {
  const z1 = makeZone();
  const z2 = makeZone({ zone_id: "z2", display_name: "Kitchen", state: "paused" });
  const c = await bootClient({ zones: [z1, z2] });
  t.after(c.close);
  c.click('[data-action="queue"]');
  const q = (id, title) => ({ queue_item_id: id, length: 200, image_key: `q${id}`, two_line: { line1: title, line2: "Someone" } });
  c.push({ type: "queue", zone_id: "z1", items: [q(1, "Dream On"), q(2, "Sweet Emotion"), q(3, "Walk This Way")] });
  await c.until(() => c.$$("#queueDrawer .qitem").length === 3);
  const cover = c.$("#npMini img"), play = c.$('#transportButtons [data-ctl="playpause"]'), row = c.$("#queueDrawer .qitem");
  // Another zone's volume changes: nothing here is redrawn
  const quieter = { ...z2, outputs: [{ ...z2.outputs[0], volume: { ...z2.outputs[0].volume, value: 12 } }] };
  c.push({ type: "zones", zones: [z1, quieter] });
  await c.tick(10);
  assert.ok(cover.isConnected && play.isConnected && row.isConnected, "same nodes, not rebuilt");
  // This zone pauses: the play button changes, the queue still isn't rebuilt
  c.push({ type: "zones", zones: [{ ...z1, state: "paused" }, quieter] });
  await c.until(() => c.$('#transportButtons [data-ctl="playpause"]').getAttribute("aria-label") === "Play");
  assert.ok(row.isConnected && cover.isConnected);
});

test("a long browse list adds the next rows to the end as you scroll, then stops", async (t) => {
  const names = Array.from({ length: 250 }, (_, i) => ({ title: `Playlist ${i + 1}`, subtitle: "", hint: "list", item_key: `p${i}` }));
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Playlists", count: 250, level: 0 }, items: names.slice(0, 200) }),
    "/api/load": (req) => ({ items: names.slice(req.body.offset, req.body.offset + req.body.count) }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="playlists"]');
  await c.until(() => c.$$(".grid .card").length === 200);
  assert.ok(c.$("#sentinel"), "more to come");
  const first = c.$(".grid .card");
  c.run("loadMore(cur())"); // what the pager does when the end of the list comes into view
  await c.until(() => c.$$(".grid .card").length === 250);
  assert.ok(first.isConnected, "the rows already there weren't redrawn");
  assert.equal(c.text(".grid .card:last-child .card-title"), "Playlist 250");
  assert.equal(c.$("#sentinel"), null, "the end: no more loading");
  assert.deepEqual(c.callsTo("/api/load").map((x) => x.body.offset), [200]);
});

test("an address for an album opened from an artist's page opens that album again (reload, bookmark)", async (t) => {
  const browse = (req) => {
    const b = req.body;
    if (b.pop_all) return { action: "list", list: { title: "Search", count: 1, level: 0 }, items: [{ title: "Artists", subtitle: "1 Result", hint: "list", item_key: "cat" }] };
    if (b.item_key === "cat") return { action: "list", list: { title: "Artists", count: 1, level: 1 }, items: [{ title: "Peter Gabriel", subtitle: "9 Albums", hint: "list", item_key: "pg" }] };
    if (b.item_key === "pg") return { action: "list", list: { title: "Peter Gabriel", count: 1, level: 2, image_key: "pg" }, items: [{ title: "187 # So", subtitle: "Peter Gabriel", hint: "list", item_key: "so", image_key: "so" }] };
    if (b.item_key === "so") return { action: "list", list: { title: "187 # So", subtitle: "Peter Gabriel", count: 2, level: 3, image_key: "so" }, items: [
      { title: "Play Album", hint: "action_list", item_key: "play" }, { title: "1. Red Rain", subtitle: "Peter Gabriel", hint: "action_list", item_key: "t1" },
    ] };
    return {};
  };
  const c = await bootClient({
    zones: [makeZone()], url: "http://192.168.5.133:3000/#/artist/Peter%20Gabriel/187%20%23%20So",
    routes: { "/api/browse": browse, "/api/deep/artist": () => ({ found: false }), "/api/deep/album": () => ({ found: false }) },
  });
  t.after(c.close);
  await c.until(() => c.text(".hero-title") === "187 # So");
  assert.equal(c.window.location.hash, "#/artist/Peter%20Gabriel/187%20%23%20So");
  // Opened from an address, it's one history entry; the app's Back (Backspace) goes up to the artist.
  c.run("back()");
  await c.until(() => c.text(".hero-title") === "Peter Gabriel");
});

test("a search result opens through its section and the album's versions page; Back returns to the results", async (t) => {
  const browse = (req) => {
    const b = req.body;
    if (b.pop_all) return { action: "list", list: { title: "Search", count: 2, level: 0 }, items: [
      { title: "Albums", subtitle: "2 Results", hint: "list", item_key: "cat-albums" },
      { title: "Artists", subtitle: "1 Result", hint: "list", item_key: "cat-artists" },
    ] };
    if (b.item_key === "cat-albums") return { action: "list", list: { title: "Albums", count: 2, level: 1 }, items: [
      { title: "Tusk", subtitle: "Fleetwood Mac", hint: "list", item_key: "al-tusk" },
      { title: "Rumours", subtitle: "Fleetwood Mac", hint: "list", item_key: "al-rumours" },
    ] };
    if (b.item_key === "al-rumours") return { action: "list", list: { title: "Rumours", count: 2, level: 2 }, items: [
      { title: "Rumours", subtitle: "Fleetwood Mac", hint: "list", item_key: "v1" },
      { title: "Rumours", subtitle: "Fleetwood Mac", hint: "list", item_key: "v2" },
    ] };
    if (b.item_key === "v1") return { action: "list", list: { title: "Rumours", subtitle: "Fleetwood Mac", count: 2, level: 3, image_key: "r" }, items: [
      { title: "Play Album", hint: "action_list", item_key: "play" },
      { title: "1. Second Hand News", subtitle: "Fleetwood Mac", hint: "action_list", item_key: "t1" },
    ] };
    return {};
  };
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": browse,
    "/api/action": () => ({}),
    "/api/search-overview": () => ({ query: "rumours", top: null, sections: [
      { title: "Albums", total: 2, items: [{ title: "Tusk", subtitle: "Fleetwood Mac", hint: "list" }, { title: "Rumours", subtitle: "Fleetwood Mac", hint: "list" }] },
    ] }),
  } });
  t.after(c.close);
  c.$("#searchInput").value = "rumours";
  c.$("#searchForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => c.$('[data-action="sr-open"]'));
  c.click('[data-action="sr-open"][data-title="Rumours"]');
  await c.until(() => c.text(".hero-title") === "Rumours");
  assert.deepEqual(c.callsTo("/api/browse").map((x) => x.body.item_key).filter(Boolean), ["cat-albums", "al-rumours", "v1"]);
  assert.equal(c.run("S.stack.filter((p) => p.transit).length"), 2, "the section list and the versions page are passed through");
  c.window.history.back();
  await c.until(() => c.$(".search-page"));
});

test("the … on a playlist's cover plays it without opening it; a person's photo has none", async (t) => {
  const c = await bootClient({ zones: [makeZone()], routes: {
    "/api/browse": () => ({ action: "list", list: { title: "Playlists", count: 2, level: 0 }, items: ["Road Trip", "Sunday"].map((title, i) => ({ title, subtitle: "", hint: "list", item_key: `p${i}` })) }),
    "/api/quickplay": () => ({ action: "message" }),
  } });
  t.after(c.close);
  c.click('[data-action="nav"][data-id="playlists"]');
  await c.until(() => c.$$(".grid .cover-more").length === 2);
  assert.equal(c.$$(".grid .cover-more")[1].getAttribute("aria-label"), "Play options for Sunday");
  const opened = c.callsTo("/api/browse").length;
  c.click(c.$$(".grid .cover-more")[1]);
  assert.deepEqual(c.$$("#popover .menu-item").map((b) => b.textContent.trim()), ["Play Now", "Add Next", "Queue", "Start Radio"]);
  c.click(c.$$("#popover .menu-item")[2]);
  await c.until(() => c.text("#toast") === "Queue: Sunday");
  const { item_key, action, restore_level } = c.callsTo("/api/quickplay")[0].body;
  assert.deepEqual({ item_key, action, restore_level }, { item_key: "p1", action: "Queue", restore_level: 0 });
  assert.equal(c.callsTo("/api/browse").length, opened, "the playlist wasn't opened");
  assert.equal(c.run(`cardHTML({ title: "Kate Bush", hint: "list", item_key: "a" }, 0, true).includes("cover-more")`), false);
});

test("messages are read out by screen readers: the same text in a live region that's always there", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  const live = c.$("#announce");
  assert.equal(live.getAttribute("role"), "status");
  assert.equal(live.hidden, false);
  assert.equal(live.textContent, "");
  const real = c.window.setTimeout;
  let later;
  c.window.setTimeout = (fn) => { later = fn; return 0; };
  c.run('toast("Queue: Sunday")');
  c.window.setTimeout = real;
  assert.equal(c.text("#toast"), "Queue: Sunday");
  assert.equal(live.textContent, "Queue: Sunday");
  assert.equal(c.$("#toast span").getAttribute("aria-hidden"), "true", "not read twice");
  later();
  assert.equal(c.$("#toast").hidden, true);
  assert.equal(live.textContent, "", "so the same message is read again next time");
});
