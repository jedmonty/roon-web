"use strict";
// "Played earlier" in the queue panel: closed at first, kept up to date as
// tracks change, and each track can be played or queued again.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone, tick } = require("../helpers/client");

const qItem = (id, title) => ({ queue_item_id: id, length: 200, image_key: null, one_line: { line1: title }, two_line: { line1: title, line2: "X" } });
const past = (title, heard, over = {}) => ({ title, artist: "X", album: "Y", length: "3:20", track_key: `k${title}`, image_src: null, heard, ...over });
const PATH = "/api/queue/earlier";
const head = (c) => c.$('[data-action="queue-earlier"]');
const rows = (c) => c.$$(".qitem.past").map((r) => [r.querySelector(".t").textContent, r.querySelector(".d").textContent.trim()]);

async function open(t, items, o = {}) {
  const answer = typeof items === "function" ? items : () => ({ available: true, total: items.length, items });
  const c = await bootClient({ zones: [makeZone()], ...o, routes: { [`GET ${PATH}`]: answer, ...(o.routes || {}) } });
  t.after(c.close);
  c.click('#transportButtons [data-action="queue"]');
  c.push({ type: "queue", zone_id: "z1", items: [qItem(5, "Now"), qItem(6, "Next")] });
  await c.until(() => c.callsTo(PATH).length);
  await tick(10);
  return c;
}

test("it's closed at first with how many there are, and opens above the playing track", async (t) => {
  const c = await open(t, [past("A", 100), past("B", 34), past("C", 0), past("D", 3), past("E", null)]);
  assert.equal(c.callsTo(PATH)[0].query.zone_id, "z1");
  assert.equal(head(c).textContent.trim(), "Played earlier5");
  assert.equal(head(c).getAttribute("aria-expanded"), "false");
  assert.equal(rows(c).length, 0);
  c.click(head(c));
  assert.equal(head(c).getAttribute("aria-expanded"), "true");
  assert.deepEqual(rows(c), [["A", "3:20"], ["B", "Heard 34%"], ["C", "Skipped"], ["D", "Skipped"], ["E", "3:20"]]);
  assert.deepEqual(c.$$(".qitem.past.skipped .t").map((x) => x.textContent), ["C", "D"]);
  assert.deepEqual(c.$$("#queueDrawer .qitem .t").map((x) => x.textContent).slice(-3), ["E", "Now", "Next"], "the playing track comes after them");
  assert.equal(c.$(".qitem.current .t").textContent, "Now");
  c.click(head(c));
  assert.equal(rows(c).length, 0, "and closes again");
});

test("when Roon has more than are listed, it says so", async (t) => {
  const c = await open(t, () => ({ available: true, total: 240, items: [past("A", 100), past("B", 100)] }));
  assert.equal(c.$(".q-n").textContent, "240");
  c.click(head(c));
  assert.equal(c.$(".q-note").textContent, "The last 2 of 240 tracks");
});

test("it isn't there with nothing played, without Deep Roon, or when asking fails", async (t) => {
  for (const answer of [() => ({ available: true, total: 0, items: [] }), () => ({ available: false }), () => ({ __status: 502, body: { error: "no" } })]) {
    const c = await open(t, answer);
    assert.equal(head(c), null);
    assert.equal(c.$$("#queueDrawer .qitem").length, 2, "the queue itself is fine");
    assert.equal(c.$("#toast").hidden || !c.$("#toast").textContent.includes("no"), true, "and no message about it");
  }
});

test("it's asked for again when the track changes and when the panel opens, not on every update", async (t) => {
  let n = 0;
  const c = await open(t, () => { n++; return { available: true, total: n, items: Array.from({ length: n }, (_, i) => past(`P${i + 1}`, 100)) }; });
  c.click(head(c));
  c.push({ type: "queue", zone_id: "z1", items: [qItem(5, "Now"), qItem(6, "Next"), qItem(7, "More")] });
  c.push({ type: "zones", zones: [makeZone()] });
  await tick(10);
  assert.equal(n, 1, "the same track is playing");
  c.push({ type: "queue", zone_id: "z1", items: [qItem(6, "Next"), qItem(7, "More")] });
  await c.until(() => rows(c).length === 2);
  assert.equal(head(c).getAttribute("aria-expanded"), "true", "still open");
  c.click('[data-action="close-queue"]');
  c.push({ type: "queue", zone_id: "z1", items: [qItem(7, "More")] });
  await tick(10);
  assert.equal(n, 2, "nothing is asked while the panel is closed");
  c.click('#transportButtons [data-action="queue"]');
  await c.until(() => rows(c).length === 3);
  c.click('[data-action="close-queue"]');
  c.click('#transportButtons [data-action="queue"]');
  await c.until(() => rows(c).length === 4); // on the same track too: it may have been changed elsewhere
});

test("another zone's tracks never show, and a late answer for the zone you left is dropped", async (t) => {
  let late;
  const c = await open(t, (req) => (req.query.zone_id === "z1" ? new Promise((r) => { late = r; }) : { available: true, total: 1, items: [past("Other room", 100)] }),
    { zones: [makeZone(), makeZone({ zone_id: "z2", display_name: "Kitchen" })] });
  c.run('setZone("z2")');
  c.push({ type: "queue", zone_id: "z2", items: [qItem(50, "There")] });
  await c.until(() => head(c));
  late({ available: true, total: 1, items: [past("First room", 100)] });
  await tick(10);
  c.click(head(c));
  assert.deepEqual(rows(c).map((r) => r[0]), ["Other room"]);
});

test("a track's menu plays or queues it by its key", async (t) => {
  const played = [];
  const c = await open(t, [past("Night <b>Ferry</b>", 0, { track_key: "77" }), past("No key", 100, { track_key: null })],
    { routes: { "POST /api/favourites/play": (req) => { played.push(req.body); return { ok: true }; } } });
  c.click(head(c));
  assert.equal(c.$(".qitem.past b"), null, "titles are shown as text");
  for (const [i, mode] of ["now", "next", "queue"].entries()) {
    c.click('[data-action="earlier-track"][data-i="0"]');
    const entries = c.$$("#popover .menu-item");
    assert.deepEqual(entries.map((e) => e.textContent.trim()), ["Play Now", "Add Next", "Queue", "Add to playlist", "Add to Listen Later"]);
    c.click(entries[i]);
    await c.until(() => played.length === i + 1);
    assert.deepEqual(played[i], { zone_id: "z1", kind: "tracks", keys: ["77"], mode });
  }
  c.click('[data-action="earlier-track"][data-i="1"]');
  assert.match(c.$("#toast").textContent, /can’t be played/);
});
