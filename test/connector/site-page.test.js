"use strict";
// The page as it's sent (lib/site-page.js): its scripts joined into one file; and its fonts.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const express = require("express");
const { sitePage } = require("../../lib/site-page");
const { startServer, stopServer } = require("../helpers/server");

const PUBLIC = path.join(__dirname, "..", "..", "public");
let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);

test("the page is sent with its scripts joined as one, in their order, to be kept for good", async () => {
  const html = await (await fetch(env.base + "/")).text();
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(scripts.length, 2, `${scripts}`);
  assert.match(scripts[0], /^js\/theme\.js\?v=/, "before anything is drawn");
  assert.match(scripts[1], /^js\/roon-web\.js\?v=[0-9a-f]{10}$/);
  const r = await fetch(`${env.base}/${scripts[1]}`), all = await r.text();
  assert.match(r.headers.get("cache-control"), /immutable/);
  assert.match(r.headers.get("content-type"), /javascript/);
  let at = -1;
  for (const [, name] of fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8").split("<body")[1].matchAll(/<script src="(js\/[^"?]+)/g)) {
    const i = all.indexOf(fs.readFileSync(path.join(PUBLIC, name), "utf8"));
    assert.ok(i > at, name);
    at = i;
  }
  new vm.Script(all); // (throws if two of them can't be in one file)
  assert.equal((await fetch(`${env.base}/js/roon-web.js?v=0123456789`)).headers.get("cache-control"), "no-cache", "another version's address");
});

test("a changed script or page is sent at once, under another address", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-page-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "js"));
  fs.writeFileSync(path.join(dir, "index.html"), '<html><head><script src="js/first.js"></script></head>\n<body>\n  <script src="js/a.js?v=1"></script>\n  <script src="js/b.js"></script>\n</body></html>');
  fs.writeFileSync(path.join(dir, "js", "a.js"), "const a = 1;");
  fs.writeFileSync(path.join(dir, "js", "b.js"), 'const b = "$&";');
  const server = express().use(sitePage(dir)).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const get = async () => { const html = await (await fetch(base)).text(), src = /<script src="(js\/roon-web[^"]+)"/.exec(html)[1]; return { html, src, js: await (await fetch(base + src)).text() }; };
  const one = await get();
  assert.match(one.html, /<head><script src="js\/first\.js">/);
  assert.equal(one.js, '/* js/a.js */\nconst a = 1;\n/* js/b.js */\nconst b = "$&";');
  assert.deepEqual(await get(), one);
  fs.writeFileSync(path.join(dir, "js", "a.js"), "const a = 22;");
  const two = await get();
  assert.match(two.js, /a = 22/);
  assert.notEqual(two.src, one.src);
});

test("every font app.css and the page name is there, under the stamp of what it holds, so it's kept for good", async () => {
  const named = [...(fs.readFileSync(path.join(PUBLIC, "app.css"), "utf8") + fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8")).matchAll(/fonts\/([\w-]+\.woff2)\?v=(\w+)/g)];
  assert.ok(named.length >= 12);
  for (const [, file, v] of named) assert.equal(v, crypto.createHash("sha256").update(fs.readFileSync(path.join(PUBLIC, "fonts", file))).digest("hex").slice(0, 10), file);
  const r = await fetch(`${env.base}/fonts/${named[0][1]}?v=${named[0][2]}`);
  assert.equal(r.headers.get("content-type"), "font/woff2");
  assert.match(r.headers.get("cache-control"), /immutable/);
  await r.arrayBuffer();
});
