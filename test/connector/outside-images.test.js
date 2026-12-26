"use strict";
// Images from outside services, saved by the connector up to a size that can be
// set; the ones not shown for longest go first. A stand-in plays the service.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { startServer, stopServer, api } = require("../helpers/server");
const external = require("../../lib/external");
const settings = require("../../lib/shared-settings");
const { address, addLinks, kindOf } = require("../../features/outside-images");

const MB = 1024 * 1024;
const DIR = path.join(process.env.ROONWEB_DATA_DIR, "outside-images");
const realFetch = globalThis.fetch;
// A picture of a size: only its first bytes matter here
const jpeg = (bytes) => { const b = Buffer.alloc(bytes, 7); b.set([0xff, 0xd8, 0xff, 0xe0]); return b; };
let env, asked = [], service;
test.before(async () => {
  globalThis.fetch = (url, o) => {
    if (/^http:\/\/(127\.0\.0\.1|localhost)/.test(String(url))) return realFetch(url, o);
    asked.push(String(url));
    return service(String(url), o);
  };
  env = await startServer();
});
test.after(async () => { external.set(true); await stopServer(); globalThis.fetch = realFetch; });
const cache = async (limit_mb) => (await api(env.base, "/api/image-cache", limit_mb === undefined ? undefined : { limit_mb })).body;
test.beforeEach(async () => { service = async () => new Response(jpeg(0.4 * MB)); await cache(0); await cache(100); asked = []; });
const show = async (url) => { const r = await realFetch(env.base + (url.startsWith("/") ? url : address(url))); return { status: r.status, type: r.headers.get("content-type"), keep: r.headers.get("cache-control"), sniff: r.headers.get("x-content-type-options"), body: Buffer.from(await r.arrayBuffer()) }; };
const onDisk = () => { try { return fs.readdirSync(DIR); } catch { return []; } };
const soon = async (fn) => { for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail("never happened"); };

test("100 MB at first; an image is fetched once, then comes from the connector, also when the service is down", async () => {
  delete settings.data.image_cache_mb;
  assert.deepEqual(await cache(), { limit_mb: 100, used_mb: 0, images: 0 });
  const [a, b] = await Promise.all([show("https://p.example/a.jpg"), show("https://p.example/a.jpg")]); // two tabs at once
  assert.deepEqual([a.status, a.type, a.sniff, a.body.length, b.body.length], [200, "image/jpeg", "nosniff", Math.floor(0.4 * MB), Math.floor(0.4 * MB)]);
  assert.match(a.keep, /max-age=604800/);
  service = async () => { throw new Error("offline"); };
  assert.ok((await show("https://p.example/a.jpg")).body.equals(a.body));
  assert.deepEqual(asked, ["https://p.example/a.jpg"]);
  assert.deepEqual(await cache(), { limit_mb: 100, used_mb: 0.4, images: 1 });
  const none = await show("https://p.example/b.jpg");
  assert.deepEqual([none.status, none.keep], [502, "no-store"], "a failure isn't kept");
});

test("when it's full, the ones not shown for longest go; showing one again keeps it", async () => {
  await cache(1); // room for two
  for (const n of ["one", "two"]) await show(`https://p.example/${n}.jpg`);
  await show("https://p.example/one.jpg"); // shown again: two is now the oldest
  await show("https://p.example/three.jpg");
  assert.deepEqual(await cache(), { limit_mb: 1, used_mb: 0.8, images: 2 });
  await soon(() => onDisk().length === 2);
  asked = [];
  await show("https://p.example/one.jpg");
  await show("https://p.example/three.jpg");
  assert.deepEqual(asked, []);
  await show("https://p.example/two.jpg");
  assert.deepEqual(asked, ["https://p.example/two.jpg"], "gone: fetched again");
});

test("a smaller size makes room at once, 0 saves none, and one that's larger than it all is only shown", async () => {
  for (const n of [1, 2, 3, 4, 5]) await show(`https://p.example/s${n}.jpg`);
  assert.equal((await cache()).images, 5);
  assert.deepEqual(await cache(1), { limit_mb: 1, used_mb: 0.8, images: 2 });
  service = async () => new Response(jpeg(2 * MB));
  assert.equal((await show("https://p.example/big.jpg")).status, 200);
  assert.equal((await cache()).images, 2, "it didn't push the others out");
  assert.deepEqual(await cache(0), { limit_mb: 0, used_mb: 0, images: 0 });
  await soon(() => onDisk().length === 0);
  assert.equal((await show("https://p.example/s1.jpg")).status, 200);
  assert.equal((await cache()).images, 0);
  for (const bad of [-1, 1.5, "50", null, 100001]) assert.equal((await api(env.base, "/api/image-cache", { limit_mb: bad })).status, 400, String(bad));
  await cache(250);
  assert.equal(settings.data.image_cache_mb, 250, "kept in settings.json");
});

test("only links the connector found, only real images, and none with external sources off", async () => {
  assert.equal((await show("/api/outside-image/" + "0".repeat(32))).status, 404);
  assert.equal((await show("/api/outside-image/..%2Fconfig.json")).status, 404);
  assert.deepEqual(asked, []);
  assert.equal(address("http://p.example/plain.jpg"), "http://p.example/plain.jpg", "https only");
  for (const [n, body] of [["svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'], ["page", "<!doctype html><title>Sorry</title>"], ["empty", ""]]) {
    service = async () => new Response(body, { headers: { "content-type": "image/jpeg" } });
    assert.equal((await show(`https://p.example/${n}`)).status, 502, n);
  }
  service = async () => new Response(jpeg(100), { headers: { "content-length": String(26 * MB) } });
  assert.equal((await show("https://p.example/huge.jpg")).status, 502);
  assert.equal((await cache()).images, 0);
  assert.deepEqual([kindOf(Buffer.from("89504e470d0a1a0a00000000", "hex")), kindOf(Buffer.from("RIFF\0\0\0\0WEBP", "latin1")), kindOf(Buffer.from("GIF89a000000"))], ["png", "webp", "gif"]);

  service = async () => new Response(jpeg(1000));
  await show("https://p.example/kept.jpg");
  external.set(false);
  assert.equal((await show("https://p.example/kept.jpg")).status, 404, "not even a saved one");
  external.set(true);
  asked = [];
  assert.equal((await show("https://p.example/kept.jpg")).status, 200);
  assert.deepEqual(asked, [], "it was still there");
});

test("a link is followed when its server sends us on, but never to plain http or the home network", async () => {
  const sendTo = (where) => { service = async (u) => (u === "https://p.example/logo" ? new Response(null, { status: 302, headers: { location: where } }) : new Response(jpeg(1000))); };
  const logo = async (where) => { asked = []; sendTo(where); await cache(0); return (await show("https://p.example/logo")).status; };
  for (const [where, then] of [["https://cdn.example/x.jpg", "https://cdn.example/x.jpg"], ["/y.jpg", "https://p.example/y.jpg"], ["http://cdn.example/z.jpg", "https://cdn.example/z.jpg"]]) {
    assert.equal(await logo(where), 200, where);
    assert.deepEqual(asked, ["https://p.example/logo", then]);
  }
  const home = ["http://192.168.1.1/reboot", "https://10.0.0.5/", "https://127.0.0.1:9330/", "https://localhost/", "https://x.localhost./", "https://2130706433/", "https://0.0.0.0/", "https://169.254.1.1/",
    "https://[::1]/", "https://[::]/", "https://[fd00::1]/", "https://[::ffff:192.168.1.1]/", "file:///etc/passwd"];
  for (const where of home) {
    assert.equal(await logo(where), 502, where);
    assert.deepEqual(asked, ["https://p.example/logo"], where);
  }
  await assert.rejects(external.outside("https://192.168.1.1/logo.png"), /not an address on the internet/, "nor straight away");
  asked = [];
  service = async () => new Response(null, { status: 302, headers: { location: "/logo" } });
  assert.equal((await show("https://p.example/logo")).status, 502, "round and round");
  assert.equal(asked.length, 6);
});

test("an address from before a restart still works, from the links kept on disk", async () => {
  const url = "https://p.example/earlier.jpg", id = require("crypto").createHash("sha256").update(url).digest("hex").slice(0, 32);
  assert.equal((await show(`/api/outside-image/${id}`)).status, 404);
  addLinks(() => [undefined, url]);
  assert.equal((await show(`/api/outside-image/${id}`)).status, 200);
});

test("what was saved is found again after a restart, the oldest known by its time", async () => {
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "roonweb-test-"));
  const at = path.join(dir, "outside-images"), name = (c) => c.repeat(32);
  fs.mkdirSync(at);
  fs.writeFileSync(path.join(dir, "settings.json"), '{"image_cache_mb":1}');
  for (const [c, days] of [["a", 1], ["b", 9], ["c", 2]]) {
    fs.writeFileSync(path.join(at, `${name(c)}.jpg`), jpeg(0.4 * MB));
    fs.utimesSync(path.join(at, `${name(c)}.jpg`), new Date(), new Date(Date.now() - days * 86400000));
  }
  fs.writeFileSync(path.join(at, `${name("d")}.jpg.tmp`), "cut short");
  fs.writeFileSync(path.join(at, "notes.txt"), "someone else's");
  const code = `require(${JSON.stringify(path.join(__dirname, "..", "..", "features", "outside-images.js"))}); setTimeout(() => {}, 700);`;
  await new Promise((done, no) => require("child_process").execFile(process.execPath, ["-e", code], { env: { ...process.env, ROONWEB_DATA_DIR: dir } }, (e) => (e ? no(e) : done())));
  assert.deepEqual(fs.readdirSync(at).sort(), [`${name("a")}.jpg`, `${name("c")}.jpg`, "notes.txt"]);
  fs.rmSync(dir, { recursive: true, force: true });
});
