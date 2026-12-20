"use strict";
// What the page does when the connector or Roon says no, and small things that follow what's playing.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

const no = (error) => () => ({ __status: 500, body: { error } });
const boot = async (t, routes = {}) => {
  const c = await bootClient({ zones: [makeZone()], routes });
  t.after(c.close);
  return c;
};
const row = (n, title) => ({ title: `${n}. ${title}`, subtitle: "Someone", hint: "action_list", item_key: `k${n}` });
const show = (c, items, level = 1) => c.run(`(() => { S.stack = [S.stack[0], makePage(${JSON.stringify({ list: { title: "An Album", count: items.length, level }, items })}, { hierarchy: "browse" })]; render(); navigated(cur(), "/nav/browse/x"); })()`);

test("shuffle shows at once, and goes back if Roon refuses", async (t) => {
  const c = await boot(t, { "/api/transport/settings": no("Not for this zone") });
  const on = () => c.run("zone().settings.shuffle");
  c.click(`#transportButtons [data-ctl="shuffle"]`);
  assert.equal(on(), true);
  await c.until(() => c.text("#toast") === "Not for this zone");
  assert.equal(on(), false);
});

test("DSP presets that can't be read say why in their panel", async (t) => {
  const c = await boot(t, { "/api/dsp": no("Roon is busy") });
  c.click('#transportButtons [data-action="dsp"]');
  await c.until(() => c.text("#popover .dsp-note") === "Roon is busy");
});

test("the track that's playing is marked in a list that's open, and the mark follows", async (t) => {
  const c = await boot(t);
  show(c, [row(1, "Dream On"), row(2, "Walk This Way")]);
  const marked = () => c.$$(".row.playing .row-title").map((e) => e.textContent).join();
  c.run("cur().lastNp = null; renderPlayer()");
  assert.equal(marked(), "Dream On");
  const line = { line1: "Walk This Way", line2: "Aerosmith", line3: "Aerosmith" };
  c.push({ type: "zones", zones: [makeZone({ now_playing: { one_line: line, two_line: line, three_line: line } })] });
  assert.equal(marked(), "Walk This Way");
});

test("a menu's actions say what they did, or why not; the list is read again after one that failed", async (t) => {
  let refuse = false;
  const c = await boot(t, {
    "/api/quickplay": () => (refuse ? no("Roon is busy")() : { items: [{ ...row(1, "Dreams"), item_key: "new" }, row(2, "Songbird")] }),
    "/api/play-from-here": no("Roon is busy"),
  });
  show(c, [row(1, "Dreams"), row(2, "Songbird")]);
  await c.run('quickPlay(cur().items[0], cur(), "Queue")');
  assert.equal(c.text("#toast"), "Queue: 1. Dreams");
  assert.equal(c.run("cur().items[0].item_key"), "new", "with the list's new keys");
  refuse = true;
  await c.run("quickPlay(cur().items[0])");
  assert.equal(c.text("#toast"), "Roon is busy");
  const before = c.callsTo("/api/action").length;
  await c.run("playFromHere(cur(), cur().items[0], 0, 1)");
  assert.equal(c.callsTo("/api/action").length, before + 1);
  c.run("S.zoneId = null");
  await c.run("quickPlay(cur().items[0])");
  assert.equal(c.text("#toast"), "Pick a zone first");
});

test("photos found for the artist go to Now Playing; only a secure web page becomes a link", async (t) => {
  const c = await boot(t);
  const url = "/api/ximage/abc";
  c.click("#npMini .np-open");
  await c.until(() => !c.$("#nowPlaying").hidden && c.$("#npCredit"));
  for (const [page, href] of [["https://photos.example/1", "https://photos.example/1"], ["javascript:void 0", null], ["http://photos.example/1", null]]) {
    c.push({ type: "artistimages", artist: "Aerosmith", images: [url], credits: { [url]: "A <i>Photographer</i>" }, pages: { [url]: page }, sizes: {} });
    assert.equal(c.run("NowPlaying.artistImgs.aerosmith.join()"), url);
    c.run(`showCredit("${url}")`);
    assert.equal(c.$("#npCredit").getAttribute("href"), href, page);
    assert.match(c.text("#npCredit"), /A <i>Photographer<\/i>/);
  }
});

test("a list Roon has forgotten is opened again from its address, also when going back to it", async (t) => {
  const c = await boot(t, { "/api/action": () => ({ lost: true }) });
  c.run("window.opened = []; openAt = async (r) => { opened.push(r); }");
  show(c, [row(1, "Dreams")], 3);
  await c.run("refreshStalePage()");
  assert.equal(c.run("opened.join()"), "/nav/browse/x");
  show(c, [row(1, "Dreams")], 3);
  c.run('S.stack.push({ kind: "settings" })');
  await c.run("popTo(1)");
  assert.equal(c.run("opened.join()"), "/nav/browse/x,/nav/browse/x");
});
