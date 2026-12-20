"use strict";
// What every answer has, and how the connector answers when a request makes no sense.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, api, srv } = require("../helpers/server");
const { failed } = require("../../features/system");

let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);
const post = async (body) => {
  const r = await fetch(`${env.base}/api/action`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
  return { status: r.status, type: r.headers.get("content-type"), text: await r.text() };
};

test("pages, files and API answers say they can't be shown inside another site, or taken for another kind of file", async () => {
  for (const p of ["/", "/app.css", "/api/ping", "/api/nothing-here"]) {
    const { headers } = await api(env.base, p);
    assert.equal(headers.get("x-content-type-options"), "nosniff", p);
    assert.equal(headers.get("content-security-policy"), "frame-ancestors 'self'", p);
    assert.equal(headers.get("referrer-policy"), "same-origin", p);
    assert.equal(headers.get("x-powered-by"), null, p);
  }
});

test("FRAME_ANCESTORS names the sites that may show it (a home dashboard); anything that isn't an address is ignored", async () => {
  process.env.FRAME_ANCESTORS = "http://homeassistant.local:8123, https://*.example.net ; script-src";
  try { assert.equal((await api(env.base, "/")).headers.get("content-security-policy"), "frame-ancestors 'self' http://homeassistant.local:8123 https://*.example.net script-src"); }
  finally { delete process.env.FRAME_ANCESTORS; }
});

test("a body that isn't JSON, or is far too large, is the sender's mistake, said plainly and without the connector's own code", async () => {
  const bad = await post("{not json");
  assert.equal(bad.status, 400);
  assert.match(bad.type, /json/);
  assert.ok(JSON.parse(bad.text).error);
  assert.doesNotMatch(bad.text, /node_modules|\.js\b/);
  assert.equal((await post(JSON.stringify({ x: "y".repeat(1.2e6) }))).status, 413);
  assert.notEqual((await post(JSON.stringify({ x: "y".repeat(3e5) }))).status, 413, "a long playlist's tracks fit");
});

test("anything else that goes wrong is a 500 that doesn't give details away; the connector's log has them", () => {
  const said = [], { warn } = console;
  console.warn = (m) => said.push(m);
  const res = { headersSent: false, status(n) { this.code = n; return this; }, json(b) { this.body = b; } };
  try { failed(new Error("ENOENT C:\\secret"), { method: "GET", path: "/x" }, res); } finally { console.warn = warn; }
  assert.equal(res.code, 500);
  assert.doesNotMatch(JSON.stringify(res.body), /secret/);
  assert.match(said[0], /secret/);
  let passed = null;
  const e = new Error("halfway");
  failed(e, {}, { headersSent: true }, (x) => { passed = x; });
  assert.equal(passed, e, "an answer already under way is ended by Express");
});

test("with no Core, requests that need one say so", async () => {
  const { core } = srv.state;
  srv.state.core = null;
  try { assert.equal((await api(env.base, "/api/deep-state")).status, 503); } finally { srv.state.core = core; }
});
