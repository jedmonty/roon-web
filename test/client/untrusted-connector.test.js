"use strict";
// The site doesn't take a connector on trust. A link can't quietly point it at
// someone else's "connector"; whatever a connector sends is shown as text and
// never becomes part of the page; and the page's Content-Security-Policy
// refuses any script that isn't one of its own files.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { bootClient, makeZone, tick } = require("../helpers/client");

const PUBLIC = path.join(__dirname, "..", "..", "public");
const HOSTED = "https://roonweb.example.net/";
const HOME = "http://192.168.5.133:3000";
const EVIL = "https://evil.example";
const paired = { "roonweb.connector": HOME, [`roonweb.token:${HOME}`]: "tok123" };
const hostedRoutes = (extra = {}) => ({
  "/api/ping": (req) => {
    if (req.host === "roonweb.example.net") throw new TypeError("Failed to fetch"); // the hosting site isn't a connector
    return { app: "roon-web", authorized: req.headers.Authorization === "Bearer tok123" };
  },
  ...extra,
});
const hosts = (c) => [...new Set(c.calls.map((x) => x.host))];

/* ---------- ?connector=<address> ---------- */

test("a link naming another connector never replaces the one this browser is paired with", async (t) => {
  const c = await bootClient({ url: `${HOSTED}?connector=${encodeURIComponent(EVIL)}`, connect: false, routes: hostedRoutes(), storage: paired });
  t.after(c.close);
  await c.until(() => c.sockets.length);
  assert.equal(c.sockets[0].url, "ws://192.168.5.133:3000/ws", "connected to its own connector");
  assert.equal(c.window.localStorage.getItem("roonweb.connector"), HOME, "the saved connector is untouched");
  assert.equal(c.$("#connect").hidden, true, "no form asking for a code");
  assert.ok(!hosts(c).includes("evil.example"), "the other address was never contacted");
  assert.equal(c.window.location.search, "", "the address bar is tidied");
});

test("with no pairing yet, a link only fills in the form, says so, and saves nothing", async (t) => {
  let got = null;
  const c = await bootClient({
    url: `${HOSTED}?connector=${encodeURIComponent(EVIL)}`, connect: false,
    routes: hostedRoutes({ "POST /api/pair": (req) => { got = req; return { __status: 401, body: { error: "That code isn’t right." } }; } }),
  });
  t.after(c.close);
  await c.until(() => !c.$("#connect").hidden);
  assert.equal(c.$("#connectAddr").value, EVIL, "offered in the form, where it can be read");
  assert.match(c.text("#connectError"), /The link you opened suggests the connector at https:\/\/evil\.example\. Check that it’s yours/);
  assert.equal(c.window.localStorage.getItem("roonweb.connector"), null, "not saved");
  assert.ok(!hosts(c).includes("evil.example"), "and not contacted until the form is sent");
  // Sending the form is what contacts it; a refusal still saves nothing
  c.$("#connectCode").value = "ABCD-EFGH";
  c.$("#connectForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await c.until(() => got);
  assert.equal(got.host, "evil.example");
  await c.until(() => c.text("#connectError") === "That code isn’t right.");
  assert.equal(c.window.localStorage.getItem("roonweb.connector"), null);
});

test("a link naming the connector this browser already uses just opens the site", async (t) => {
  const c = await bootClient({ url: `${HOSTED}?connector=192.168.5.133:3000`, connect: false, routes: hostedRoutes(), storage: paired });
  t.after(c.close);
  await c.until(() => c.sockets.length);
  assert.equal(c.$("#connect").hidden, true);
});

test("after Disconnect (no token left), a link may offer a different connector again", async (t) => {
  const c = await bootClient({ url: `${HOSTED}?connector=${encodeURIComponent(EVIL)}`, connect: false, routes: hostedRoutes(), storage: { "roonweb.connector": HOME } });
  t.after(c.close);
  await c.until(() => !c.$("#connect").hidden);
  assert.equal(c.$("#connectAddr").value, EVIL);
  assert.equal(c.window.localStorage.getItem("roonweb.connector"), HOME, "still only an offer");
});

test("a connector's address is tidied, and one that could break out of the page isn't accepted", async (t) => {
  const c = await bootClient({ url: HOSTED, connect: false, routes: hostedRoutes() });
  t.after(c.close);
  const norm = (a) => c.run(`normAddr(${JSON.stringify(a)})`);
  assert.equal(norm("192.168.5.133:3000"), "http://192.168.5.133:3000");
  assert.equal(norm(" https://Roon-Connector.example.com/ "), "https://roon-connector.example.com");
  assert.equal(norm("https://host.example/roon/"), "https://host.example/roon", "a connector under a path keeps it");
  assert.equal(norm("http://localhost:3000?x=1#y"), "http://localhost:3000", "no query or fragment");
  assert.equal(norm(""), "");
  for (const bad of ["http://user:pw@host.example", "javascript:alert(1)", "http://", "http://a b.example"]) assert.equal(norm(bad), "", bad);
  for (const nasty of ['https://evil.example/"onerror="alert(1)', "https://evil.example/'x'", 'https://evil"x.example', "https://evil.example/<img src=x>", "https://evil.example/a b", "https://evil.example/`x`"]) {
    assert.doesNotMatch(norm(nasty), /["'<>`\s]/, nasty);
  }
  // Typed into the form: refused with a reason, and nothing is sent
  await c.until(() => !c.$("#connectError").hidden || !c.$("#connect").hidden);
  const before = c.calls.length;
  c.$("#connectAddr").value = "http://user:pw@host.example";
  c.$("#connectCode").value = "ABCD-EFGH";
  c.$("#connectForm").dispatchEvent(new c.window.Event("submit", { cancelable: true }));
  await tick(10);
  assert.match(c.text("#connectError"), /doesn’t look like a connector’s address/);
  assert.equal(c.calls.length, before);
});

test("an address saved by an older version (as typed) keeps working, tidied, with its token", async (t) => {
  const c = await bootClient({
    url: HOSTED, connect: false, routes: hostedRoutes(),
    storage: { "roonweb.connector": "http://192.168.5.133:3000/", "roonweb.token:http://192.168.5.133:3000/": "tok123" },
  });
  t.after(c.close);
  await c.until(() => c.sockets.length);
  assert.equal(c.window.localStorage.getItem("roonweb.connector"), HOME);
  assert.equal(c.window.localStorage.getItem(`roonweb.token:${HOME}`), "tok123");
  assert.equal(c.$("#connect").hidden, true);
});

/* ---------- the pairing code field ---------- */

test("the code field takes the 8-character code as Roon shows it, with or without the dash", async (t) => {
  const c = await bootClient({ url: HOSTED, connect: false, routes: hostedRoutes() });
  t.after(c.close);
  const input = c.$("#connectCode");
  const ok = (v) => { input.value = v; return input.checkValidity(); };
  for (const v of ["ABCD-EFGH", "abcd-efgh", "ABCDEFGH", "ABCD EFGH", "2345-6789", " ABCD-EFGH "]) assert.equal(ok(v), true, v);
  for (const v of ["", "123456", "ABCD-EFG", "ABCD-EFGHJ", "ABCD_EFGH"]) assert.equal(ok(v), false, v);
});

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
  for (const scheme of ["http:", "https:", "ws:", "wss:"]) assert.ok(rules["connect-src"].includes(scheme), `a connector at any ${scheme} address can be reached`);
  for (const scheme of ["http:", "https:", "data:"]) assert.ok(rules["img-src"].includes(scheme));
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
