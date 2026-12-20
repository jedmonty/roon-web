"use strict";
// What the connector sends (titles, names and biographies from Roon) is shown
// as text and never becomes part of the page; and the page's
// Content-Security-Policy refuses any script that isn't one of its own files.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { bootClient, makeZone } = require("../helpers/client");

const PUBLIC = path.join(__dirname, "..", "..", "public");

/* ---------- what a connector sends is text, never markup ---------- */

// Text that would add an element (and run script) if it were written into the page as it is.
const BAD = '"><img src=x onerror=alert(1) class=pwned>';
const pwned = (c, html) => {
  const d = c.document.createElement("div");
  d.innerHTML = html;
  return d.querySelectorAll(".pwned, [onerror], [onload], [onclick], script").length;
};
// The same, for the page as it stands (its own script tags aside)
const pwnedPage = (c) => c.$$(".pwned, [onerror], [onload], [onclick]").length;

test("values the page used to take for numbers (years, times, ids, volume) can't add anything to it", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  const html = (code) => c.run(code.replace(/BAD/g, JSON.stringify(BAD)));
  for (const [what, code] of [
    ["a track's size", "favTrackRowHTML({ title: 'x', size: BAD }, 0)"],
    ["a track's year", "extraCellsHTML({ year: BAD, plays: BAD, last_played: 1, format: BAD })"],
    ["a library track", "favTrackRowHTML({ title: BAD, artist: BAD, album: BAD, year: BAD, length: BAD, image_src: BAD }, 0)"],
    ["a play in History", "historyRowHTML({ title: BAD, artist: BAD, album: BAD, at: BAD, percent: BAD, length: BAD, zone: BAD, year: BAD, image_src: BAD }, 0)"],
    ["a queue item", "queueItemsHTML([{ queue_item_id: BAD, image_key: BAD, length: 10, one_line: { line1: BAD }, two_line: { line1: BAD, line2: BAD } }], 10)"],
    ["an album's details", "albumInfoHTML({ stars: BAD, year: BAD, label: BAD, format: BAD, genres: [BAD], review: { text: BAD, author: BAD, source: BAD } })"],
    ["an artist's appearances", "artistMoreHTML({ appearances: [{ title: BAD, artist: BAD, year: BAD, image_src: BAD }], similar: [{ name: BAD, image_src: BAD }] })"],
  ]) assert.equal(pwned(c, html(code)), 0, what);
  // Star ratings that aren't 0 to 5 don't break the page either
  for (const stars of [99, -3, "x", 2.5]) assert.doesNotThrow(() => c.run(`albumInfoHTML({ stars: ${JSON.stringify(stars)} })`), String(stars));
});

test("a zone described with markup shows as text: Home, the player bar, the volume and queue panels", async (t) => {
  const zone = makeZone({
    display_name: BAD,
    now_playing: { image_key: BAD, one_line: { line1: BAD }, two_line: { line1: BAD, line2: BAD }, three_line: { line1: BAD, line2: BAD, line3: BAD } },
    outputs: [{ output_id: BAD, display_name: BAD, volume: { type: "number", min: BAD, max: BAD, value: BAD, step: BAD, is_muted: false } }],
  });
  const c = await bootClient({ zones: [zone] });
  t.after(c.close);
  await c.until(() => c.$("#homeZones .zone-card"));
  assert.equal(pwnedPage(c), 0, "Home and the player bar");
  assert.equal(pwned(c, c.run("volumeHTML()")), 0, "the volume panel");
  c.click('#transportButtons [data-action="queue"]');
  c.push({ type: "queue", zone_id: "z1", items: [{ queue_item_id: BAD, length: 10, image_key: BAD, one_line: { line1: BAD }, two_line: { line1: BAD, line2: BAD } }] });
  await c.until(() => c.$("#queueDrawer .qitem"));
  assert.equal(pwnedPage(c), 0, "the queue");
  assert.match(c.text("#homeZones .zname"), /<img src=x/, "shown as the text it is");
});

test("a picture that's only decoration is dropped when it fails to load, without script in the page", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  c.$("#view").insertAdjacentHTML("beforeend", '<div id="probe"><img data-optional src="/nope.jpg"><img id="keep" src="/nope.jpg"></div>');
  for (const im of c.$$("#probe img")) im.dispatchEvent(new c.window.Event("error")); // image errors don't bubble
  assert.equal(c.$$("#probe img").length, 1);
  assert.ok(c.$("#keep"), "only pictures marked optional go");
});

/* ---------- the page's own rules ---------- */

test("the page only runs its own script files: a strict Content-Security-Policy, and nothing in the page that it would refuse", () => {
  const page = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(page);
  assert.ok(csp, "index.html declares a policy");
  const rules = Object.fromEntries(csp[1].split(";").map((r) => r.trim().split(/\s+/)).map(([name, ...v]) => [name, v]));
  assert.deepEqual(rules["default-src"], ["'none'"]);
  assert.deepEqual(rules["script-src"], ["'self'"], "no inline script, no eval, no other sites");
  assert.deepEqual(rules["base-uri"], ["'none'"]);
  assert.deepEqual(rules["connect-src"], ["'self'", "ws:", "wss:"], "data only from the connector that served the page");
  assert.deepEqual(rules["img-src"], ["'self'", "data:"], "…and so do pictures, from outside services too");
  assert.ok(page.indexOf(csp[0]) < page.search(/<(script|link)\b/), "the policy comes before anything is loaded");
  // Nothing the policy would block: no script written into the page, no on…="" handlers, no javascript: links
  assert.equal([...page.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>/g)].length, 0, "every <script> is a file");
  const sources = [page, ...fs.readdirSync(path.join(PUBLIC, "js")).map((f) => fs.readFileSync(path.join(PUBLIC, "js", f), "utf8"))];
  for (const text of sources) {
    assert.doesNotMatch(text, /<[a-z][^<>]*\son[a-z]+\s*=\s*["'\\]/i, "no inline event handlers");
    assert.doesNotMatch(text, /javascript:/i);
    assert.doesNotMatch(text, /\beval\(|new Function\(/);
  }
  // Every script and stylesheet the page loads is its own file (fonts aside)
  const loaded = [...page.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith("data:"));
  for (const u of loaded) assert.ok(/^(js\/[\w-]+\.js|app\.css)(\?v=[0-9a-f]+)?$/.test(u) || /^(manifest\.webmanifest|icons\/[\w-]+\.(png|svg))$/.test(u) || /^https:\/\/fonts\.(googleapis|gstatic)\.com/.test(u), u);
});
