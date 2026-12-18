"use strict";
// A slideshow photo's file size, shown beside its credit: lib/artist-photos.js
// asks the host with a HEAD request, and /api/photo-size only does that for
// photos the connector found itself.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, api } = require("../helpers/server");
const { photoBytes } = require("../../lib/artist-photos");

const head = (status, length) => {
  const asked = [];
  const request = async (url, opts) => {
    asked.push({ url, method: opts.method });
    return { ok: status === 200, headers: new Map(length == null ? [] : [["content-length", String(length)]]) };
  };
  request.asked = asked;
  return request;
};

test("photoBytes reads Content-Length from a HEAD request", async () => {
  const r = head(200, 196854);
  assert.equal(await photoBytes("https://cdn.example/a.jpg", r), 196854);
  assert.deepEqual(r.asked, [{ url: "https://cdn.example/a.jpg", method: "HEAD" }]);
});

test("photoBytes gives null with no length, an error status, or a non-https link", async () => {
  assert.equal(await photoBytes("https://cdn.example/a.jpg", head(200, null)), null);
  assert.equal(await photoBytes("https://cdn.example/a.jpg", head(404, 500)), null);
  const r = head(200, 500);
  assert.equal(await photoBytes("http://192.168.1.1/x", r), null);
  assert.equal(r.asked.length, 0);
});

test("/api/photo-size refuses links that aren't photos the connector found", async (t) => {
  const { base } = await startServer();
  t.after(stopServer);
  const r = await api(base, `/api/photo-size?url=${encodeURIComponent("https://example.com/anything.jpg")}`);
  assert.equal(r.status, 404);
});
