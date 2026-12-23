"use strict";
// "Enable external sources": off, nothing is asked of the internet and nothing
// found there before is used. Every outside service is played by a stand-in.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { WebSocket } = require("ws");
const { startServer, stopServer, api } = require("../helpers/server");
const external = require("../../lib/external");
const { withoutInternet } = require("../../features/external");
const { address } = require("../../features/outside-images");
const { forget } = require("../../lib/updates");

const realFetch = globalThis.fetch;
const ROOT = path.join(__dirname, "..", "..");
let env, asked = [], answer;
const json = (o) => new Response(JSON.stringify(o));
const services = async (u) => {
  if (/search\.php/.test(u)) return json({ artists: [{ strArtist: decodeURIComponent(/s=([^&]*)/.exec(u)[1]), idArtist: "5", strArtistFanart: "https://img.example/fan.jpg" }] });
  if (/searchalbum/.test(u)) return json({ album: [{ idAlbum: "7", strAlbum: "Tides", strArtist: "X", strAlbumBack: "https://img.example/back.jpg" }] });
  if (/lrclib/.test(u)) return json({ trackName: "Tide", artistName: "X", duration: 200, plainLyrics: "made-up words" });
  if (/registry\.npmjs/.test(u)) return json({ version: "99.0.0" });
  if (/musicbrainz/.test(u)) return json({ releases: [] });
  if (/deezer/.test(u)) return json({ data: [] });
  if (/wikidata/.test(u)) return json({ search: [] });
  if (/back\.jpg/.test(u)) return new Response(await require("sharp")({ create: { width: 300, height: 300, channels: 3, background: "#357" } }).jpeg().toBuffer());
  return new Response("", { status: 404 }); // the other pictures themselves: kept, unmeasured
};
test.before(async () => {
  globalThis.fetch = (url, o) => {
    if (/^http:\/\/(127\.0\.0\.1|localhost)/.test(String(url))) return realFetch(url, o);
    asked.push(String(url));
    return answer(String(url), o);
  };
  env = await startServer();
});
test.after(async () => { external.set(true); await stopServer(); globalThis.fetch = realFetch; });
test.beforeEach(() => { asked = []; answer = services; forget(); });
const get = async (p) => (await api(env.base, p)).body;
const turn = (on) => api(env.base, "/api/external", { on });
const ASKS = {
  artist: "/api/artist-images/largest?name=Marsh", slideshow: "/api/artist-images?name=Marsh", album: "/api/album-images?title=Tides&artist=X",
  lyrics: "/api/lyrics?title=Tide&artist=X&album=Tides&seconds=200", updates: "/api/updates",
};
const everything = async () => Object.fromEntries(await Promise.all(Object.entries(ASKS).map(async ([k, p]) => [k, await get(p)])));

test("on until it's turned off; then nobody is asked, what was found before isn't used, and on again it's back", async () => {
  assert.deepEqual(await get("/api/external"), { on: true });
  const was = await everything();
  assert.equal(was.artist.photos[0].url, address("https://img.example/fan.jpg"));
  assert.deepEqual(was.slideshow.images, [address("https://img.example/fan.jpg")]);
  assert.equal(was.album.photos[0].url, address("https://img.example/back.jpg"));
  assert.equal(was.lyrics.found, true);
  assert.equal(was.updates.deep_roon.state, "newer");
  assert.ok(asked.length > 5);

  assert.deepEqual((await turn(false)).body, { on: false });
  asked = [];
  const off = await everything();
  assert.deepEqual([off.artist.photos, off.slideshow.images, off.slideshow.credits, off.album.photos], [[], [], {}, []]);
  assert.deepEqual(off.lyrics, { found: false, off: true });
  assert.deepEqual(off.updates, { deep_roon: { state: "off" } });
  assert.deepEqual((await get("/api/artist-images/largest?name=Never Asked")).photos, []);
  assert.deepEqual(asked, [], "nobody");

  await turn(true);
  forget();
  const again = await everything();
  assert.equal(again.artist.photos.length, 1);
  assert.equal(again.lyrics.found, true);
  assert.deepEqual(asked.filter((u) => !/npmjs/.test(u)), [], "what was found is still kept");
});

test("a new track's artist isn't looked up while it's off", async () => {
  await turn(false);
  require("../../features/now-playing").watchZone({ zone_id: "zz", state: "playing", now_playing: { three_line: { line1: "T", line2: "Someone New", line3: "A" } } });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(asked, []);
  await turn(true);
});

test("turned off while a lookup is under way: it's cut short, and not remembered", async () => {
  let waiting, cut = 0;
  const reached = new Promise((r) => { waiting = r; });
  answer = (u, o) => new Promise((_, no) => { o.signal.addEventListener("abort", () => { cut++; no(o.signal.reason); }); waiting(); });
  const pending = get("/api/artist-images/largest?name=Halfway");
  await reached;
  await turn(false);
  assert.deepEqual((await pending).photos, []);
  assert.ok(cut > 0);
  await turn(true);
  answer = services;
  assert.equal((await get("/api/artist-images/largest?name=Halfway")).photos.length, 1, "asked afresh");
});

test("it's kept on disk, only takes true or false, and every open tab hears", async () => {
  const ws = new WebSocket(`${env.base.replace("http", "ws")}/ws`), heard = [];
  ws.on("message", (m) => { const x = JSON.parse(m); if (x.type === "external") heard.push(x.on); });
  const until = async (n) => { for (let i = 0; i < 200 && heard.length < n; i++) await new Promise((r) => setTimeout(r, 10)); };
  await until(1);
  assert.equal((await turn("off")).status, 400);
  await turn(false);
  await turn(false); // no news
  await until(2);
  assert.deepEqual(heard, [true, false]);
  const file = path.join(process.env.ROONWEB_DATA_DIR, "settings.json");
  let saved = null;
  for (let i = 0; i < 200 && saved !== false; i++) { try { saved = JSON.parse(fs.readFileSync(file, "utf8")).external; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 10)); }
  assert.equal(saved, false);
  ws.close();
  await turn(true);
});

test("off, the page has no outside fonts, and may load nothing from other sites", async () => {
  const page = async (p = "/") => (await realFetch(env.base + p)).text();
  const normal = await page();
  assert.match(normal, /fonts\.googleapis\.com/);
  await turn(false);
  for (const p of ["/", "/index.html"]) {
    const html = await page(p);
    assert.match(html, /<html data-external="off"/);
    assert.doesNotMatch(html, /https?:\/\//);
    const policy = /Content-Security-Policy" content="([^"]*)"/.exec(html)[1];
    assert.match(policy, /img-src 'self' data:;/);
    assert.match(policy, /font-src 'none';/);
    assert.doesNotMatch(policy, /https:/);
    assert.equal(html.match(/<script src=/g).length, normal.match(/<script src=/g).length, "every script is still there");
  }
  await turn(true);
  assert.equal(await page(), normal);
  assert.equal(withoutInternet(withoutInternet(normal)).match(/stylesheet/g).length, 1, "app.css stays");
});

test("there's no other way out: only lib/external.js and the Core's own pictures use fetch", () => {
  const using = ["lib", "features"].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith(".js")).map((f) => `${d}/${f}`))
    .filter((f) => {
      const code = fs.readFileSync(path.join(ROOT, f), "utf8").replace(/^\s*\/\/.*$/gm, "");
      return /(^|[^\w.])fetch\s*[(),;]|require\("(node:)?https"\)/m.test(code);
    });
  assert.deepEqual(using, ["lib/external.js", "features/images.js"]);
});

test("asked only for the pictures it knows already (known=1), the connector looks nothing up", async () => {
  const artist = "/api/artist-images/largest?name=Later", album = "/api/album-images?title=Later&artist=X";
  assert.deepEqual([(await get(`${artist}&known=1`)).photos, (await get(`${album}&known=1`)).photos], [null, null]);
  assert.deepEqual(asked, []);
  const found = [(await get(artist)).photos, (await get(album)).photos];
  assert.ok(found[0].length);
  asked = [];
  assert.deepEqual([(await get(`${artist}&known=1`)).photos, (await get(`${album}&known=1`)).photos], found);
  assert.deepEqual(asked, []);
});
