"use strict";
// What's running: the versions on the Settings page, the build number, and
// whether Roon Web's patch still fits the installed Deep Roon.
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { startServer, stopServer, api } = require("../helpers/server");
const { readBuild } = require("../../lib/build");

let env;
test.before(async () => { env = await startServer(); });
test.after(stopServer);

test("/api/versions: Roon Web with its build, the installed Deep Roon, and the Core; also with no Core", async () => {
  const { body } = await api(env.base, "/api/versions");
  assert.equal(body.roon_web.version, require("../../package.json").version);
  assert.deepEqual({ build: body.roon_web.build, commit: body.roon_web.commit }, readBuild());
  assert.equal(body.deep_roon.version, require("deep-roon-mcp/package.json").version);
  assert.deepEqual(body.roon_core, { paired: true, name: "Test Core", version: "2.60 (build 1600) production" });
  const core = env.state.core;
  env.state.core = null;
  try {
    const r = await api(env.base, "/api/versions");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.roon_core, { paired: false, name: null, version: null });
  } finally { env.state.core = core; }
});

test("a deployed copy (no git history) takes its build number from build.json; without one it's unknown", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-build-"));
  const file = path.join(dir, "build.json");
  assert.deepEqual(readBuild(dir, file), { build: null, commit: null });
  fs.writeFileSync(file, '{"build":68,"commit":"0f7217a"}');
  assert.deepEqual(readBuild(dir, file), { build: 68, commit: "0f7217a" });
  fs.writeFileSync(file, "not json");
  assert.deepEqual(readBuild(dir, file), { build: null, commit: null });
});

test("Roon Web's patch fits the installed Deep Roon (favourite artists, and hearts on artists and composers)", () => {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const from = path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js");
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-patch-")), "deep-roon-mcp.js");
  fs.copyFileSync(from, copy);
  assert.doesNotMatch(patchDeepRoon(copy), /unrecognised|failed/);
  assert.equal(patchDeepRoon(copy), "already", "patching twice changes nothing");
  const code = fs.readFileSync(copy, "utf8");
  assert.match(code, /r\.popularity = field2\(o, "Popularity"\); \/\/ roon-web patch/);
  assert.match(code, /r\.file_size = Number\(field2\(o, "FileSize"\)\); \/\/ roon-web patch/);
  assert.match(code, /enum\(\["album", "track", "artist", "composer"\]\)/);
  execFileSync(process.execPath, ["--check", copy]); // still a valid program
});
