"use strict";
// Is a newer Deep Roon out? (npm is played by a stand-in: no test goes online.)
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, api } = require("../helpers/server");
const { isNewer, deepRoonUpdate, LATEST, forget } = require("../../lib/updates");

const realFetch = globalThis.fetch;
let env, asked = 0, npm = () => new Response("{}");
test.before(async () => {
  globalThis.fetch = (url, o) => (String(url) === LATEST ? (asked++, Promise.resolve().then(npm)) : realFetch(url, o));
  env = await startServer();
});
test.after(() => { globalThis.fetch = realFetch; return stopServer(); });
test.beforeEach(() => { forget(); asked = 0; });
const says = (version) => { npm = () => new Response(JSON.stringify({ version })); };
const update = async () => (await api(env.base, "/api/updates")).body.deep_roon;

test("a newer version is named, with its release notes; npm is asked once for 6 hours", async () => {
  says("99.1.0");
  const newer = { state: "newer", version: "99.1.0", url: "https://github.com/renebouwmeester/deep-roon-mcp/releases/tag/v99.1.0" };
  assert.deepEqual(await update(), newer);
  assert.deepEqual(await update(), newer);
  assert.equal(asked, 1);
});

test("up to date; and versions compare as numbers", async () => {
  says(require("deep-roon-mcp/package.json").version);
  assert.deepEqual(await update(), { state: "latest" });
  assert.equal(isNewer("0.5.20", "0.5.9"), true);
  assert.equal(isNewer("0.5.9", "0.5.20"), false);
  assert.equal(isNewer("0.6.0", "0.5.20"), true);
  assert.equal(isNewer("0.5.20", "0.5.20"), false);
});

test("npm unreachable, or an odd answer: unknown, and asked again next time", async () => {
  for (const bad of [() => { throw new Error("offline"); }, () => new Response("", { status: 503 }), () => new Response('{"version":"1.0.0/../x"}')]) {
    npm = bad;
    assert.deepEqual(await update(), { state: "unknown" });
  }
  assert.equal(asked, 3);
});

test("UPDATE_CHECK=off, or no Deep Roon installed: nobody is asked", async () => {
  process.env.UPDATE_CHECK = "off";
  try { assert.deepEqual(await update(), { state: "off" }); } finally { delete process.env.UPDATE_CHECK; }
  assert.deepEqual(await deepRoonUpdate(null), { state: "off" });
  assert.equal(asked, 0);
});
