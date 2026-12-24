"use strict";
// Covers from Deep Roon come full size from the Core; the connector shrinks
// them for lists (?w=…), keeps the result on disk, and passes originals through.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const path = require("path");
const sharp = require("sharp");
const { listen } = require("../helpers/listen");
const { startServer, stopServer, srv, DATA, libraryTools, stubDeep } = (() => {
  const h = require("../helpers/server");
  return { ...h, libraryTools: require("../helpers/library").libraryTools };
})();

let env, core, coreHits = 0, big;
test.before(async () => {
  env = await startServer({ deep: libraryTools() });
  big = await sharp({ create: { width: 1200, height: 1000, channels: 3, background: "#7166f0" } }).jpeg({ quality: 95 }).toBuffer();
  // The Core's image server (port 9330 in real life): /image/<key>.jpg, full size only
  core = http.createServer((req, res) => {
    coreHits++;
    const m = /^\/image\/(\w+)\.jpg$/.exec(req.url.split("?")[0]);
    if (!m || m[1] === "missing") { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "image/jpeg" });
    res.end(m[1] === "notjpeg" ? Buffer.from("not an image") : big);
  });
  await listen(core, "127.0.0.1");
  srv.deep.coreAddress = "127.0.0.1";
  // The connector asks for port 9330; send those requests to the fake Core instead.
  const real = globalThis.fetch;
  globalThis.fetch = (u, o) => real(String(u).replace("127.0.0.1:9330", `127.0.0.1:${core.address().port}`), o);
});
test.after(async () => { core.close(); await stopServer(); });

const get = async (p) => { const r = await fetch(env.base + p); return { status: r.status, type: r.headers.get("content-type"), cache: r.headers.get("cache-control"), body: Buffer.from(await r.arrayBuffer()) }; };

test("Roon's own images: asked for in a size that makes sense, and only by a key", async () => {
  const real = env.state.image, asked = [];
  env.state.image = { get_image: (key, o, cb) => { asked.push([key, o.width, o.height]); cb(false, "image/jpeg", Buffer.from("jpg")); } };
  try {
    for (const q of ["", "?w=64", "?w=99999&h=-5", "?w=abc", "?w=12.7&h=30"]) assert.equal((await get(`/api/image/abc${q}`)).status, 200);
    assert.deepEqual(asked, [["abc", 300, 300], ["abc", 64, 64], ["abc", 2000, 1], ["abc", 300, 300], ["abc", 13, 30]]);
    assert.equal((await get("/api/image/..%2Fsecret")).status, 404);
    assert.equal(asked.length, 5);
  } finally { env.state.image = real; }
});

test("without a size, the cover comes as the Core has it", async () => {
  const r = await get("/api/dimage/abc");
  assert.equal(r.status, 200);
  assert.equal(r.body.length, big.length);
  assert.match(r.cache, /immutable/);
});

test("?w= shrinks it to fit, rounded up to a standard size, as a much smaller WebP", async () => {
  const r = await get("/api/dimage/abc?w=100");
  assert.equal(r.type, "image/webp");
  const m = await sharp(r.body).metadata();
  assert.equal(m.format, "webp");
  assert.equal(m.width, 128, "100 rounds up to 128");
  assert.equal(m.height, Math.round(1000 * 128 / 1200));
  assert.ok(r.body.length < big.length / 10, `${r.body.length} bytes vs ${big.length}`);
  const big640 = await sharp((await get("/api/dimage/abc?w=600")).body).metadata();
  assert.equal(big640.width, 640);
  const huge = await sharp((await get("/api/dimage/abc?w=5000")).body).metadata();
  assert.equal(huge.width, 1200, "the largest size is 1280, and a 1200 px original isn't enlarged");
});

test("each size is made once and then read from disk", async () => {
  coreHits = 0;
  await get("/api/dimage/disk1?w=256");
  await get("/api/dimage/disk1?w=200"); // same size bucket
  assert.equal(coreHits, 1);
  assert.ok(fs.existsSync(path.join(DATA, "thumbs", "disk1_256.webp")));
  // two requests at the same moment share one job
  coreHits = 0;
  await Promise.all([get("/api/dimage/twin?w=64"), get("/api/dimage/twin?w=64")]);
  assert.equal(coreHits, 1);
});

test("thumbnails unused for 90 days are removed at start-up; recent ones and other files stay", async (t) => {
  const { pruneThumbs } = require("../../features/images");
  const dir = path.join(DATA, "thumbs");
  await get("/api/dimage/fresh1?w=128");
  const old = path.join(dir, "stale1_128.webp"), other = path.join(dir, "notes.txt");
  fs.writeFileSync(old, "x");
  fs.writeFileSync(other, "keep me");
  const longAgo = new Date(Date.now() - 100 * 86400000);
  fs.utimesSync(old, longAgo, longAgo);
  fs.utimesSync(other, longAgo, longAgo);
  // Windows notes when a file was last read, and an antivirus reads new files at
  // once, which would make the old thumbnail look just used: report its age as set.
  const stat = fs.promises.stat;
  t.mock.method(fs.promises, "stat", async (f) => {
    const st = await stat(f);
    if (f === old) st.atimeMs = longAgo.getTime();
    return st;
  });
  assert.equal(await pruneThumbs(90), 1);
  assert.equal(fs.existsSync(old), false);
  assert.ok(fs.existsSync(path.join(dir, "fresh1_128.webp")));
  assert.ok(fs.existsSync(other), "only thumbnails are touched");
});

test("a missing cover is a 404; something that isn't an image is passed through untouched", async () => {
  assert.equal((await get("/api/dimage/missing?w=128")).status, 404);
  const odd = await get("/api/dimage/notjpeg?w=128");
  assert.equal(odd.status, 200);
  assert.equal(odd.body.toString(), "not an image");
  assert.equal((await get("/api/dimage/..%2Fsecret?w=128")).status, 404, "only plain keys");
});

test("library lists fetch the next page in the background while you look at this one", async () => {
  stubDeep(srv.deep, libraryTools({ big: 250 }));
  srv.deep.coreAddress = "127.0.0.1";
  await fetch(`${env.base}/api/favourites?kind=tracks&all=1&sort=title&asc=1&offset=0`);
  for (let i = 0; i < 50 && srv.deep.calls.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(srv.deep.calls.map((c) => c.args.offset), [0, 100]);
  const t0 = Date.now();
  await fetch(`${env.base}/api/favourites?kind=tracks&all=1&sort=title&asc=1&offset=100`);
  assert.equal(srv.deep.calls.filter((c) => c.args.offset === 100).length, 1, "the second page came from the prefetch");
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(!srv.deep.calls.some((c) => c.args.offset === 300), "nothing past the end");
  assert.ok(Date.now() - t0 < 2000);
});

test("JPEG thumbnails from before WebP are removed at start-up, however recent", async () => {
  const { pruneThumbs } = require("../../features/images");
  const dir = path.join(DATA, "thumbs");
  fs.mkdirSync(dir, { recursive: true });
  const jpg = path.join(dir, "oldfmt1_400.jpg");
  fs.writeFileSync(jpg, "x");
  await get("/api/dimage/newfmt1?w=400");
  assert.equal(await pruneThumbs(90), 1);
  assert.equal(fs.existsSync(jpg), false);
  assert.ok(fs.existsSync(path.join(dir, "newfmt1_400.webp")));
});

test("a smaller size is made from a larger one made before, without asking the Core again", async () => {
  const dir = path.join(DATA, "thumbs");
  fs.mkdirSync(dir, { recursive: true });
  const sharp = require("sharp");
  await sharp({ create: { width: 400, height: 400, channels: 3, background: "#123456" } }).webp().toFile(path.join(dir, "onlyhere_400.webp"));
  const r = await fetch(`${env.base}/api/dimage/onlyhere?w=256`);
  assert.equal(r.status, 200);
  assert.equal((await sharp(Buffer.from(await r.arrayBuffer())).metadata()).width, 256);
});

test("ahead=0: rows nobody scrolls on from don't make the connector read the next ones", async () => {
  stubDeep(srv.deep, { ...libraryTools(), roon_tracks: (a) => ({ total: 500, rows: Array.from({ length: 100 }, (_, i) => ({ key: `t${a.offset + i}`, title: `T${a.offset + i}` })) }) });
  srv.deep.invalidate("lib:");
  const before = srv.deep.calls.length;
  await get("/api/favourites?kind=tracks&all=1&sort=most_played&asc=0&ahead=0");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(srv.deep.calls.length - before, 1);
});
