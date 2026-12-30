"use strict";
// What's running: the versions on the Settings page, the build number, and
// whether Roon Web's patch still fits the installed Deep Roon.
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("child_process");
const readline = require("readline");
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

test("the deploy scripts write build.json from git", () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-build-")), "build.json");
  const said = execFileSync(process.execPath, [path.join(__dirname, "..", "..", "lib", "build.js"), out], { encoding: "utf8" });
  const { build, commit } = readBuild();
  if (build) {
    assert.equal(said.trim(), `Build ${build} (${commit})`);
    assert.deepEqual(JSON.parse(fs.readFileSync(out, "utf8")), { build, commit });
  } else assert.match(said, /unknown/);
});

test("a Deep Roon that Roon Web's patch doesn't fit, or can't reach, is left as it is, and it says so", () => {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-patch-")), "other.js");
  fs.writeFileSync(file, "// another program");
  assert.equal(patchDeepRoon(file).split(", ").every((x) => / unrecognised$/.test(x)), true);
  assert.equal(fs.readFileSync(file, "utf8"), "// another program");
  assert.match(patchDeepRoon(file + ".none"), /^failed: /);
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
  // Favourite artists: asked for once, and main artists only, as without it
  const artists = code.slice(code.indexOf("async function artists("), code.indexOf('m.push(text("TextFilter"', code.indexOf("async function artists(")));
  assert.equal(artists.split('yes("RequireIsFavorite")').length, 2);
  assert.match(artists, /\n    else m\.push\(yes\("RequireIsMainPerformer"\)\);/);
  execFileSync(process.execPath, ["--check", copy]); // still a valid program
});

test("the patched Deep Roon starts, and offers what Roon Web uses, with Roon Web's additions", async () => {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-patch-")), copy = path.join(dir, "dist", "deep-roon-mcp.js");
  const from = path.dirname(require.resolve("deep-roon-mcp/package.json"));
  fs.mkdirSync(path.dirname(copy));
  fs.copyFileSync(path.join(from, "package.json"), path.join(dir, "package.json"));
  fs.copyFileSync(path.join(from, "dist", "deep-roon-mcp.js"), copy);
  patchDeepRoon(copy);
  // (as deeproon.js starts it; the address is nowhere, so it finds no Core)
  const child = spawn(process.execPath, [copy], { cwd: dir, stdio: ["pipe", "pipe", "ignore"], env: { PATH: process.env.PATH, HOME: dir, USERPROFILE: dir, ROON_CORE: "127.0.0.1", DEEP_ROON_READ_ONLY: "off", DEEP_ROON_PLAYLIST_EDIT: "1", DEEP_ROON_NO_UPDATE_CHECK: "1" } });
  try {
    const answers = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const ask = async (id, method, params) => {
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      for (;;) {
        const { value, done } = await answers.next();
        assert.ok(!done, "it ended without an answer");
        const r = JSON.parse(value);
        if (r.id === id) return r.result;
      }
    };
    await ask(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const { tools } = await ask(2, "tools/list", {});
    assert.equal(tools.find((t) => t.name === "roon_playlist").inputSchema.properties.limit.maximum, 5000);
    const has = new Map(tools.map((t) => [t.name, Object.keys(t.inputSchema.properties || {})]));
    const { ALLOWED } = require("../../deeproon");
    assert.deepEqual([...ALLOWED].filter((n) => !has.has(n)), [], "every tool Roon Web may call is there");
    assert.ok(has.get("roon_artists").includes("favorites"));
    assert.ok(has.get("roon_queue").includes("earlier"));
    assert.ok(has.get("roon_tracks").includes("credits"));
  } finally { child.kill(); }
});

test("a patch that would leave Deep Roon broken isn't written", () => {
  const { patchDeepRoon } = require("../../lib/deep-roon-patch");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-patch-")), "broken.js");
  const from = path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js");
  // (without one of the additions, if npm put them in: there has to be something to do)
  const text = `${fs.readFileSync(from, "utf8").replace(/^.*r\.popularity = .*roon-web patch.*\n/m, "")}\n}\n`;
  fs.writeFileSync(file, text);
  assert.match(patchDeepRoon(file), /^failed: /);
  assert.equal(fs.readFileSync(file, "utf8"), text);
});
